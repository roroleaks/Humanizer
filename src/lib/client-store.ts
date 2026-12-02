'use client';

/**
 * Browser-side document storage (localStorage).
 *
 * Documents and results live only in the user's browser. The server keeps nothing,
 * so there is nothing to list, leak or lose when a serverless instance recycles.
 */

import type { IntakeDocument } from '@/contracts/manuscript';
import type { RefinementIntensity, RefinementResult, TextProfile } from '@/contracts/refinement';
import type { AIProviderName } from '@/contracts/ai-provider';

export interface StoredDocument extends IntakeDocument {
  profile: TextProfile;
  intensity: RefinementIntensity;
  result?: RefinementResult | null;
  warnings?: string[];
  updatedAt: string;
}

export interface Preferences {
  profile: TextProfile;
  intensity: RefinementIntensity;
  provider?: AIProviderName;
  /** The user agreed that text is sent to the AI provider. */
  consent: boolean;
}

const DOCS_KEY = 'humanizer.documents.v1';
const PREFS_KEY = 'humanizer.preferences.v1';
const EVENT = 'humanizer-store';
const MAX_DOCS = 50;

const DEFAULT_PREFS: Preferences = { profile: 'auto', intensity: 'standard', consent: false };

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readAll(): StoredDocument[] {
  if (typeof window === 'undefined') return [];
  return safeParse<StoredDocument[]>(window.localStorage.getItem(DOCS_KEY), []);
}

function writeAll(docs: StoredDocument[]): void {
  const sorted = [...docs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, MAX_DOCS);
  let list = sorted;
  // If storage is full, drop the oldest documents until it fits
  while (true) {
    try {
      window.localStorage.setItem(DOCS_KEY, JSON.stringify(list));
      break;
    } catch {
      if (list.length <= 1) throw new Error('Browser storage is full. Delete some documents and try again.');
      list = list.slice(0, list.length - 1);
    }
  }
  window.dispatchEvent(new Event(EVENT));
}

export function listDocuments(): StoredDocument[] {
  return readAll().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getDocument(id: string): StoredDocument | null {
  return readAll().find((d) => d.id === id) || null;
}

export function saveDocument(doc: StoredDocument): void {
  const docs = readAll().filter((d) => d.id !== doc.id);
  docs.push({ ...doc, updatedAt: new Date().toISOString() });
  writeAll(docs);
}

export function updateDocument(id: string, patch: Partial<StoredDocument>): StoredDocument | null {
  const doc = getDocument(id);
  if (!doc) return null;
  const next = { ...doc, ...patch, updatedAt: new Date().toISOString() };
  saveDocument(next);
  return next;
}

export function deleteDocument(id: string): void {
  writeAll(readAll().filter((d) => d.id !== id));
}

export function clearAllDocuments(): void {
  window.localStorage.removeItem(DOCS_KEY);
  window.dispatchEvent(new Event(EVENT));
}

export function getPreferences(): Preferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  return { ...DEFAULT_PREFS, ...safeParse<Partial<Preferences>>(window.localStorage.getItem(PREFS_KEY), {}) };
}

export function setPreferences(patch: Partial<Preferences>): Preferences {
  const next = { ...getPreferences(), ...patch };
  window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(EVENT));
  return next;
}

/** Subscribe to store changes in this tab and other tabs. */
export function subscribe(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === DOCS_KEY || e.key === PREFS_KEY) listener();
  };
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Humanized text for a section (falls back to the original). */
export function sectionOutput(doc: StoredDocument, sectionId: string): string {
  const s = doc.sections.find((x) => x.id === sectionId);
  return doc.result?.sectionTexts?.[sectionId] ?? s?.content ?? '';
}

/** Plain-text version of the whole document, with only the user's own headings. */
export function documentText(doc: StoredDocument, which: 'humanized' | 'original'): string {
  return doc.sections
    .map((s) => {
      const body = which === 'humanized' ? sectionOutput(doc, s.id) : s.content;
      return [s.headingInSource ? s.title : '', body].filter((x) => x && x.trim()).join('\n\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

export function countWords(text?: string | null): number {
  return text ? (text.trim().match(/\S+/g) || []).length : 0;
}
