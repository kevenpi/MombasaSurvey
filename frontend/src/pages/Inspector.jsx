import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, useLocation } from 'react-router-dom';
import checklist from '@shared/spotcheck-checklist.json';
import { useI18n } from '../lib/i18n.jsx';
import { api, session, loadFacilities } from '../lib/api.js';
import { Button } from '../components/Fields.jsx';

const today = () => new Date().toISOString().slice(0, 10);
const allTrue = (items) => Object.fromEntries(items.map((i) => [i.key, null]));
const eqLabel = (key) => checklist.equipment.find((i) => i.key === key);

function useScopedFacilities(user) {
  const [facilities, setFacilities] = useState([]);
  useEffect(() => {
    loadFacilities().then((list) => setFacilities(list.filter((f) => {
      if (user.role === 'schmt_inspector') return f.subCounty === user.subCounty;
      if (user.role === 'facility_incharge') return f.id === user.facilityId;
      return true;
    })));
  }, [user]);
  return facilities;
}

function YesNo({ item, value, onChange }) {
  const { L, t } = useI18n();
  return (
    <div className="flex flex-col gap-2 border-b border-line py-3 sm:flex-row sm:items-center">
      <p className="flex-1">{L(item)}</p>
      <div className="grid grid-cols-2 gap-2 sm:w-44" role="radiogroup" aria-label={L(item)}>
        {[true, false].map((v) => (
          <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
            className={`min-h-tap rounded-lg border-2 font-bold ${value === v ? (v ? 'border-teal bg-teal text-white' : 'border-danger bg-danger text-white') : 'border-line bg-white'}`}>
            {v ? t('yes') : t('no')}
          </button>
        ))}
      </div>
    </div>
  );
}

