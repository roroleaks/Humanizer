import { ProviderError, RateLimitError } from '@/contracts/ai-provider';

export interface RetryPolicy {
  nextDelayMs(attempt: number, lastError: ProviderError): number;
  shouldRetry(error: ProviderError, attempt: number): boolean;
}

export interface ExponentialBackoffOptions {
  baseDelayMs?: number;
  factor?: number;
  maxRetries?: number;
  jitterRatio?: number;
  /** Attempts allowed when the provider rate-limits (default 5). */
  rateLimitMaxAttempts?: number;
  /** Base delay for rate limits without Retry-After (default 2000 ms). */
  rateLimitBaseDelayMs?: number;
  /** Upper bound for any single wait (default 30000 ms). */
  maxDelayMs?: number;
}

export class ExponentialBackoffWithJitterPolicy implements RetryPolicy {
  private readonly baseDelayMs: number;
  private readonly factor: number;
  private readonly maxRetries: number;
  private readonly jitterRatio: number;
  private readonly rateLimitMaxAttempts: number;
  private readonly rateLimitBaseDelayMs: number;
  private readonly maxDelayMs: number;

  constructor(options?: ExponentialBackoffOptions) {
    this.baseDelayMs = options?.baseDelayMs ?? 500;
    this.factor = options?.factor ?? 2;
    this.maxRetries =
      options?.maxRetries ??
      parseInt(process.env.SH_AI_MAX_RETRIES || '3', 10);
    this.jitterRatio = options?.jitterRatio ?? 0.25; // ±25%
    this.rateLimitMaxAttempts = options?.rateLimitMaxAttempts ?? parseInt(process.env.SH_AI_RATE_LIMIT_MAX_ATTEMPTS || '5', 10);
    this.rateLimitBaseDelayMs = options?.rateLimitBaseDelayMs ?? 2000;
    this.maxDelayMs = options?.maxDelayMs ?? 30000;
  }

  shouldRetry(error: ProviderError, attempt: number): boolean {
    if (!error.retryable) {
      return false;
    }
    if (error instanceof RateLimitError) {
      return attempt < this.rateLimitMaxAttempts;
    }
    return attempt < this.maxRetries;
  }

  nextDelayMs(attempt: number, lastError: ProviderError): number {
    // If provider returned explicit retry-after header
    if (lastError instanceof RateLimitError && lastError.retryAfterMs !== undefined) {
      return Math.min(this.maxDelayMs, Math.max(0, lastError.retryAfterMs));
    }

    // exponential calculation: base * factor^(attempt - 1)
    const base = lastError instanceof RateLimitError ? this.rateLimitBaseDelayMs : this.baseDelayMs;
    const nominalDelay = Math.min(this.maxDelayMs, base * Math.pow(this.factor, Math.max(0, attempt - 1)));
    const jitterRange = nominalDelay * this.jitterRatio;
    const jitter = (Math.random() * 2 - 1) * jitterRange;

    return Math.max(0, Math.round(nominalDelay + jitter));
  }
}

export class NoDelayRetryPolicy implements RetryPolicy {
  constructor(private readonly maxRetries = 3) {}

  shouldRetry(error: ProviderError, attempt: number): boolean {
    return error.retryable && attempt < this.maxRetries;
  }

  nextDelayMs(_attempt: number, _lastError: ProviderError): number {
    return 0;
  }
}
