import { NextRequest } from 'next/server';
import { parseText } from '@/modules/document-parser/text-parser';
import { buildIntakeResponse, checkIntakeRateLimit, intakeError, mapIntakeException } from '@/lib/intake';

export const dynamic = 'force-dynamic';

const MAX_TEXT_CHARS = 200_000;

/** Parses pasted text and returns it to the browser. Nothing is stored on the server. */
export async function POST(req: NextRequest) {
  const limited = checkIntakeRateLimit(req);
  if (limited) return limited;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return intakeError('BAD_REQUEST', 'The request could not be read.', 400);
  }
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';
  if (!text) return intakeError('TEXT_MISSING', 'Paste some text first.', 400);
  if (text.length > MAX_TEXT_CHARS) {
    return intakeError('PAGE_LIMIT_EXCEEDED', 'The text is too long. The limit is about 15 pages (7,500 words).', 422);
  }

  try {
    const parsed = await parseText({ manuscriptId: crypto.randomUUID(), text, title: title || undefined });
    return await buildIntakeResponse(parsed, { title: title || undefined });
  } catch (err) {
    return mapIntakeException(err);
  }
}
