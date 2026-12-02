/**
 * Output validation for humanized text.
 *
 * 1. sanitizeOutput(): strips wrappers models sometimes add (prefaces, code fences, prompt tags).
 * 2. validateRewrite(): compares original and rewrite and returns integrity issues with a severity:
 *    - critical: rewrite rejected (retry once, then keep the original)
 *    - major: retry once, then keep the rewrite with a visible warning
 *    - minor: review note only
 */

import { IntegrityIssue, IntegrityIssueCode, IssueSeverity, RefinementIntensity } from '@/contracts/refinement';
import { RegexNumberGuard } from './number-guard';
import { findCliches } from './prompt-builder';

const guard = new RegexNumberGuard();

function words(t: string): number {
  return (t.trim().match(/\S+/g) || []).length;
}

function normWs(t: string): string {
  return t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------------------------
// Sanitizing

const SCAFFOLD_TAGS = /<\/?\s*(text|manuscript_chunk|rewritten_text|output|input)\s*>/gi;
const PREFACE = /^\s*(?:sure[,!.]?\s*)?(?:here(?:'s| is)\s+(?:the|a|your)\s+(?:re-?written|revised|refined|humani[sz]ed|edited|improved|updated)[^\n:]*:|(?:re-?written|revised|refined|humani[sz]ed|edited)\s+(?:text|version)\s*:)\s*\n+/i;

export function sanitizeOutput(raw: string, original: string): string {
  let out = (raw || '').replace(/\r\n/g, '\n');
  // Whole output wrapped in a code fence that the original did not have
  const fence = out.match(/^\s*```[a-zA-Z]*\n([\s\S]*?)\n```\s*$/);
  if (fence && !original.trim().startsWith('```')) out = fence[1];
  out = out.replace(SCAFFOLD_TAGS, '');
  out = out.replace(PREFACE, '');
  out = out.trim();
  // Whole output wrapped in quotes the original did not have
  if (/^["“][\s\S]*["”]$/.test(out) && !/^["“]/.test(original.trim()) && (out.match(/["“”]/g) || []).length === 2) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Extractors

const REFUSAL_OR_META = [
  /\bI (?:cannot|can't|can not|am unable to|'m unable to|won't) (?:process|refine|rewrite|help|assist|edit|comply)/i,
  /\bas an (?:AI|artificial intelligence|academic writing|language model)\b/i,
  /\bplease provide\b/i,
  /\b(?:the|this) (?:provided|input|original|given) text (?:does not|doesn't|is not|contains|appears)\b/i,
  /\bhere(?:'s| is) (?:the|a|your) (?:re-?written|revised|refined|humani[sz]ed|edited)\b/i,
  /\b(?:I have|I've) (?:rewritten|revised|refined|edited)\b/i,
  /\[(?:TASK|CONTEXT|OUTPUT|SECURITY BOUNDARY)\]/,
];

export function extractBracketCitations(t: string): string[] {
  return Array.from(new Set((t.match(/\[\s*\d+(?:\s*[-–,;]\s*\d+)*\s*\]/g) || []).map((c) => c.replace(/\s+/g, '').replace('–', '-'))));
}

export function extractAuthorYearCitations(t: string): string[] {
  const out = new Set<string>();
  for (const m of t.match(/\([^()]*[A-Za-z][^()]*\b(?:1[6-9]|20)\d{2}[a-z]?\b[^()]*\)/g) || []) {
    // Only parentheticals that look like citations: "Name, 2020", "Name et al., 2020", "Name & Name, 2021"
    if (/[A-Z][A-Za-z'’\-]+(?:\s+(?:et al\.?|and|&)\s*[A-Za-z'’\-]*)*,?\s+(?:1[6-9]|20)\d{2}/.test(m)) out.add(normWs(m));
  }
  return Array.from(out);
}

export function extractQuotes(t: string): string[] {
  const out: string[] = [];
  for (const m of t.matchAll(/"([^"\n]{3,})"|“([^”\n]{3,})”/g)) {
    const q = normWs(m[1] || m[2] || '');
    if (q.split(' ').length >= 3) out.push(q);
  }
  return out;
}

export function extractUrls(t: string): string[] {
  return Array.from(new Set((t.match(/\bhttps?:\/\/[^\s)>\]]+|\bwww\.[^\s)>\]]+/gi) || []).map((u) => u.replace(/[.,;:!?]+$/, ''))));
}

