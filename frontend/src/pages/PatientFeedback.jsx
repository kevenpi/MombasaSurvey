import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import FacilityPicker from '../components/FacilityPicker.jsx';
import defs from '@shared/survey-definitions.json';
import { useI18n } from '../lib/i18n.jsx';
import { api, ApiError, loadFacilities } from '../lib/api.js';
import { enqueue } from '../offline/queue.js';
import { useSync } from '../offline/SyncProvider.jsx';

const FACES = ['😠', '🙁', '😐', '🙂', '😄'];

function EmojiScale({ value, onChange, labelledBy }) {
  const { t } = useI18n();
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="patient-ratings grid grid-cols-5 gap-2 sm:gap-3">
      {[1, 2, 3, 4, 5].map((n) => {
        const chosen = value === n;
        return (
          <button key={n} type="button" role="radio" aria-checked={chosen} aria-label={`${n} – ${t(`rating${n}`)}`} onClick={() => onChange(n)}
            className={`flex min-h-[80px] flex-col items-center gap-1 py-2 text-center rounded-2xl border-[3px] bg-white transition-transform active:scale-95 ${chosen ? 'border-gold shadow-[0_0_0_4px_rgba(217,119,6,0.18)]' : 'border-line'}`}>
            <span className="text-4xl sm:text-5xl" aria-hidden="true">{FACES[n - 1]}</span>
            <span className="text-xs font-semibold leading-tight sm:text-sm">{t(`rating${n}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function PatientFeedback() {
  const [params, setParams] = useSearchParams();
  const { t } = useI18n();
  const raw = params.get('facility_id');
  const [facilities, setFacilities] = useState(null);
  useEffect(() => {
    let live = true;
    loadFacilities().then(list => { if (live) setFacilities(list); });
    return () => { live = false; };
  }, []);
  if (!raw) {
    return <section className="entry-panel mx-auto max-w-xl">
      <h1 className="mb-4">{t('patientFacility')}</h1>
      {facilities?.length ? <FacilityPicker facilities={facilities} value={null} onChange={f => setParams({ facility_id: String(f.id) })} />
        : <p role="status">{facilities ? t('pUnknownFacility') : '…'}</p>}
    </section>;
  }
  const id = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(id) || (facilities?.length && !facilities.some(f => f.id === id))) {
    return <p role="alert" className="entry-panel mx-auto max-w-xl">{t('pUnknownFacility')}</p>;
  }
  return <PatientSurvey key={id} facilityId={id} facility={facilities?.find(f => f.id === id)} />;
}

function PatientSurvey({ facilityId, facility }) {
  const { t, L, lang } = useI18n();
  const { refresh, syncNow } = useSync();
  const [screen, setScreen] = useState(0); // 0 courtesy, 1 clarity, 2 department+send, 3 thanks
  const [answers, setAnswers] = useState({ courtesyRating: 0, clarityRating: 0, departments: [], comment: '' });
  const [challenge, setChallenge] = useState(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const startedAt = useRef(Date.now());
  const submissionId = useRef(null);

  const newChallenge = useCallback(() => {
    setCaptchaAnswer('');
    api('/patient/challenge').then(setChallenge).catch(() => setChallenge(null));
  }, []);

  useEffect(() => {
    newChallenge();
  }, [facilityId, newChallenge]);

  useEffect(() => {
    if (screen !== 3) return undefined;
    const timer = setTimeout(reset, 8000); // kiosk: get ready for the next patient
    return () => clearTimeout(timer);
  });

  function reset() {
    setAnswers({ courtesyRating: 0, clarityRating: 0, departments: [], comment: '' });
    setScreen(0);
    setError(null);
    startedAt.current = Date.now();
    submissionId.current = null;
    newChallenge();
  }

  const rate = (key, nextScreen) => (n) => {
    setAnswers((a) => ({ ...a, [key]: n }));
    setTimeout(() => setScreen(nextScreen), 350);
  };

  function toggleDepartment(key) {
    setAnswers(current => ({
      ...current,
      departments: current.departments.includes(key)
        ? current.departments.filter(department => department !== key)
        : [...current.departments, key],
    }));
  }

  async function send() {
    if (!answers.departments.length) { setError(t('required')); return; }
    if (challenge && !captchaAnswer) { setError(t('pCaptcha', { item: challenge.target[lang] })); return; }
    setSending(true);
    setError(null);
    submissionId.current ??= crypto.randomUUID();
    const payload = {
      clientSubmissionId: submissionId.current,
      facilityId, courtesyRating: answers.courtesyRating, clarityRating: answers.clarityRating,
      department: answers.departments, comment: answers.comment.trim() || null, language: lang,
      website: honeypot, startedAt: startedAt.current,
    };
    try {
      if (!challenge || !navigator.onLine) throw new ApiError(0, 'NETWORK', 'offline');
      await api('/patient/feedback', { method: 'POST', body: { ...payload, captchaToken: challenge.token, captchaAnswer } });
      setScreen(3);
    } catch (err) {
      if (err.code === 'NETWORK') {
        await enqueue('patient_feedback', payload); // kiosk without signal: saved, sent later
        await refresh();
        syncNow();
        setScreen(3);
      } else if (err.code === 'CAPTCHA_FAILED') {
        setError(err.message);
        newChallenge();
      } else {
        setError(err.message);
      }
    } finally { setSending(false); }
  }


  return (
    <section className="patient-panel mx-auto max-w-2xl">
      {facility && <p className="mb-1 text-center text-sm font-bold text-teal">{facility.name}</p>}
      {screen < 3 && (
        <div className="mb-6 flex justify-center gap-2" aria-hidden="true">
          {[0, 1, 2].map((i) => <span key={i} className={`h-2.5 w-10 rounded-full ${i <= screen ? 'bg-gold' : 'bg-line'}`} />)}
        </div>
      )}

      {screen === 0 && (
        <div>
          <h1 id="q1" className="mb-6 text-center text-kiosk font-bold">{t('pCourtesy')}</h1>
          <EmojiScale labelledBy="q1" value={answers.courtesyRating} onChange={rate('courtesyRating', 1)} />
        </div>
      )}

      {screen === 1 && (
        <div>
          <h1 id="q2" className="mb-6 text-center text-kiosk font-bold">{t('pClarity')}</h1>
          <EmojiScale labelledBy="q2" value={answers.clarityRating} onChange={rate('clarityRating', 2)} />
          <button type="button" onClick={() => setScreen(0)} className="mt-6 min-h-tap w-full rounded-lg font-bold text-coastal underline">{t('back')}</button>
        </div>
      )}

      {screen === 2 && (
        <div>
          <h1 className="mb-1 text-center text-2xl font-bold">{t('pDept')}</h1>
          <p className="mb-4 text-center text-ink-soft">{t('pDeptHelp')}</p>
          <div className="mb-6 grid grid-cols-2 gap-2">
            {defs.departments.map((d) => (
              <button key={d.key} type="button" aria-pressed={answers.departments.includes(d.key)} onClick={() => toggleDepartment(d.key)}
                className={`min-h-[56px] rounded-xl border-2 px-3 text-base font-bold ${answers.departments.includes(d.key) ? 'border-sky bg-sky text-white' : 'border-line bg-white'}`}>
                {L(d)}
              </button>
            ))}
          </div>
          <label htmlFor="pcomment" className="mb-1 block font-bold">{t('pComment')}</label>
          <textarea id="pcomment" rows={2} maxLength={defs.limits.patientCommentMax} value={answers.comment}
            onChange={(e) => setAnswers((a) => ({ ...a, comment: e.target.value }))}
            className="mb-6 w-full rounded-lg border-2 border-line p-3 focus:border-sky focus:outline-none" />
          {/* Honeypot: hidden from people, filled by bots */}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)}
            className="absolute -left-[9999px] h-0 w-0 opacity-0" aria-hidden="true" />

          {challenge && (
            <div className="mb-6 rounded-xl border border-line bg-white p-4">
              <p className="mb-3 text-center text-lg font-bold">
                {t('pCaptcha', { item: challenge.target[lang] })} <span className="text-3xl" aria-hidden="true">{challenge.target.emoji}</span>
              </p>
              <div className="grid grid-cols-4 gap-2">
                {challenge.options.map((o) => (
                  <button key={o.key} type="button" aria-pressed={captchaAnswer === o.key} aria-label={o.key} onClick={() => setCaptchaAnswer(o.key)}
                    className={`min-h-[64px] rounded-xl border-2 text-3xl ${captchaAnswer === o.key ? 'border-sky bg-sky-light' : 'border-line bg-white'}`}>{o.emoji}</button>
                ))}
              </div>
            </div>
          )}
          {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-center font-bold text-danger">{error}</p>}
          <button type="button" onClick={send} disabled={sending}
            className="min-h-[64px] w-full rounded-xl bg-coastal text-xl font-bold text-white disabled:opacity-60">{sending ? '…' : t('pSend')}</button>
          <button type="button" onClick={() => setScreen(1)} className="mt-3 min-h-tap w-full rounded-lg font-bold text-coastal underline">{t('back')}</button>
        </div>
      )}

      {screen === 3 && (
        <div className="py-10 text-center" role="status">
          <p className="mb-4 text-7xl" aria-hidden="true">🙏</p>
          <h1 className="mb-2 text-kiosk font-bold text-teal">{t('pThanks')}</h1>
          <p className="mb-8 text-lg text-ink-soft">{t('pThanksSub')}</p>
          <button type="button" onClick={reset} className="min-h-[56px] rounded-xl border-2 border-coastal px-8 text-lg font-bold text-coastal">{t('pAnother')}</button>
        </div>
      )}
    </section>
  );
}
