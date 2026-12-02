'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { cn } from '@/lib/utils';

interface ProviderRow {
  name: string;
  displayName: string;
  model: string;
  configured: boolean;
  health: { status: 'healthy' | 'degraded' | 'unavailable'; lastCheckedAt: string; latencyMs?: number; notes?: string } | null;
  circuitState: string;
  dataPolicyUrl: string | null;
}
interface Payload {
  providers: ProviderRow[];
  orchestration: { primary: string | null; fallbacks: string[] };
}

const HEALTH_STYLE: Record<string, string> = {
  healthy: 'bg-integrity-passBackground text-integrity-pass border-integrity-passBorder',
  degraded: 'bg-integrity-warningBackground text-integrity-warning border-integrity-warningBorder',
  unavailable: 'bg-integrity-failBackground text-integrity-fail border-integrity-failBorder',
};

export default function ProvidersPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    fetch('/api/providers')
      .then(async (r) => (r.ok ? setData(await r.json()) : setError('Provider status could not be loaded.')))
      .catch(() => setError('Provider status could not be loaded.'));
  }, []);

  async function refresh() {
    setRefreshing(true);
    setError(null);
    try {
      const r = await fetch('/api/providers/health-check', { method: 'POST' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || 'Health check failed.');
      setData(j);
    } catch (e: any) {
      setError(e?.message || 'Health check failed.');
    } finally {
      setRefreshing(false);
    }
  }

  const configured = data?.providers.filter((p) => p.configured) || [];

  return (
    <>
      <PageHeader
        title="AI providers"
        subtitle="Which AI services this server can use. Keys are set by the site administrator; you never need your own."
        actions={[
          <button key="r" type="button" onClick={refresh} disabled={refreshing} className="inline-flex items-center gap-2 h-11 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
            {refreshing ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}
            Check now
          </button>,
        ]}
      />
      {error && <p role="alert" className="mb-4 text-[15px] text-integrity-fail">{error}</p>}
      {!data ? (
        !error && <p className="text-slate-600">Loading…</p>
      ) : (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-lg font-bold text-slate-900">Order of use</h2>
            {configured.length === 0 ? (
              <p className="mt-1 text-[15px] text-integrity-fail">No AI provider is configured, so texts cannot be humanized.</p>
            ) : (
              <p className="mt-1 text-[15px] text-slate-700">
                Texts are sent to <strong>{data.providers.find((p) => p.name === data.orchestration.primary)?.displayName}</strong> first.
                {data.orchestration.fallbacks.length > 0
                  ? ` If it fails, the next configured provider is used: ${data.orchestration.fallbacks.map((f) => data.providers.find((p) => p.name === f)?.displayName).join(', ')}. The result shows which provider was used.`
                  : ' No backup provider is configured.'}
              </p>
            )}
          </section>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.providers.map((p) => (
              <li key={p.name} className={cn('bg-white border rounded-xl p-5', p.configured ? 'border-slate-200' : 'border-slate-200 opacity-80')}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900">{p.displayName}</h3>
                    <p className="text-[15px] text-slate-700">Model: <code className="text-sm bg-slate-100 rounded px-1.5 py-0.5">{p.model}</code></p>
                  </div>
                  <span className={cn('text-sm font-semibold border rounded-full px-2.5 py-0.5 whitespace-nowrap', p.configured ? 'bg-teal-light text-teal-hover border-teal-200' : 'bg-slate-100 text-slate-700 border-slate-300')}>
                    {p.configured ? 'Configured' : 'Not configured'}
                  </span>
                </div>
                {p.configured && (
                  <p className="mt-3 text-[15px] text-slate-700 flex flex-wrap items-center gap-2">
                    Status:
                    {p.health ? (
                      <span className={cn('text-sm font-semibold border rounded-full px-2.5 py-0.5', HEALTH_STYLE[p.health.status])}>{p.health.status}</span>
                    ) : (
                      <span>not checked</span>
                    )}
                    {p.health?.latencyMs !== undefined && <span className="text-sm text-slate-600">{p.health.latencyMs} ms</span>}
                    {p.health?.lastCheckedAt && <span className="text-sm text-slate-600">· {new Date(p.health.lastCheckedAt).toLocaleTimeString()}</span>}
                  </p>
                )}
                {p.health?.notes && p.health.status !== 'healthy' && <p className="mt-1 text-sm text-slate-600">{p.health.notes}</p>}
                {p.dataPolicyUrl && (
                  <a href={p.dataPolicyUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-[15px] text-teal-accent hover:text-teal-hover underline underline-offset-2">
                    Provider data policy
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
