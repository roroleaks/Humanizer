'use client';

import React, { useState } from 'react';
import { AppHeader } from './app-header';
import { AppSidebar } from './app-sidebar';
import { AppFooter } from './app-footer';

interface AppLayoutShellProps {
  children: React.ReactNode;
}

export function AppLayoutShell({ children }: AppLayoutShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-neutral-textPrimary antialiased">
      <AppHeader onToggleSidebar={() => setSidebarOpen((prev) => !prev)} />
      <AppSidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex-1 flex flex-col md:pl-60">
        <main id="main-content" className="flex-1 px-4 py-6 md:px-8 md:py-8 max-w-6xl w-full mx-auto min-w-0">
          {children}
        </main>
        <AppFooter />
      </div>
    </div>
  );
}
