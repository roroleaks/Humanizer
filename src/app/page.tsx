'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ClipboardType, ShieldCheck, SlidersHorizontal, Wand2 } from 'lucide-react';
import { StoredDocument, listDocuments, subscribe } from '@/lib/client-store';

const KINDS = ['Articles & blog posts', 'Essays & coursework', 'Emails & business writing', 'Personal statements', 'Stories', 'Social posts', 'Research & reports', 'Technical docs'];

const STEPS = [
  { icon: ClipboardType, title: 'Add your text', body: 'Paste text or upload a Word file, PDF or web page (up to about 15 pages).' },
  { icon: SlidersHorizontal, title: 'Choose the style', body: 'Pick the type of writing (or let it detect it) and how much should change.' },
  { icon: Wand2, title: 'Review the result', body: 'Compare side by side, read the review notes, then copy or download a Word file.' },
];

const CHECKS = [
  'Numbers, dates, amounts and statistics',
  'Quotations, kept word for word',
  'Citations and links, and no invented sources',
  'Names, point of view and formatting such as lists, emoji and line breaks',
];

export default function HomePage() {
  const [recent, setRecent] = useState<StoredDocument[]>([]);
  useEffect(() => {
    const load = () => setRecent(listDocuments().slice(0, 4));
    load();
    return subscribe(load);
  }, []);

  return (
    <div className="space-y-10">
      <section className="rounded-2xl bg-brand-navyDark text-white p-6 md:p-10">
        <h1 className="text-3xl md:text-[40px] md:leading-[1.15] font-bold tracking-tight max-w-3xl">
          Make AI-generated text read like a person wrote it.
        </h1>
        <p className="mt-4 text-lg text-slate-200 max-w-2xl">
          Humanizero rewrites stiff, repetitive AI writing into clear, natural prose. Your meaning, facts and voice stay the same.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/new" className="inline-flex items-center gap-2 h-12 px-6 rounded-lg bg-teal-300 text-slate-900 text-base font-semibold hover:bg-teal-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
            Humanize a text <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
          <Link href="/help" className="inline-flex items-center h-12 px-6 rounded-lg border border-white/30 text-base font-semibold hover:bg-white/10">
            How it works
          </Link>
        </div>
        <ul className="mt-6 flex flex-wrap gap-2" aria-label="Works with">
          {KINDS.map((k) => (
            <li key={k} className="text-sm text-slate-100 border border-white/20 rounded-full px-3 py-1">{k}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="steps-heading">
        <h2 id="steps-heading" className="text-2xl font-bold text-slate-900">How it works</h2>
        <ol className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            return (
              <li key={s.title} className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-teal-light text-teal-accent">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-semibold text-slate-600">Step {i + 1}</span>
                </div>
                <h3 className="mt-3 text-lg font-semibold text-slate-900">{s.title}</h3>
                <p className="mt-1 text-[15px] text-slate-700">{s.body}</p>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 md:p-6">
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-teal-accent" aria-hidden="true" /> Checked automatically
          </h2>
          <p className="mt-2 text-[15px] text-slate-700">Every rewritten part is compared with your original. If the rewrite changed any of these, it is retried; if it still does, your original wording is kept and you are told why.</p>
          <ul className="mt-3 space-y-1.5 text-[15px] text-slate-800 list-disc pl-5">
            {CHECKS.map((c) => <li key={c}>{c}</li>)}
          </ul>
          <p className="mt-3 text-sm text-slate-600">Automatic checks cannot catch every change in meaning. Always read the result before you use it.</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 md:p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-slate-900">Recent documents</h2>
            {recent.length > 0 && <Link href="/documents" className="text-[15px] font-semibold text-teal-accent hover:text-teal-hover underline underline-offset-2">View all</Link>}
          </div>
          {recent.length === 0 ? (
            <p className="mt-3 text-[15px] text-slate-600">Nothing yet. Documents are saved only in this browser.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {recent.map((d) => (
                <li key={d.id}>
                  <Link href={`/documents/${d.id}`} className="flex items-center justify-between gap-3 min-h-[48px] py-2 hover:text-teal-accent">
                    <span className="truncate text-[15px] font-medium text-slate-900">{d.title}</span>
                    <span className="text-sm text-slate-600 shrink-0">{d.result ? 'Humanized' : 'Not humanized'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
