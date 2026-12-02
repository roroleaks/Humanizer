/**
 * Stateless humanization engine.
 *
 * The browser sends the document; the engine chunks it, streams each chunk through the
 * AI orchestrator, validates the output and yields progress events. Nothing is stored on
 * the server.
 *
 * Per chunk:
 *  1. Stream attempt 1 (deltas forwarded live).
 *  2. Sanitize and validate. Critical or major issues -> one corrective retry
 *     (the UI is told to discard attempt 1 via `chunk_reset`).
 *  3. Decide honestly:
 *     - critical issues remain        -> 'reverted' (original text kept, reasons shown)
 *     - unchanged                     -> 'unchanged'
 *     - otherwise                     -> 'changed' (+ any remaining warnings)
 *     - provider failure / no output  -> 'failed'  (original text shown, error shown)
 */

import {
  ChunkStatus,
  HumanizeRequest,
  IntegrityIssue,
  RefinedParagraph,
  RefinementChunkPlan,
  RefinementFlag,
  RefinementProgressEvent,
  RefinementResult,
  TextProfile,
} from '@/contracts/refinement';
import { AIProviderName, CancelledError, OrchestrationError, RefinementRequest } from '@/contracts/ai-provider';
import { DocumentSection } from '@/contracts/document-section';
import { SemanticChunker } from './chunker';
import { buildSystemPrompt, buildUserPrompt } from './prompt-builder';
import { buildRetryNote, sanitizeOutput, validateRewrite, worstSeverity } from './output-validator';
import { detectProfile, getIntensity, normalizeIntensity, normalizeProfile } from './profiles';
import { calculateSentenceChangeRatio } from './change-metrics';
import { orchestrator as defaultOrchestrator } from '@/modules/ai-orchestrator';
import type { AIOrchestrator } from '@/contracts/ai-provider';

export interface HumanizeRunOptions {
  signal?: AbortSignal;
  orchestrator?: Pick<AIOrchestrator, 'refineStream'>;
}

const CONTEXT_WORDS = 60;

function tailWords(text: string, n: number): string {
  const w = text.trim().split(/\s+/);
  return w.slice(Math.max(0, w.length - n)).join(' ');
}

function headWords(text: string, n: number): string {
  return text.trim().split(/\s+/).slice(0, n).join(' ');
}

/** Turns provider errors into wording a user can act on. */
export function describeProviderError(err: any): string {
  if (err instanceof OrchestrationError) {
    const errors = err.attemptedProviders.map((p) => p.error).join(' ');
    if (err.attemptedProviders.length === 0) return 'No AI provider is configured on the server.';
    if (/rate limit/i.test(errors)) return 'The AI provider is rate-limiting requests right now. Please wait a minute and try again.';
    if (/auth/i.test(errors)) return 'The AI provider rejected the server credentials. The administrator needs to check the API key.';
    if (/timed out|timeout/i.test(errors)) return 'The AI provider took too long to respond. Please try again.';
    if (/circuit/i.test(errors)) return 'The AI provider failed repeatedly in the last minute. Please try again shortly.';
    return 'The AI provider could not process this part of the text.';
  }
  if (err instanceof CancelledError || err?.name === 'AbortError') return 'Cancelled.';
  return 'Unexpected error while contacting the AI provider.';
}

export function planChunks(request: HumanizeRequest): RefinementChunkPlan[] {
  const chunker = new SemanticChunker();
  const sections = request.sections.filter((s) => !s.isTable && s.content && s.content.trim());
  const plans: RefinementChunkPlan[] = [];
  let global = 0;
  sections.forEach((s, idx) => {
    const doc: DocumentSection = {
      id: s.id,
      type: (s.type as any) || 'unknown',
      title: s.title,
      order: idx,
      content: s.content,
      children: [],
      location: { sectionId: s.id, paragraphIndex: 0, charStart: 0, charEnd: s.content.length },
    };
    for (const plan of chunker.plan(doc, { manuscriptId: request.documentId, manuscriptTitle: request.title })) {
      plan.chunkIndex = global++;
      plan.id = `c${plan.chunkIndex}`;
      plans.push(plan);
    }
  });
  return plans;
}

interface AttemptOutcome {
  text: string;
  provider?: AIProviderName;
  model?: string;
  finishReason?: string;
}

