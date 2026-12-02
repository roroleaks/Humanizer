'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Info,
  Loader2,
  RotateCcw,
  Square,
  Trash2,
  Wand2,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RefinedParagraph, RefinementIntensity, RefinementResult, TextProfile } from '@/contracts/refinement';
import {
  StoredDocument,
  countWords,
  deleteDocument,
  documentText,
  getDocument,
  getPreferences,
  setPreferences,
  subscribe,
  updateDocument,
} from '@/lib/client-store';
import { downloadDocx, streamHumanize } from '@/lib/humanize-client';
import { getIntensity, getProfile } from '@/modules/refinement-engine/profiles';
import { IntensityPicker, ProfileSelect } from './options';

type ViewMode = 'side' | 'humanized' | 'original';

const STATUS_STYLE: Record<RefinedParagraph['status'], { label: string; className: string }> = {
  changed: { label: 'Humanized', className: 'bg-integrity-passBackground text-integrity-pass border-integrity-passBorder' },
  unchanged: { label: 'No changes made', className: 'bg-slate-100 text-slate-700 border-slate-300' },
  reverted: { label: 'Original kept', className: 'bg-integrity-warningBackground text-integrity-warning border-integrity-warningBorder' },
  failed: { label: 'Not processed', className: 'bg-integrity-failBackground text-integrity-fail border-integrity-failBorder' },
};

function assemble(chunks: RefinedParagraph[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex)) {
    out[c.sectionId] = out[c.sectionId] === undefined ? c.refinedText : out[c.sectionId] + (c.joinBefore || '\n\n') + c.refinedText;
  }
  return out;
}

