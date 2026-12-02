import OpenAI from 'openai';
import {
  AIProviderName,
  ProviderHealth,
  RefinementRequest,
  RefinementResponse,
  RefinementChunk,
  StreamingAIProviderAdapter,
  MissingCredentialError,
  AuthenticationError,
  RateLimitError,
  TimeoutError,
  ProviderUnavailableError,
  ProviderError,
  CancelledError,
} from '@/contracts/ai-provider';
import { CredentialSource, defaultCredentialSource } from '../credential-source';
import { getModelFor, isAbortError, parseRetryAfterMs } from '../models';

export class OpenAIAdapter implements StreamingAIProviderAdapter {
  readonly name: AIProviderName = 'openai';
  private cachedHealth: { health: ProviderHealth; timestamp: number } | null = null;
  private readonly cacheTtlMs = 60 * 1000;

  constructor(
    private readonly credentialSource: CredentialSource = defaultCredentialSource,
    private readonly clientFactory?: (apiKey: string) => OpenAI
  ) {}

  private getClient(): OpenAI {
    const apiKey = this.credentialSource.getKey(this.name);
    if (!apiKey) {
      throw new MissingCredentialError(this.name);
    }
    if (this.clientFactory) {
      return this.clientFactory(apiKey);
    }
    return new OpenAI({
      apiKey,
      defaultHeaders: { 'User-Agent': 'Humanizer/1.0' },
      timeout: parseInt(process.env.SH_AI_TIMEOUT_MS || '60000', 10),
    });
  }

  private mapError(err: any): ProviderError {
    const status = err?.status || err?.statusCode;
    const message = err?.message || 'OpenAI request failed';

    if (status === 401 || status === 403 || /api[_\s]?key|auth/i.test(message)) {
      return new AuthenticationError(this.name);
    }
    if (status === 429 || /rate[_\s]?limit/i.test(message)) {
      return new RateLimitError(this.name, parseRetryAfterMs(err));
    }
    if (status === 408 || /timeout|ETIMEDOUT|ECONNABORTED/i.test(message)) {
      return new TimeoutError(this.name, parseInt(process.env.SH_AI_TIMEOUT_MS || '60000', 10));
    }
    if (status >= 500 || /unavailable|overloaded|server error/i.test(message)) {
      return new ProviderUnavailableError(this.name, message);
    }
    return new ProviderError(this.name, message, err?.code || 'openai_error', true);
  }

  async health(): Promise<ProviderHealth> {
    const now = Date.now();
    if (this.cachedHealth && now - this.cachedHealth.timestamp < this.cacheTtlMs) {
      return this.cachedHealth.health;
    }

    const key = this.credentialSource.getKey(this.name);
    if (!key) {
      const health: ProviderHealth = {
        name: this.name,
        status: 'unavailable',
        lastCheckedAt: new Date().toISOString(),
        notes: 'No API key configured — add SH_AI_OPENAI_API_KEY to .env.local to enable',
      };
      this.cachedHealth = { health, timestamp: now };
      return health;
    }

    const start = Date.now();
    try {
      const client = this.getClient();
      // Fast metadata health check
      await client.models.list();
      const latencyMs = Date.now() - start;

      const health: ProviderHealth = {
        name: this.name,
        status: 'healthy',
        lastCheckedAt: new Date().toISOString(),
        latencyMs,
        notes: 'Configured and responsive',
      };
      this.cachedHealth = { health, timestamp: now };
      return health;
    } catch (err: any) {
      const latencyMs = Date.now() - start;
      const mapped = this.mapError(err);
      const isAuth = mapped instanceof AuthenticationError;

      const health: ProviderHealth = {
        name: this.name,
        status: isAuth ? 'unavailable' : 'degraded',
        lastCheckedAt: new Date().toISOString(),
        latencyMs,
        notes: mapped.message,
      };
      this.cachedHealth = { health, timestamp: now };
      return health;
    }
  }

  private params(input: RefinementRequest) {
    return {
      model: getModelFor(this.name),
      messages: [
        { role: 'system' as const, content: input.systemPrompt },
        { role: 'user' as const, content: input.userPrompt },
      ],
      temperature: input.temperature ?? 0.6,
      ...(input.maxOutputTokens ? { max_tokens: input.maxOutputTokens } : {}),
    };
  }

  async refine(input: RefinementRequest): Promise<RefinementResponse> {
    const client = this.getClient();
    try {
      const response = await client.chat.completions.create({ ...this.params(input), stream: false }, { signal: input.signal });
      const choice = response.choices[0];
      return {
        providerName: this.name,
        modelUsed: response.model || getModelFor(this.name),
        refinedText: choice?.message?.content || '',
        tokensUsed: response.usage?.total_tokens || 0,
        finishReason: choice?.finish_reason || 'stop',
        warnings: [],
      };
    } catch (err: any) {
      if (isAbortError(err)) throw new CancelledError();
      throw this.mapError(err);
    }
  }

  async *refineStream(input: RefinementRequest): AsyncIterable<RefinementChunk> {
    const client = this.getClient();
    const model = getModelFor(this.name);
    try {
      const stream = await client.chat.completions.create({ ...this.params(input), stream: true }, { signal: input.signal });
      let tokensSoFar = 0;
      let finishReason: string | undefined;
      let modelUsed = model;
      for await (const chunk of stream) {
        modelUsed = chunk.model || modelUsed;
        const choice = chunk.choices[0];
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        const delta = choice?.delta?.content || '';
        if (delta) {
          tokensSoFar += Math.ceil(delta.length / 4);
          yield { delta, done: false, tokensSoFar, providerName: this.name, modelUsed, streaming: 'native' };
        }
      }
      yield { delta: '', done: true, tokensSoFar, providerName: this.name, modelUsed, streaming: 'native', finishReason };
    } catch (err: any) {
      if (isAbortError(err)) throw new CancelledError();
      throw this.mapError(err);
    }
  }
}
