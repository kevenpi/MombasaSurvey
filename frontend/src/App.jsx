import { lazy, Suspense } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import Header from './components/Header.jsx';
import SyncBanner from './components/SyncBanner.jsx';
import Home from './pages/Home.jsx';
import StaffSurvey from './pages/StaffSurvey.jsx';
import PatientFeedback from './pages/PatientFeedback.jsx';
import Login from './pages/Login.jsx';
const Inspector = lazy(() => import('./pages/Inspector.jsx'));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout.jsx'));
const Finance = lazy(() => import('./pages/admin/Finance.jsx'));
const Overview = lazy(() => import('./pages/admin/Overview.jsx'));
const Leaderboard = lazy(() => import('./pages/admin/Leaderboard.jsx'));
const Turnout = lazy(() => import('./pages/admin/Turnout.jsx'));
const Analytics = lazy(() => import('./pages/admin/Analytics.jsx'));
const Nominations = lazy(() => import('./pages/admin/Nominations.jsx'));
const Flags = lazy(() => import('./pages/admin/Flags.jsx'));
const QrCodes = lazy(() => import('./pages/admin/QrCodes.jsx'));
const Certificate = lazy(() => import('./pages/admin/Certificate.jsx'));

function NotFound() {
  return <p className="text-lg">This page does not exist. <a className="font-bold text-coastal underline" href="/">Go to the start page</a>.</p>;
}

export default function App() {
  const { pathname } = useLocation();
  return (
    <div className={`flex min-h-screen flex-col ${pathname.startsWith('/admin') ? 'briefing' : 'public-app'}`}>
      <Header showSignIn={pathname === '/'} wide={pathname.startsWith('/admin')} />
      <SyncBanner />
      <main className={`mx-auto w-full flex-1 px-4 py-6 ${pathname.startsWith('/admin') ? 'max-w-7xl' : 'max-w-5xl'}`}>
        <Suspense fallback={<p className="text-ink-soft" role="status">Loading…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/survey" element={<StaffSurvey />} />
          <Route path="/patient-feedback" element={<PatientFeedback />} />
          <Route path="/login" element={<Login />} />
          <Route path="/inspector" element={<Inspector />} />
          <Route path="/inspector/flags" element={<Inspector />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<Overview />} />
            <Route path="finance" element={<Finance />} />
            <Route path="leaderboard" element={<Leaderboard />} />
            <Route path="turnout" element={<Turnout />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="nominations" element={<Nominations />} />
            <Route path="flags" element={<Flags />} />
            <Route path="qr-codes" element={<QrCodes />} />
            <Route path="certificate/:facilityId" element={<Certificate />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </main>
    </div>
  );
}
