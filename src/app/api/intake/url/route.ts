import { NextRequest } from 'next/server';
import { parseUrl } from '@/modules/document-parser/url-fetcher';
import { buildIntakeResponse, checkIntakeRateLimit, intakeError, mapIntakeException } from '@/lib/intake';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Fetches a public web page (SSRF-guarded), extracts the article and returns it. Nothing is stored. */
export async function POST(req: NextRequest) {
  const limited = checkIntakeRateLimit(req);
  if (limited) return limited;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return intakeError('BAD_REQUEST', 'The request could not be read.', 400);
  }
  const url = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!url) return intakeError('URL_MISSING', 'Enter a web address.', 400);
  try {
    new URL(url);
  } catch {
    return intakeError('URL_INVALID', 'That is not a valid web address.', 400);
  }

  try {
    const parsed = await parseUrl({ manuscriptId: crypto.randomUUID(), url });
    return await buildIntakeResponse(parsed, { sourceUrl: url });
  } catch (err) {
    return mapIntakeException(err);
  }
}
