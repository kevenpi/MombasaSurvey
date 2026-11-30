import { useEffect, useMemo, useState } from 'react';
import defs from '@shared/survey-definitions.json';
import { useI18n } from '../lib/i18n.jsx';
import { api, ApiError, loadFacilities } from '../lib/api.js';
import { enqueue, clearNotice } from '../offline/queue.js';
import { useSync } from '../offline/SyncProvider.jsx';
import FacilityPicker from '../components/FacilityPicker.jsx';
import { Question, ChoiceList, MultiChoice, ScaleRow, TextArea, StepProgress, Button } from '../components/Fields.jsx';

const L = defs.limits;
const TOTAL_STEPS = 5;
const DRAFT_KEY = 'chsirs.staffDraft'; // answers only – the P/No is never written to localStorage

const emptyAnswers = () => ({
  facilityId: null, facilityLevel: '', cadre: '', tenure: '',
  bottlenecks: [], bottleneckOther: '', delayPoints: [], delayOther: '', customerService: {}, teamwork: {}, serviceComment: '',
  safetyFrequency: {}, safetyCulture: {}, reportsMade: '', safetyComment: '',
  motivators: [], teamSplit: '', tierFairness: '', metrics: [], distrust: [],
  wantsNomination: null, nomination: { name: '', role: '', reason: '' }, finalAdvice: '',
});

const allRated = (obj, items) => items.every((i) => obj[i.key] !== undefined);

function validateStep(step, a) {
  const e = {};
  if (step === 1) {
    if (!a.facilityId) e.facilityId = true;
    if (!a.facilityLevel) e.facilityLevel = true;
    if (!a.cadre) e.cadre = true;
    if (!a.tenure) e.tenure = true;
  }
  if (step === 2) {
    if (!a.bottlenecks.length) e.bottlenecks = true;
    if (!a.delayPoints.length) e.delayPoints = true;
    if (!allRated(a.customerService, defs.customerServiceItems)) e.customerService = true;
    if (!allRated(a.teamwork, defs.teamworkItems)) e.teamwork = true;
  }
  if (step === 3) {
    if (!allRated(a.safetyFrequency, defs.safetyFrequencyItems)) e.safetyFrequency = true;
    if (!allRated(a.safetyCulture, defs.safetyCultureItems)) e.safetyCulture = true;
    if (!a.reportsMade) e.reportsMade = true;
  }
  if (step === 4) {
    for (const k of ['motivators', 'metrics', 'distrust']) if (!a[k].length) e[k] = true;
    if (!a.teamSplit) e.teamSplit = true;
    if (!a.tierFairness) e.tierFairness = true;
  }
  if (step === 5 && a.wantsNomination) {
    const n = a.nomination;
    if (n.name.trim().length < 2) e.nomName = true;
    if (!n.role) e.nomRole = true;
    if (n.reason.trim().length < 5) e.nomReason = true;
  }
  return e;
}

/** Shape the API expects (strict schema): drop UI-only fields, blank text -> null. */
export function toPayload(a, lang) {
  const blank = (s) => (s && s.trim() ? s.trim() : null);
  return {
    facilityId: Number(a.facilityId), facilityLevel: a.facilityLevel, cadre: a.cadre, tenure: a.tenure,
    bottlenecks: a.bottlenecks, bottleneckOther: a.bottlenecks.includes('other') ? blank(a.bottleneckOther) : null, delayPoints: a.delayPoints, delayOther: a.delayPoints.includes('other') ? blank(a.delayOther) : null, customerService: a.customerService, teamwork: a.teamwork,
    serviceComment: blank(a.serviceComment), safetyFrequency: a.safetyFrequency, safetyCulture: a.safetyCulture,
    reportsMade: a.reportsMade, safetyComment: blank(a.safetyComment), motivators: a.motivators, teamSplit: a.teamSplit,
    tierFairness: a.tierFairness, metrics: a.metrics, distrust: a.distrust,
    nomination: a.wantsNomination ? { name: a.nomination.name.trim(), role: a.nomination.role, reason: a.nomination.reason.trim() } : null,
    finalAdvice: blank(a.finalAdvice), language: lang,
  };
}

