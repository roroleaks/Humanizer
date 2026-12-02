import { NextRequest, NextResponse } from 'next/server';
import { ParsedDocument } from '@/contracts/document-section';
import { IntakeDocument, IntakeResponse } from '@/contracts/manuscript';
import { rateLimiter } from '@/lib/rate-limiter';
import { detectAndLogPromptInjection } from '@/modules/document-parser/security-guard';

/** Vercel rejects request bodies above 4.5 MB, so uploads are capped below that. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Best-effort client identifier for per-instance rate limiting. */
export function clientIp(req: NextRequest): string {
  return (
    req.headers.get('x-real-ip') ||
    req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() ||
    req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    'local'
  );
}

export function intakeError(code: string, message: string, status: number): NextResponse {
  const body: IntakeResponse = { status: 'failed', errors: [{ code, message }] };
  return NextResponse.json(body, { status });
}

export function checkIntakeRateLimit(req: NextRequest): NextResponse | null {
  const rl = rateLimiter.check(`intake:${clientIp(req)}`);
  if (!rl.allowed) {
    return intakeError('RATE_LIMIT_EXCEEDED', 'Too many uploads in the last minute. Please wait a moment and try again.', 429);
  }
  return null;
}

const SYNTHETIC_TITLES = new Set(['Opening text', 'Continuing Text', 'Full text', 'Untitled document']);

export async function buildIntakeResponse(
  parsed: ParsedDocument,
  extra: { title?: string; sourceUrl?: string; originalFilename?: string }
): Promise<NextResponse> {
  const wordCount = parsed.rawText.split(/\s+/).filter(Boolean).length;
  const warnings: string[] = [];
  let injection = false;
  for (const s of parsed.sections) {
    if (await detectAndLogPromptInjection(parsed.manuscriptId, s.content, s.title)) injection = true;
  }
  if (injection) {
    warnings.push('The text contains phrases that look like instructions to an AI. They will be treated as ordinary text.');
  }

  const document: IntakeDocument = {
    id: parsed.manuscriptId,
    title: (extra.title || parsed.metadata?.title || 'Untitled document').slice(0, 200),
    sourceType: parsed.sourceType,
    sourceUrl: extra.sourceUrl,
    originalFilename: extra.originalFilename,
    pageCount: parsed.pageCount,
    pageCountConfidence: parsed.pageCountConfidence,
    wordCount,
    ocrUsed: !!parsed.metadata?.ocrUsed,
    createdAt: new Date().toISOString(),
    sections: parsed.sections.map((s, idx) => ({
      id: s.id || crypto.randomUUID(),
      title: s.title,
      type: s.type,
      order: idx,
      content: s.content,
      headingInSource:
        s.headingInSource ?? (!SYNTHETIC_TITLES.has(s.title) && s.type !== 'table' && !(idx === 0 && s.title === parsed.metadata?.title)),
      tableData: s.table || null,
    })),
  };
  const body: IntakeResponse = { status: 'parsed', document, warnings };
  return NextResponse.json(body, { status: 200 });
}

export function mapIntakeException(err: any): NextResponse {
  const msg: string = err?.message || '';
  if (msg.includes('PAGE_LIMIT_EXCEEDED')) {
    return intakeError('PAGE_LIMIT_EXCEEDED', msg.replace(/^PAGE_LIMIT_EXCEEDED:\s*/, ''), 422);
  }
  if (msg.includes('SSRF_GUARD_VIOLATION') || msg.includes('UNSUPPORTED_PROTOCOL')) {
    return intakeError('URL_NOT_ALLOWED', 'That address cannot be fetched. Use a public http(s) web page.', 422);
  }
  if (/HTTP_ERROR|ENOTFOUND|ECONNREFUSED|timed? ?out|ETIMEDOUT/i.test(msg)) {
    return intakeError('FETCH_FAILED', 'The web page could not be downloaded. Check the address and try again.', 422);
  }
  if (/password|encrypted/i.test(msg)) {
    return intakeError('PARSE_FAILED', 'The file is password-protected or encrypted.', 422);
  }
  return intakeError('PARSE_FAILED', 'The document could not be read. Try another file or paste the text instead.', 422);
}
