import './setup-env';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { check, group, run } from './harness';
import { POST as humanize } from '../src/app/api/humanize/route';
import { POST as intakeText } from '../src/app/api/intake/text/route';
import { POST as exportDocx } from '../src/app/api/export/docx/route';
import { GET as providers } from '../src/app/api/providers/route';

const json = (url: string, body: unknown, ip = '203.0.113.5') =>
  new NextRequest(`http://localhost${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-real-ip': ip } });

run('API route tests', async () => {
  group('Stateless intake');
  const res = await intakeText(json('/api/intake/text', { text: 'Hello there.\n\nThis is a test paragraph with 2024 in it.' }));
  const data = await res.json();
  check(res.status === 200 && data.status === 'parsed' && data.document.sections.length === 1, 'text intake returns the parsed document', data);
  check(typeof data.document.id === 'string' && !('manuscriptId' in data), 'response carries the document itself, not a server id to fetch later');
  const tooLong = await intakeText(json('/api/intake/text', { text: 'word '.repeat(8000) }));
  check(tooLong.status === 422 && (await tooLong.json()).errors[0].code === 'PAGE_LIMIT_EXCEEDED', 'over-limit text returns 422 PAGE_LIMIT_EXCEEDED (HZ-17)');
  const empty = await intakeText(json('/api/intake/text', { text: '   ' }));
  check(empty.status === 400, 'empty text rejected with 400');
  check(!fs.existsSync(path.resolve('src/app/api/manuscripts')), 'manuscript list/read endpoints no longer exist (HZ-01)');

  group('Humanize endpoint guards (HZ-07)');
  const sections = [{ id: 's', title: 't', content: 'Some text to humanize today.' }];
  const noConsent = await humanize(json('/api/humanize', { sections }, '198.51.100.1'));
  check(noConsent.status === 403, 'consent is required');
  const big = await humanize(json('/api/humanize', { consent: true, sections: [{ id: 's', title: 't', content: 'word '.repeat(7600) }] }, '198.51.100.2'));
  check(big.status === 422, 'word limit enforced server-side');
  const none = await humanize(json('/api/humanize', { consent: true, sections: [] }, '198.51.100.3'));
  check(none.status === 400, 'empty request rejected');
  const tooMany = await humanize(json('/api/humanize', { consent: true, sections: Array.from({ length: 61 }, (_, i) => ({ id: `s${i}`, title: '', content: 'x' })) }, '198.51.100.4'));
  check(tooMany.status === 422, 'section count limited');
  const statuses: number[] = [];
  for (let i = 0; i < 10; i++) statuses.push((await humanize(json('/api/humanize', { consent: false, sections }, '198.51.100.9'))).status);
  check(statuses.includes(429), 'requests are rate limited per client', statuses);

  group('No provider configured');
  const sse = await humanize(json('/api/humanize', { consent: true, sections }, '198.51.100.10'));
  const body = await sse.text();
  check(sse.status === 200 && /job_failed/.test(body) && /No AI provider is configured/.test(body), 'clear error instead of fake output', body.slice(0, 300));

  group('Export endpoint');
  const ex = await exportDocx(json('/api/export/docx', { title: 'My doc', sections: [{ id: 'a', title: 'A', showHeading: false, content: 'Hi.' }], sectionTexts: { a: 'Hello.' } }));
  check(ex.status === 200 && /wordprocessingml/.test(ex.headers.get('content-type') || ''), 'returns a .docx');
  check(/my_doc_humanized\.docx/.test(ex.headers.get('content-disposition') || ''), 'sensible file name');

  group('Providers endpoint');
  const pv = await (await providers()).json();
  check(pv.providers.every((p: any) => p.configured === false) && pv.orchestration.primary === null, 'reports no configured providers honestly');
  check(pv.providers.find((p: any) => p.name === 'gemini').model === (process.env.SH_AI_GEMINI_DEFAULT_MODEL || 'gemini-3.5-flash-lite'), 'reports the actual model name');
});
