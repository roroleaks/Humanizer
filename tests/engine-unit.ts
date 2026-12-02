import './setup-env';
import { check, group, run } from './harness';
import { RegexNumberGuard, extractNumbers } from '../src/modules/refinement-engine/number-guard';
import { sanitizeOutput, validateRewrite, extractProperNames, buildRetryNote } from '../src/modules/refinement-engine/output-validator';
import { buildSystemPrompt, buildUserPrompt } from '../src/modules/refinement-engine/prompt-builder';
import { detectProfile, normalizeProfile, PROFILES } from '../src/modules/refinement-engine/profiles';
import { planChunks } from '../src/modules/refinement-engine/refinement-engine';
import { SemanticChunker, countWords } from '../src/modules/refinement-engine/chunker';

const codes = (o: string, r: string, intensity: any = 'standard') => validateRewrite(o, r, { intensity }).map((i) => `${i.code}:${i.severity}`);
const has = (list: string[], code: string, sev?: string) => list.some((c) => c === (sev ? `${code}:${sev}` : c) && c.startsWith(code + ':'));

run('Engine unit tests', () => {
  group('Number guard (audit HZ-11)');
  const g = new RegexNumberGuard();
  check(extractNumbers('In 2024 revenue was 15000 and 410000 residents; 1,248 people.').sort().join() === ['1248', '15000', '2024', '410000'].join(), 'extracts years and numbers >= 1000 without separators', extractNumbers('In 2024 revenue was 15000 and 410000 residents; 1,248 people.'));
  check(!g.check('The study began in 2019.', 'The study began in 2021.').passed, 'detects a changed year (2019 -> 2021)');
  check(!g.check('Only 5 patients relapsed.', 'Only 15 patients relapsed.').passed, 'detects 5 -> 15 (no substring false negative)');
  check(g.check('Most residents agreed.', 'Most residents (87%) agreed [1].').addedNumbers.length === 2, 'detects fabricated numbers (87%, [1])');
  check(!g.check('It cost $4.2 million.', 'It cost $4.5 million.').passed, 'detects changed currency amount');
  check(!g.check('P = .04', 'P = .4').passed, 'detects changed P value');
  check(g.check('P < .001', 'P < 0.001').passed, 'treats .001 and 0.001 as equal');
  check(g.check('It rose from 1,248 to 2,000.', 'It rose from 1248 to 2000.').passed, 'ignores thousands separators');
  check(g.check('Five nights of restriction.', '5 nights of restriction.').passed, 'accepts number words vs digits');
  check(g.check('Ranges 5.1-11.7 and 31–63.', 'Ranges 5.1 to 11.7 and 31-63.').passed, 'accepts reformatted ranges');

  group('Output sanitizing');
  check(sanitizeOutput('<manuscript_chunk>\nHello world.\n</manuscript_chunk>', 'Hi world.') === 'Hello world.', 'strips leaked <manuscript_chunk> tags (HZ-09)');
  check(sanitizeOutput("Here's the rewritten text:\n\nHello there.", 'Hi there.') === 'Hello there.', 'strips prefaces');
  check(sanitizeOutput('```\nHello.\n```', 'Hi.') === 'Hello.', 'strips wrapping code fences');
  check(sanitizeOutput('"Hello there."', 'Hi there.') === 'Hello there.', 'strips wrapping quotes the original lacked');

  group('Validator: critical issues (HZ-02/03/12)');
  const promo = 'We are thrilled to launch FocusFlow, a free app for iOS and Android. Download it now and stay focused all day long, every day.';
  const refusal = 'The input text provided does not contain academic research manuscript content. As an academic writing intelligence engine, I cannot process or refine non-scientific promotional text. Please provide an authentic manuscript.';
  check(has(codes(promo, refusal), 'refusal_or_meta', 'critical'), 'refusal detected as critical');
  check(has(codes('The lighthouse stood on the cliff and Emma climbed it.', 'The lighthouse stood on the cliff, and Emma climbed it [1].'), 'citations_changed', 'critical'), 'fabricated [1] citation is critical');
  check(has(codes('As Raman put it, "We did not expect the reminders to matter this much."', 'Raman said, "We never expected reminders to matter so much."'), 'quote_altered', 'critical'), 'altered quotation is critical');
  check(has(codes('See https://example.com/a for details.', 'See the website for details.'), 'url_lost', 'critical'), 'lost URL is critical');
  check(has(codes('', ''), 'empty_output') || has(validateRewrite('Some text here.', '', { intensity: 'standard' }).map((i) => `${i.code}:${i.severity}`), 'empty_output', 'critical'), 'empty output is critical');

  group('Validator: major issues');
  const essay = 'I grew up by the sea. When I moved to the city, I missed it. I learned that home is a feeling I carry with me.';
  const depersonalized = 'Early life by the sea fostered a connection. Relocation to the city produced displacement. Residence is an internalized psychological state.';
  check(has(codes(essay, depersonalized), 'point_of_view_changed', 'major'), 'lost first-person voice is major');
  check(has(codes('Emma climbed the stairs. Emma felt the cold wind.', 'The subject climbed the stairs. The subject felt the cold wind.'), 'names_changed', 'major'), 'replaced name (Emma -> the subject) is major');
  check(has(codes('Phones distract students in class.', 'Empirical observations suggest phones distract students.'), 'new_evidence_claim', 'major'), 'invented evidence claim is major');
  check(has(codes('Big news! 🎉\n\n✅ Fast\n✅ Free\n\n#Launch #App', 'Big news. It is fast and free.'), 'formatting_lost', 'major'), 'lost emoji/list/hashtags is major');
  check(has(codes('Same text stays here for testing purposes today.', 'Same text stays here for testing purposes today.'), 'unchanged', 'major'), 'unchanged output is major at standard intensity');
  check(has(codes('Same text stays here for testing purposes today.', 'Same text stays here for testing purposes today.', 'conservative'), 'unchanged', 'minor'), 'unchanged output is only minor at light-touch intensity');

  group('Validator: review notes');
  check(has(codes('The intervention may reduce dropout.', 'The intervention reduces dropout.'), 'hedge_removed', 'minor'), 'removed hedge noted');
  check(codes('Sleep deprivation has been associated with impaired performance.', 'Sleep deprivation impairs performance.').some((c) => c.startsWith('hedge_removed')), 'association turned into causation is noted (acceptance T03)');
  check(has(codes('The drug did not reduce mortality.', 'The drug reduced mortality.'), 'negation_removed', 'minor'), 'removed negation noted');
  check(has(codes('If the project finishes on time, 410 people benefit.', 'When the project finishes on time, 410 people benefit.'), 'condition_removed', 'minor'), 'removed condition noted');
  check(codes('Furthermore, remote work offers many benefits to workers.', 'Remote work offers workers plenty of benefits.').length === 0, 'clean natural rewrite passes with no issues');
  check(extractProperNames('In 1863 the Metropolitan Railway opened in London.').includes('London'), 'proper-name extraction finds mid-sentence names');
  check(extractProperNames('However, it rained. However, we left. The end.').length === 0, 'repeated stock sentence openers are not treated as names');

  group('Prompt (HZ-04/10)');
  const sys = buildSystemPrompt('personal', 'standard');
  const user = buildUserPrompt({ text: 'UNIQUE_TEXT_MARKER here.' });
  check(!sys.includes('UNIQUE_TEXT_MARKER') && user.split('UNIQUE_TEXT_MARKER').length === 2, 'text is sent exactly once, only in the user message');
  check(!/scientific manuscript|peer-reviewed/i.test(buildSystemPrompt('general', 'standard')), 'general profile prompt is not scientific');
  check(/never refuse/i.test(sys) && /NEVER add a citation/.test(sys), 'prompt forbids refusals and invented citations');
  check(/first person/i.test(sys), 'personal profile asks to keep first person');
  check(!/and flag it/i.test(sys), 'no contradictory "flag it" instruction');
  check(user.includes('<text>') && user.includes('</text>'), 'text is delimited');

  check(/breathtaking/.test(buildRetryNote([{ code: 'unchanged', severity: 'major', message: 'x' }], 'A breathtaking view.')), 'unchanged retry names the stock phrases found');

  group('Profiles');
  check(PROFILES.length >= 9 && PROFILES.some((p) => p.value === 'creative') && PROFILES.some((p) => p.value === 'social'), 'general-purpose profiles exist');
  check(normalizeProfile('original_research') === 'scientific' && normalizeProfile('bogus') === 'auto', 'legacy and unknown profiles are mapped');
  check(detectProfile('🚀 Big news! 🎉 Try it. #Launch #App') === 'social', 'detects social posts');
  check(detectProfile('Subject: Renewal\n\nDear Ms. Alvarez,\n\nThanks.\n\nBest regards,\nDan') === 'business', 'detects emails');
  check(detectProfile('Results: accuracy fell 8.4% (95% CI, 5.1-11.7; P < .001) among participants.') === 'scientific', 'detects scientific text');

  group('Chunking (HZ-23)');
  const sentences = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} talks about the city and its many transit lines in detail.`).join(' ');
  const plans = new SemanticChunker().plan({ id: 's', type: 'unknown', title: 't', order: 0, content: `Intro paragraph here.\n\n${sentences}`, children: [], location: { sectionId: 's', paragraphIndex: 0, charStart: 0, charEnd: 1 } } as any, { manuscriptId: 'm' });
  const longParts = plans.filter((p) => p.joinBefore === ' ');
  check(longParts.length >= 1, 'over-long paragraph is split and marked as a continuation');
  const words = plans.map((p) => p.wordCount);
  check(Math.max(...words) <= 800, 'no chunk exceeds 800 words', words);
  const rebuilt = plans.map((p, i) => (i === 0 ? '' : p.joinBefore) + p.originalText).join('');
  check(rebuilt === `Intro paragraph here.\n\n${sentences}`, 'chunks rejoin to the exact original text');
  const multi = planChunks({ documentId: 'd', profile: 'auto', intensity: 'standard', sections: [{ id: 'a', title: 'A', content: 'One.' }, { id: 't', title: 'T', content: '| a | b |', isTable: true }, { id: 'b', title: 'B', content: 'Two.' }] });
  check(multi.length === 2 && multi.every((p, i) => p.chunkIndex === i), 'tables are not sent; chunk indexes are global');
  check(countWords('a b  c\n d') === 4, 'word counting');
});
