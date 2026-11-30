import { useEffect, useRef } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { session } from '../../lib/api.js';

const NAV = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/leaderboard', label: '100-point leaderboard' },
  { to: '/admin/turnout', label: 'Live turnout' },
  { to: '/admin/finance', label: 'SHA financials' },
  { to: '/admin/analytics', label: 'Survey insights' },
  { to: '/admin/nominations', label: 'Peer nominations' },
  { to: '/admin/flags', label: 'Supply-chain flags' },
  { to: '/admin/qr-codes', label: 'Patient QR codes', adminOnly: true },
  { to: '/inspector', label: 'Spot-check form' },
];

export default function AdminLayout() {
  const user = session.user;
  const dialog = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => {
    dialog.current?.close();
    window.scrollTo(0, 0);
  }, [pathname]);
  if (!user) return <Navigate to="/login?next=/admin" replace />;
  if (!['county_admin', 'schmt_inspector'].includes(user.role)) return <Navigate to="/inspector/flags" replace />;
  const items = NAV.filter((n) => !n.adminOnly || user.role === 'county_admin');
  const link = ({ isActive }) => `flex min-h-tap items-center rounded-lg px-3 font-bold ${isActive ? 'bg-coastal text-white' : 'text-ink hover:bg-coastal-light'}`;
  return (
    <div className="mx-auto flex max-w-7xl gap-6">
      <nav className="phone-tabs phone-only" aria-label="Dashboard">
        <NavLink end to="/admin" onClick={() => window.scrollTo(0,0)}>Home</NavLink>
        <NavLink to="/admin/turnout" onClick={() => window.scrollTo(0,0)}>Facilities</NavLink>
        <button className={!['/admin','/admin/turnout'].includes(pathname) ? 'active' : ''} aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>More</button>
      </nav>
      <dialog ref={dialog} className="report-sheet" aria-labelledby="reports-title" onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
        <div><div className="brief-heading"><h2 id="reports-title">More reports</h2><button onClick={() => dialog.current.close()}>Close</button></div>
          <nav>{items.filter(n => !['/admin','/admin/turnout'].includes(n.to)).map(n => <NavLink key={n.to} to={n.to} onClick={() => { dialog.current.close(); window.scrollTo(0,0); }}>{n.label}</NavLink>)}</nav>
        </div>
      </dialog>
      <aside id="admin-nav" className="desktop-only w-60 shrink-0 print:hidden">
        <p className="mb-1 font-bold">{user.name}</p>
        <p className="mb-4 text-sm text-ink-soft">{user.role === 'county_admin' ? 'County Admin · all facilities' : `SCHMT · ${user.subCounty}`}</p>
        <nav className="grid gap-1">
          {items.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={link}>{n.label}</NavLink>)}
        </nav>
        <button type="button" className="mt-6 min-h-tap px-3 font-bold text-coastal underline" onClick={() => { session.clear(); window.location.assign('/'); }}>Sign out</button>
      </aside>
      <div className="min-w-0 flex-1"><Outlet /></div>
    </div>
  );
}
