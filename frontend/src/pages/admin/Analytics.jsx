import { Fragment } from 'react';
import defs from '@shared/survey-definitions.json';
import { useApi, Loading, PageTitle, TierBadge, optionLabel } from './shared.jsx';

const CADRES = defs.cadres;

export default function Analytics() {
  const cadre = useApi('/admin/analytics/cadre');
  const comments = useApi('/admin/analytics/comments');
  const extra = useApi('/admin/analytics/bottlenecks');
  return (
    <section>
      <PageTitle>Survey insights</PageTitle>
      <Loading state={cadre}>{(d) => {
        const masked = d.facilities.filter((f) => f.masked).length;
        return (
          <>
            <div className="mb-4 rounded-xl border-l-4 border-sky bg-white p-4">
              <p className="font-bold">Small-facility privacy guardrail is on</p>
              <p className="text-ink-soft">Facilities with fewer than {d.threshold} responses show totals only, and any cadre group under {d.threshold} shows as “&lt;{d.threshold}”. {masked} {masked === 1 ? 'facility is' : 'facilities are'} masked this cycle. Their comments are withheld too.</p>
            </div>
            <h2 className="mb-2 text-xl font-bold text-teal">Responses by cadre</h2>
            <div className="mb-8 overflow-x-auto rounded-xl border border-line bg-white">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="border-b border-line bg-surface text-ink-soft">
                  <tr><th className="px-2 py-2 text-sm">Facility</th><th className="px-2 py-2 text-right text-sm">Total</th>{CADRES.map((c) => <th key={c.key} className="px-2 py-2 text-right">{c.en.replace('Support – ', '')}</th>)}</tr>
                </thead>
                <tbody>
                  <tr className="border-b-2 border-line bg-coastal-light font-bold">
                    <td className="px-2 py-2 text-sm">County (all facilities)</td><td />
                    {CADRES.map((c) => { const v = d.countyBreakdown[c.key]; return <td key={c.key} className="px-2 py-2 text-right">{v.masked ? '<5' : v.responses}</td>; })}
                  </tr>
                  {d.facilities.map((f) => (
                    <tr key={f.facilityId} className={`border-b border-line ${f.masked ? 'bg-slate-50' : ''}`}>
                      <td className="px-2 py-2 text-sm font-bold"><TierBadge tier={f.peerTier} /> {f.facilityName}</td>
                      <td className="px-2 py-2 text-right text-sm font-bold">{f.totalResponses}</td>
                      {f.masked
                        ? <td colSpan={CADRES.length} className="px-2 py-2 text-sm italic text-ink-soft">🔒 Hidden – fewer than {d.threshold} responses</td>
                        : CADRES.map((c) => {
                          const v = f.cadreBreakdown[c.key];
                          if (!v) return <td key={c.key} className="px-2 py-2 text-right">–</td>;
                          if (v.masked) return <td key={c.key} className="px-2 py-2 text-right text-ink-soft" title="Fewer than 5 – hidden">&lt;5</td>;
                          return <td key={c.key} className="px-2 py-2 text-right" title={`Teamwork avg ${v.teamworkAvg}/5`}>{v.responses}</td>;
                        })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        );
      }}</Loading>

      <Loading state={extra}>{(d) => (
        <div className="mb-8 grid gap-4 md:grid-cols-2">
          {[['motivators', 'Rewards staff want most'], ['distrustFactors', 'What would make staff distrust the programme']].map(([k, title]) => (
            <div key={k} className="rounded-xl border border-line bg-white p-4">
              <h2 className="mb-3 text-lg font-bold text-teal">{title}</h2>
              <ol className="grid gap-2">
                {d[k].map((x) => {
                  const max = d[k][0]?.n || 1;
                  return (
                    <Fragment key={x.key}>
                      <li className="text-sm">
                        <div className="flex justify-between"><span>{optionLabel(x.key)}</span><span className="font-bold">{x.n}</span></div>
                        <div className="mt-1 h-2 rounded-full bg-teal-light"><div className="h-full rounded-full bg-teal" style={{ width: `${(x.n / max) * 100}%` }} /></div>
                      </li>
                    </Fragment>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      )}</Loading>

      <h2 className="mb-2 text-xl font-bold text-teal">What staff said</h2>
      <Loading state={comments}>{(d) => (
        <>
          <p className="mb-3 text-sm text-ink-soft">Random sample, shown without cadre or tenure. {d.hiddenForPrivacy} comments withheld from small facilities.</p>
          <ul className="grid gap-2 md:grid-cols-2">
            {d.comments.slice(0, 40).map((c, i) => (
              <li key={i} className="rounded-lg border border-line bg-white p-3 text-sm">
                <p className="mb-1 font-bold text-coastal">{c.facilityName}</p>
                {[c.bottleneckOther, c.delayOther, c.serviceComment, c.safetyComment, c.finalAdvice].filter(Boolean).map((txt) => <p key={txt}>“{txt}”</p>)}
              </li>
            ))}
          </ul>
        </>
      )}</Loading>
    </section>
  );
}
