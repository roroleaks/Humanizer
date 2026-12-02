/**
 * Manuscript Core Domain Contracts
 * 
 * Defines the central manuscript entity, lifecycle states, storage records,
 * intake response models, and high-level query summaries.
 */

import { ParsedDocument } from './document-section';
import { ProtectedInventory, ValidationReport } from './scientific-integrity';
import { ManuscriptStyleProfile, RefinementResult } from './refinement';

/**
 * Lifecycle states of an academic manuscript in the processing pipeline.
 */
export type ManuscriptStatus =
  | 'uploaded'
  | 'intake'
  | 'parsed'
  | 'inventory_extracted'
  | 'profiled'
  | 'refining'
  | 'refined'
  | 'validating'
  | 'validated'
  | 'ready'
  | 'exported'
  | 'completed'
  | 'failed';

/**
 * Core manuscript entity stored in the database.
 */
export interface Manuscript {
  id: string;
  title: string;
  authors: string[];
  status: ManuscriptStatus;
  sourceType: 'docx' | 'pdf' | 'url' | 'text';
  originalFilePath?: string;
  revisedFilePath?: string;
  pageCount: number;
  wordCountOriginal: number;
  wordCountRevised?: number;
  styleProfile: ManuscriptStyleProfile;
  parsedDocument?: ParsedDocument;
  protectedInventory?: ProtectedInventory;
  refinementResult?: RefinementResult;
  validationReport?: ValidationReport;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

/**
 * Compact summary for manuscript dashboard and history listings.
 */
export interface ManuscriptSummary {
  id: string;
  title: string;
  status: ManuscriptStatus;
  sourceType: 'docx' | 'pdf' | 'url' | 'text';
  pageCount: number;
  pageCountConfidence?: 'verified' | 'estimated';
  wordCount?: number;
  validationStatus?: 'PASS' | 'WARNING' | 'FAIL';
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

export interface ManuscriptWithRelations {
  id: string;
  title: string;
  status: string;
  sourceType: string;
  sourceUrl?: string;
  originalFilename?: string;
  pageCount: number;
  pageCountConfidence: string;
  wordCount: number;
  ocrUsed: boolean;
  styleProfile: string;
  primaryProvider?: string;
  refinementConsentAt?: string;
  createdAt: string;
  updatedAt: string;
  sections: Array<{
    id: string;
    manuscriptId: string;
    parentId?: string;
    type: string;
    title: string;
    orderIndex: number;
    content: string;
    tableData?: any;
    rawHtml?: string;
    charCount: number;
    createdAt: string;
  }>;
  metadata?: Array<{
    id: string;
    manuscriptId: string;
    key: string;
    value: string;
    createdAt: string;
  }>;
}

/**
 * Standard intake error descriptor returned when document processing halts.
 */
export interface IntakeError {
  code: string; // e.g., 'PAGE_LIMIT_EXCEEDED', 'SSRF_BLOCKED', 'UNSUPPORTED_TYPE', 'PARSE_FAILED'
  message: string; // User-facing, no internal file paths
  field?: string;
}

/**
 * Standard server response for document intake operations.
 * Returns metadata and processing diagnostics; never reflects manuscript body text.
 */
/** A section of a parsed document, as returned to (and stored by) the browser. */
export interface DocumentSectionRecord {
  id: string;
  title: string;
  type: string;
  order: number;
  content: string;
  /** True when the title is a real heading in the user's text (exported as a heading). */
  headingInSource: boolean;
  tableData?: any;
}

/** A parsed document. The server returns it and keeps no copy. */
export interface IntakeDocument {
  id: string;
  title: string;
  sourceType: 'docx' | 'pdf' | 'url' | 'text';
  sourceUrl?: string;
  originalFilename?: string;
  pageCount: number;
  pageCountConfidence: 'verified' | 'estimated';
  wordCount: number;
  ocrUsed: boolean;
  createdAt: string;
  sections: DocumentSectionRecord[];
}

export interface IntakeResponse {
  status: 'parsed' | 'failed';
  document?: IntakeDocument;
  /** Non-blocking notices, e.g. instructions detected inside the text. */
  warnings?: string[];
  errors?: IntakeError[];
}
