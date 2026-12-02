import './setup-env';
import { check, group, run } from './harness';
import { humanizeDocument } from '../src/modules/refinement-engine/refinement-engine';
import { RefinementChunk, RefinementRequest, OrchestrationError, CancelledError } from '../src/contracts/ai-provider';
import { HumanizeRequest, RefinementProgressEvent, RefinementResult } from '../src/contracts/refinement';

type Script = (req: RefinementRequest, call: number) => AsyncGenerator<RefinementChunk>;

function fakeOrchestrator(script: Script) {
  let calls = 0;
  const seen: RefinementRequest[] = [];
  return {
    seen,
    get calls() {
      return calls;
    },
    refineStream(req: RefinementRequest) {
      seen.push(req);
      return script(req, ++calls);
    },
  };
}

function textOf(req: RefinementRequest) {
  return req.textToRefine;
}

async function* say(text: string, provider: any = 'gemini'): AsyncGenerator<RefinementChunk> {
  const parts = text.match(/.{1,20}/gs) || [''];
  for (const p of parts) yield { delta: p, done: false, tokensSoFar: 1, providerName: provider, modelUsed: 'mock-model' };
  yield { delta: '', done: true, tokensSoFar: 1, providerName: provider, modelUsed: 'mock-model', finishReason: 'stop' };
}

async function collect(req: HumanizeRequest, orch: any, signal?: AbortSignal) {
  const events: RefinementProgressEvent[] = [];
  for await (const e of humanizeDocument(req, { orchestrator: orch, signal })) events.push(e);
  const done = events.find((e) => e.type === 'job_completed') as any;
  return { events, result: done?.result as RefinementResult | undefined, failed: events.find((e) => e.type === 'job_failed') as any };
}

const doc = (content: string, extra: Partial<HumanizeRequest> = {}): HumanizeRequest => ({
  documentId: 'doc1',
  sections: [{ id: 's1', title: 'Body', content }],
  profile: 'auto',
  intensity: 'standard',
  ...extra,
});

