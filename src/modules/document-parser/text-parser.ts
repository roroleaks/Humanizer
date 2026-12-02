import {
  DocumentSection,
  ParsedDocument,
} from '@/contracts/document-section';
import { classifySectionHeading } from './section-classifier';
import { detectAndLogPromptInjection } from './security-guard';

export interface TextParseOptions {
  manuscriptId: string;
  text: string;
  title?: string;
  wordDensity?: number;
  maxPages?: number;
}

/**
 * Parses raw scientific text into structured sections.
 * Decomposes headings, estimates page count, enforces page limits,
 * and executes prompt-injection security checks.
 */
export async function parseText(options: TextParseOptions): Promise<ParsedDocument> {
  const {
    manuscriptId,
    text,
    title,
    wordDensity = parseInt(process.env.SH_PAGE_WORD_DENSITY || '500', 10),
    maxPages = parseInt(process.env.SH_MAX_PAGES || '15', 10),
  } = options;

  const normalizedText = text.replace(/\r\n/g, '\n').trim();


  // 2. Compute word count and page estimation early
  const words = normalizedText.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const estimatedPages = Math.max(1, Math.ceil(wordCount / wordDensity));

  // Authoritative page limit validation
  if (estimatedPages > maxPages) {
    throw new Error(
      `PAGE_LIMIT_EXCEEDED: Document contains approximately ${estimatedPages} pages (${wordCount} words), exceeding the maximum allowed limit of ${maxPages} pages.`
    );
  }

  // 3. Decompose text into sections
  const lines = normalizedText.split('\n');
  const sections: DocumentSection[] = [];
  let currentTitle = title?.trim() || 'Opening text';
  let currentFromHeading = false;
  let currentType = classifySectionHeading(currentTitle);
  let currentLines: string[] = [];
  let orderIndex = 0;
  let charTracker = 0;

  function flushSection(allowEmpty = false) {
    const content = currentLines.join('\n').trim();
    if (content.length > 0 || allowEmpty) {
      const charStart = charTracker;
      const charEnd = charStart + content.length;
      charTracker = charEnd + 2;

      // Detect table-like plain text patterns (multiple numbers or tabs)
      const likelyTable = /(\b\d+(\.\d+)?\b[\s\t]+){3,}/.test(content) || /\|.*\|.*\|/.test(content);

      sections.push({
        id: crypto.randomUUID(),
        type: currentType,
        title: currentTitle,
        order: orderIndex++,
        content,
        children: [],
        likelyTable,
        headingInSource: currentFromHeading,
        location: {
          sectionId: '',
          paragraphIndex: 0,
          charStart,
          charEnd,
        },
      });
      currentLines = [];
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (currentLines.length > 0) {
        currentLines.push('');
      }
      continue;
    }

    // Heuristics for section heading:
    // 1. Short line (< 80 characters)
    // 2. Either explicitly classified as known heading (not 'unknown')
    // 3. Or numbered heading (e.g., "1. Introduction", "2.1 Study Cohort", "IV. DISCUSSION")
    // 4. Or uppercase header (e.g. "METHODS", "RESULTS AND DISCUSSION")
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextBlank = i === lines.length - 1 || !lines[i + 1].trim();
    // Numbered or upper-case lines count as headings only when they stand alone, so list
    // items ("1. Smart task prioritization") and short emphatic lines stay in the body.
    const isNumberedHeading =
      prevBlank && nextBlank && /^((\d+(\.\d+)*)|([IVXLCDM]+))\.\s+[A-Z][\w\s\-:]{2,60}$/.test(trimmed) && !/[.!?]$/.test(trimmed);
    const isUppercaseHeading =
      prevBlank && /^[A-Z0-9\s\-:]{3,60}$/.test(trimmed) && trimmed === trimmed.toUpperCase() && /[A-Z]{3}/.test(trimmed);
    const classified = classifySectionHeading(trimmed);
    const isClassifiedHeading = classified !== 'unknown' && prevBlank && trimmed.split(/\s+/).length <= 6 && !/[.,;!?]$/.test(trimmed);

    const isHeading = trimmed.length < 80 && (isClassifiedHeading || isNumberedHeading || isUppercaseHeading);

    if (isHeading) {
      if (currentLines.length > 0) {
        flushSection();
      } else if (currentFromHeading) {
        // Two headings in a row: keep the first one as a heading-only section
        flushSection(true);
      }
      currentTitle = trimmed;
      currentFromHeading = true;
      currentType = isClassifiedHeading ? classified : classifySectionHeading(trimmed);
    } else {
      currentLines.push(rawLine);
    }
  }

  flushSection();

  if (sections.length === 0 && normalizedText.length > 0) {
    sections.push({
      id: crypto.randomUUID(),
      type: 'unknown',
      title: title || 'Full text',
      headingInSource: false,
      order: 0,
      content: normalizedText,
      children: [],
      location: {
        sectionId: '',
        paragraphIndex: 0,
        charStart: 0,
        charEnd: normalizedText.length,
      },
    });
  }

  // 4. Security check: Prompt injection detection on extracted sections
  for (const section of sections) {
    await detectAndLogPromptInjection(manuscriptId, section.content, `Text Section "${section.title}"`);
  }

  const detectedTitle = title || (sections[0]?.headingInSource ? sections[0]?.title : 'Untitled document');

  return {
    manuscriptId,
    sourceType: 'text',
    pageCount: estimatedPages,
    pageCountConfidence: 'estimated',
    sections,
    rawText: normalizedText,
    metadata: {
      title: detectedTitle,
      extractedAt: new Date().toISOString(),
      ocrUsed: false,
    },
  };
}
