import { NextRequest, NextResponse } from 'next/server';
import { generateDocx, ExportSection } from '@/modules/docx-exporter/docx-generator';
import { rateLimiter } from '@/lib/rate-limiter';
import { clientIp } from '@/lib/intake';

export const dynamic = 'force-dynamic';

const MAX_CHARS = 400_000;

/** Builds a .docx from the text in the request body. Stateless: nothing is stored. */
export async function POST(req: NextRequest) {
  if (!rateLimiter.check(`export:${clientIp(req)}`, { limit: 30, windowMs: 60_000 }).allowed) {
    return NextResponse.json({ error: 'RATE_LIMITED', message: 'Too many exports. Please wait a moment.' }, { status: 429 });
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'BAD_REQUEST', message: 'The request could not be read.' }, { status: 400 });
  }
  const sections: ExportSection[] = (Array.isArray(body?.sections) ? body.sections : []).slice(0, 200).map((s: any, i: number) => ({
    id: typeof s?.id === 'string' ? s.id : `s${i}`,
    title: typeof s?.title === 'string' ? s.title : '',
    showHeading: !!s?.showHeading,
    content: typeof s?.content === 'string' ? s.content : '',
    tableData: s?.tableData && Array.isArray(s.tableData.cells) ? s.tableData : null,
  }));
  const sectionTexts: Record<string, string> = {};
  if (body?.sectionTexts && typeof body.sectionTexts === 'object') {
    for (const [k, v] of Object.entries(body.sectionTexts)) if (typeof v === 'string') sectionTexts[k] = v;
  }
  const total = sections.reduce((n, s) => n + s.content.length, 0) + Object.values(sectionTexts).reduce((n, v) => n + v.length, 0);
  if (sections.length === 0) return NextResponse.json({ error: 'NO_TEXT', message: 'Nothing to export.' }, { status: 400 });
  if (total > MAX_CHARS) return NextResponse.json({ error: 'TOO_LARGE', message: 'The document is too large to export.' }, { status: 413 });

  const title = typeof body?.title === 'string' ? body.title.slice(0, 200) : 'Document';
  try {
    const buffer = await generateDocx({ title, includeTitle: !!body?.includeTitle, sections, sectionTexts });
    const safe = (title || 'document').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'document';
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${safe}_humanized.docx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'EXPORT_FAILED', message: 'The Word file could not be created.' }, { status: 500 });
  }
}
