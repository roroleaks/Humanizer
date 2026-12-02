import './setup-env';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { check, group, run } from './harness';
import { parseText } from '../src/modules/document-parser/text-parser';
import { parseDocx } from '../src/modules/document-parser/docx-parser';
import { parsePdf } from '../src/modules/document-parser/pdf-parser';
import { isRestrictedIp } from '../src/modules/document-parser/url-fetcher';
import { generateDocx } from '../src/modules/docx-exporter/docx-generator';

const fixtures = path.resolve(process.cwd(), 'tests/fixtures');

run('Parsers and export tests', async () => {
  group('Text parser (general-purpose input)');
  const social = '🚀 Exciting news!\n\n✅ Smart task prioritization\n✅ Built-in timer\n\n1. First step\n2. Second step\n\n#Productivity';
  const sp = await parseText({ manuscriptId: 'x', text: social });
  check(sp.sections.length === 1 && sp.sections[0].content.includes('1. First step\n2. Second step'), 'numbered list items stay in the body');
  check(sp.sections[0].headingInSource === false, 'generated section title is not marked as a heading');
  const essay = 'Introduction\n\nThe history of transit.\n\nCONCLUSION\n\nIt keeps changing.';
  const ep = await parseText({ manuscriptId: 'x', text: essay });
  check(ep.sections.map((s) => s.title).join('|') === 'Introduction|CONCLUSION', 'real headings are detected, including a heading on the first line', ep.sections.map((s) => s.title));
  check(ep.sections.every((s) => s.headingInSource), 'detected headings are marked as from the source');
  let threw = false;
  try {
    await parseText({ manuscriptId: 'x', text: 'word '.repeat(8000) });
  } catch (e: any) {
    threw = /PAGE_LIMIT_EXCEEDED/.test(e.message);
  }
  check(threw, 'over-long text rejected with PAGE_LIMIT_EXCEEDED');

  group('Binary parsers are stateless (HZ-05 / S3)');
  const tmpBefore = fs.readdirSync(os.tmpdir()).length;
  const dp = await parseDocx({ manuscriptId: 'docx-test', buffer: fs.readFileSync(path.join(fixtures, 'sample_synthetic.docx')) });
  check(dp.sections.length > 0 && dp.rawText.length > 50, 'DOCX parsed', dp.sections.length);
  const pp = await parsePdf({ manuscriptId: 'pdf-test', buffer: fs.readFileSync(path.join(fixtures, 'sample_synthetic.pdf')) });
  check(pp.sections.length > 0 && pp.rawText.length > 20, 'PDF parsed', pp.sections.length);
  check(!fs.existsSync(path.resolve('.storage')) && fs.readdirSync(os.tmpdir()).length <= tmpBefore + 1, 'no originals written to disk');

  group('SSRF guard');
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fd00::1', 'fe80::1', '224.0.0.1']) {
    check(isRestrictedIp(ip), `blocks ${ip}`);
  }
  for (const ip of ['93.184.216.34', '2606:4700::6810:85e5']) check(!isRestrictedIp(ip), `allows public ${ip}`);

  group('DOCX export');
  const buf = await generateDocx({
    title: 'Test',
    sections: [
      { id: 'a', title: 'Opening text', showHeading: false, content: 'Original A.' },
      { id: 'b', title: 'Results', showHeading: true, content: 'Original B.' },
    ],
    sectionTexts: { a: 'Humanized A line one.\nLine two.\n\nSecond paragraph.' },
  });
  check(buf.subarray(0, 2).toString() === 'PK', 'valid OOXML zip');
  const mammoth = await import('mammoth');
  const text = (await mammoth.extractRawText({ buffer: buf })).value;
  check(text.includes('Humanized A line one.') && text.includes('Second paragraph.'), 'humanized text exported');
  check(text.includes('Original B.'), 'sections without results fall back to original');
  check(text.includes('Results') && !text.includes('Opening text'), 'only real headings are exported');
  check(!/SCIENTIFIC HUMANIZER|PUBLICATION DRAFT/i.test(text), 'no banner text added to the user document');
});
