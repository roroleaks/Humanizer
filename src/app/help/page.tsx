import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';

const SECTIONS: Array<{ id: string; title: string; body: React.ReactNode }> = [
  {
    id: 'what',
    title: 'What Humanizero does',
    body: (
      <>
        <p>Humanizero rewrites AI-generated text so it reads like a thoughtful person wrote it. It cuts filler and stock phrases, varies sentence rhythm and uses plainer wording. It keeps your meaning, facts and voice.</p>
        <p>It works with any kind of writing: articles, essays, emails, personal statements, stories, social posts, educational material, technical explanations and research writing.</p>
      </>
    ),
  },
  {
    id: 'options',
    title: 'Choosing options',
    body: (
      <ul className="list-disc pl-5 space-y-1">
        <li><strong>Type of writing</strong> tells the editor which register to keep. <em>Auto-detect</em> works for most texts. Choose <em>Story</em> or <em>Personal</em> to make sure narrative voice and first person are kept.</li>
        <li><strong>Light touch</strong> fixes only what sounds robotic. <strong>Balanced</strong> rewrites sentences for flow. <strong>Thorough rewrite</strong> restructures sentences within each paragraph.</li>
      </ul>
    ),
  },
  {
    id: 'checks',
    title: 'What is checked',
    body: (
      <>
        <p>Long texts are processed in parts of about 400–600 words. Each rewritten part is compared with the original. If it changes or invents numbers, dates, quotations, citations or links, the part is retried once. If the problem remains, the original wording is kept and the result says so.</p>
        <p>The checks also catch dropped names, lost first-person voice, lost formatting (lists, emoji, hashtags, line breaks), claims about research or evidence that the original never made, refusals, and text that came back unchanged. Possible removals of negations, qualifiers (&ldquo;may&rdquo;, &ldquo;suggests&rdquo;) or conditions (&ldquo;if&rdquo;, &ldquo;unless&rdquo;) are listed as review notes.</p>
        <p><strong>These checks are automatic and cannot catch every change in meaning. Read the result before you use it.</strong></p>
      </>
    ),
  },
  {
    id: 'privacy',
    title: 'Privacy',
    body: (
      <>
        <p>Your documents and results are saved only in your browser (local storage). The server reads uploaded files and pasted text in memory to process them, and keeps no copy.</p>
        <p>To be rewritten, the text is sent to a third-party AI provider (see <Link href="/providers" className="text-teal-accent underline underline-offset-2">AI providers</Link>). Each provider&apos;s own data policy applies. Do not submit confidential information you are not allowed to share.</p>
        <p>You can delete documents at any time on the <Link href="/documents" className="text-teal-accent underline underline-offset-2">My documents</Link> page.</p>
      </>
    ),
  },
  {
    id: 'limits',
    title: 'Limits',
    body: (
      <ul className="list-disc pl-5 space-y-1">
        <li>About 15 pages (7,500 words) per text. Uploaded files can be up to 4 MB.</li>
        <li>Tables are kept exactly as uploaded and are not rewritten.</li>
        <li>Scanned PDFs are read with OCR, which can introduce errors. Check the extracted text.</li>
        <li>A text takes roughly 2–5 seconds per 500 words. If the AI provider is busy, you may see a short wait while the request is retried.</li>
      </ul>
    ),
  },
  {
    id: 'detectors',
    title: 'AI detectors',
    body: <p>Humanizero aims for better writing, not for evading AI detectors. Detector scores are unreliable and are not a measure of authorship. Follow the rules of your school, publisher or employer about disclosing AI assistance.</p>,
  },
];

export default function HelpPage() {
  return (
    <>
      <PageHeader title="Help" subtitle="How Humanizero works, what it checks, and how your text is handled." />
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-24 space-y-1 text-[15px]">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block py-1.5 text-slate-700 hover:text-teal-accent">{s.title}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="lg:col-span-3 space-y-8 max-w-3xl">
          {SECTIONS.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-24 space-y-3 text-base text-slate-800 leading-relaxed">
              <h2 className="text-2xl font-bold text-slate-900">{s.title}</h2>
              {s.body}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
