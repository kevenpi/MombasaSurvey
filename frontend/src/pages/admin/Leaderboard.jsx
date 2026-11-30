import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, session } from '../../lib/api.js';
import { Button } from '../../components/Fields.jsx';
import { useSavedFilter, useApi, Loading, PageTitle, TIER_NAMES, TIER_COLORS, AwardBadge, quarterOptions, currentQuarter } from './shared.jsx';

const COMPONENTS = [
  ['patientRating', 'Patient ratings', 20], ['complaintWait', 'Complaints & wait', 15],
  ['ipc', 'IPC check', 15], ['equipment', 'Equipment (fairness-adjusted)', 10], ['safetyReporting', 'Safety reporting', 10],
  ['teamwork', 'Teamwork', 10], ['turnout', 'Turnout', 10],
];

function Breakdown({ s }) {
  return (
    <div className="grid gap-3 bg-surface p-4 md:grid-cols-2">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        {COMPONENTS.map(([k, label, max]) => (<Fragment key={k}><dt>{label}</dt><dd className="text-right font-bold">{s.components[k]} / {max}</dd></Fragment>))}
        <dt className="border-t border-line pt-1 font-bold">Base score</dt><dd className="border-t border-line pt-1 text-right font-bold">{s.base} / 90</dd>
        <dt>Most Improved bonus {s.improvementPct !== null && `(${s.improvementPct > 0 ? '+' : ''}${s.improvementPct}% vs last quarter)`}</dt><dd className="text-right font-bold">{s.bonus} / 10</dd>
        <dt className="font-bold">Total</dt><dd className="text-right text-lg font-bold text-coastal">{s.total}</dd>
      </dl>
      <div className="text-sm">
        <p><span className="font-bold">Turnout:</span> {(s.turnoutRate * 100).toFixed(1)}% · <span className="font-bold">Patient responses:</span> {s.patientResponses} (lowest month {s.minMonthlyPatient})</p>
        {s.eligible ? <p className="mt-2 font-bold text-teal">Eligible for awards</p> : (
          <ul className="mt-2 list-disc pl-5 text-danger">{s.ineligibleReasons.map((r) => <li key={r}>{r}</li>)}</ul>
        )}
        {s.lockedOut && <p className="mt-2 font-bold text-gold-dark">No-Repeat Lockout: won Top Scoring last quarter.</p>}
        {s.notes.map((n) => <p key={n} className="mt-2 text-ink-soft">{n}</p>)}
      </div>
    </div>
  );
}

export default function Leaderboard() {
  const [quarter, setQuarter] = useSavedFilter('quarter', currentQuarter());
  const [version, setVersion] = useState(0);
  const [expanded, setExpanded] = useState(null);
  const [busy, setBusy] = useState(false);
  const state = useApi(`/admin/scores?quarter=${quarter}`, [version]);
  const isAdmin = session.user?.role === 'county_admin';

  async function recompute() {
    setBusy(true);
    try { await api('/admin/scores/compute', { method: 'POST', auth: true, body: { quarter } }); setVersion((v) => v + 1); } finally { setBusy(false); }
  }

  return (
    <section>
      <PageTitle actions={<>
        <select aria-label="Quarter" value={quarter} onChange={(e) => setQuarter(e.target.value)} className="min-h-tap rounded-lg border-2 border-line bg-white px-3 font-bold">
          {quarterOptions().map((q) => <option key={q}>{q}</option>)}
        </select>
        {isAdmin && <Button variant="secondary" onClick={recompute} disabled={busy}>{busy ? 'Recalculating…' : 'Recalculate scores'}</Button>}
        <Button variant="secondary" onClick={() => window.print()}>Print</Button>
      </>}>100-point leaderboard</PageTitle>
      <Loading state={state}>{(d) => (
        <div className="grid gap-8">
          {[1, 2, 3].map((tier) => {
            const rows = d.scores.filter((s) => s.peerTier === tier);
            return (
              <div key={tier} className="overflow-hidden rounded-xl border border-line bg-white">
                <h2 className="px-4 py-3 text-lg font-bold text-white" style={{ background: TIER_COLORS[tier] }}>{TIER_NAMES[tier]}</h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="border-b border-line bg-surface text-ink-soft">
                      <tr><th className="px-3 py-2">Rank</th><th className="px-3 py-2">Facility</th><th className="px-3 py-2 text-right">Customer /35</th><th className="px-3 py-2 text-right">Safety /35</th><th className="px-3 py-2 text-right">Team /20</th><th className="px-3 py-2 text-right">Bonus</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2">Status</th></tr>
                    </thead>
                    <tbody>
                      {rows.map((s) => (
                        <Fragment key={s.facilityId}>
                          <tr className={`cursor-pointer border-b border-line hover:bg-sky-light ${!s.eligible ? 'text-ink-soft' : ''}`} onClick={() => setExpanded(expanded === s.facilityId ? null : s.facilityId)}>
                            <td className="px-3 py-2.5 font-bold">{s.tierRank}</td>
                            <td className="px-3 py-2.5"><button type="button" aria-expanded={expanded === s.facilityId} className="text-left font-bold text-ink underline decoration-line underline-offset-4">{s.facilityName}</button></td>
                            <td className="px-3 py-2.5 text-right">{s.sections.customerService}</td>
                            <td className="px-3 py-2.5 text-right">{s.sections.patientSafety}</td>
                            <td className="px-3 py-2.5 text-right">{s.sections.teamworkTurnout}</td>
                            <td className="px-3 py-2.5 text-right">{s.bonus ? `+${s.bonus}` : '–'}</td>
                            <td className="px-3 py-2.5 text-right text-base font-bold text-coastal">{s.total}</td>
                            <td className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2.5">
                              <AwardBadge award={s.award} />
                              {!s.eligible && <span className="text-xs font-bold text-danger">Not eligible</span>}
                              {s.lockedOut && <span className="text-xs font-bold text-gold-dark">Locked out</span>}
                              {s.award && <Link onClick={(e) => e.stopPropagation()} to={`/admin/certificate/${s.facilityId}?quarter=${quarter}`} className="text-xs font-bold text-coastal underline">Certificate</Link>}
                            </td>
                          </tr>
                          {expanded === s.facilityId && <tr><td colSpan={8}><Breakdown s={s} /></td></tr>}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}</Loading>
    </section>
  );
}
