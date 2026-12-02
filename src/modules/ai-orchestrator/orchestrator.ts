import {
  AIProviderName,
  AIOrchestrator,
  StreamingAIProviderAdapter,
  RefinementRequest,
  RefinementResponse,
  RefinementChunk,
  ProviderHealth,
  OrchestrationError,
  TimeoutError,
  ProviderError,
  RateLimitError,
  CancelledError,
} from '@/contracts/ai-provider';
import { CircuitBreaker, defaultCircuitBreaker } from './circuit-breaker';
import { RetryPolicy, ExponentialBackoffWithJitterPolicy } from './retry-policy';
import { HealthMonitor } from './health-monitor';
import { OpenAIAdapter } from './adapters/openai-adapter';
import { AnthropicAdapter } from './adapters/anthropic-adapter';
import { GeminiAdapter } from './adapters/gemini-adapter';
import { OpenAICompatibleAdapter } from './adapters/openai-compatible-adapter';
import { CredentialSource, defaultCredentialSource } from './credential-source';

export interface OrchestratorOptions {
  primaryProvider?: AIProviderName;
  fallbackProviders?: AIProviderName[];
  circuitBreaker?: CircuitBreaker;
  retryPolicy?: RetryPolicy;
  ttfbTimeoutMs?: number;
  interChunkTimeoutMs?: number;
  hardTimeoutMs?: number;
  credentialSource?: CredentialSource;
  /** Register adapters for configured providers (default true). Tests pass false and inject adapters. */
  autoRegister?: boolean;
}

const KNOWN_PROVIDERS: AIProviderName[] = ['openai', 'gemini', 'anthropic', 'openai_compatible'];

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new CancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(onTimeout()), ms);
  });
  return Promise.race([p, timeout]).finally(() => timer && clearTimeout(timer));
}

/**
 * Multi-provider orchestrator.
 *
 * Reliability rules (audit HZ-06/14/15/19):
 * - If a stream fails after it has produced text, a `reset` chunk is emitted before any retry or
 *   failover so consumers discard the partial output (no duplicated or spliced text).
 * - Rate limits honour Retry-After and use longer backoff; they do not trip the circuit breaker.
 * - If every configured provider is behind an open circuit, the primary is still tried once
 *   rather than failing every user's request instantly.
 * - Requests are cancelled through `request.signal`.
 * - Providers without credentials are never registered, and nothing impersonates a provider.
 */
export class DefaultAIOrchestrator implements AIOrchestrator {
  private readonly adapters: Map<AIProviderName, StreamingAIProviderAdapter> = new Map();
  private readonly primaryProvider: AIProviderName;
  private readonly fallbackProviders: AIProviderName[];
  private readonly circuitBreaker: CircuitBreaker;
  private readonly retryPolicy: RetryPolicy;
  private readonly healthMonitor: HealthMonitor;
  private readonly ttfbTimeoutMs: number;
  private readonly interChunkTimeoutMs: number;
  private readonly hardTimeoutMs: number;

  constructor(options?: OrchestratorOptions) {
    const creds = options?.credentialSource || defaultCredentialSource;

    if (options?.autoRegister !== false) {
      const maybeAdd = (name: AIProviderName, AdapterClass: any) => {
        const configured = !!creds.getKey(name) || (name === 'openai_compatible' && !!creds.getBaseUrl?.(name));
        if (configured) this.adapters.set(name, new AdapterClass(creds));
      };
      maybeAdd('openai', OpenAIAdapter);
      maybeAdd('anthropic', AnthropicAdapter);
      maybeAdd('gemini', GeminiAdapter);
      maybeAdd('openai_compatible', OpenAICompatibleAdapter);
    }

    const envPrimary = process.env.SH_AI_PRIMARY_PROVIDER as AIProviderName | undefined;
    const firstConfigured = KNOWN_PROVIDERS.find((p) => this.adapters.has(p));
    this.primaryProvider =
      options?.primaryProvider ??
      (envPrimary && this.adapters.has(envPrimary) ? envPrimary : firstConfigured || envPrimary || 'gemini');

    this.fallbackProviders =
      options?.fallbackProviders ??
      (process.env.SH_AI_FALLBACK_PROVIDERS
        ? (process.env.SH_AI_FALLBACK_PROVIDERS.split(',').map((s) => s.trim()).filter(Boolean) as AIProviderName[])
        : KNOWN_PROVIDERS.filter((p) => p !== this.primaryProvider));

    this.circuitBreaker = options?.circuitBreaker ?? defaultCircuitBreaker;
    this.retryPolicy = options?.retryPolicy ?? new ExponentialBackoffWithJitterPolicy();
    this.healthMonitor = new HealthMonitor(this.adapters);

    this.ttfbTimeoutMs = options?.ttfbTimeoutMs ?? parseInt(process.env.SH_AI_TTFB_TIMEOUT_MS || '30000', 10);
    this.interChunkTimeoutMs = options?.interChunkTimeoutMs ?? parseInt(process.env.SH_AI_INTERCHUNK_TIMEOUT_MS || '20000', 10);
    this.hardTimeoutMs = options?.hardTimeoutMs ?? parseInt(process.env.SH_AI_TIMEOUT_MS || '90000', 10);
  }

  /** Allow adapter injection for testing. */
  registerAdapter(adapter: StreamingAIProviderAdapter): void {
    this.adapters.set(adapter.name, adapter);
  }

  getConfiguredProviders(): AIProviderName[] {
    return KNOWN_PROVIDERS.filter((p) => this.adapters.has(p));
  }

  async getProviderHealth(): Promise<ProviderHealth[]> {
    return this.healthMonitor.ensureFresh();
  }

