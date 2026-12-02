'use client';

import type { RefinementProgressEvent } from '@/contracts/refinement';
import type { StoredDocument } from './client-store';

export class HumanizeHttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Calls POST /api/humanize and dispatches each Server-Sent Event. */
export async function streamHumanize(
  doc: StoredDocument,
  options: { provider?: string; signal: AbortSignal; onEvent: (e: RefinementProgressEvent) => void }
): Promise<void> {
  const res = await fetch('/api/humanize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options.signal,
    body: JSON.stringify({
      consent: true,
      documentId: doc.id,
      title: doc.title,
      profile: doc.profile,
      intensity: doc.intensity,
      primaryProvider: options.provider,
      sections: doc.sections.map((s) => ({
        id: s.id,
        title: s.title,
        type: s.type,
        content: s.content,
        isTable: s.type === 'table' || !!s.tableData,
      })),
    }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new HumanizeHttpError(res.status, data.message || `The server returned an error (${res.status}).`);
  }
  if (!res.body) throw new Error('Streaming is not supported by this browser.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      for (const line of block.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        try {
          options.onEvent(JSON.parse(line.slice(6)));
        } catch {
          /* ignore malformed line */
        }
      }
    }
  }
}

export async function downloadDocx(doc: StoredDocument, which: 'humanized' | 'original'): Promise<void> {
  const res = await fetch('/api/export/docx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: doc.title,
      includeTitle: false,
      sections: doc.sections.map((s) => ({ id: s.id, title: s.title, showHeading: s.headingInSource, content: s.content, tableData: s.tableData })),
      sectionTexts: which === 'humanized' ? doc.result?.sectionTexts || {} : {},
    }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || 'The Word file could not be created.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safe = (doc.title || 'document').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'document';
  a.download = `${safe}_${which}.docx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
