/**
 * DOCX exporter.
 *
 * Builds a clean Word document from the text the browser sends (stateless):
 * only the user's own headings and text are written; no banners or invented headings.
 */

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  Footer,
  PageNumber,
  HeadingLevel,
} from 'docx';
import { TableData, TableCell as ParsedTableCell } from '@/contracts/document-section';

const COLORS = {
  navy: '0F172A',
  slateDark: '1E293B',
  slateMuted: '64748B',
  borderGray: 'CBD5E1',
  white: 'FFFFFF',
};

const TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.borderGray },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.borderGray },
  left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: COLORS.borderGray },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
};

const CELL_MARGINS = { top: 100, bottom: 100, left: 140, right: 140 };

export interface ExportSection {
  id: string;
  title: string;
  /** Whether the title was a heading in the user's own document. */
  showHeading: boolean;
  content: string;
  tableData?: TableData | null;
}

export interface ExportRequest {
  title?: string;
  includeTitle?: boolean;
  sections: ExportSection[];
  /** Humanized text per section id. Sections without an entry use their original content. */
  sectionTexts?: Record<string, string>;
}

function textRuns(paragraph: string): TextRun[] {
  const lines = paragraph.split('\n');
  return lines.map(
    (line, idx) =>
      new TextRun({ text: line, font: 'Calibri', size: 24, color: COLORS.slateDark, break: idx > 0 ? 1 : undefined })
  );
}

export async function generateDocx(input: ExportRequest): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];

  if (input.includeTitle && input.title) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        spacing: { after: 240 },
        children: [new TextRun({ text: input.title, font: 'Calibri', size: 40, bold: true, color: COLORS.navy })],
      })
    );
  }

  for (const section of input.sections) {
    if (section.showHeading && section.title) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 280, after: 120 },
          children: [new TextRun({ text: section.title, font: 'Calibri', size: 30, bold: true, color: COLORS.navy })],
        })
      );
    }

    if (section.tableData && section.tableData.cells && section.tableData.cells.length > 0) {
      children.push(buildDocxTable(section.tableData));
      continue;
    }

    const text = input.sectionTexts?.[section.id] ?? section.content ?? '';
    for (const para of text.split(/\n\s*\n/)) {
      if (!para.trim()) continue;
      children.push(new Paragraph({ spacing: { after: 160, line: 288 }, children: textRuns(para.trim()) }));
    }
  }

  const doc = new Document({
    creator: 'Humanizer',
    title: input.title || 'Document',
    sections: [
      {
        properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: 'Page ', font: 'Calibri', size: 18, color: COLORS.slateMuted }),
                  new TextRun({ children: [PageNumber.CURRENT], font: 'Calibri', size: 18, color: COLORS.slateMuted }),
                  new TextRun({ text: ' of ', font: 'Calibri', size: 18, color: COLORS.slateMuted }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: 'Calibri', size: 18, color: COLORS.slateMuted }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return await Packer.toBuffer(doc);
}

function buildDocxTable(tableData: TableData): Table {
  const colCount = Math.max(...tableData.cells.map((r: ParsedTableCell[]) => r.length), 1);
  const colWidth = Math.floor(9500 / colCount);

  const tableRows: TableRow[] = tableData.cells.map((row: ParsedTableCell[], rIdx: number) => {
    const isHeaderRow = rIdx === 0 || row.some((c: ParsedTableCell) => c.headerScope !== null);

    return new TableRow({
      tableHeader: isHeaderRow,
      cantSplit: true,
      children: row.map((cell: ParsedTableCell) => {
        return new TableCell({
          width: { size: colWidth * (cell.colSpan || 1), type: WidthType.DXA },
          margins: CELL_MARGINS,
          shading: isHeaderRow ? { fill: COLORS.navy } : undefined,
          children: [
            new Paragraph({
              spacing: { before: 40, after: 40 },
              children: [
                new TextRun({
                  text: cell.text,
                  font: 'Calibri',
                  size: 19, // 9.5pt
                  bold: isHeaderRow,
                  color: isHeaderRow ? COLORS.white : COLORS.slateDark,
                }),
              ],
            }),
          ],
        });
      }),
    });
  });

  return new Table({
    width: { size: 9500, type: WidthType.DXA },
    borders: TABLE_BORDERS,
    rows: tableRows,
  });
}
