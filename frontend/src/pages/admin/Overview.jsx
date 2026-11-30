import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router-dom';
import { useApi, Loading, PageTitle, TIER_COLORS, TIER_NAMES, optionLabel } from './shared.jsx';

import { FinanceSummary } from './Finance.jsx';

function Kpi({ label, value, sub, tone = 'text-coastal' }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-sm text-ink-soft">{label}</p>
      <p className={`mt-1 text-3xl font-bold ${tone}`}>{value}</p>
      {sub && <p className="mt-1 text-sm text-ink-soft">{sub}</p>}
    </div>
  );
}

export default function Overview() {
  const summary = useApi('/admin/summary');
  const turnout = useApi('/admin/turnout');
  const insights = useApi('/admin/analytics/bottlenecks');
  return (
    <section>
      <PageTitle>County briefing</PageTitle>
      <Loading state={summary}>{(s) => (
        <>
          <p className="mb-4 text-ink-soft">{s.cycle ? `${s.cycle.name} is open` : 'No survey cycle is open'} · scores for {s.quarter}</p>
          <div className="brief-numbers mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Staff survey responses" value={s.totalResponses.toLocaleString()} sub={`of ${s.eligibleStaff.toLocaleString()} eligible staff`} />
            <Kpi label="County turnout" value={`${s.countyTurnoutPct}%`} sub="60% needed per facility for awards" tone={s.countyTurnoutPct >= 60 ? 'text-teal' : 'text-gold'} />
            <Kpi label="Open safety & supply flags" value={s.openSafetyFlags} sub={`${s.flagsAwaitingVerification} awaiting verification`} tone={s.flagsAwaitingVerification ? 'text-gold' : 'text-coastal'} />
            <div className="desktop-only"><Kpi label="Patient feedback this month" value={s.patientResponsesThisMonth.toLocaleString()} sub="exit micro-survey" /></div>
          </div>
          <FinanceSummary />
          <section className="brief-card"><div className="brief-heading"><h2>Facilities needing attention</h2><Link to="/admin/turnout">View all ›</Link></div>
            <Loading state={turnout}>{({facilities}) => {
              const low = facilities.filter(f => f.eligible > 0 && !f.meetsThreshold).sort((a,b) => a.turnoutPct - b.turnoutPct);
              return low.length ? <ul>{low.slice(0,3).map(f => <li key={f.facilityId} className="attention-row"><strong>{f.facilityName}</strong><p>{f.submitted} of {f.eligible} staff responded · {f.turnoutPct}% turnout</p></li>)}</ul> : <p className="muted">No facilities with eligible staff are below 60% turnout.</p>;
            }}</Loading>
          </section>
          <div className="desktop-only mb-8 grid gap-3 md:grid-cols-3">
            {[1, 2, 3].map((tier) => {
              const top = s.topByTier.find((x) => x.peerTier === tier);
              return (
                <Link key={tier} to="/admin/leaderboard" className="rounded-xl border border-line border-t-4 bg-white p-4 hover:border-sky" style={{ borderTopColor: TIER_COLORS[tier] }}>
                  <p className="text-sm font-bold" style={{ color: TIER_COLORS[tier] }}>{TIER_NAMES[tier]}</p>
                  <p className="mt-1 text-lg font-bold">{top ? top.facilityName : 'No scores yet'}</p>
                  {top && <p className="text-ink-soft">{top.totalScore} / 100 {top.award === 'top_scoring' && <span className="ml-1 rounded-full bg-gold px-2 py-0.5 text-xs font-bold text-white">Frontline Champion</span>}</p>}
                </Link>
              );
            })}
          </div>
        </>
      )}</Loading>

      <div className="desktop-only"><h2 className="mb-2 text-xl font-bold text-teal">Turnout by facility</h2>
      <Loading state={turnout}>{(d) => {
        const rows = [...d.facilities].sort((a, b) => a.turnoutPct - b.turnoutPct);
        return (
          <div className="mb-8 rounded-xl border border-line bg-white p-3">
            <p className="mb-2 text-sm text-ink-soft">Lowest turnout first. Dashed line = 60% award threshold.</p>
            <div style={{ height: Math.max(300, rows.length * 20) }}>
              <ResponsiveContainer>
                <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid horizontal={false} stroke="#dce0db" />
                  <XAxis type="number" domain={[0, 100]} unit="%" />
                  <YAxis type="category" dataKey="facilityName" width={190} tick={{ fontSize: 11 }} interval={0} />
                  <Tooltip formatter={(v, _n, p) => [`${v}% (${p.payload.submitted}/${p.payload.eligible})`, 'Turnout']} />
                  <ReferenceLine x={60} stroke="#b9531e" strokeDasharray="4 4" />
                  <Bar dataKey="turnoutPct" radius={[0, 4, 4, 0]}>
                    {rows.map((r) => <Cell key={r.facilityId} fill={TIER_COLORS[r.peerTier]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      }}</Loading></div>

      <h2 className="mb-2 text-xl font-bold text-teal">Top operational bottlenecks</h2>
      <Loading state={insights}>{(d) => (
        <div className="grid gap-4 lg:grid-cols-2">
          {[['bottlenecks', 'Daily work bottlenecks'], ['delayPoints', 'Where patients wait longest']].map(([k, title]) => (
            <div key={k} className="rounded-xl border border-line bg-white p-3">
              <p className="mb-2 font-bold">{title}</p>
              {d[k].length === 0 ? <p className="muted">No responses yet.</p> : <><div className="phone-only">{d[k].map(x => <details className="chart-row" key={x.key}><summary>{optionLabel(x.key)}<meter min="0" max={Math.max(1,...d[k].map(item => item.n))} value={x.n} /></summary><span>{x.n} mentions</span></details>)}</div><div className="desktop-only" style={{ height: 300 }}>
                <ResponsiveContainer>
                  <BarChart data={d[k].map((x) => ({ label: optionLabel(x.key), n: x.n }))} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <CartesianGrid horizontal={false} stroke="#dce0db" />
                    <XAxis type="number" allowDecimals={false} />
                    <YAxis type="category" dataKey="label" width={170} tick={{ fontSize: 11 }} interval={0} />
                    <Tooltip formatter={(v) => [v, 'Mentions']} />
                    <Bar dataKey="n" fill="#346458" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div></>}
            </div>
          ))}
        </div>
      )}</Loading>
    </section>
  );
}
