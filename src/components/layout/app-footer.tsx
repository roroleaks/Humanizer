import React from 'react';
import Link from 'next/link';

export function AppFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="mt-auto py-6 px-4 md:px-8 border-t border-slate-200 bg-white text-sm text-slate-600">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-3 text-center md:text-left">
        <p>
          Humanizero rewrites AI-generated text to read naturally. Always review the result before you use it.
        </p>
        <nav aria-label="Footer" className="flex items-center gap-4 shrink-0">
          <Link href="/help#privacy" className="inline-flex items-center min-h-[44px] text-teal-accent hover:text-teal-hover underline underline-offset-2">Privacy</Link>
          <a href="https://github.com/roroleaks/Humanizer" target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[44px] text-teal-accent hover:text-teal-hover underline underline-offset-2">Source</a>
          <span>© {year} Dr. Raouf Roshdy</span>
        </nav>
      </div>
    </footer>
  );
}
