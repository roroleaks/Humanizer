import { NextRequest, NextResponse } from 'next/server';
import { humanizeDocument, normalizeIntensity, normalizeProfile } from '@/modules/refinement-engine';
import { HumanizeRequest, HumanizeSectionInput } from '@/contracts/refinement';
import { AIProviderName } from '@/contracts/ai-provider';
import { rateLimiter } from '@/lib/rate-limiter';
import { clientIp } from '@/lib/intake';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_WORDS = parseInt(process.env.SH_MAX_WORDS || '7500', 10);
const MAX_SECTIONS = 60;
const PROVIDERS: AIProviderName[] = ['gemini', 'openai', 'anthropic', 'openai_compatible'];

function bad(code: string, message: string, status: number) {
  return NextResponse.json({ error: code, message }, { status });
}

/**
 * Humanizes the document sent in the request body and streams progress as Server-Sent Events.
 * Stateless: the text is processed in memory and never stored or logged.
 */
export async function POST(req: NextRequest) {
  const rl = rateLimiter.check(`humanize:${clientIp(req)}`, { limit: parseInt(process.env.SH_HUMANIZE_PER_MINUTE || '8', 10), windowMs: 60_000 });
  if (!rl.allowed) {
    return bad('RATE_LIMITED', 'Too many humanization requests. Please wait a minute and try again.', 429);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return bad('BAD_REQUEST', 'The request could not be read.', 400);
  }

  if (body?.consent !== true) {
    return bad('CONSENT_REQUIRED', 'Please confirm that your text may be sent to the AI provider.', 403);
  }

  const rawSections: any[] = Array.isArray(body?.sections) ? body.sections : [];
  if (rawSections.length === 0) return bad('NO_TEXT', 'There is no text to humanize.', 400);
  if (rawSections.length > MAX_SECTIONS) return bad('TOO_MANY_SECTIONS', `Documents can have at most ${MAX_SECTIONS} sections.`, 422);

  const sections: HumanizeSectionInput[] = rawSections.map((s, idx) => ({
    id: typeof s?.id === 'string' && s.id.length <= 100 ? s.id : `s${idx}`,
    title: typeof s?.title === 'string' ? s.title.slice(0, 300) : '',
    type: typeof s?.type === 'string' ? s.type.slice(0, 40) : 'unknown',
    content: typeof s?.content === 'string' ? s.content : '',
    isTable: !!s?.isTable || s?.type === 'table',
  }));
  const words = sections.filter((s) => !s.isTable).reduce((n, s) => n + (s.content.match(/\S+/g) || []).length, 0);
  if (words === 0) return bad('NO_TEXT', 'There is no text to humanize.', 400);
  if (words > MAX_WORDS) {
    return bad('TOO_LONG', `The text has ${words.toLocaleString()} words; the limit is ${MAX_WORDS.toLocaleString()} (about 15 pages).`, 422);
  }

  const request: HumanizeRequest = {
    documentId: typeof body?.documentId === 'string' ? body.documentId.slice(0, 100) : crypto.randomUUID(),
    title: typeof body?.title === 'string' ? body.title.slice(0, 200) : undefined,
    sections,
    profile: normalizeProfile(body?.profile),
    intensity: normalizeIntensity(body?.intensity),
    primaryProvider: PROVIDERS.includes(body?.primaryProvider) ? body.primaryProvider : undefined,
  };

  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener('abort', () => abort.abort(), { once: true });

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          abort.abort();
        }
      };
      // Keep-alive comments so proxies do not close an idle connection during retries
      const ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          /* closed */
        }
      }, 15000);
      try {
        for await (const event of humanizeDocument(request, { signal: abort.signal })) {
          if (abort.signal.aborted) break;
          send(event);
        }
      } catch {
        send({ type: 'job_failed', jobId: '', reason: 'Unexpected server error while humanizing the text.' });
      } finally {
        clearInterval(ping);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
