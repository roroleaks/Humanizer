/**
 * Humanization Engine Contracts
 *
 * Text profiles, intensity levels, chunk plans, integrity issues, streaming
 * progress events and the final result returned to the browser.
 * The engine is stateless: nothing here is persisted on the server.
 */

import { DocumentSectionType } from './document-section';
import { AIProviderName } from './ai-provider';

/**
 * Kind of writing being humanized. 'auto' lets the engine infer it from the text.
 */
export type TextProfile =
  | 'auto'
  | 'general'
  | 'academic'
  | 'scientific'
  | 'business'
  | 'personal'
  | 'creative'
  | 'social'
  | 'technical'
  | 'educational';

/** Backwards-compatible alias used throughout the codebase. */
export type ManuscriptStyleProfile = TextProfile;

/** How far the rewrite may move away from the original wording. */
export type RefinementIntensity = 'conservative' | 'standard' | 'high_impact';

/** Context passed alongside a chunk to preserve continuity. */
export interface DocumentSectionContext {
  manuscriptTitle?: string;
  sectionType: DocumentSectionType | string;
  sectionTitle?: string;
  /** Tail of the already-humanized previous chunk (for continuity only). */
  precedingSectionSummary?: string;
  /** Opening of the next chunk (for continuity only). */
  followingSectionSummary?: string;
}

/** A chunk of text scheduled for humanization. */
export interface RefinementChunkPlan {
  id: string;
  manuscriptId: string;
  sectionId: string;
  chunkIndex: number;
  paragraphIds: string[];
  originalText: string;
  wordCount: number;
  context: DocumentSectionContext;
  sharedReferenceMarkers: string[];
  /**
   * Separator used to join this chunk to the previous chunk of the same section.
   * '\n\n' between paragraphs, ' ' when an over-long paragraph had to be split.
   */
  joinBefore: string;
}

export type IntegrityIssueCode =
  | 'refusal_or_meta'
  | 'empty_output'
  | 'prompt_scaffolding'
  | 'truncated'
  | 'numbers_changed'
  | 'citations_changed'
  | 'quote_altered'
  | 'url_lost'
  | 'unchanged'
  | 'point_of_view_changed'
  | 'names_changed'
  | 'formatting_lost'
  | 'length_out_of_range'
  | 'new_evidence_claim'
  | 'negation_removed'
  | 'hedge_removed'
  | 'condition_removed';

/**
 * critical: the rewrite is rejected (retried once, then the original is kept).
 * major: retried once; if it persists the rewrite is kept with a visible warning.
 * minor: shown as a review note only.
 */
export type IssueSeverity = 'critical' | 'major' | 'minor';

export interface IntegrityIssue {
  code: IntegrityIssueCode;
  severity: IssueSeverity;
  message: string;
  details?: string[];
}

/**
 * Final state of a chunk:
 * - changed: humanized text accepted (may carry warnings)
 * - unchanged: the model returned the text as-is twice
 * - reverted: the rewrite would have changed facts or content, so the original was kept
 * - failed: no provider could process the chunk; the original is shown
 */
export type ChunkStatus = 'changed' | 'unchanged' | 'reverted' | 'failed';

/** Kept for UI compatibility. */
export interface RefinementFlag {
  type: IntegrityIssueCode;
  severity: IssueSeverity;
  message: string;
}

export interface RefinedParagraph {
  id: string;
  chunkIndex: number;
  sectionId: string;
  originalText: string;
  refinedText: string;
  joinBefore: string;
  status: ChunkStatus;
  changeLevel: 'unchanged' | 'minor' | 'major';
  flags: RefinementFlag[];
  attempts: number;
  providerUsed?: string;
  modelUsed?: string;
  error?: string;
}

export interface RefinementSummary {
  totalChunks: number;
  changed: number;
  unchanged: number;
  reverted: number;
  failed: number;
  warnings: number;
}

export interface RefinementResult {
  manuscriptId: string;
  jobId: string;
  refinedParagraphs: RefinedParagraph[];
  /** Humanized text per section, already joined in order. */
  sectionTexts: Record<string, string>;
  styleProfileUsed: TextProfile;
  /** Profile actually applied (resolved when 'auto' was requested). */
  resolvedProfile: TextProfile;
  intensityUsed: RefinementIntensity;
  providerName: string;
  modelUsed: string;
  summary: RefinementSummary;
  cancelled?: boolean;
  generatedAt: string; // ISO 8601
}

/** A section as sent by the browser for humanization. */
export interface HumanizeSectionInput {
  id: string;
  title: string;
  type?: string;
  content: string;
  /** Tables are passed through unchanged and never sent to the model. */
  isTable?: boolean;
}

export interface HumanizeRequest {
  documentId: string;
  title?: string;
  sections: HumanizeSectionInput[];
  profile: TextProfile;
  intensity: RefinementIntensity;
  primaryProvider?: AIProviderName;
}

/** Real-time events streamed to the browser (Server-Sent Events). */
export type RefinementProgressEvent =
  | { type: 'job_started'; jobId: string; totalChunks: number; resolvedProfile: TextProfile }
  | { type: 'chunk_started'; chunkId: string; chunkIndex: number; sectionId: string; attempt: number; providerName: AIProviderName; modelUsed: string }
  | { type: 'chunk_delta'; chunkId: string; delta: string; tokensSoFar: number }
  | { type: 'chunk_reset'; chunkId: string; chunkIndex: number; reason: string }
  | { type: 'chunk_completed'; chunk: RefinedParagraph }
  | { type: 'provider_failover'; chunkId: string; fromProvider: AIProviderName; toProvider: AIProviderName; reason: string }
  | { type: 'job_completed'; jobId: string; result: RefinementResult }
  | { type: 'job_failed'; jobId: string; reason: string };