const count = (t: string, re: RegExp) => (t.match(re) || []).length;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/gu;
const HASHTAG = /(?:^|\s)#[A-Za-z]\w*/g;
const MENTION = /(?:^|\s)@[A-Za-z0-9_]{2,}/g;
const LIST_LINE = /^\s*(?:[-*•▪◦✅✔☑➤→]|\d+[.)])\s+/gm;
const TABLE_LINE = /^\s*\|.*\|\s*$/gm;
const NEGATION = /\b(?:not|no|never|none|nothing|neither|nor|without|cannot)\b|n't\b/gi;
const HEDGE = /\b(?:may|might|could|possibly|perhaps|suggests?|suggested|likely|unlikely|appears?|seems?|approximately|roughly|estimated|potentially|probably)\b/gi;
const ASSOCIATION = /\b(?:associated|association|associations|correlated|correlation|correlates|linked)\b/gi;
const CONDITION = /\b(?:if|unless|provided that|only when|whether)\b/gi;
const FIRST_PERSON = /\b(?:I|me|my|mine|myself|we|us|our|ours|ourselves)\b|\bI'(?:m|ve|d|ll)\b/g;
const EVIDENCE = /\b(?:stud(?:y|ies) (?:show|shows|suggest|suggests|indicate|indicates|found|confirm)|research (?:shows|suggests|indicates|has shown|confirms)|evidence (?:shows|suggests|indicates)|empirical(?:ly)?|according to (?:experts|research|studies|data)|data (?:show|shows|suggest|suggests|indicate)|(?:scientists|experts) (?:say|agree|believe)|proven|clinically proven|statistically)\b/gi;

const paragraphs = (t: string) => t.split(/\n\s*\n/).filter((p) => p.trim()).length;