export function DocumentView({ id }: { id: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const [doc, setDoc] = useState<StoredDocument | null | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ total: 0, done: 0 });
  const [liveText, setLiveText] = useState('');
  const [liveChunks, setLiveChunks] = useState<RefinedParagraph[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('side');
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [profile, setProfile] = useState<TextProfile>('auto');
  const [intensity, setIntensity] = useState<RefinementIntensity>('standard');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const autoStarted = useRef(false);
  const startedAt = useRef<number>(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const load = () => setDoc(getDocument(id));
    load();
    return subscribe(load);
  }, [id]);

  useEffect(() => {
    if (doc) {
      setProfile(doc.profile);
      setIntensity(doc.intensity);
    }
    // only on first load of this document
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id]);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - startedAt.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [running]);

  const run = useCallback(
    async (override?: { profile: TextProfile; intensity: RefinementIntensity }) => {
      const current = getDocument(id);
      if (!current) return;
      const toRun = override ? updateDocument(id, { ...override }) || current : current;
      if (!getPreferences().consent) {
        setError('Please confirm on the New text page that your text may be sent to the AI provider.');
        return;
      }
      setError(null);
      setNotice(null);
      setLiveText('');
      setLiveChunks([]);
      setProgress({ total: 0, done: 0 });
      setShowOptions(false);
      setRunning(true);
      startedAt.current = Date.now();
      setElapsed(0);
      const controller = new AbortController();
      abortRef.current = controller;
      const chunks: RefinedParagraph[] = [];
      let final: RefinementResult | null = null;
      let failure: string | null = null;
      let jobProfile: TextProfile = toRun.profile;
      let totalChunks = 0;

      try {
        await streamHumanize(toRun, {
          signal: controller.signal,
          onEvent: (e) => {
            switch (e.type) {
              case 'job_started':
                totalChunks = e.totalChunks;
                setProgress({ total: e.totalChunks, done: 0 });
                jobProfile = e.resolvedProfile;
                break;
              case 'chunk_started':
                setLiveText('');
                break;
              case 'chunk_delta':
                setLiveText((t) => t + e.delta);
                break;
              case 'chunk_reset':
                setLiveText('');
                setNotice(e.reason);
                break;
              case 'provider_failover':
                setNotice(`Switched AI provider: ${e.reason}`);
                break;
              case 'chunk_completed':
                chunks.push(e.chunk);
                setLiveChunks([...chunks]);
                setLiveText('');
                setNotice(null);
                setProgress((p) => ({ ...p, done: p.done + 1 }));
                break;
              case 'job_completed':
                final = e.result;
                break;
              case 'job_failed':
                failure = e.reason;
                break;
            }
          },
        });
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          failure = null;
        } else {
          failure = err?.message || 'The connection to the server was lost.';
        }
      }

      const cancelled = controller.signal.aborted;
      const usable = chunks.filter((c) => c.status !== 'failed').length;
      if (!final && usable > 0) {
        // Keep what was finished before a cancel or a dropped connection, clearly marked as partial
        const total = Math.max(totalChunks, chunks.length);
        final = {
          manuscriptId: id,
          jobId: 'partial',
          refinedParagraphs: chunks,
          sectionTexts: assemble(chunks),
          styleProfileUsed: toRun.profile,
          resolvedProfile: jobProfile,
          intensityUsed: toRun.intensity,
          providerName: chunks.find((c) => c.providerUsed)?.providerUsed || 'unknown',
          modelUsed: chunks.find((c) => c.modelUsed)?.modelUsed || 'unknown',
          summary: {
            totalChunks: total,
            changed: chunks.filter((c) => c.status === 'changed').length,
            unchanged: chunks.filter((c) => c.status === 'unchanged').length,
            reverted: chunks.filter((c) => c.status === 'reverted').length,
            failed: chunks.filter((c) => c.status === 'failed').length,
            warnings: chunks.reduce((n, c) => n + (c.status === 'changed' ? c.flags.length : 0), 0),
          },
          cancelled: true,
          generatedAt: new Date().toISOString(),
        };
      }
      if (final) updateDocument(id, { result: final });
      setRunning(false);
      abortRef.current = null;
      if (cancelled) setNotice(chunks.length ? 'Stopped. The parts finished before you cancelled are shown below.' : 'Stopped.');
      else if (failure) setError(failure);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id]
  );

  useEffect(() => {
    if (doc && !doc.result && search.get('run') === '1' && !autoStarted.current) {
      autoStarted.current = true;
      router.replace(`/documents/${id}`);
      run();
    }
  }, [doc, search, id, router, run]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Side-by-side needs a wide screen; phones and tablets start with the humanized view.
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const apply = () => setView((v) => (!mq.matches && v === 'side' ? 'humanized' : v));
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  const result = doc?.result || null;
  const chunksBySection = useMemo(() => {
    const map = new Map<string, RefinedParagraph[]>();
    for (const c of result?.refinedParagraphs || []) {
      const list = map.get(c.sectionId) || [];
      list.push(c);
      map.set(c.sectionId, list);
    }
    return map;
  }, [result]);

  if (doc === undefined) {
    return <p className="text-slate-600">Loading…</p>;
  }
  if (doc === null) {
    return (
      <div className="max-w-xl mx-auto text-center bg-white border border-slate-200 rounded-xl p-8">
        <h1 className="text-2xl font-bold text-slate-900">Document not found</h1>
        <p className="mt-2 text-base text-slate-600">
          Documents are saved only in the browser where they were created. This one is not in this browser, or it was deleted.
        </p>
        <Link href="/new" className="mt-6 inline-flex items-center h-11 px-5 rounded-lg bg-teal-accent text-white font-semibold hover:bg-teal-hover">
          Humanize a new text
        </Link>
      </div>
    );
  }

  const summary = result?.summary;
  const flagged = (result?.refinedParagraphs || []).filter((c) => c.flags.length > 0 || c.status !== 'changed');
  const originalWords = countWords(documentText(doc, 'original'));
  const humanizedWords = result ? countWords(documentText(doc, 'humanized')) : 0;
  const allGood = summary && summary.changed === summary.totalChunks && summary.warnings === 0 && !result?.cancelled;

  async function copy() {
    if (!doc) return;
    try {
      await navigator.clipboard.writeText(documentText(doc, result ? 'humanized' : 'original'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Copying failed. Select the text and copy it manually.');
    }
  }

  async function exportDocx() {
    if (!doc) return;
    setExporting(true);
    try {
      await downloadDocx(doc, result ? 'humanized' : 'original');
    } catch (err: any) {
      setError(err?.message || 'The Word file could not be created.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/documents" className="inline-flex items-center gap-1.5 text-[15px] text-slate-700 hover:text-slate-900 min-h-[44px]">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> My documents
        </Link>
        <div className="mt-1 flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900 break-words">{doc.title}</h1>
            <p className="mt-1 text-[15px] text-slate-600">
              {originalWords.toLocaleString()} words · {getProfile(doc.profile).label} · {getIntensity(doc.intensity).label}
              {result && result.resolvedProfile !== result.styleProfileUsed && ` (detected: ${getProfile(result.resolvedProfile).label})`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {!running && (
              <button
                type="button"
                onClick={() => (result ? setShowOptions((v) => !v) : run())}
                className="inline-flex items-center gap-2 h-11 px-4 rounded-lg bg-teal-accent text-white text-[15px] font-semibold hover:bg-teal-hover"
              >
                {result ? <RotateCcw className="w-4 h-4" aria-hidden="true" /> : <Wand2 className="w-4 h-4" aria-hidden="true" />}
                {result ? 'Run again' : 'Humanize'}
              </button>
            )}
            <button type="button" onClick={copy} disabled={running} className="inline-flex items-center gap-2 h-11 px-4 rounded-lg border border-slate-300 bg-white text-[15px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
              {copied ? <Check className="w-4 h-4 text-integrity-pass" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
              {copied ? 'Copied' : result ? 'Copy result' : 'Copy text'}
            </button>
            <button type="button" onClick={exportDocx} disabled={running || exporting} className="inline-flex items-center gap-2 h-11 px-4 rounded-lg border border-slate-300 bg-white text-[15px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
              {exporting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
              Word
            </button>
            <button type="button" onClick={() => setConfirmDelete(true)} disabled={running} className="inline-flex items-center justify-center w-11 h-11 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-red-50 hover:text-integrity-fail disabled:opacity-50" aria-label="Delete document">
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {confirmDelete && (
        <div role="alertdialog" aria-label="Delete document" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-integrity-failBorder bg-integrity-failBackground p-4">
          <p className="text-[15px] text-slate-900">Delete this document and its result from this browser?</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirmDelete(false)} className="h-11 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800">Cancel</button>
            <button type="button" onClick={() => { deleteDocument(id); router.push('/documents'); }} className="h-11 px-4 rounded-lg bg-integrity-fail text-white font-semibold">Delete</button>
          </div>
        </div>
      )}

      {doc.warnings && doc.warnings.length > 0 && (
        <div className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[15px] text-slate-700">
          <Info className="w-4 h-4 mt-1 shrink-0 text-slate-600" aria-hidden="true" />
          <span>{doc.warnings.join(' ')}</span>
        </div>
      )}

      {showOptions && !running && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 md:p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Run again with these options</h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ProfileSelect value={profile} onChange={setProfile} id="rerun-profile" />
            <IntensityPicker value={intensity} onChange={setIntensity} />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setPreferences({ profile, intensity }); run({ profile, intensity }); }} className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-teal-accent text-white font-semibold hover:bg-teal-hover">
              <Wand2 className="w-4 h-4" aria-hidden="true" /> Humanize again
            </button>
            <button type="button" onClick={() => setShowOptions(false)} className="h-11 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800">Cancel</button>
          </div>
          <p className="text-sm text-slate-600">The new result replaces the current one.</p>
        </section>
      )}

      {error && (
        <div role="alert" className="flex gap-2 rounded-lg border border-integrity-failBorder bg-integrity-failBackground p-4 text-[15px] text-integrity-fail">
          <XCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {running && (
        <section aria-live="polite" className="bg-white border border-slate-200 rounded-xl p-4 md:p-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
              <Loader2 className="w-5 h-5 animate-spin text-teal-accent" aria-hidden="true" />
              {progress.total ? `Humanizing part ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : 'Starting…'}
              <span className="font-normal text-slate-600">· {elapsed}s</span>
            </div>
            <button type="button" onClick={() => abortRef.current?.abort()} className="inline-flex items-center gap-2 h-11 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-50">
              <Square className="w-4 h-4" aria-hidden="true" /> Stop
            </button>
          </div>
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total || 1} aria-valuenow={progress.done}>
            <div className="h-full bg-teal-accent transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 3}%` }} />
          </div>
          {notice && <p className="text-sm text-slate-700">{notice}</p>}
          {liveText && <p className="prose-text text-slate-700 max-h-64 overflow-y-auto border-l-4 border-teal-light pl-3">{liveText}</p>}
          {liveChunks.length > 0 && <p className="text-sm text-slate-600">{liveChunks.length} part(s) finished and checked.</p>}
        </section>
      )}

      {!running && notice && <p className="text-[15px] text-slate-700">{notice}</p>}

      {result && summary && !running && (
        <section
          className={cn(
            'rounded-xl border p-4 md:p-5',
            allGood ? 'border-integrity-passBorder bg-integrity-passBackground' : 'border-integrity-warningBorder bg-integrity-warningBackground'
          )}
        >
          <div className="flex gap-3">
            {allGood ? (
              <CheckCircle2 className="w-6 h-6 text-integrity-pass shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-6 h-6 text-integrity-warning shrink-0" aria-hidden="true" />
            )}
            <div className="space-y-1 text-[15px] text-slate-900">
              <p className="font-semibold">
                {result.cancelled ? 'Partial result: ' : ''}
                Humanized {summary.changed} of {summary.totalChunks} part{summary.totalChunks === 1 ? '' : 's'}
                {' '}({originalWords.toLocaleString()} → {humanizedWords.toLocaleString()} words).
              </p>
              <ul className="list-disc pl-5 text-slate-800 space-y-0.5">
                {summary.reverted > 0 && <li>{summary.reverted} part(s) kept in their original wording because the rewrite would have changed facts, numbers, quotes or citations.</li>}
                {summary.unchanged > 0 && <li>{summary.unchanged} part(s) came back without changes.</li>}
                {summary.failed > 0 && <li>{summary.failed} part(s) could not be processed and are shown unchanged.</li>}
                {summary.warnings > 0 && <li>{summary.warnings} review note(s) on humanized parts. Check them below.</li>}
                {allGood && <li>Automatic checks found no changes to numbers, quotes, citations, names or formatting. Read the result before using it.</li>}
              </ul>
              <p className="text-sm text-slate-700">
                Provider: {result.providerName} · {result.modelUsed}
              </p>
            </div>
          </div>
        </section>
      )}

      {result && flagged.length > 0 && !running && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 md:p-6">
          <h2 className="text-lg font-bold text-slate-900">Review notes</h2>
          <ul className="mt-3 space-y-3">
            {flagged.map((c) => (
              <li key={c.id} className="text-[15px]">
                <span className={cn('inline-block text-sm font-semibold border rounded-full px-2.5 py-0.5 mr-2', STATUS_STYLE[c.status].className)}>
                  Part {c.chunkIndex + 1}: {STATUS_STYLE[c.status].label}
                </span>
                {c.error && <span className="text-slate-800">{c.error} </span>}
                {c.flags.length > 0 && (
                  <ul className="mt-1 list-disc pl-6 text-slate-700">
                    {c.flags.map((f, i) => (
                      <li key={i}>{f.message}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
          <h2 className="text-lg font-bold text-slate-900 px-1">{result ? 'Comparison' : 'Your text'}</h2>
          {result && (
            <div role="tablist" aria-label="View" className="inline-flex rounded-lg bg-slate-100 p-1">
              {(['side', 'humanized', 'original'] as ViewMode[]).map((m) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={view === m}
                  onClick={() => setView(m)}
                  className={cn('min-h-[40px] px-3 rounded-md text-[15px] font-medium', view === m ? 'bg-white shadow-sm text-slate-900' : 'text-slate-700', m === 'side' && 'hidden lg:block')}
                >
                  {m === 'side' ? 'Side by side' : m === 'humanized' ? 'Humanized' : 'Original'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 md:p-6 space-y-8">
          {doc.sections.map((s) => {
            const chunks = chunksBySection.get(s.id) || [];
            const showSide = result && view === 'side';
            const mode: ViewMode = !result ? 'original' : view;
            return (
              <div key={s.id} className="space-y-3">
                {s.headingInSource && <h3 className="text-xl font-bold text-slate-900">{s.title}</h3>}
                {s.tableData?.cells?.length ? (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-[15px] border border-slate-200">
                      <tbody>
                        {s.tableData.cells.map((row: any[], r: number) => (
                          <tr key={r} className="border-b border-slate-200">
                            {row.map((cell: any, c: number) => (
                              <td key={c} className="px-3 py-2 align-top">{cell.text}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-1 text-sm text-slate-600">Tables are kept exactly as uploaded.</p>
                  </div>
                ) : chunks.length === 0 || mode === 'original' ? (
                  <p className="prose-text">{s.content}</p>
                ) : (
                  chunks.map((c) => (
                    <div key={c.id} className={cn(showSide ? 'grid grid-cols-1 lg:grid-cols-2 gap-6' : '')}>
                      {showSide && (
                        <div className="hidden lg:block">
                          <p className="text-sm font-semibold text-slate-600 mb-1">Original · part {c.chunkIndex + 1}</p>
                          <p className="prose-text text-slate-700">{c.originalText}</p>
                        </div>
                      )}
                      <div>
                        <p className="text-sm font-semibold text-slate-600 mb-1 flex items-center gap-2">
                          {showSide ? `Humanized · part ${c.chunkIndex + 1}` : `Part ${c.chunkIndex + 1}`}
                          <span className={cn('text-xs font-semibold border rounded-full px-2 py-0.5', STATUS_STYLE[c.status].className)}>{STATUS_STYLE[c.status].label}</span>
                        </p>
                        <p className="prose-text">{c.refinedText}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
