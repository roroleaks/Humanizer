/**
 * Number preservation guard.
 *
 * Compares the SET of numeric values in the original and the rewrite, in both directions:
 * - missing: a value from the original no longer appears (e.g. 2019 -> 2021, 5 -> 15)
 * - added: a value appears that the original never contained (e.g. a fabricated "87%" or "[1]")
 *
 * Every numeral is extracted, including years, numbers >= 1000 without separators,
 * decimals with a leading dot (P = .04) and digits inside identifiers (FY2022, CO2).
 * Small numbers written as words ("five" <-> "5") are treated as equivalent.
 */

export interface NumberGuardResult {
  passed: boolean;
  missingNumbers: string[];
  addedNumbers: string[];
}

export interface NumberGuard {
  check(originalText: string, refinedText: string): NumberGuardResult;
}

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16',
  seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20', thirty: '30', forty: '40', fifty: '50',
  hundred: '100', thousand: '1000', first: '1', second: '2', third: '3', fourth: '4', fifth: '5',
  once: '1', twice: '2', single: '1', double: '2', dozen: '12', half: '0.5',
};

function normalizeToken(raw: string): string[] {
  let tok = raw;
  // Thousands separators: 1,248 / 410,000 / 1,000,000
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(tok)) {
    tok = tok.replace(/,/g, '');
  } else if (tok.includes(',')) {
    // A list such as "4,7" -> two numbers
    return tok.split(',').filter(Boolean).flatMap(normalizeToken);
  }
  if (tok.startsWith('.')) tok = '0' + tok;
  return [tok];
}

/** Extracts every numeric value as a normalized string (duplicates removed). */
export function extractNumbers(text: string): string[] {
  if (!text) return [];
  const found = new Set<string>();
  const matches = text.match(/\.?\d+(?:[.,]\d+)*/g) || [];
  for (const m of matches) {
    for (const n of normalizeToken(m)) found.add(n);
  }
  return Array.from(found);
}

function wordNumbers(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().match(/[a-z]+/g) || []) {
    if (NUMBER_WORDS[w]) out.add(NUMBER_WORDS[w]);
  }
  return out;
}

export class RegexNumberGuard implements NumberGuard {
  check(originalText: string, refinedText: string): NumberGuardResult {
    const orig = new Set(extractNumbers(originalText || ''));
    const ref = new Set(extractNumbers(refinedText || ''));
    const origWords = wordNumbers(originalText || '');
    const refWords = wordNumbers(refinedText || '');

    const missingNumbers = Array.from(orig).filter((n) => !ref.has(n) && !refWords.has(n));
    const addedNumbers = Array.from(ref).filter((n) => !orig.has(n) && !origWords.has(n));

    return {
      passed: missingNumbers.length === 0 && addedNumbers.length === 0,
      missingNumbers,
      addedNumbers,
    };
  }
}
