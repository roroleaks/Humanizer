'use client';

import React, { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { DocumentView } from '@/components/humanizer/document-view';

export default function DocumentPage() {
  const params = useParams<{ id: string }>();
  return (
    <Suspense fallback={<p className="text-slate-600">Loading…</p>}>
      <DocumentView id={params.id} />
    </Suspense>
  );
}
