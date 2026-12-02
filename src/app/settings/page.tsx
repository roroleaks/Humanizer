'use client';

import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { IntensityPicker, ProfileSelect } from '@/components/humanizer/options';
import { clearAllDocuments, getPreferences, listDocuments, setPreferences } from '@/lib/client-store';
import type { RefinementIntensity, TextProfile } from '@/contracts/refinement';

export default function SettingsPage() {
  const [profile, setProfile] = useState<TextProfile>('auto');
  const [intensity, setIntensity] = useState<RefinementIntensity>('standard');
  const [consent, setConsent] = useState(false);
  const [saved, setSaved] = useState(false);
  const [docCount, setDocCount] = useState(0);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    const p = getPreferences();
    setProfile(p.profile);
    setIntensity(p.intensity);
    setConsent(p.consent);
    setDocCount(listDocuments().length);
  }, []);

  function save() {
    setPreferences({ profile, intensity, consent });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Defaults for new texts. Settings are stored in this browser only." />
      <div className="space-y-6 max-w-3xl">
        <section className="bg-white border border-slate-200 rounded-xl p-5 md:p-6 space-y-5">
          <h2 className="text-lg font-bold text-slate-900">Defaults</h2>
          <ProfileSelect value={profile} onChange={setProfile} id="settings-profile" />
          <IntensityPicker value={intensity} onChange={setIntensity} wide />
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 w-4 h-4 accent-teal-700" />
            <span className="text-[15px] text-slate-700">Remember that I agree to send my text to the AI provider.</span>
          </label>
          <button type="button" onClick={save} className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-teal-accent text-white font-semibold hover:bg-teal-hover">
            {saved && <Check className="w-4 h-4" aria-hidden="true" />} {saved ? 'Saved' : 'Save'}
          </button>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 md:p-6 space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Your data</h2>
          <p className="text-[15px] text-slate-700">
            {docCount} document{docCount === 1 ? '' : 's'} saved in this browser. The server keeps no copy of your text or results.
          </p>
          {confirm ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirm(false)} className="h-11 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800">Cancel</button>
              <button type="button" onClick={() => { clearAllDocuments(); setDocCount(0); setConfirm(false); }} className="h-11 px-4 rounded-lg bg-integrity-fail text-white font-semibold">Delete all documents</button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} disabled={docCount === 0} className="h-11 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
              Delete all documents
            </button>
          )}
        </section>
      </div>
    </>
  );
}
