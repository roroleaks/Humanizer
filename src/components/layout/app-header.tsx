'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Plus, Menu } from 'lucide-react';

interface AppHeaderProps {
  onToggleSidebar?: () => void;
}

/** Top bar: brand, mobile menu toggle and the primary action. */
export function AppHeader({ onToggleSidebar }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between h-16 px-4 md:px-6 bg-brand-navyDark text-white border-b border-brand-navyLight/40">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="inline-flex items-center justify-center w-11 h-11 -ml-2 text-slate-200 rounded-lg md:hidden hover:bg-brand-navyLight focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>
        <Link href="/" className="flex items-center gap-2.5 rounded-lg p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300" aria-label="Humanizero home">
          <span className="relative w-8 h-8 rounded-lg overflow-hidden border border-white/20 shrink-0 bg-slate-900">
            <Image src="/icon-192.png" alt="" fill sizes="32px" className="object-cover" priority />
          </span>
          <span className="text-lg font-bold tracking-tight">Humanizero</span>
        </Link>
      </div>

      <Link
        href="/new"
        className="inline-flex items-center gap-2 h-11 px-4 text-sm font-semibold rounded-lg bg-teal-accent text-white hover:bg-teal-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-brand-navyDark focus-visible:ring-teal-300"
      >
        <Plus className="w-4 h-4" aria-hidden="true" />
        <span>New text</span>
      </Link>
    </header>
  );
}
