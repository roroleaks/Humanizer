import Anthropic from '@anthropic-ai/sdk';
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

export class AnthropicAdapter implements StreamingAIProviderAdapter {
  readonly name: AIProviderName = 'anthropic';
  private cachedHealth: { health: ProviderHealth; timestamp: number } | null = null;
  private readonly cacheTtlMs = 60 * 1000;

  constructor(
    private readonly credentialSource: CredentialSource = defaultCredentialSource,
    private readonly clientFactory?: (apiKey: string) => Anthropic
  ) {}

  private getClient(): Anthropic {
    const apiKey = this.credentialSource.getKey(this.name);
    if (!apiKey) {
      throw new MissingCredentialError(this.name);
    }
    if (this.clientFactory) {
      return this.clientFactory(apiKey);
    }
    return new Anthropic({
      apiKey,
      defaultHeaders: { 'User-Agent': 'Humanizer/1.0' },
      timeout: parseInt(process.env.SH_AI_TIMEOUT_MS || '60000', 10),
    });
  }

  private mapError(err: any): ProviderError {
    const status = err?.status || err?.statusCode;
    const message = err?.message || 'Anthropic request failed';

    if (status === 401 || status === 403 || /api[_\s]?key|auth|unauthorized/i.test(message)) {
      return new AuthenticationError(this.name);
    }
    if (status === 429 || /rate[_\s]?limit/i.test(message)) {
      return new RateLimitError(this.name, parseRetryAfterMs(err));
    }
    if (status === 408 || /timeout|ETIMEDOUT|ECONNABORTED/i.test(message)) {
      return new TimeoutError(this.name, parseInt(process.env.SH_AI_TIMEOUT_MS || '60000', 10));
    }
    if (status >= 500 || /overloaded|server error|unavailable/i.test(message)) {
      return new ProviderUnavailableError(this.name, message);
    }
    return new ProviderError(this.name, message, err?.error?.type || 'anthropic_error', true);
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
        notes: 'No API key configured — add SH_AI_ANTHROPIC_API_KEY to .env.local to enable',
      };
      this.cachedHealth = { health, timestamp: now };
      return health;
    }

    const start = Date.now();
    try {
      const client = this.getClient();
      const model = getModelFor(this.name);

      // 1-token synthetic probe
      await client.messages.create({
        model,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'ping' }],
      });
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
    const model = getModelFor(this.name);
    // Sampling parameters are not accepted by current Claude models; server-side refusal
    // fallbacks are enabled where the model supports them.
    const supportsFallbacks = /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/.test(model);
    return {
      model,
      max_tokens: input.maxOutputTokens ?? 16000,
      system: input.systemPrompt,
      messages: [{ role: 'user' as const, content: input.userPrompt }],
      ...(supportsFallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    };
  }

  async refine(input: RefinementRequest): Promise<RefinementResponse> {
    const client = this.getClient();
    try {
      const response = await client.beta.messages.create({ ...this.params(input), stream: false }, { signal: input.signal });
      if (response.stop_reason === 'refusal') {
        throw new ProviderError(this.name, 'The model declined this request', 'refusal', false);
      }
      const refinedText = response.content.map((b: any) => (b.type === 'text' ? b.text : '')).join('');
      return {
        providerName: this.name,
        modelUsed: response.model || getModelFor(this.name),
        refinedText,
        tokensUsed: (response.usage?.input_tokens || 0) + (response.usage?.output_tokens || 0),
        finishReason: response.stop_reason || 'end_turn',
        warnings: [],
      };
    } catch (err: any) {
      if (err instanceof ProviderError) throw err;
      if (isAbortError(err)) throw new CancelledError();
      throw this.mapError(err);
    }
  }

  async *refineStream(input: RefinementRequest): AsyncIterable<RefinementChunk> {
    const client = this.getClient();
    let modelUsed = getModelFor(this.name);
    try {
      const stream = await client.beta.messages.create({ ...this.params(input), stream: true }, { signal: input.signal });
      let tokensSoFar = 0;
      let finishReason: string | undefined;
      for await (const event of stream as any) {
        if (event.type === 'message_start' && event.message?.model) modelUsed = event.message.model;
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
          const delta: string = event.delta.text;
          tokensSoFar += Math.ceil(delta.length / 4);
          yield { delta, done: false, tokensSoFar, providerName: this.name, modelUsed, streaming: 'native' };
        }
        if (event.type === 'message_delta' && event.delta?.stop_reason) finishReason = event.delta.stop_reason;
      }
      if (finishReason === 'refusal') {
        throw new ProviderError(this.name, 'The model declined this request', 'refusal', false);
      }
      yield { delta: '', done: true, tokensSoFar, providerName: this.name, modelUsed, streaming: 'native', finishReason };
    } catch (err: any) {
      if (err instanceof ProviderError) throw err;
      if (isAbortError(err)) throw new CancelledError();
      throw this.mapError(err);
    }
  }
}
