'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileText, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { StoredDocument, clearAllDocuments, countWords, deleteDocument, documentText, listDocuments, subscribe } from '@/lib/client-store';
import { getProfile } from '@/modules/refinement-engine/profiles';

function statusOf(d: StoredDocument): { label: string; className: string } {
  const r = d.result;
  if (!r) return { label: 'Not humanized', className: 'bg-slate-100 text-slate-700 border-slate-300' };
  if (r.cancelled) return { label: 'Partial', className: 'bg-integrity-warningBackground text-integrity-warning border-integrity-warningBorder' };
  const s = r.summary;
  if (s.changed === s.totalChunks && s.warnings === 0) return { label: 'Humanized', className: 'bg-integrity-passBackground text-integrity-pass border-integrity-passBorder' };
  return { label: 'Humanized · needs review', className: 'bg-integrity-warningBackground text-integrity-warning border-integrity-warningBorder' };
}

export default function DocumentsPage() {
  const [docs, setDocs] = useState<StoredDocument[] | null>(null);
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const load = () => setDocs(listDocuments());
    load();
    return subscribe(load);
  }, []);

  const shown = (docs || []).filter((d) => !query || d.title.toLowerCase().includes(query.toLowerCase()));

  return (
    <>
      <PageHeader title="My documents" subtitle="Saved only in this browser. Clearing your browser data removes them." />
      {docs && docs.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between mb-4">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title"
            aria-label="Search documents by title"
            className="h-11 w-full sm:max-w-sm rounded-lg border border-slate-300 px-3 text-base focus:outline-none focus:ring-2 focus:ring-teal-accent"
          />
          {confirmClear ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirmClear(false)} className="h-11 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800">Cancel</button>
              <button type="button" onClick={() => { clearAllDocuments(); setConfirmClear(false); }} className="h-11 px-4 rounded-lg bg-integrity-fail text-white font-semibold">Delete all</button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmClear(true)} className="h-11 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-50">
              Delete all
            </button>
          )}
        </div>
      )}

      {docs === null ? (
        <p className="text-slate-600">Loading…</p>
      ) : docs.length === 0 ? (
        <div className="text-center bg-white border border-slate-200 rounded-xl p-10">
          <FileText className="w-10 h-10 mx-auto text-slate-400" aria-hidden="true" />
          <h2 className="mt-3 text-xl font-bold text-slate-900">No documents yet</h2>
          <p className="mt-1 text-base text-slate-600">Texts you humanize are listed here.</p>
          <Link href="/new" className="mt-5 inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-teal-accent text-white font-semibold hover:bg-teal-hover">
            <Plus className="w-4 h-4" aria-hidden="true" /> Humanize a text
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {shown.map((d) => {
            const st = statusOf(d);
            return (
              <li key={d.id} className="flex items-center gap-3 bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300">
                <Link href={`/documents/${d.id}`} className="flex-1 min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-accent rounded">
                  <p className="text-base font-semibold text-slate-900 truncate">{d.title}</p>
                  <p className="mt-0.5 text-sm text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{countWords(documentText(d, 'original')).toLocaleString()} words</span>
                    <span aria-hidden="true">·</span>
                    <span>{getProfile(d.profile).label}</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(d.updatedAt).toLocaleString()}</span>
                    <span className={`border rounded-full px-2 py-0.5 text-xs font-semibold ${st.className}`}>{st.label}</span>
                  </p>
                </Link>
                <button type="button" onClick={() => deleteDocument(d.id)} className="inline-flex items-center justify-center w-11 h-11 rounded-lg text-slate-600 hover:bg-red-50 hover:text-integrity-fail shrink-0" aria-label={`Delete ${d.title}`}>
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            );
          })}
          {shown.length === 0 && <p className="text-slate-600">No documents match “{query}”.</p>}
        </ul>
      )}
    </>
  );
}