const NOT_NAMES = /^(I|I'm|The|A|An|And|But|Or|In|On|At|As|It|This|That|These|Those|We|They|He|She|You|Our|My|Its|Their|For|From|With|To|Of|If|When|While|However|Although|So|Yet|Then|There|Here|What|Why|How|Who|Each|Every|Some|Many|Most|All|No|Not|One|Two|After|Before|Because|During|Today|Overall|First|Finally)$/;

/**
 * Likely proper names: capitalized words in the middle of a sentence, plus sentence-initial
 * capitalized words that recur (2+ times) and never appear in lowercase (e.g. a character's name).
 */
export function extractProperNames(t: string): string[] {
  const out = new Set<string>();
  const initial = new Map<string, number>();
  const clean = (tok: string) => tok.replace(/^[("'“‘[]+|[)"'”’\],.;:!?]+$/g, '').replace(/['’]s$/, '');
  for (const sentence of t.split(/(?<=[.!?:;])\s+|\n+/)) {
    const tokens = sentence.trim().split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      const tok = clean(tokens[i]);
      if (!/^[A-Z][a-zA-Z\-]{1,}$/.test(tok) || NOT_NAMES.test(tok)) continue;
      if (i === 0) initial.set(tok, (initial.get(tok) || 0) + 1);
      else out.add(tok);
    }
  }
  initial.forEach((n, tok) => {
    if (n >= 2 && !new RegExp(`\\b${tok.toLowerCase()}\\b`).test(t)) out.add(tok);
  });
  return Array.from(out);
}

// ---------------------------------------------------------------------------------------------

export interface ValidationOptions {
  intensity: RefinementIntensity;
  finishReason?: string;
}

function issue(code: IntegrityIssueCode, severity: IssueSeverity, message: string, details?: string[]): IntegrityIssue {
  return { code, severity, message, details: details && details.length ? details.slice(0, 12) : undefined };
}

export function validateRewrite(original: string, rewrite: string, opts: ValidationOptions): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const o = original || '';
  const r = rewrite || '';

  if (!r.trim()) {
    return [issue('empty_output', 'critical', 'The AI model returned no text.')];
  }
  if (opts.finishReason && /^(length|max_tokens|MAX_TOKENS)$/i.test(opts.finishReason)) {
    issues.push(issue('truncated', 'critical', 'The AI output was cut off before the end of the text.'));
  }
  for (const re of REFUSAL_OR_META) {
    if (re.test(r) && !re.test(o)) {
      issues.push(issue('refusal_or_meta', 'critical', 'The AI model replied with commentary or a refusal instead of rewritten text.'));
      break;
    }
  }
  if (/<\/?\s*(text|manuscript_chunk)\s*>|\[(TASK|CONTEXT|OUTPUT)\]/i.test(r)) {
    issues.push(issue('prompt_scaffolding', 'critical', 'Prompt markup leaked into the output.'));
  }

  // Facts
  const nums = guard.check(o, r);
  if (!nums.passed) {
    const details = [
      ...nums.missingNumbers.map((n) => `missing: ${n}`),
      ...nums.addedNumbers.map((n) => `added: ${n}`),
    ];
    issues.push(issue('numbers_changed', 'critical', 'Numbers, dates or amounts were changed, removed or added.', details));
  }
  const ob = extractBracketCitations(o), rb = extractBracketCitations(r);
  const oa = extractAuthorYearCitations(o), ra = extractAuthorYearCitations(r);
  const lostCit = [...ob.filter((c) => !rb.includes(c)), ...oa.filter((c) => !normWs(r).includes(c))];
  const addedCit = [...rb.filter((c) => !ob.includes(c)), ...ra.filter((c) => !normWs(o).includes(c))];
  if (lostCit.length || addedCit.length) {
    issues.push(issue('citations_changed', 'critical', 'Citations or references were removed, altered or invented.', [
      ...lostCit.map((c) => `missing: ${c}`), ...addedCit.map((c) => `added: ${c}`),
    ]));
  }
  const nr = normWs(r);
  const lostQuotes = extractQuotes(o).filter((q) => !nr.includes(q));
  if (lostQuotes.length) {
    issues.push(issue('quote_altered', 'critical', 'A quotation was not reproduced word for word.', lostQuotes));
  }
  const lostUrls = extractUrls(o).filter((u) => !r.includes(u));
  if (lostUrls.length) issues.push(issue('url_lost', 'critical', 'A link was removed or changed.', lostUrls));

  // Content and voice
  const wo = words(o), wr = words(r);
  if (wo >= 30) {
    const ratio = wr / wo;
    if (ratio < 0.3 || ratio > 2.5) {
      issues.push(issue('length_out_of_range', 'critical', `Output length is ${Math.round(ratio * 100)}% of the original, which suggests content was lost or invented.`));
    } else if (ratio < 0.55 || ratio > 1.7) {
      issues.push(issue('length_out_of_range', 'major', `Output length changed substantially (${Math.round(ratio * 100)}% of the original).`));
    }
  }
  if (normWs(o) === normWs(r)) {
    issues.push(issue('unchanged', opts.intensity === 'conservative' ? 'minor' : 'major', 'The text came back unchanged.'));
  }
  const fpO = count(o, FIRST_PERSON), fpR = count(r, FIRST_PERSON);
  if (fpO >= 2 && fpR < Math.ceil(fpO * 0.4)) {
    issues.push(issue('point_of_view_changed', 'major', "The author's first-person voice was removed."));
  }
  const lostNames = extractProperNames(o).filter((n) => !new RegExp(`\\b${n.replace(/[-]/g, '\\-')}\\b`).test(r));
  if (lostNames.length) {
    issues.push(issue('names_changed', 'major', 'Names, places or other proper nouns were dropped or replaced.', lostNames));
  }
  const evO = new Set((o.match(EVIDENCE) || []).map((e) => e.toLowerCase()));
  const newEvidence = Array.from(new Set((r.match(EVIDENCE) || []).map((e) => e.toLowerCase()))).filter((e) => !evO.has(e));
  if (newEvidence.length) {
    issues.push(issue('new_evidence_claim', 'major', 'The rewrite refers to evidence or research the original did not mention.', newEvidence));
  }

  // Formatting
  const fmt: string[] = [];
  if (count(r, EMOJI) < count(o, EMOJI)) fmt.push(`emoji ${count(o, EMOJI)} → ${count(r, EMOJI)}`);
  if (count(r, HASHTAG) < count(o, HASHTAG)) fmt.push(`hashtags ${count(o, HASHTAG)} → ${count(r, HASHTAG)}`);
  if (count(r, MENTION) < count(o, MENTION)) fmt.push(`mentions ${count(o, MENTION)} → ${count(r, MENTION)}`);
  if (count(o, LIST_LINE) > 0 && count(r, LIST_LINE) < count(o, LIST_LINE)) fmt.push(`list items ${count(o, LIST_LINE)} → ${count(r, LIST_LINE)}`);
  if (count(r, TABLE_LINE) !== count(o, TABLE_LINE)) fmt.push(`table rows ${count(o, TABLE_LINE)} → ${count(r, TABLE_LINE)}`);
  if (paragraphs(o) !== paragraphs(r)) fmt.push(`paragraphs ${paragraphs(o)} → ${paragraphs(r)}`);
  if (fmt.length) issues.push(issue('formatting_lost', 'major', 'Formatting or structure changed.', fmt));

  // Meaning-risk notes
  const neg = count(o, NEGATION) - count(r, NEGATION);
  if (neg > 0) issues.push(issue('negation_removed', 'minor', `${neg} negation word(s) fewer than the original. Check that no statement was reversed.`));
  const hedge = count(o, HEDGE) - count(r, HEDGE);
  if (hedge > 0) issues.push(issue('hedge_removed', 'minor', `${hedge} qualifier(s) such as "may" or "suggests" were removed. Check that claims were not overstated.`));
  const assoc = count(o, ASSOCIATION) - count(r, ASSOCIATION);
  if (assoc > 0) issues.push(issue('hedge_removed', 'major', 'Wording such as "associated with" or "linked to" was removed. Check that a correlation was not turned into a cause.'));
  const cond = count(o, CONDITION) - count(r, CONDITION);
  if (cond > 0) issues.push(issue('condition_removed', 'minor', `${cond} conditional word(s) such as "if" or "unless" were removed. Check the logic.`));

  return issues;
}

