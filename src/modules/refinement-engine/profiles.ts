/**
 * Text profiles for the humanizer.
 * Each profile describes the register to keep, not a register to impose.
 */

import { RefinementIntensity, TextProfile } from '@/contracts/refinement';

export interface ProfileDefinition {
  value: TextProfile;
  label: string;
  description: string;
  /** Guidance injected into the system prompt. */
  guidance: string;
}

export const PROFILES: ProfileDefinition[] = [
  {
    value: 'auto',
    label: 'Auto-detect',
    description: 'Infers the kind of writing and keeps its natural register.',
    guidance: 'Identify what kind of writing this is (for example an email, essay, story, post, article or report) and edit it the way a skilled human writer of that kind of text would. Keep its existing register and audience.',
  },
  {
    value: 'general',
    label: 'General article or essay',
    description: 'Blog posts, articles, essays and everyday prose.',
    guidance: 'General nonfiction for a broad audience. Clear, direct, conversational-but-competent prose. Prefer concrete wording to abstract nouns.',
  },
  {
    value: 'academic',
    label: 'Academic writing',
    description: 'Essays, commentary and coursework with an academic tone.',
    guidance: 'Academic prose. Precise and measured, but readable: favour plain verbs over nominalisations and avoid inflated vocabulary. Keep every claim at exactly the strength the author gave it.',
  },
  {
    value: 'scientific',
    label: 'Scientific or research text',
    description: 'Abstracts, papers and reports with data, statistics and references.',
    guidance: 'Scientific writing. Keep technical terms, units, statistical results, abbreviations, structured labels (such as "Methods:") and reference markers exactly as written. Improve flow only; never change what was measured, found or concluded.',
  },
  {
    value: 'business',
    label: 'Business or professional',
    description: 'Emails, memos, proposals and workplace communication.',
    guidance: 'Professional communication. Polite, concise and natural; cut stock phrases ("I hope this email finds you well", "please do not hesitate") only if a natural alternative keeps the courtesy. Keep subject lines, greetings, sign-offs, names, titles, dates and amounts.',
  },
  {
    value: 'personal',
    label: 'Personal or reflective',
    description: 'Personal essays, reflections, statements and memoir.',
    guidance: "Personal writing in the author's own voice. Keep first person and the author's feelings, memories and modesty. Make it sound like a real person talking honestly, not like a report about a person.",
  },
  {
    value: 'creative',
    label: 'Story or narrative',
    description: 'Fiction, narrative non-fiction and descriptive writing.',
    guidance: 'Narrative writing. Keep characters, names, point of view, tense, events and their order. Favour vivid, specific, sensory language over clichés; vary rhythm. Never turn narration into analysis.',
  },
  {
    value: 'social',
    label: 'Social media post',
    description: 'Posts, announcements and short-form content.',
    guidance: 'Short-form social content. Keep it punchy and conversational. Keep every emoji, hashtag, @mention, link, line break, list marker and call to action exactly where it is; reduce hype words rather than adding them.',
  },
  {
    value: 'technical',
    label: 'Technical explanation',
    description: 'Documentation, how-tos and technical explainers.',
    guidance: 'Technical explanation. Keep terminology, code, commands, configuration values, headers and identifiers exactly as written (including their formatting). Aim for clear, direct sentences that a practitioner would write.',
  },
  {
    value: 'educational',
    label: 'Educational content',
    description: 'Lessons, study material and explainers for learners.',
    guidance: 'Educational material. Keep the reading level accessible for learners; do not introduce jargon that the original did not use. Keep definitions, formulas and examples exactly.',
  },
];

export const INTENSITIES: Array<{ value: RefinementIntensity; label: string; description: string; guidance: string; temperature: number }> = [
  {
    value: 'conservative',
    label: 'Light touch',
    description: 'Fixes stiff or robotic phrasing; keeps most sentences as they are.',
    guidance: 'LIGHT TOUCH: Keep most sentences and the overall structure. Fix only what sounds stiff, repetitive, wordy or machine-written. Small, targeted edits.',
    temperature: 0.4,
  },
  {
    value: 'standard',
    label: 'Balanced',
    description: 'Rewrites sentences for natural flow while keeping the structure.',
    guidance: 'BALANCED: Rewrite sentences freely for natural flow and rhythm, but keep the paragraph structure and the order of ideas.',
    temperature: 0.6,
  },
  {
    value: 'high_impact',
    label: 'Thorough rewrite',
    description: 'Restructures sentences and transitions for the most natural result.',
    guidance: 'THOROUGH: You may restructure sentences, merge or split them, and reorder clauses within a paragraph to make the writing sound genuinely human. Keep paragraph boundaries and every idea.',
    temperature: 0.75,
  },
];

export function getProfile(value: string | undefined): ProfileDefinition {
  return PROFILES.find((p) => p.value === value) || PROFILES[0];
}

export function getIntensity(value: string | undefined) {
  return INTENSITIES.find((i) => i.value === value) || INTENSITIES[1];
}

const LEGACY_PROFILE_MAP: Record<string, TextProfile> = {
  original_research: 'scientific',
  systematic_review: 'scientific',
  meta_analysis: 'scientific',
  research_letter: 'scientific',
  case_report: 'scientific',
  narrative_review: 'academic',
  clinical_commentary: 'academic',
};

/** Accepts new profile names and the legacy scientific profile names. */
export function normalizeProfile(value: unknown): TextProfile {
  if (typeof value !== 'string') return 'auto';
  if (PROFILES.some((p) => p.value === value)) return value as TextProfile;
  return LEGACY_PROFILE_MAP[value] || 'auto';
}

export function normalizeIntensity(value: unknown): RefinementIntensity {
  return value === 'conservative' || value === 'high_impact' ? value : 'standard';
}

/**
 * Lightweight, deterministic genre detection used when profile = 'auto'.
 * Only strong signals switch the profile; otherwise the prompt asks the model
 * to keep the text's existing register.
 */
export function detectProfile(text: string): TextProfile {
  const t = text || '';
  const words = t.split(/\s+/).filter(Boolean).length || 1;
  const emoji = (t.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || []).length;
  const hashtags = (t.match(/(^|\s)#[A-Za-z]\w+/g) || []).length;
  if (hashtags >= 2 || (emoji >= 2 && words < 400)) return 'social';
  if (/^\s*(subject|re|fwd?):/im.test(t) || /^(dear|hi|hello)\b[^\n]{0,60},?\s*$/im.test(t) || /\n(best regards|kind regards|sincerely|regards|cheers),?\s*\n/i.test(t)) return 'business';
  const sciSignals = [/\b95%\s*CI\b/i, /\bP\s*[<=>]\s*\.?\d/, /\bet al\.?/, /^\s*(background|methods|results|conclusions?)\s*:/im, /\[\d+(?:[-–,]\s*\d+)*\]/, /\b(randomi[sz]ed|cohort|participants|statistically)\b/i];
  if (sciSignals.filter((r) => r.test(t)).length >= 2) return 'scientific';
  if (/```|`[^`]+`|\b(function|const|HTTP|API|JSON|server|cache|endpoint|header)\b/.test(t) && (t.match(/\b(function|const|HTTP|API|JSON|server|cache|endpoint|header|CDN|TTL)\b/g) || []).length >= 3) return 'technical';
  const firstPerson = (t.match(/\b(I|my|me|I'm|I've|myself)\b/g) || []).length;
  if (firstPerson / words > 0.025) return 'personal';
  return 'auto';
}