function FlagForm({ facilities, preset, onDone }) {
  const { t, L } = useI18n();
  const [form, setForm] = useState({ facilityId: preset?.facilityId || facilities[0]?.id || '', itemKey: preset?.itemKey || checklist.equipment[0].key, category: 'broken_equipment', description: '', hqReference: '' });
  const [msg, setMsg] = useState(null);
  useEffect(() => { if (!form.facilityId && facilities[0]) setForm((f) => ({ ...f, facilityId: facilities[0].id })); }, [facilities, form.facilityId]);
  async function save(e) {
    e.preventDefault();
    setMsg(null);
    try {
      await api('/fairness-flags', { method: 'POST', auth: true, body: { ...form, facilityId: Number(form.facilityId), hqReference: form.hqReference || null } });
      setMsg({ ok: true, text: 'Flag reported. A different SCHMT inspector or a county admin must verify it before it adjusts the scorecard.' });
      setForm((f) => ({ ...f, description: '', hqReference: '' }));
      onDone?.();
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  }
  const input = 'min-h-tap w-full rounded-lg border-2 border-line bg-white px-3 focus:border-sky focus:outline-none';
  return (
    <form onSubmit={save} className="rounded-xl border-l-4 border-gold bg-white p-4">
      <h3 className="mb-3 text-lg font-bold">{t('reportFlag')}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="mb-1 block font-bold">{t('facility')}</span>
          <select className={input} value={form.facilityId} onChange={(e) => setForm({ ...form, facilityId: e.target.value })}>
            {facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select></label>
        <label className="block"><span className="mb-1 block font-bold">Checklist item affected</span>
          <select className={input} value={form.itemKey} onChange={(e) => setForm({ ...form, itemKey: e.target.value })}>
            {checklist.equipment.map((i) => <option key={i.key} value={i.key}>{L(i)}</option>)}
          </select></label>
        <label className="block"><span className="mb-1 block font-bold">Type</span>
          <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            <option value="broken_equipment">Broken equipment awaiting HQ repair</option>
            <option value="stockout">Stockout awaiting HQ / KEMSA supply</option>
          </select></label>
        <label className="block"><span className="mb-1 block font-bold">HQ requisition / work-order no. (optional)</span>
          <input className={input} maxLength={60} value={form.hqReference} onChange={(e) => setForm({ ...form, hqReference: e.target.value })} /></label>
      </div>
      <label className="mt-3 block"><span className="mb-1 block font-bold">What is the problem and when was HQ told?</span>
        <textarea required minLength={5} maxLength={300} rows={2} className="w-full rounded-lg border-2 border-line p-3 focus:border-sky focus:outline-none"
          value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
      {msg && <p role="status" className={`my-3 rounded-lg p-3 font-bold ${msg.ok ? 'bg-teal-light text-teal' : 'bg-red-50 text-danger'}`}>{msg.text}</p>}
      <Button type="submit" variant="gold" className="mt-2">{t('reportFlag')}</Button>
    </form>
  );
}

function SpotCheckForm({ facilities, onFlag }) {
  const { t } = useI18n();
  const [facilityId, setFacilityId] = useState('');
  const [visitDate, setVisitDate] = useState(today());
  const [ipc, setIpc] = useState(allTrue(checklist.ipc));
  const [eq, setEq] = useState(allTrue(checklist.equipment));
  const [notes, setNotes] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const answered = [...Object.values(ipc), ...Object.values(eq)].filter((v) => v !== null).length;
  const passed = [...Object.values(ipc), ...Object.values(eq)].filter((v) => v === true).length;

  useEffect(() => { if (!facilityId && facilities[0]) setFacilityId(String(facilities[0].id)); }, [facilities, facilityId]);

  async function save() {
    setError(null);
    if (answered < 35) { setError(`Answer all 35 items (${answered}/35 done).`); return; }
    try {
      const res = await api('/spot-checks', { method: 'POST', auth: true, body: { facilityId: Number(facilityId), visitDate, ipc, equipment: eq, notes: notes || null } });
      setResult({ ...res, facilityId: Number(facilityId) });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) { setError(err.message); }
  }

  if (result) {
    return (
      <div className="rounded-xl border border-line bg-white p-5" role="status">
        <h2 className="mb-1 text-2xl font-bold text-teal">{t('spotSaved', { score: result.score.total })}</h2>
        <p className="mb-4 text-ink-soft">IPC {result.score.ipcPassed}/{result.score.ipcTotal} · Equipment & triage {result.score.equipmentPassed}/{result.score.equipmentTotal}</p>
        {result.failedEquipment.length > 0 && (
          <>
            <p className="mb-2 font-bold">Is any failed item caused by a County HQ supply or repair delay? Flag it so the facility is not penalised once verified.</p>
            <ul className="mb-4 divide-y divide-line rounded-lg border border-line">
              {result.failedEquipment.map((k) => (
                <li key={k} className="flex items-center gap-3 p-3">
                  <span className="flex-1">{eqLabel(k)?.en}</span>
                  <Button variant="gold" onClick={() => onFlag({ facilityId: result.facilityId, itemKey: k })}>{t('flagThis')}</Button>
                </li>
              ))}
            </ul>
          </>
        )}
        <Button variant="secondary" onClick={() => { setResult(null); setIpc(allTrue(checklist.ipc)); setEq(allTrue(checklist.equipment)); setNotes(''); }}>{t('newSpotCheck')}</Button>
      </div>
    );
  }

  const input = 'min-h-tap w-full rounded-lg border-2 border-line bg-white px-3 focus:border-sky focus:outline-none';
  return (
    <div>
      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="mb-1 block font-bold">{t('facility')}</span>
          <select className={input} value={facilityId} onChange={(e) => setFacilityId(e.target.value)}>
            {facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select></label>
        <label className="block"><span className="mb-1 block font-bold">{t('visitDate')}</span>
          <input type="date" max={today()} className={input} value={visitDate} onChange={(e) => setVisitDate(e.target.value)} /></label>
      </div>
      <h2 className="mb-1 text-xl font-bold text-teal">{t('ipcSection')}</h2>
      <div className="mb-8 rounded-xl border border-line bg-white px-4">
        {checklist.ipc.map((i) => <YesNo key={i.key} item={i} value={ipc[i.key]} onChange={(v) => setIpc({ ...ipc, [i.key]: v })} />)}
      </div>
      <h2 className="mb-1 text-xl font-bold text-teal">{t('eqSection')}</h2>
      <div className="mb-8 rounded-xl border border-line bg-white px-4">
        {checklist.equipment.map((i) => <YesNo key={i.key} item={i} value={eq[i.key]} onChange={(v) => setEq({ ...eq, [i.key]: v })} />)}
      </div>
      <label className="mb-6 block"><span className="mb-1 block font-bold">{t('notes')}</span>
        <textarea rows={3} maxLength={500} className="w-full rounded-lg border-2 border-line p-3 focus:border-sky focus:outline-none" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 font-bold text-danger">{error}</p>}
      <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <p className="font-bold"><span className="text-2xl text-coastal">{passed}</span>/35 · {answered}/35 answered</p>
        <Button className="ml-auto" onClick={save}>{t('saveSpotCheck')}</Button>
      </div>
    </div>
  );
}

const STATUS_STYLE = { reported: 'bg-gold-light text-gold-dark', verified: 'bg-sky-light text-sky', rejected: 'bg-slate-100 text-ink-soft', resolved: 'bg-teal-light text-teal' };

export function FlagList({ user, reloadKey }) {
  const { L } = useI18n();
  const [flags, setFlags] = useState([]);
  const [error, setError] = useState(null);
  const load = useCallback(() => api('/fairness-flags', { auth: true }).then((r) => setFlags(r.flags)).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load, reloadKey]);
  const act = async (id, path, body) => {
    setError(null);
    try { await api(`/fairness-flags/${id}/${path}`, { method: 'PATCH', auth: true, body }); load(); } catch (e) { setError(e.message); }
  };
  const canVerify = user.role !== 'facility_incharge';
  return (
    <div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 font-bold text-danger">{error}</p>}
      {flags.length === 0 && <p className="rounded-xl border border-dashed border-line bg-white p-6 text-center text-ink-soft">No supply-chain flags yet. Report one when a stockout or broken item is waiting on County HQ.</p>}
      <ul className="grid gap-3">
        {flags.map((f) => (
          <li key={f.id} className="rounded-xl border border-line bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-bold">{f.facilityName}</p>
              <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${STATUS_STYLE[f.status]}`}>{f.status}</span>
              <span className="text-sm text-ink-soft">{f.category === 'stockout' ? 'Stockout' : 'Broken equipment'} · reported {f.reportedOn} by {f.reportedBy}</span>
            </div>
            <p className="mt-1 text-sm font-bold text-coastal">{L(eqLabel(f.itemKey))}</p>
            <p className="mt-1">{f.description}{f.hqReference && <span className="text-ink-soft"> (ref {f.hqReference})</span>}</p>
            {f.verifiedBy && <p className="mt-1 text-sm text-ink-soft">{f.status === 'rejected' ? 'Rejected' : 'Verified'} by {f.verifiedBy} on {f.verifiedOn}</p>}
            {canVerify && f.status === 'reported' && (
              <div className="mt-3 flex gap-2">
                <Button onClick={() => act(f.id, 'verify', { decision: 'verified' })}>Verify HQ delay</Button>
                <Button variant="secondary" onClick={() => act(f.id, 'verify', { decision: 'rejected' })}>Reject</Button>
              </div>
            )}
            {canVerify && f.status === 'verified' && <Button variant="secondary" className="mt-3" onClick={() => act(f.id, 'resolve')}>Mark resolved</Button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Inspector() {
  const { t } = useI18n();
  const user = session.user;
  const location = useLocation();
  const facilities = useScopedFacilities(user || {});
  const [preset, setPreset] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const onFlagsTab = location.pathname.endsWith('/flags');
  const scopeText = useMemo(() => (user?.role === 'schmt_inspector' ? `${user.subCounty} Sub-County` : user?.role === 'facility_incharge' ? facilities[0]?.name : 'All sub-counties'), [user, facilities]);

  if (!user) return <Navigate to="/login?next=/inspector" replace />;
  if (user.role === 'facility_incharge' && !onFlagsTab) return <Navigate to="/inspector/flags" replace />;

  const tab = ({ isActive }) => `min-h-tap inline-flex items-center rounded-t-lg border-b-4 px-4 font-bold ${isActive ? 'border-coastal text-coastal' : 'border-transparent text-ink-soft'}`;
  return (
    <section className="inspection-workspace mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-baseline gap-3">
        <h1 className="text-3xl font-bold text-coastal">{onFlagsTab ? t('flags') : t('newSpotCheck')}</h1>
        <p className="text-ink-soft">{user.name} · {scopeText}</p>
        <button type="button" className="ml-auto min-h-tap font-bold text-coastal underline" onClick={() => { session.clear(); window.location.assign('/'); }}>{t('signOut')}</button>
      </div>
      <nav className="mb-6 flex flex-wrap gap-1 border-b border-line">
        {user.role !== 'facility_incharge' && <NavLink end to="/inspector" className={tab}>{t('spotCheck')}</NavLink>}
        <NavLink to="/inspector/flags" className={tab}>{t('flags')}</NavLink>
        {user.role === 'county_admin' && <NavLink to="/admin" className={tab}>Dashboard</NavLink>}
      </nav>
      {!onFlagsTab && !preset && <SpotCheckForm facilities={facilities} onFlag={setPreset} />}
      {!onFlagsTab && preset && (
        <div>
          <FlagForm facilities={facilities} preset={preset} onDone={() => setReloadKey((k) => k + 1)} />
          <Button variant="secondary" className="mt-4" onClick={() => setPreset(null)}>{t('back')}</Button>
        </div>
      )}
      {onFlagsTab && (
        <div className="grid gap-6">
          <FlagForm facilities={facilities} onDone={() => setReloadKey((k) => k + 1)} />
          <FlagList user={user} reloadKey={reloadKey} />
        </div>
      )}
    </section>
  );
}
