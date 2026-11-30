import { useState } from 'react';
import { useSavedFilter, useApi, Loading, PageTitle, TierBadge, TIER_NAMES, optionLabel } from './shared.jsx';

const TABS = [
  { key: 'clinical', label: 'Clinical Champions' },
  { key: 'customer_support', label: 'Customer Experience & Support Champions' },
];

export default function Nominations() {
  const [category, setCategory] = useSavedFilter('category', 'clinical');
  const [tier, setTier] = useSavedFilter('nomination-tier');
  const state = useApi(`/admin/nominations?category=${category}${tier ? `&tier=${tier}` : ''}`);
  return (
    <section>
      <PageTitle actions={
        <select aria-label="Tier" value={tier} onChange={(e) => setTier(e.target.value)} className="min-h-tap rounded-lg border-2 border-line bg-white px-3 font-bold">
          <option value="">All tiers</option>
          {[1, 2, 3].map((t) => <option key={t} value={t}>{TIER_NAMES[t]}</option>)}
        </select>
      }>Peer nominations</PageTitle>
      <div role="tablist" className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={category === t.key} onClick={() => setCategory(t.key)}
            className={`min-h-tap rounded-full border-2 px-4 font-bold ${category === t.key ? 'border-sky bg-sky text-white' : 'border-line bg-white'}`}>{t.label}</button>
        ))}
      </div>
      <Loading state={state}>{(d) => (
        d.nominations.length === 0
          ? <p className="rounded-xl border border-dashed border-line bg-white p-6 text-center text-ink-soft">No nominations in this category yet.</p>
          : (
            <ul className="grid gap-3 md:grid-cols-2">
              {d.nominations.map((n) => (
                <li key={`${n.facilityId}-${n.nomineeName}-${n.category}`} className="rounded-xl border border-line bg-white p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex-1">
                      <p className="text-lg font-bold">{n.nomineeName}</p>
                      <p className="text-sm text-ink-soft">{optionLabel(n.nomineeRole)} · {n.facilityName} <TierBadge tier={n.peerTier} /></p>
                    </div>
                    <span className="rounded-full bg-gold px-3 py-1 text-sm font-bold text-white" title="Number of colleagues who nominated this person">{n.votes} {n.votes === 1 ? 'vote' : 'votes'}</span>
                  </div>
                  <ul className="mt-2 grid gap-1 text-sm">{n.reasons.map((r, i) => <li key={i}>“{r}”</li>)}</ul>
                </li>
              ))}
            </ul>
          )
      )}</Loading>
    </section>
  );
}