export async function* humanizeDocument(
  request: HumanizeRequest,
  options: HumanizeRunOptions = {}
): AsyncGenerator<RefinementProgressEvent> {
  const orch = options.orchestrator || defaultOrchestrator;
  const signal = options.signal;
  const jobId = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const requestedProfile = normalizeProfile(request.profile);
  const intensity = normalizeIntensity(request.intensity);
  const plans = planChunks(request);

  let resolvedProfile: TextProfile = requestedProfile;
  if (requestedProfile === 'auto') {
    resolvedProfile = detectProfile(request.sections.map((s) => s.content).join('\n\n'));
  }

  if (plans.length === 0) {
    yield { type: 'job_failed', jobId, reason: 'There is no text to humanize.' };
    return;
  }

  yield { type: 'job_started', jobId, totalChunks: plans.length, resolvedProfile };

  const systemPrompt = buildSystemPrompt(resolvedProfile, intensity);
  const temperature = getIntensity(intensity).temperature;
  const results: RefinedParagraph[] = [];
  let currentProvider: AIProviderName | undefined = request.primaryProvider;
  let cancelled = false;

  for (let i = 0; i < plans.length; i++) {
    const plan = plans[i];
    if (signal?.aborted) {
      cancelled = true;
      break;
    }

    const prev = results[i - 1];
    const sameSectionPrev = prev && prev.sectionId === plan.sectionId ? prev : undefined;
    const nextPlan = plans[i + 1];
    const precedingContext = sameSectionPrev ? tailWords(sameSectionPrev.refinedText, CONTEXT_WORDS) : undefined;
    const followingContext = nextPlan && nextPlan.sectionId === plan.sectionId ? headWords(nextPlan.originalText, 30) : undefined;

    let attempt = 0;
    let retryNote: string | undefined;
    let retryTemperature = Math.max(0.3, temperature - 0.2);
    let best: { outcome: AttemptOutcome; issues: IntegrityIssue[] } | null = null;
    let errorMessage: string | undefined;

    while (attempt < 2) {
      attempt++;
      const req: RefinementRequest = {
        manuscriptId: request.documentId,
        chunkId: plan.id,
        systemPrompt,
        userPrompt: buildUserPrompt({
          text: plan.originalText,
          precedingContext,
          followingContext,
          sectionTitle: plan.context.sectionTitle,
          retryNote,
        }),
        textToRefine: plan.originalText,
        temperature: attempt === 1 ? temperature : retryTemperature,
        preferredProvider: currentProvider || request.primaryProvider,
        signal,
      };

      const outcome: AttemptOutcome = { text: '' };
      let started = false;
      try {
        for await (const c of orch.refineStream(req)) {
          if (c.reset) {
            outcome.text = '';
            yield { type: 'chunk_reset', chunkId: plan.id, chunkIndex: plan.chunkIndex, reason: 'The provider connection dropped; restarting this part.' };
            continue;
          }
          if (c.providerName && c.providerName !== outcome.provider) {
            if (currentProvider && c.providerName !== currentProvider) {
              yield {
                type: 'provider_failover',
                chunkId: plan.id,
                fromProvider: currentProvider,
                toProvider: c.providerName,
                reason: `${currentProvider} was unavailable; switched to ${c.providerName}.`,
              };
            }
            outcome.provider = c.providerName;
            currentProvider = c.providerName;
          }
          if (c.modelUsed) outcome.model = c.modelUsed;
          if (c.finishReason) outcome.finishReason = c.finishReason;
          if (!started) {
            started = true;
            yield {
              type: 'chunk_started',
              chunkId: plan.id,
              chunkIndex: plan.chunkIndex,
              sectionId: plan.sectionId,
              attempt,
              providerName: outcome.provider || currentProvider || 'gemini',
              modelUsed: outcome.model || '',
            };
          }
          if (c.delta) {
            outcome.text += c.delta;
            yield { type: 'chunk_delta', chunkId: plan.id, delta: c.delta, tokensSoFar: c.tokensSoFar };
          }
        }
      } catch (err: any) {
        if (signal?.aborted || err instanceof CancelledError) {
          cancelled = true;
          break;
        }
        errorMessage = describeProviderError(err);
        break;
      }

      outcome.text = sanitizeOutput(outcome.text, plan.originalText);
      const issues = validateRewrite(plan.originalText, outcome.text, { intensity, finishReason: outcome.finishReason });
      const severity = worstSeverity(issues);
      const candidate = { outcome, issues };

      // Prefer the attempt with the less severe problems
      // Prefer the attempt with the least severe problems. Among non-critical attempts, a real
      // rewrite (shown with its warnings) beats returning the text unchanged.
      const score = (list: IntegrityIssue[]) => {
        const sev = worstSeverity(list);
        if (sev === 'critical') return 4;
        if (list.some((x) => x.code === 'unchanged')) return 3;
        return sev === 'major' ? 2 : sev === 'minor' ? 1 : 0;
      };
      if (!best || score(issues) < score(best.issues) ||
          (score(issues) === score(best.issues) && issues.length < best.issues.length)) {
        best = candidate;
      }

      if (severity === 'critical' || severity === 'major') {
        if (attempt < 2) {
          retryNote = buildRetryNote(issues, plan.originalText);
          // Unchanged output needs more freedom; fact problems need less.
          const onlyUnchanged = issues.filter((x) => x.severity !== 'minor').every((x) => x.code === 'unchanged');
          retryTemperature = onlyUnchanged ? Math.min(0.9, temperature + 0.15) : Math.max(0.3, temperature - 0.2);
          yield { type: 'chunk_reset', chunkId: plan.id, chunkIndex: plan.chunkIndex, reason: 'Checking the rewrite found a problem; retrying this part with stricter instructions.' };
          continue;
        }
      }
      break;
    }

    if (cancelled) break;

    let status: ChunkStatus;
    let refinedText: string;
    let issues: IntegrityIssue[] = [];
    if (!best) {
      status = 'failed';
      refinedText = plan.originalText;
    } else {
      issues = best.issues;
      const sev = worstSeverity(issues);
      if (sev === 'critical') {
        status = issues.some((x) => x.code === 'empty_output' || x.code === 'refusal_or_meta') && !issues.some((x) => x.code === 'numbers_changed') ? 'failed' : 'reverted';
        refinedText = plan.originalText;
        if (status === 'failed') errorMessage = errorMessage || 'The AI model did not return usable text for this part.';
      } else if (issues.some((x) => x.code === 'unchanged')) {
        status = 'unchanged';
        refinedText = plan.originalText;
        issues = issues.filter((x) => x.code === 'unchanged');
      } else {
        status = 'changed';
        refinedText = best.outcome.text;
      }
    }

    const flags: RefinementFlag[] = issues.map((x) => ({
      type: x.code,
      severity: x.severity,
      message: x.details ? `${x.message} (${x.details.join('; ')})` : x.message,
    }));
    const ratio = status === 'changed' ? calculateSentenceChangeRatio(plan.originalText, refinedText) : 0;

    const chunkResult: RefinedParagraph = {
      id: plan.id,
      chunkIndex: plan.chunkIndex,
      sectionId: plan.sectionId,
      originalText: plan.originalText,
      refinedText,
      joinBefore: plan.joinBefore,
      status,
      changeLevel: status !== 'changed' ? 'unchanged' : ratio > 0.35 ? 'major' : 'minor',
      flags,
      attempts: attempt,
      providerUsed: best?.outcome.provider,
      modelUsed: best?.outcome.model,
      error: status === 'failed' ? errorMessage || 'Processing failed.' : status === 'reverted' ? 'The rewrite would have changed facts or content, so the original text was kept.' : undefined,
    };
    results.push(chunkResult);
    yield { type: 'chunk_completed', chunk: chunkResult };
  }

  const summary = {
    totalChunks: plans.length,
    changed: results.filter((r) => r.status === 'changed').length,
    unchanged: results.filter((r) => r.status === 'unchanged').length,
    reverted: results.filter((r) => r.status === 'reverted').length,
    failed: results.filter((r) => r.status === 'failed').length + (plans.length - results.length),
    warnings: results.reduce((n, r) => n + (r.status === 'changed' ? r.flags.length : 0), 0),
  };

  if (cancelled && results.length === 0) {
    yield { type: 'job_failed', jobId, reason: 'Cancelled before any text was processed.' };
    return;
  }
  if (summary.changed + summary.unchanged + summary.reverted === 0) {
    const reason = results.find((r) => r.error)?.error || 'No part of the text could be processed.';
    yield { type: 'job_failed', jobId, reason };
    return;
  }

  const sectionTexts: Record<string, string> = {};
  for (const r of results) {
    sectionTexts[r.sectionId] = (sectionTexts[r.sectionId] ?? '') + (sectionTexts[r.sectionId] === undefined ? '' : r.joinBefore || '\n\n') + r.refinedText;
  }
  const lastWithProvider = [...results].reverse().find((r) => r.providerUsed);

  const result: RefinementResult = {
    manuscriptId: request.documentId,
    jobId,
    refinedParagraphs: results,
    sectionTexts,
    styleProfileUsed: requestedProfile,
    resolvedProfile,
    intensityUsed: intensity,
    providerName: lastWithProvider?.providerUsed || currentProvider || 'unknown',
    modelUsed: lastWithProvider?.modelUsed || 'unknown',
    summary,
    cancelled: cancelled || undefined,
    generatedAt: new Date().toISOString(),
  };
  yield { type: 'job_completed', jobId, result };
}
