import { extractSentences } from './adjacent-summarizer';

/** Share of original sentences that do not appear verbatim in the rewrite (0..1). */
export function calculateSentenceChangeRatio(originalText: string, refinedText: string): number {
  const origSentences = extractSentences(originalText);
  const refSentences = new Set(extractSentences(refinedText));
  if (origSentences.length === 0) return 0;
  let changed = 0;
  for (const s of origSentences) if (!refSentences.has(s)) changed++;
  return changed / origSentences.length;
}
