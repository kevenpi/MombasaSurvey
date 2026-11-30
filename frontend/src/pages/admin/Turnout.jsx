import { useMemo, useState } from 'react';
import { api, downloadFile, session } from '../../lib/api.js';
import { Button } from '../../components/Fields.jsx';
import { useSavedFilter, useApi, Loading, PageTitle, TierBadge } from './shared.jsx';

export default function Turnout() {
  const [version, setVersion] = useState(0);
  const state = useApi('/admin/turnout', [version]);
  const [filter, setFilter] = useSavedFilter('facility-search');
  const [scope,setScope] = useSavedFilter('facility-scope');
  const [msg, setMsg] = useState(null);
  const isAdmin = session.user?.role === 'county_admin';
  const today = new Date().toISOString().slice(0, 10);

  async function exportCsv(facilityId) {
    setMsg(null);
    try {
      await downloadFile(`/admin/non-responders.csv${facilityId ? `?facilityId=${facilityId}` : ''}`, `non-responders-${facilityId || 'all'}-${today}.csv`);
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  }

  async function remind(facilityId, facilityName) {
    const preview = await api('/admin/sms/reminders', { method: 'POST', auth: true, body: { facilityId, dryRun: true } });
    if (!window.confirm(`Send an SMS reminder to ${preview.recipients} non-responding staff${facilityName ? ` at ${facilityName}` : ' county-wide'}?\n\n"${preview.message}"`)) return;
    const res = await api('/admin/sms/reminders', { method: 'POST', auth: true, body: { facilityId } });
    setMsg({ ok: true, text: `Reminder sent to ${res.attempted} phone numbers${res.invalidNumbers ? ` (${res.invalidNumbers} invalid numbers skipped)` : ''}.` });
  }

  const actions = <>
        <Button variant="secondary" onClick={() => setVersion((v) => v + 1)}>Refresh</Button>
        {isAdmin && <Button onClick={() => exportCsv()}>Export all non-responders (CSV)</Button>}
        {isAdmin && <Button variant="gold" onClick={() => remind(undefined)}>SMS all non-responders</Button>}
      </>;
  return (
    <section>
      <PageTitle actions={<div className="desktop-only flex flex-wrap gap-2">{actions}</div>}>Facilities</PageTitle>
      <p className="desktop-only mb-4 max-w-3xl text-ink-soft">Who has not yet responded comes from the staff list only. The export contains names, P/Nos and phone numbers for reminders; it never contains anyone's answers.</p>
      {msg && <p role="status" className={`mb-4 rounded-lg p-3 font-bold ${msg.ok ? 'bg-teal-light text-teal' : 'bg-red-50 text-danger'}`}>{msg.text}</p>}
      <input type="search" placeholder="Search facilities" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Search facilities"
        className="mb-4 min-h-tap w-full max-w-sm rounded-lg border-2 border-line bg-white px-3 focus:border-sky focus:outline-none" />
      <details className="brief-filters"><summary>Filters{scope && ' · 1 active'}</summary><label>Turnout<select value={scope} onChange={e => setScope(e.target.value)}><option value="">All facilities</option><option value="low">Below 60% with eligible staff</option></select></label><div className="phone-only pb-2">{actions}</div></details>
      <Loading state={state}>{(d) => <TurnoutTable rows={scope === 'low' ? d.facilities.filter(f => f.eligible > 0 && !f.meetsThreshold) : d.facilities} filter={filter} isAdmin={isAdmin} onExport={exportCsv} onRemind={remind} />}</Loading>
    </section>
  );
}

function TurnoutTable({ rows, filter, isAdmin, onExport, onRemind }) {
  const list = useMemo(() => rows.filter((r) => r.facilityName.toLowerCase().includes(filter.toLowerCase())).sort((a, b) => a.turnoutPct - b.turnoutPct), [rows, filter]);
  return (
    <><div className="phone-only">{list.map(r => <article className="brief-card" key={r.facilityId}>
      <p className="facility-meta">{r.subCounty} · Tier {r.peerTier}</p><h2>{r.facilityName}</h2>
      <p className="muted">{r.eligible ? r.turnoutPct + '% turnout · ' + r.submitted + ' of ' + r.eligible + ' staff responded' : 'No eligible staff on roster'}</p>
      {isAdmin && r.submitted < r.eligible && <details><summary>Follow up</summary><button onClick={() => onExport(r.facilityId)}>Export CSV</button><button onClick={() => onRemind(r.facilityId,r.facilityName)}>SMS reminder</button></details>}
    </article>)}</div>{!list.length && <p role="status">No matching facilities.</p>}
    <div className="desktop-only overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-line bg-surface text-ink-soft">
          <tr><th className="px-3 py-2">Facility</th><th className="px-3 py-2">Tier</th><th className="px-3 py-2 text-right">Responded</th><th className="px-3 py-2">Turnout</th>{isAdmin && <th className="px-3 py-2">Follow up</th>}</tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.facilityId} className="border-b border-line">
              <td className="px-3 py-2.5 font-bold">{r.facilityName}<span className="block text-xs font-normal text-ink-soft">{r.subCounty}</span></td>
              <td className="px-3 py-2.5"><TierBadge tier={r.peerTier} /></td>
              <td className="px-3 py-2.5 text-right">{r.submitted} / {r.eligible}</td>
              <td className="px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <div className="h-2.5 w-28 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${r.meetsThreshold ? 'bg-teal' : 'bg-gold'}`} style={{ width: `${Math.min(100, r.turnoutPct)}%` }} /></div>
                  <span className={`font-bold ${r.meetsThreshold ? 'text-teal' : 'text-gold-dark'}`}>{r.turnoutPct}%</span>
                </div>
              </td>
              {isAdmin && (
                <td className="px-3 py-2.5">
                  {r.submitted < r.eligible && (
                    <div className="flex gap-3">
                      <button type="button" className="min-h-[40px] font-bold text-coastal underline" onClick={() => onExport(r.facilityId)}>CSV</button>
                      <button type="button" className="min-h-[40px] font-bold text-gold-dark underline" onClick={() => onRemind(r.facilityId, r.facilityName)}>SMS reminder</button>
                    </div>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div></>
  );
}