run('Engine end-to-end tests (mock provider)', async () => {
  group('Happy path');
  {
    const orch = fakeOrchestrator((req) => say(textOf(req).replace('Furthermore, remote', 'Remote').replace('numerous', 'many')));
    const { result, events } = await collect(doc('Furthermore, remote work offers numerous benefits for employees in 2024.'), orch);
    check(result?.refinedParagraphs[0].status === 'changed', 'chunk status is changed');
    check(result?.sectionTexts.s1 === 'Remote work offers many benefits for employees in 2024.', 'section text assembled', result?.sectionTexts);
    check(events[0].type === 'job_started' && events.some((e) => e.type === 'chunk_delta'), 'streams job_started and deltas');
    check(result?.summary.changed === 1 && result.summary.warnings === 0, 'summary counts are correct');
    check(orch.calls === 1, 'no retry when the output is clean');
  }

  group('Refusal is never shipped as output (HZ-02)');
  {
    const orch = fakeOrchestrator((req, call) =>
      call === 1 ? say('I cannot process or refine non-scientific promotional text. Please provide a manuscript.') : say(textOf(req).replace('thrilled', 'excited'))
    );
    const { result, events } = await collect(doc('We are thrilled to launch FocusFlow for iOS and Android today.'), orch);
    check(orch.calls === 2, 'refusal triggers one corrective retry');
    check(/Do not comment on the text or refuse/.test(orch.seen[1].userPrompt), 'retry carries corrective instruction');
    check(events.some((e) => e.type === 'chunk_reset'), 'UI is told to discard the refused attempt');
    check(result?.sectionTexts.s1 === 'We are excited to launch FocusFlow for iOS and Android today.', 'retry output is used');
  }
  {
    const orch = fakeOrchestrator(() => say('As an AI language model, I cannot help with that. Please provide another text.'));
    const { result, failed } = await collect(doc('We are thrilled to launch FocusFlow for iOS and Android today.'), orch);
    check(!result && !!failed, 'persistent refusal fails the job instead of returning the refusal');
  }

  group('Facts are protected: revert to original (HZ-03/11)');
  {
    const orch = fakeOrchestrator((req) => say(textOf(req).replace('2019', '2021') + ' [1]'));
    const original = 'The study began in 2019 and enrolled 64 adolescents.';
    const { result } = await collect(doc(original + '\n\nSecond paragraph is fine and short.'), orch);
    const c = result!.refinedParagraphs[0];
    check(c.status === 'reverted' && c.refinedText.startsWith(original), 'changed year + invented citation -> original kept');
    check(c.attempts === 2, 'one retry attempted before reverting');
    check(c.flags.some((f) => f.type === 'numbers_changed') && c.flags.some((f) => f.type === 'citations_changed'), 'reasons are reported');
    check(result!.summary.reverted === 1, 'summary reports the reverted part');
  }

  group('Unchanged output is reported honestly (HZ-08)');
  {
    const orch = fakeOrchestrator((req) => say(textOf(req)));
    const { result } = await collect(doc('Please do not hesitate to reach out with any questions you may have.'), orch);
    check(result?.refinedParagraphs[0].status === 'unchanged', 'status is unchanged, not "changed"');
    check(orch.calls === 2, 'unchanged output is retried once');
    check((orch.seen[1].temperature ?? 0) > (orch.seen[0].temperature ?? 1), 'retry for unchanged output raises temperature');
    check(result?.summary.unchanged === 1 && result.summary.changed === 0, 'summary says 0 humanized');
  }

  group('A flagged rewrite beats an unchanged retry');
  {
    const story = 'Emma had always loved the old lighthouse. One evening, Emma walked to the cliff and opened the creaking door.';
    const orch = fakeOrchestrator((req, call) =>
      call === 1 ? say('Emma had always loved the old lighthouse. One evening she walked up to the cliff and pushed open the creaking door, which research shows is common.') : say(textOf(req))
    );
    const { result } = await collect(doc(story, { profile: 'creative' }), orch);
    const c = result!.refinedParagraphs[0];
    check(c.status === 'changed' && c.flags.some((f) => f.type === 'new_evidence_claim'), 'keeps the rewrite and shows its warning instead of returning the text unchanged', c);
  }

  group('Leaked prompt markup is stripped (HZ-09)');
  {
    const orch = fakeOrchestrator((req) => say(`<manuscript_chunk>\n${textOf(req).replace('very ', '')}\n</manuscript_chunk>`));
    const { result } = await collect(doc('The plan was very simple and it worked well for the team.'), orch);
    check(result?.sectionTexts.s1 === 'The plan was simple and it worked well for the team.', 'tags removed from output', result?.sectionTexts.s1);
  }

  group('Mid-stream reset discards partial text (HZ-06)');
  {
    const orch = fakeOrchestrator(async function* (req) {
      yield { delta: 'Partial garbage ', done: false, tokensSoFar: 1, providerName: 'gemini', modelUsed: 'm' };
      yield { delta: '', done: false, tokensSoFar: 0, providerName: 'gemini', reset: true };
      yield* say(textOf(req).replace('very ', ''), 'openai');
    });
    const { result, events } = await collect(doc('The plan was very simple and it worked well for the team.'), orch);
    check(result?.sectionTexts.s1 === 'The plan was simple and it worked well for the team.', 'no duplicated or spliced text', result?.sectionTexts.s1);
    check(events.some((e) => e.type === 'chunk_reset') && events.some((e) => e.type === 'provider_failover'), 'reset and failover are reported');
  }

  group('Provider failure is explicit (HZ-13)');
  {
    const orch = fakeOrchestrator((req, call) => {
      if (textOf(req).startsWith('Second')) {
        return (async function* (): AsyncGenerator<RefinementChunk> {
          throw new OrchestrationError([{ name: 'gemini', error: 'Rate limited' }]);
        })();
      }
      return say(textOf(req).replace('very ', ''));
    });
    const long = Array.from({ length: 50 }, () => 'This first part is very simple and has plenty of words.').join(' ');
    const second = Array.from({ length: 50 }, () => 'Second part has its own words to make it long enough.').join(' ');
    const { result } = await collect(doc(`${long}\n\n${second}`), orch);
    const statuses = result?.refinedParagraphs.map((c) => c.status);
    check(statuses?.[0] === 'changed' && statuses?.[1] === 'failed', 'failed part is marked failed, not silently replaced', statuses);
    check(/rate-limiting/.test(result?.refinedParagraphs[1].error || ''), 'user-facing error message explains the failure', result?.refinedParagraphs[1].error);
    check(result?.summary.failed === 1, 'summary counts the failure');
  }
  {
    const orch = fakeOrchestrator(() =>
      (async function* (): AsyncGenerator<RefinementChunk> {
        throw new OrchestrationError([]);
      })()
    );
    const { failed } = await collect(doc('Some text to process here today.'), orch);
    check(/No AI provider is configured/.test(failed?.reason || ''), 'no configured provider -> clear job_failed reason', failed?.reason);
  }

  group('Cancellation (HZ-15)');
  {
    const controller = new AbortController();
    const orch = fakeOrchestrator(async function* (req, call) {
      if (call >= 2) {
        controller.abort();
        throw new CancelledError();
      }
      yield* say(textOf(req).replace('very ', ''));
    });
    const p1 = Array.from({ length: 50 }, () => 'This first part is very simple and has plenty of words.').join(' ');
    const p2 = Array.from({ length: 50 }, () => 'Second part has its own words to make it long enough.').join(' ');
    const { result } = await collect(doc(`${p1}\n\n${p2}`), orch, controller.signal);
    check(result?.cancelled === true && result.refinedParagraphs.length === 1, 'cancel stops processing and marks result partial');
    check(orch.calls === 2, 'no provider calls after cancel');
  }

  group('Long paragraph continuity');
  {
    const sentences = Array.from({ length: 70 }, (_, i) => `In year ${2000 + i} the city added a very useful new transit line.`).join(' ');
    const orch = fakeOrchestrator((req) => say(textOf(req).replace(/very useful/g, 'useful')));
    const { result } = await collect(doc(sentences), orch);
    const expected = sentences.replace(/very useful/g, 'useful');
    check(result!.refinedParagraphs.length >= 2, 'long paragraph processed in several parts');
    check(result!.sectionTexts.s1 === expected, 'parts rejoin into one paragraph without duplicates or gaps');
    check(/The text continues from/.test(orch.seen[1].userPrompt), 'later parts receive preceding humanized context');
  }

  group('Tables and profile resolution');
  {
    const orch = fakeOrchestrator((req) => say(textOf(req).replace('very ', '')));
    const { result } = await collect(
      { documentId: 'd', profile: 'auto', intensity: 'standard', sections: [{ id: 'a', title: 'A', content: 'Big news 🎉 it is very good. #Launch #App' }, { id: 't', title: 'T', content: '| a | 1 |', isTable: true }] },
      orch
    );
    check(orch.calls === 1 && result?.sectionTexts.t === undefined, 'tables are never sent to the model');
    check(result?.resolvedProfile === 'social', 'auto profile resolved to social');
    check(/Social|social/.test(orch.seen[0].systemPrompt) && /emoji/.test(orch.seen[0].systemPrompt), 'social guidance used in prompt');
  }
});
