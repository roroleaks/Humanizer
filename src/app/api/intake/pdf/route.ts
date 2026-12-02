import { NextRequest } from 'next/server';
import { parsePdf } from '@/modules/document-parser/pdf-parser';
import { MAX_UPLOAD_BYTES, buildIntakeResponse, checkIntakeRateLimit, intakeError, mapIntakeException } from '@/lib/intake';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Parses an uploaded .pdf file and returns its text to the browser. Nothing is stored on the server. */
export async function POST(req: NextRequest) {
  const limited = checkIntakeRateLimit(req);
  if (limited) return limited;

  let file: File | null = null;
  try {
    const form = await req.formData();
    file = form.get('file') as File | null;
  } catch {
    return intakeError('BAD_REQUEST', 'The upload could not be read. Files must be smaller than 4 MB.', 400);
  }
  if (!file) return intakeError('FILE_MISSING', 'Choose a file to upload.', 400);
  if (file.size > MAX_UPLOAD_BYTES) {
    return intakeError('FILE_TOO_LARGE', 'The file is larger than 4 MB. Paste the text instead or upload a smaller file.', 413);
  }
  if (!/\.pdf$/i.test(file.name)) {
    return intakeError('UNSUPPORTED_TYPE', 'Only .pdf files are accepted here.', 415);
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = await parsePdf({ manuscriptId: crypto.randomUUID(), buffer, originalFilename: file.name });
    return await buildIntakeResponse(parsed, {
      originalFilename: file.name,
      title: parsed.metadata?.title || file.name.replace(/\.pdf$/i, ''),
    });
  } catch (err) {
    return mapIntakeException(err);
  }
}
