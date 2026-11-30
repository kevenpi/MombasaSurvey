import { useEffect, useState } from 'react';
import defs from '@shared/survey-definitions.json';
import { api } from '../../lib/api.js';

export const TIER_NAMES = { 1: 'Tier 1 · Dispensaries', 2: 'Tier 2 · Health Centres', 3: 'Tier 3 · Sub-County & Referral' };
export const TIER_COLORS = { 1: '#346458', 2: '#94431e', 3: '#333e37' };

export function currentQuarter(d = new Date()) {
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}
export function quarterOptions(n = 6) {
  const out = [];
  const d = new Date();
  let y = d.getFullYear();
  let q = Math.floor(d.getMonth() / 3) + 1;
  for (let i = 0; i < n; i += 1) { out.push(`${y}-Q${q}`); q -= 1; if (q === 0) { q = 4; y -= 1; } }
  return out;
}

const allOptions = Object.values(defs).filter(Array.isArray).flat();
export const optionLabel = (key) => (allOptions.find((o) => o.key === key) || { en: key }).en;

export function useApi(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    api(path, { auth: true })
      .then((data) => live && setState({ data, error: null, loading: false }))
      .catch((error) => live && setState({ data: null, error, loading: false }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  return state;
}

export function PageTitle({ children, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <h1 className="text-3xl font-bold text-coastal">{children}</h1>
      <div className="ml-auto flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export function Loading({ state, children }) {
  if (state.loading && !state.data) return <p className="text-ink-soft" role="status">Loading…</p>;
  if (state.error) return <p role="alert" className="rounded-lg bg-red-50 p-3 font-bold text-danger">{state.error.message}</p>;
  return children(state.data);
}

export function TierBadge({ tier }) {
  return <span className="inline-flex items-center gap-1.5 text-sm font-bold" style={{ color: TIER_COLORS[tier] }}><span className="h-2.5 w-2.5 rounded-full" style={{ background: TIER_COLORS[tier] }} />T{tier}</span>;
}

export function AwardBadge({ award }) {
  if (!award) return null;
  return <span className="inline-block rounded-full bg-gold px-2.5 py-0.5 text-xs font-bold text-white">{award === 'top_scoring' ? 'Frontline Champion' : 'Most Improved'}</span>;
}

export function useSavedFilter(key, initial = '') {
  const storageKey = 'chsirs.briefing.' + key;
  const [value, setValue] = useState(() => sessionStorage.getItem(storageKey) ?? initial);
  function update(next) {
    sessionStorage.setItem(storageKey, next);
    setValue(next);
  }
  return [value, update];
}
