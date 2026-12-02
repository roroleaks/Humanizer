'use client';

import React from 'react';
import { INTENSITIES, PROFILES } from '@/modules/refinement-engine/profiles';
import type { RefinementIntensity, TextProfile } from '@/contracts/refinement';
import { cn } from '@/lib/utils';

export function ProfileSelect({ value, onChange, id = 'profile' }: { value: TextProfile; onChange: (v: TextProfile) => void; id?: string }) {
  const current = PROFILES.find((p) => p.value === value) || PROFILES[0];
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-slate-800 mb-1.5">
        Type of writing
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as TextProfile)}
        className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-accent focus:border-teal-accent"
      >
        {PROFILES.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <p className="mt-1.5 text-sm text-slate-600">{current.description}</p>
    </div>
  );
}

export function IntensityPicker({ value, onChange, wide = false }: { value: RefinementIntensity; onChange: (v: RefinementIntensity) => void; wide?: boolean }) {
  return (
    <fieldset>
      <legend className="block text-sm font-semibold text-slate-800 mb-1.5">How much to change</legend>
      <div className={cn('grid grid-cols-1 gap-2', wide && 'md:grid-cols-3')}>
        {INTENSITIES.map((i) => {
          const active = i.value === value;
          return (
            <label
              key={i.value}
              className={cn(
                'flex flex-col gap-0.5 rounded-lg border p-3 cursor-pointer min-h-[44px] transition-colors',
                active ? 'border-teal-accent bg-teal-light ring-1 ring-teal-accent' : 'border-slate-300 bg-white hover:border-slate-400'
              )}
            >
              <span className="flex items-center gap-2">
                <input
                  type="radio"
                  name="intensity"
                  value={i.value}
                  checked={active}
                  onChange={() => onChange(i.value)}
                  className="accent-teal-700 w-4 h-4"
                />
                <span className="text-[15px] font-semibold text-slate-900">{i.label}</span>
              </span>
              <span className="text-sm text-slate-600 pl-6">{i.description}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