  async triggerHealthCheck(): Promise<void> {
    await this.healthMonitor.triggerHealthCheck();
  }

  getOrchestrationChain(): { primary: AIProviderName; fallbacks: AIProviderName[] } {
    return { primary: this.primaryProvider, fallbacks: this.fallbackProviders };
  }

  /** Configured providers in try-order, honouring the requested provider when it is configured. */
  private buildChain(preferred?: AIProviderName): AIProviderName[] {
    const first = preferred && this.adapters.has(preferred) ? preferred : this.primaryProvider;
    const ordered = [first, ...this.fallbackProviders, ...KNOWN_PROVIDERS];
    return Array.from(new Set(ordered)).filter((p) => this.adapters.has(p));
  }

  private toProviderError(providerName: AIProviderName, err: any, code: string): ProviderError {
    if (err instanceof ProviderError) return err;
    return new ProviderError(providerName, err?.message || 'Unknown provider error', code, true);
  }

  async refine(request: RefinementRequest): Promise<RefinementResponse> {
    const attempted: Array<{ name: AIProviderName; error: string }> = [];
    const chain = this.buildChain(request.preferredProvider);
    const allowed = chain.filter((p) => this.circuitBreaker.allowRequest(p));
    const effective = allowed.length > 0 ? allowed : chain.slice(0, 1);

    for (const providerName of chain) {
      if (!effective.includes(providerName)) {
        attempted.push({ name: providerName, error: 'Circuit breaker is OPEN' });
        continue;
      }
      const adapter = this.adapters.get(providerName)!;
      let attempt = 0;
      while (true) {
        attempt++;
        if (request.signal?.aborted) throw new CancelledError();
        try {
          const response = await withTimeout(adapter.refine(request), this.hardTimeoutMs, () => new TimeoutError(providerName, this.hardTimeoutMs));
          this.circuitBreaker.recordSuccess(providerName);
          return response;
        } catch (err: any) {
          if (request.signal?.aborted) throw new CancelledError();
          const providerErr = this.toProviderError(providerName, err, 'error');
          if (this.retryPolicy.shouldRetry(providerErr, attempt)) {
            await sleep(this.retryPolicy.nextDelayMs(attempt, providerErr), request.signal);
            continue;
          }
          if (!(providerErr instanceof RateLimitError)) this.circuitBreaker.recordFailure(providerName);
          attempted.push({ name: providerName, error: providerErr.message });
          break;
        }
      }
    }
    throw new OrchestrationError(attempted);
  }

  async *refineStream(request: RefinementRequest): AsyncIterable<RefinementChunk> {
    const attempted: Array<{ name: AIProviderName; error: string }> = [];
    const chain = this.buildChain(request.preferredProvider);
    const allowed = chain.filter((p) => this.circuitBreaker.allowRequest(p));
    const effective = allowed.length > 0 ? allowed : chain.slice(0, 1);
    let emittedText = false;

    for (const providerName of chain) {
      if (!effective.includes(providerName)) {
        attempted.push({ name: providerName, error: 'Circuit breaker is OPEN' });
        continue;
      }
      const adapter = this.adapters.get(providerName)!;
      let attempt = 0;

      while (true) {
        attempt++;
        if (request.signal?.aborted) throw new CancelledError();
        let iterator: AsyncIterator<RefinementChunk> | undefined;
        try {
          iterator = adapter.refineStream(request)[Symbol.asyncIterator]();
          let first = true;
          let lastTokens = 0;
          let lastModel: string | undefined;
          let finishReason: string | undefined;
          const started = Date.now();

          while (true) {
            const waitMs = first ? this.ttfbTimeoutMs : this.interChunkTimeoutMs;
            const next = await withTimeout(iterator.next(), waitMs, () => new TimeoutError(providerName, waitMs));
            if (Date.now() - started > this.hardTimeoutMs) throw new TimeoutError(providerName, this.hardTimeoutMs);
            if (next.done) break;
            const value = next.value;
            first = false;
            lastTokens = value.tokensSoFar ?? lastTokens;
            lastModel = value.modelUsed || lastModel;
            if (value.finishReason) finishReason = value.finishReason;
            if (value.delta) emittedText = true;
            if (value.delta || !value.done) {
              yield {
                delta: value.delta,
                done: false,
                tokensSoFar: lastTokens,
                providerName,
                modelUsed: lastModel,
                streaming: value.streaming,
              };
            }
            if (value.done) break;
          }

          yield { delta: '', done: true, tokensSoFar: lastTokens, providerName, modelUsed: lastModel, finishReason };
          this.circuitBreaker.recordSuccess(providerName);
          return;
        } catch (err: any) {
          try {
            await iterator?.return?.();
          } catch {
            /* ignore */
          }
          if (request.signal?.aborted || err instanceof CancelledError || err?.name === 'AbortError') {
            throw new CancelledError();
          }
          const providerErr = this.toProviderError(providerName, err, 'stream_error');

          if (emittedText) {
            // Tell the consumer to discard partial output before anything else is streamed.
            yield { delta: '', done: false, tokensSoFar: 0, providerName, reset: true };
            emittedText = false;
          }

          if (this.retryPolicy.shouldRetry(providerErr, attempt)) {
            await sleep(this.retryPolicy.nextDelayMs(attempt, providerErr), request.signal);
            continue;
          }
          if (!(providerErr instanceof RateLimitError)) this.circuitBreaker.recordFailure(providerName);
          attempted.push({ name: providerName, error: providerErr.message });
          break;
        }
      }
    }

    throw new OrchestrationError(attempted);
  }
}

export const orchestrator = new DefaultAIOrchestrator();