export function worstSeverity(issues: IntegrityIssue[]): IssueSeverity | null {
  if (issues.some((i) => i.severity === 'critical')) return 'critical';
  if (issues.some((i) => i.severity === 'major')) return 'major';
  if (issues.some((i) => i.severity === 'minor')) return 'minor';
  return null;
}

/** Builds the corrective instruction for the single retry. */
export function buildRetryNote(issues: IntegrityIssue[], original = ''): string {
  const notes: string[] = [];
  for (const i of issues) {
    if (i.severity === 'minor') continue;
    switch (i.code) {
      case 'unchanged':
        {
          const cliches = findCliches(original);
          notes.push(
            'Your previous answer returned the text unchanged. Rewrite it so it reads naturally: vary the sentence rhythm and replace stiff or stock wording with plain, specific language, while keeping every fact, number, name and quotation exactly.' +
              (cliches.length ? ` Replace these stock phrases: ${cliches.map((c) => `"${c}"`).join(', ')}.` : '')
          );
        }
        break;
      case 'refusal_or_meta':
        notes.push('Do not comment on the text or refuse. Any kind of writing is valid. Output only the rewritten text.');
        break;
      case 'numbers_changed':
      case 'citations_changed':
      case 'quote_altered':
      case 'url_lost':
        notes.push(`${i.message} Keep these exactly as in the original and add none: ${(i.details || []).join('; ')}.`);
        break;
      case 'point_of_view_changed':
        notes.push('Keep the author\'s first-person voice ("I", "my", "we").');
        break;
      case 'names_changed':
        notes.push(`Keep these names exactly: ${(i.details || []).join(', ')}.`);
        break;
      case 'new_evidence_claim':
        notes.push(`Do not refer to research, studies or evidence that the original does not mention (${(i.details || []).join(', ')}).`);
        break;
      case 'formatting_lost':
        notes.push(`Keep the original formatting exactly (${(i.details || []).join('; ')}).`);
        break;
      case 'length_out_of_range':
        notes.push('Keep all of the content; do not drop or add material.');
        break;
      default:
        notes.push(i.message);
    }
  }
  return Array.from(new Set(notes)).join(' ');
}
