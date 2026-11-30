import { Link, useParams, useSearchParams } from 'react-router-dom';
import Logo from '../../components/Logo.jsx';
import { Button } from '../../components/Fields.jsx';
import { useApi, Loading, TIER_NAMES } from './shared.jsx';

export default function Certificate() {
  const { facilityId } = useParams();
  const [params] = useSearchParams();
  const quarter = params.get('quarter') || '';
  const state = useApi(`/admin/certificate/${facilityId}?quarter=${quarter}`);
  return (
    <section>
      <div className="mb-4 flex gap-2 print:hidden">
        <Link to="/admin/leaderboard" className="inline-flex min-h-tap items-center font-bold text-coastal underline">Back to leaderboard</Link>
        <Button className="ml-auto" onClick={() => window.print()}>Print certificate</Button>
      </div>
      <Loading state={state}>{(c) => {
        const title = c.award === 'most_improved' ? 'Most Improved Facility' : c.award === 'top_scoring' ? 'Center of Excellence' : 'Certificate of Participation';
        return (
          <article className="certificate mx-auto aspect-[1.414] max-w-4xl bg-white p-3" style={{ border: '10px solid #333e37' }}>
            <div className="flex h-full flex-col items-center justify-between p-6 text-center sm:p-10" style={{ border: '3px solid #b9531e' }}>
              <div className="flex items-center gap-6">
                <Logo name="mombasa-county-logo" alt="Mombasa County" className="h-16 w-14 sm:h-20 sm:w-[70px]" />
                <div>
                  <p className="text-sm font-bold text-coastal sm:text-base">County Government of Mombasa</p>
                  <p className="text-sm text-ink-soft sm:text-base">Department of Health</p>
                </div>
                <Logo name="mombasa-ict-logo" alt="Mombasa County ICT" className="h-12 w-12 sm:h-16 sm:w-16" />
              </div>
              <div>
                <p className="text-3xl font-bold text-coastal sm:text-5xl">{title}</p>
                <p className="mt-2 text-sm text-ink-soft sm:text-lg">is proudly awarded to</p>
                <p className="mt-3 text-2xl font-bold sm:text-4xl">{c.facilityName}</p>
                <p className="mt-1 text-ink-soft">{c.subCounty} Sub-County · {TIER_NAMES[c.peerTier]}</p>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full border-4 border-gold text-gold sm:h-24 sm:w-24">
                  <span className="text-2xl font-bold sm:text-3xl">{Math.round(c.total)}</span><span className="text-xs font-bold">/ 100</span>
                </div>
                <p className="max-w-sm text-left text-sm sm:text-base">For outstanding patient experience, safety and teamwork in {c.quarter}{c.award === 'most_improved' && c.improvementPct ? `, improving ${c.improvementPct}% on the previous quarter` : ''}.</p>
              </div>
              <div className="grid w-full grid-cols-2 gap-10 text-sm">
                <p className="border-t border-ink pt-1">County Executive Committee Member – Health</p>
                <p className="border-t border-ink pt-1">Chief Officer – Public Health</p>
              </div>
            </div>
          </article>
        );
      }}</Loading>
    </section>
  );
}