export default function StaffSurvey() {
  const { t, lang } = useI18n();
  const { online, syncNow, refresh, pending, notices } = useSync();
  const [stage, setStage] = useState('identify'); // identify | form | done | queued
  const [identifier, setIdentifier] = useState('');
  const [verifyMsg, setVerifyMsg] = useState(null);
  const [checking, setChecking] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [facilities, setFacilities] = useState([]);
  const [step, setStep] = useState(1);
  const [answers, setAnswers] = useState(() => {
    try { return { ...emptyAnswers(), ...JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') }; } catch { return emptyAnswers(); }
  });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  useEffect(() => { loadFacilities().then(setFacilities); }, []);
  useEffect(() => {
    if (stage === 'form') try { localStorage.setItem(DRAFT_KEY, JSON.stringify(answers)); } catch { /* ignore */ }
  }, [answers, stage]);

  const set = (key) => (value) => setAnswers((a) => ({ ...a, [key]: value }));
  const setIn = (key, sub) => (value) => setAnswers((a) => ({ ...a, [key]: { ...a[key], [sub]: value } }));
  const sortedFacilities = useMemo(() => [...facilities].sort((x, y) => x.name.localeCompare(y.name)), [facilities]);

  async function verify(e) {
    e.preventDefault();
    setVerifyMsg(null);
    const id = identifier.trim();
    if (id.length < 4) { setVerifyMsg({ kind: 'error', text: t('required') }); return; }
    if (!navigator.onLine) { setOfflineMode(true); setStage('form'); return; }
    setChecking(true);
    try {
      const res = await api('/staff/verify', { method: 'POST', body: { identifier: id } });
      if (res.facilityHint && !answers.facilityId) {
        setAnswers((a) => ({ ...a, facilityId: res.facilityHint.id, facilityLevel: res.facilityHint.level }));
      }
      setOfflineMode(false);
      setStage('form');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NETWORK') { setOfflineMode(true); setStage('form'); return; }
      const text = err.code === 'ALREADY_SUBMITTED' ? t('alreadyDone') : err.code === 'NOT_ELIGIBLE' ? t('notEligible') : err.message;
      setVerifyMsg({ kind: 'error', text });
    } finally { setChecking(false); }
  }

  function next() {
    const e = validateStep(step, answers);
    setErrors(e);
    if (Object.keys(e).length) {
      requestAnimationFrame(() => document.querySelector('[role="alert"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    if (step < TOTAL_STEPS) { setStep(step + 1); window.scrollTo({ top: 0 }); } else submit();
  }

  async function submit() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Always go through the outbox: if the network drops mid-submit, nothing is lost.
      const item = await enqueue('staff_survey', { identifier: identifier.trim(), answers: toPayload(answers, lang) });
      let outcome = null;
      if (navigator.onLine) {
        const summary = await syncNow();
        outcome = summary && summary.outcomes.find((o) => o.clientSubmissionId === item.clientSubmissionId);
      }
      await refresh();
      if (outcome && outcome.status === 'accepted') {
        localStorage.removeItem(DRAFT_KEY);
        setStage('done');
      } else if (outcome && (outcome.status === 'duplicate' || outcome.status === 'rejected')) {
        await clearNotice(item.clientSubmissionId);
        await refresh();
        setSubmitError(outcome.status === 'duplicate' ? t('alreadyDone') : outcome.code === 'NOT_ELIGIBLE' ? t('notEligible') : outcome.message);
      } else {
        localStorage.removeItem(DRAFT_KEY);
        setStage('queued');
      }
    } finally { setSubmitting(false); }
  }

  const err = (k) => (errors[k] ? t('required') : null);

  if (stage === 'identify') {
    return (
      <section className="staff-survey entry-panel mx-auto max-w-xl">
        <h1 className="mb-2 text-3xl font-bold text-coastal">{t('startSurvey')}</h1>
        <p className="mb-6 text-ink-soft">{t('homeIntro')} {t('surveyPrivacy')}</p>
        <form onSubmit={verify} className="entry-fields">
          <label htmlFor="pno" className="mb-1 block text-lg font-bold">{t('pnoLabel')}</label>
          <p className="mb-3 text-sm text-ink-soft">{t('pnoHelp')}</p>
          <input id="pno" inputMode="text" autoComplete="off" autoCapitalize="characters" spellCheck="false" value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className="mb-4 min-h-tap w-full rounded-lg border-2 border-line px-4 text-xl tracking-wider focus:border-sky focus:outline-none" />
          {verifyMsg && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 font-bold text-danger">{verifyMsg.text}</p>}
          {!online && <p className="mb-4 rounded-lg bg-gold-light p-3 text-sm text-gold-dark">{t('offlineVerify')}</p>}
          <Button type="submit" className="w-full" disabled={checking}>{checking ? t('checking') : t('checkNumber')}</Button>
        </form>
      </section>
    );
  }

  if (stage === 'done' || stage === 'queued') {
    // A queued survey flips to "done" once auto-sync has delivered it.
    const done = stage === 'done' || (pending === 0 && notices.length === 0);
    return (
      <section className="mx-auto max-w-xl rounded-xl border border-line bg-white p-6 text-center" role="status">
        <div className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full text-3xl text-white ${done ? 'bg-teal' : 'bg-gold'}`} aria-hidden="true">{done ? '✓' : '⇅'}</div>
        <h1 className="mb-2 text-2xl font-bold">{done ? t('thanksTitle') : t('queuedTitle')}</h1>
        <p className="text-ink-soft">{done ? t('thanksBody') : t('queuedBody')}</p>
      </section>
    );
  }

  const titles = [t('s1'), t('s2'), t('s3'), t('s4'), t('s5')];
  return (
    <section className="staff-survey survey-workspace mx-auto max-w-2xl">
      <StepProgress step={step} total={TOTAL_STEPS} title={titles[step - 1]} />
      {offlineMode && <p className="mb-6 rounded-lg bg-gold-light p-3 text-sm text-gold-dark">{t('offlineVerify')}</p>}

      {step === 1 && (
        <>
          <Question label={t('qFacility')} error={err('facilityId')} as="div">
            <FacilityPicker facilities={sortedFacilities} value={answers.facilityId}
              onChange={f => setAnswers(a => ({ ...a, facilityId: f.id, facilityLevel: `L${f.level}` }))} />
          </Question>
          <Question label={t('qLevel')} error={err('facilityLevel')}>
            <ChoiceList name="level" options={defs.facilityLevels} value={answers.facilityLevel} onChange={set('facilityLevel')} columns={2} />
          </Question>
          <Question label={t('qCadre')} error={err('cadre')}>
            <ChoiceList name="cadre" options={defs.cadres} value={answers.cadre} onChange={set('cadre')} columns={2} />
          </Question>
          <Question label={t('qTenure')} error={err('tenure')}>
            <ChoiceList name="tenure" options={defs.tenure} value={answers.tenure} onChange={set('tenure')} columns={2} />
          </Question>
        </>
      )}

      {step === 2 && (
        <>
          <Question label={t('qBottlenecks')} error={err('bottlenecks')}>
            <MultiChoice options={defs.bottlenecks} value={answers.bottlenecks} onChange={set('bottlenecks')} max={L.bottlenecksMax} instruction={t('bottleneckHelp')} />
            {answers.bottlenecks.includes('other') && <div className="mt-3">
              <TextArea label={t('bottleneckOther')} value={answers.bottleneckOther} onChange={set('bottleneckOther')} max={L.openTextMax} />
            </div>}
          </Question>
          <Question label={t('qDelays')} error={err('delayPoints')}>
            <MultiChoice options={defs.delayPoints} value={answers.delayPoints} onChange={set('delayPoints')} max={L.delayPointsMax} />
            {answers.delayPoints.includes('other') && <div className="mt-3">
              <TextArea label={t('delayOther')} value={answers.delayOther} onChange={set('delayOther')} max={L.openTextMax} />
            </div>}
          </Question>
          <Question label={t('qCustomer')} error={err('customerService')}>
            {defs.customerServiceItems.map((i) => <ScaleRow key={i.key} statement={i} scale={defs.likertScale} value={answers.customerService[i.key]} onChange={setIn('customerService', i.key)} />)}
          </Question>
          <Question label={t('qTeamwork')} error={err('teamwork')}>
            {defs.teamworkItems.map((i) => <ScaleRow key={i.key} statement={i} scale={defs.likertScale} value={answers.teamwork[i.key]} onChange={setIn('teamwork', i.key)} />)}
          </Question>
          <Question label={t('qServiceText')} optional as="div">
            <TextArea value={answers.serviceComment} onChange={set('serviceComment')} max={L.openTextMax} />
          </Question>
        </>
      )}

      {step === 3 && (
        <>
          <Question label={t('qSafetyFreq')} error={err('safetyFrequency')}>
            {defs.safetyFrequencyItems.map((i) => <ScaleRow key={i.key} statement={i} scale={defs.frequencyScale} value={answers.safetyFrequency[i.key]} onChange={setIn('safetyFrequency', i.key)} />)}
          </Question>
          <Question label={t('qSafetyCulture')} error={err('safetyCulture')}>
            {defs.safetyCultureItems.map((i) => <ScaleRow key={i.key} statement={i} scale={defs.likertScale} value={answers.safetyCulture[i.key]} onChange={setIn('safetyCulture', i.key)} />)}
          </Question>
          <Question label={t('qReports')} error={err('reportsMade')}>
            <ChoiceList name="reports" options={defs.reportsMade} value={answers.reportsMade} onChange={set('reportsMade')} columns={2} />
          </Question>
          <Question label={t('qSafetyText')} optional as="div">
            <TextArea value={answers.safetyComment} onChange={set('safetyComment')} max={L.openTextMax} />
          </Question>
        </>
      )}

      {step === 4 && (
        <>
          <Question label={t('qMotivators')} error={err('motivators')}>
            <MultiChoice options={defs.motivators} value={answers.motivators} onChange={set('motivators')} max={L.motivatorsMax} />
          </Question>
          <Question label={t('qSplit')} error={err('teamSplit')}>
            <ChoiceList name="split" options={defs.teamSplit} value={answers.teamSplit} onChange={set('teamSplit')} />
          </Question>
          <Question label={t('qTierFair')} error={err('tierFairness')}>
            <ChoiceList name="tier" options={defs.tierFairness} value={answers.tierFairness} onChange={set('tierFairness')} />
          </Question>
          <Question label={t('qMetrics')} error={err('metrics')}>
            <MultiChoice options={defs.metrics} value={answers.metrics} onChange={set('metrics')} max={L.metricsMax} />
          </Question>
          <Question label={t('qDistrust')} error={err('distrust')}>
            <MultiChoice options={defs.distrust} value={answers.distrust} onChange={set('distrust')} max={L.distrustMax} />
          </Question>
        </>
      )}

      {step === 5 && (
        <>
          <Question label={t('qNominate')} optional>
            <ChoiceList name="nominate" options={[{ key: 'yes', en: t('nominateYes'), sw: t('nominateYes') }, { key: 'no', en: t('nominateNo'), sw: t('nominateNo') }]}
              value={answers.wantsNomination === null ? '' : answers.wantsNomination ? 'yes' : 'no'} onChange={(v) => set('wantsNomination')(v === 'yes')} columns={2} />
          </Question>
          {answers.wantsNomination && (
            <div className="mb-8 rounded-xl border-l-4 border-gold bg-white p-4">
              <label className="mb-1 block font-bold" htmlFor="nomName">{t('nomName')}</label>
              <input id="nomName" maxLength={100} value={answers.nomination.name} onChange={(e) => setIn('nomination', 'name')(e.target.value)}
                className="mb-1 min-h-tap w-full rounded-lg border-2 border-line px-3 focus:border-sky focus:outline-none" />
              {errors.nomName && <p role="alert" className="mb-2 text-sm font-bold text-danger">{t('required')}</p>}
              <p className="mb-1 mt-4 font-bold">{t('nomRole')}</p>
              <ChoiceList name="nomRole" options={defs.nomineeRoles} value={answers.nomination.role} onChange={setIn('nomination', 'role')} />
              {errors.nomRole && <p role="alert" className="mt-1 text-sm font-bold text-danger">{t('required')}</p>}
              <div className="mt-4"><TextArea label={t('nomReason')} value={answers.nomination.reason} onChange={setIn('nomination', 'reason')} max={L.openTextMax} /></div>
              {errors.nomReason && <p role="alert" className="text-sm font-bold text-danger">{t('required')}</p>}
            </div>
          )}
          <Question label={t('qAdvice')} optional as="div">
            <TextArea value={answers.finalAdvice} onChange={set('finalAdvice')} max={L.openTextMax} />
          </Question>
        </>
      )}

      {submitError && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 font-bold text-danger">{submitError}</p>}
      <div className="sticky bottom-0 -mx-4 flex gap-3 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur">
        {step > 1 && <Button variant="secondary" onClick={() => { setStep(step - 1); setErrors({}); window.scrollTo({ top: 0 }); }}>{t('back')}</Button>}
        <Button className="ml-auto flex-1 sm:flex-none" onClick={next} disabled={submitting}>{step === TOTAL_STEPS ? (submitting ? t('syncing') : t('submit')) : t('next')}</Button>
      </div>
    </section>
  );
}
