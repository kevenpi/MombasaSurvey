import { Link } from 'react-router-dom';
import { Loading, useApi, useSavedFilter } from './shared.jsx';

export function FinanceSummary() {
  return <section className="brief-card">
    <div className="brief-heading"><h2>SHA financials</h2><Link to="/admin/finance">View report ›</Link></div>
    <p className="muted">County claims and payments are unavailable. CHSIRS has no connected SHA ledger.</p>
  </section>;
}

export default function Finance() {
  const state = useApi('/admin/turnout');
  const [query, setQuery] = useSavedFilter('sha-search');
  const term = query.trim().toLowerCase();
  return <section><h1>SHA financials</h1>
    <p className="muted mb-4">Claims, payments and outstanding balances are unavailable for this county.</p>
    <label className="phone-only">Find a facility<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search facility name" /></label>
    <Loading state={state}>{({facilities}) => {
      const matches = facilities.filter(f => f.facilityName.toLowerCase().includes(term)).slice(0, 5);
      return <>
        <div className="phone-only">{term && (matches.length ? matches.map(f => <article className="brief-card" key={f.facilityId}><strong>{f.facilityName}</strong><p className="muted">Financial data unavailable</p></article>) : <p>No matching facilities.</p>)}</div>
        <table className="desktop-only finance-table"><caption>Facility financial reporting</caption><thead><tr><th>Facility</th><th>Sub-county</th><th>SHA reporting</th></tr></thead><tbody>{facilities.map(f => <tr key={f.facilityId}><td>{f.facilityName}</td><td>{f.subCounty}</td><td>Unavailable</td></tr>)}</tbody></table>
      </>;
    }}</Loading>
  </section>;
}
