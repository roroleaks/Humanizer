import { AIProviderName } from '@/contracts/ai-provider';

/**
 * Single source of truth for provider labels and the model each provider actually uses.
 * The UI shows these values, so labels never claim a model that is not in use.
 */
export const PROVIDER_DEFAULT_MODELS: Record<AIProviderName, string> = {
  gemini: 'gemini-3.5-flash-lite',
  openai: 'gpt-4o',
  anthropic: 'claude-opus-5-5',
  openai_compatible: 'default',
};

const MODEL_ENV: Record<AIProviderName, string> = {
  gemini: 'SH_AI_GEMINI_DEFAULT_MODEL',
  openai: 'SH_AI_OPENAI_DEFAULT_MODEL',
  anthropic: 'SH_AI_ANTHROPIC_DEFAULT_MODEL',
  openai_compatible: 'SH_AI_OPENAI_COMPATIBLE_DEFAULT_MODEL',
};

export function getModelFor(provider: AIProviderName): string {
  return process.env[MODEL_ENV[provider]]?.trim() || PROVIDER_DEFAULT_MODELS[provider];
}

export const PROVIDER_LABELS: Record<AIProviderName, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  openai_compatible: 'Custom OpenAI-compatible endpoint',
};

export const PROVIDER_PRIVACY_URLS: Record<AIProviderName, string> = {
  gemini: 'https://ai.google.dev/gemini-api/terms',
  openai: 'https://openai.com/policies/api-data-usage-policies',
  anthropic: 'https://www.anthropic.com/legal/commercial-terms',
  openai_compatible: '',
};

/** Extracts a retry delay (ms) from SDK errors: Retry-After headers or Gemini RetryInfo. */
export function parseRetryAfterMs(err: any): number | undefined {
  const headers = err?.headers;
  let raw: string | undefined;
  if (headers) {
    raw = typeof headers.get === 'function' ? headers.get('retry-after') : headers['retry-after'];
  }
  if (raw) {
    const secs = Number(raw);
    if (!Number.isNaN(secs)) return Math.max(0, secs * 1000);
    const date = Date.parse(raw);
    if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  }
  const details: any[] = Array.isArray(err?.errorDetails) ? err.errorDetails : [];
  for (const d of details) {
    if (typeof d?.retryDelay === 'string') {
      const m = d.retryDelay.match(/([\d.]+)s/);
      if (m) return Math.round(parseFloat(m[1]) * 1000);
    }
  }
  const m = String(err?.message || '').match(/retry in ([\d.]+)\s*s/i);
  if (m) return Math.round(parseFloat(m[1]) * 1000);
  return undefined;
}

export function isAbortError(err: any): boolean {
  const name = err?.name || '';
  return name === 'AbortError' || name === 'APIUserAbortError' || /operation was aborted|request was aborted/i.test(String(err?.message || ''));
}
