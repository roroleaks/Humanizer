'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardType, FileText, File as FileIcon, Globe, Loader2, AlertCircle, Upload, Wand2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { IntakeResponse } from '@/contracts/manuscript';
import type { RefinementIntensity, TextProfile } from '@/contracts/refinement';
import { countWords, getPreferences, saveDocument, setPreferences } from '@/lib/client-store';
import { IntensityPicker, ProfileSelect } from './options';

type Source = 'text' | 'docx' | 'pdf' | 'url';

const SOURCES: Array<{ value: Source; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: 'text', label: 'Paste text', icon: ClipboardType },
  { value: 'docx', label: 'Word file', icon: FileText },
  { value: 'pdf', label: 'PDF', icon: FileIcon },
  { value: 'url', label: 'Web page', icon: Globe },
];

const MAX_WORDS = 7500;
const MAX_FILE_BYTES = 4 * 1024 * 1024;

export function NewTextWorkspace() {
  const router = useRouter();
  const [source, setSource] = useState<Source>('text');
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [profile, setProfile] = useState<TextProfile>('auto');
  const [intensity, setIntensity] = useState<RefinementIntensity>('standard');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const p = getPreferences();
    setProfile(p.profile);
    setIntensity(p.intensity);
    setConsent(p.consent);
  }, []);

  const words = countWords(text);
  const ready =
    consent &&
    !busy &&
    ((source === 'text' && words > 0 && words <= MAX_WORDS) || ((source === 'docx' || source === 'pdf') && !!file) || (source === 'url' && url.trim().length > 0));

  function pickFile(f: File | null) {
    setError(null);
    if (!f) return setFile(null);
    const ext = source === 'docx' ? /\.docx$/i : /\.pdf$/i;
    if (!ext.test(f.name)) return setError(source === 'docx' ? 'Choose a .docx file.' : 'Choose a .pdf file.');
    if (f.size > MAX_FILE_BYTES) return setError('The file is larger than 4 MB. Paste the text instead.');
    setFile(f);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    setPreferences({ profile, intensity, consent });
    try {
      let res: Response;
      if (source === 'text') {
        res = await fetch('/api/intake/text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, title: title.trim() || undefined }),
        });
      } else if (source === 'url') {
        res = await fetch('/api/intake/url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: url.trim() }) });
      } else {
        const fd = new FormData();
        fd.append('file', file as File);
        res = await fetch(`/api/intake/${source}`, { method: 'POST', body: fd });
      }
      const data: IntakeResponse = await res.json().catch(() => ({ status: 'failed', errors: [{ code: 'BAD_RESPONSE', message: 'The server response could not be read.' }] }));
      if (!res.ok || data.status !== 'parsed' || !data.document) {
        throw new Error(data.errors?.[0]?.message || `Upload failed (${res.status}).`);
      }
      const doc = data.document;
      if (source === 'text' && !title.trim()) {
        const firstLine = text.trim().split('\n')[0].replace(/^(subject|re):\s*/i, '').trim();
        doc.title = firstLine.length > 70 ? firstLine.slice(0, 67).trimEnd() + '…' : firstLine || 'Untitled document';
      }
      saveDocument({ ...doc, profile, intensity, result: null, warnings: data.warnings, updatedAt: new Date().toISOString() });
      router.push(`/documents/${doc.id}?run=1`);
    } catch (err: any) {
      setError(err?.message || 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section className="lg:col-span-2 min-w-0 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div role="tablist" aria-label="Input method" className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1.5 bg-slate-100 border-b border-slate-200">
          {SOURCES.map((s) => {
            const Icon = s.icon;
            const active = source === s.value;
            return (
              <button
                key={s.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSource(s.value);
                  setError(null);
                  setFile(null);
                }}
                className={cn(
                  'flex items-center justify-center gap-2 min-h-[44px] px-2 rounded-lg text-[15px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-accent',
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-700 hover:bg-white/70'
                )}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-4 md:p-6 space-y-4">
          {source === 'text' && (
            <>
              <div>
                <label htmlFor="doc-title" className="block text-sm font-semibold text-slate-800 mb-1.5">
                  Title <span className="font-normal text-slate-600">(optional)</span>
                </label>
                <input
                  id="doc-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  placeholder="Used only to find this document later"
                  className="w-full h-11 rounded-lg border border-slate-300 px-3 text-base focus:outline-none focus:ring-2 focus:ring-teal-accent"
                />
              </div>
              <div>
                <label htmlFor="doc-text" className="block text-sm font-semibold text-slate-800 mb-1.5">
                  Text to humanize
                </label>
                <textarea
                  id="doc-text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={16}
                  placeholder="Paste an article, essay, email, story, post, report or any other text…"
                  className="w-full rounded-lg border border-slate-300 p-3 text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-accent resize-y min-h-[240px]"
                />
                <div className="mt-1.5 flex justify-between text-sm">
                  <span className={cn(words > MAX_WORDS ? 'text-integrity-fail font-semibold' : 'text-slate-600')}>
                    {words.toLocaleString()} / {MAX_WORDS.toLocaleString()} words
                  </span>
                  {text && (
                    <button type="button" onClick={() => setText('')} className="text-teal-accent hover:text-teal-hover font-medium underline underline-offset-2">
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {(source === 'docx' || source === 'pdf') && (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                pickFile(e.dataTransfer.files?.[0] || null);
              }}
              className="flex flex-col items-center justify-center text-center gap-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 min-h-[240px]"
            >
              <Upload className="w-8 h-8 text-teal-accent" aria-hidden="true" />
              <p className="text-base font-semibold text-slate-900">
                {file ? file.name : `Drop a ${source === 'docx' ? 'Word (.docx)' : 'PDF'} file here`}
              </p>
              <p className="text-sm text-slate-600">
                Up to 4 MB and about 15 pages.{source === 'pdf' ? ' Scanned PDFs are read with OCR, which can introduce errors.' : ''}
              </p>
              <input
                ref={fileInput}
                type="file"
                accept={source === 'docx' ? '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document' : '.pdf,application/pdf'}
                className="sr-only"
                id="file-input"
                onChange={(e) => pickFile(e.target.files?.[0] || null)}
              />
              <label htmlFor="file-input" className="inline-flex items-center h-11 px-4 rounded-lg border border-slate-300 bg-white text-[15px] font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer">
                {file ? 'Choose a different file' : 'Choose file'}
              </label>
            </div>
          )}

          {source === 'url' && (
            <div>
              <label htmlFor="doc-url" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Web page address
              </label>
              <input
                id="doc-url"
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/article"
                className="w-full h-11 rounded-lg border border-slate-300 px-3 text-base focus:outline-none focus:ring-2 focus:ring-teal-accent"
              />
              <p className="mt-1.5 text-sm text-slate-600">The main article text is extracted. Pages behind a login cannot be read.</p>
            </div>
          )}
        </div>
      </section>

      <aside className="min-w-0 space-y-5 bg-white border border-slate-200 rounded-xl shadow-sm p-4 md:p-6 h-fit lg:sticky lg:top-24">
        <h2 className="text-lg font-bold text-slate-900">Options</h2>
        <ProfileSelect value={profile} onChange={setProfile} />
        <IntensityPicker value={intensity} onChange={setIntensity} />

        <label className="flex items-start gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3 cursor-pointer">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 w-4 h-4 accent-teal-700" />
          <span className="text-sm text-slate-700">
            I agree that my text is sent to a third-party AI provider to be rewritten. It is not stored on our server.
          </span>
        </label>

        {error && (
          <div role="alert" className="flex gap-2 rounded-lg border border-integrity-failBorder bg-integrity-failBackground p-3 text-sm text-integrity-fail">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={!ready}
          className="w-full inline-flex items-center justify-center gap-2 h-12 rounded-lg bg-teal-accent text-white text-base font-semibold hover:bg-teal-hover disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-accent"
        >
          {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Wand2 className="w-5 h-5" aria-hidden="true" />}
          {busy ? 'Reading…' : 'Humanize'}
        </button>
        {!consent && <p className="text-sm text-slate-600 -mt-2">Tick the box above to continue.</p>}
        {consent && source === 'text' && words === 0 && <p className="text-sm text-slate-600 -mt-2">Paste some text to continue.</p>}
      </aside>
    </form>
  );
}
