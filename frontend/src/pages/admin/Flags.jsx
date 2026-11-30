import { session } from '../../lib/api.js';
import { FlagList } from '../Inspector.jsx';
import { PageTitle } from './shared.jsx';

export default function Flags() {
  return (
    <section>
      <PageTitle>Supply-chain fairness flags</PageTitle>
      <p className="mb-4 max-w-3xl text-ink-soft">Verified flags remove the matching failed equipment item from that facility's spot-check denominator, so facilities are not penalised for County HQ supply or repair delays. Recalculate scores after verifying.</p>
      <FlagList user={session.user} />
    </section>
  );
}
