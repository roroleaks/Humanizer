import './setup-env';
import { check, group, run } from './harness';
import { DefaultAIOrchestrator, InMemoryCircuitBreaker, NoDelayRetryPolicy, ExponentialBackoffWithJitterPolicy, parseRetryAfterMs } from '../src/modules/ai-orchestrator';
import { ProviderUnavailableError, RateLimitError, RefinementChunk, CancelledError, OrchestrationError } from '../src/contracts/ai-provider';

const req: any = { manuscriptId: 'm', chunkId: 'c', systemPrompt: 's', userPrompt: 'u', textToRefine: 'Alpha beta gamma delta.' };
const adapter = (name: string, impl: (signal?: AbortSignal) => AsyncGenerator<RefinementChunk>) =>
  ({ name, health: async () => ({ name, status: 'healthy', lastCheckedAt: new Date().toISOString() }), refine: async () => { throw new Error('n/a'); }, refineStream: (r: any) => impl(r.signal) }) as any;

/** Consumes a stream the way the engine does: a reset chunk discards prior text. */
async function consume(o: DefaultAIOrchestrator, r: any = req) {
  let text = '';
  let resets = 0;
  const providers = new Set<string>();
  try {
    for await (const c of o.refineStream(r)) {
      if (c.reset) { text = ''; resets++; continue; }
      text += c.delta;
      if (c.providerName) providers.add(c.providerName);
    }
  } catch (e: any) {
    return { text, resets, providers: [...providers], error: e };
  }
  return { text, resets, providers: [...providers] };
}

run('Orchestrator regression tests', async () => {
  group('Mid-stream failure (audit fault-injection #1, #2)');
  {
    let calls = 0;
    const o = new DefaultAIOrchestrator({ autoRegister: false, circuitBreaker: new InMemoryCircuitBreaker(), retryPolicy: new NoDelayRetryPolicy(3), fallbackProviders: [] });
    o.registerAdapter(adapter('gemini', async function* () {
      calls++;
      yield { delta: 'Alpha beta ', done: false, tokensSoFar: 2, providerName: 'gemini', modelUsed: 'm' };
      if (calls === 1) throw new ProviderUnavailableError('gemini', 'connection reset');
      yield { delta: 'gamma delta.', done: true, tokensSoFar: 4, providerName: 'gemini', modelUsed: 'm' };
    }));
    const r = await consume(o);
    check(r.text === 'Alpha beta gamma delta.', 'retry after partial stream yields no duplicated text', r.text);
    check(r.resets === 1, 'a reset marker was emitted');
  }
  {
    const o = new DefaultAIOrchestrator({ autoRegister: false, circuitBreaker: new InMemoryCircuitBreaker(), retryPolicy: new NoDelayRetryPolicy(1), primaryProvider: 'gemini', fallbackProviders: ['openai'] });
    o.registerAdapter(adapter('gemini', async function* () {
      yield { delta: 'Partial gemini text ', done: false, tokensSoFar: 2, providerName: 'gemini', modelUsed: 'g' };
      throw new ProviderUnavailableError('gemini', 'reset');
    }));
    o.registerAdapter(adapter('openai', async function* () {
      yield { delta: 'Full openai text.', done: true, tokensSoFar: 3, providerName: 'openai', modelUsed: 'o' };
    }));
    const r = await consume(o);
    check(r.text === 'Full openai text.', 'failover after partial stream yields only the fallback text', r.text);
  }

  group('Rate limits (audit HZ-14)');
  {
    const policy = new ExponentialBackoffWithJitterPolicy({ jitterRatio: 0 });
    const rl = new RateLimitError('gemini');
    check(policy.shouldRetry(rl, 4) && !policy.shouldRetry(rl, 5), 'rate limits get 5 attempts');
    check(policy.nextDelayMs(1, rl) === 2000 && policy.nextDelayMs(3, rl) === 8000, 'rate-limit backoff is 2s, 4s, 8s…');
    check(policy.nextDelayMs(1, new RateLimitError('gemini', 7000)) === 7000, 'Retry-After is honoured');
    check(policy.nextDelayMs(1, new RateLimitError('gemini', 120000)) === 30000, 'waits are capped at 30s');
    check(parseRetryAfterMs({ errorDetails: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '23s' }] }) === 23000, 'Gemini RetryInfo parsed');
    check(parseRetryAfterMs({ headers: { 'retry-after': '5' } }) === 5000, 'retry-after header parsed');
  }
  {
    const cb = new InMemoryCircuitBreaker({ failureThreshold: 2 });
    const o = new DefaultAIOrchestrator({ autoRegister: false, circuitBreaker: cb, retryPolicy: new NoDelayRetryPolicy(1), fallbackProviders: [] });
    o.registerAdapter(adapter('gemini', async function* () { throw new RateLimitError('gemini'); }));
    for (let i = 0; i < 5; i++) await consume(o);
    check(cb.getState('gemini') === 'CLOSED', 'rate limits do not open the circuit breaker');
  }
  {
    const cb = new InMemoryCircuitBreaker({ failureThreshold: 1, openDurationMs: 60000 });
    cb.recordFailure('gemini');
    let calls = 0;
    const o = new DefaultAIOrchestrator({ autoRegister: false, circuitBreaker: cb, retryPolicy: new NoDelayRetryPolicy(1), fallbackProviders: [] });
    o.registerAdapter(adapter('gemini', async function* () { calls++; yield { delta: 'ok', done: true, tokensSoFar: 1 }; }));
    const r = await consume(o);
    check(calls === 1 && r.text === 'ok', 'an open circuit on the only provider still allows a try (no global lockout)');
  }

  group('Cancellation and configuration');
  {
    const ctrl = new AbortController();
    const o = new DefaultAIOrchestrator({ autoRegister: false, circuitBreaker: new InMemoryCircuitBreaker(), fallbackProviders: [] });
    o.registerAdapter(adapter('gemini', async function* () { throw new RateLimitError('gemini', 20000); }));
    const t = Date.now();
    setTimeout(() => ctrl.abort(), 100);
    const r = await consume(o, { ...req, signal: ctrl.signal });
    check(r.error instanceof CancelledError && Date.now() - t < 2000, 'abort interrupts a retry wait promptly');
  }
  {
    const o = new DefaultAIOrchestrator({ autoRegister: false });
    const r = await consume(o);
    check(r.error instanceof OrchestrationError && r.error.attemptedProviders.length === 0, 'no providers -> OrchestrationError with no attempts');
    check(o.getConfiguredProviders().length === 0, 'nothing impersonates an unconfigured provider');
  }
  {
    const o = new DefaultAIOrchestrator({ autoRegister: false, circuitBreaker: new InMemoryCircuitBreaker(), fallbackProviders: [] });
    o.registerAdapter(adapter('gemini', async function* () { yield { delta: 'abc', done: false, tokensSoFar: 1 }; yield { delta: '', done: true, tokensSoFar: 1, finishReason: 'MAX_TOKENS' }; }));
    let finish: string | undefined;
    for await (const c of o.refineStream(req)) if (c.finishReason) finish = c.finishReason;
    check(finish === 'MAX_TOKENS', 'finish reason (truncation) is passed through');
  }
});
