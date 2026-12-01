import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

// UI strings. Option labels for questions live in /shared/survey-definitions.json.
// Swahili: please have the county language/communications officer review before launch.
const STRINGS = {
  en: {
    countyName: 'Mombasa County', departmentName: 'Department of Health',
    deptTitle: 'Mombasa County Department of Health',
    online: 'Online', offline: 'Offline – saved locally',
    offlineBanner: "You're offline. Anything you submit is saved on this phone and sent automatically later.",
    homeTitle: 'How are we doing?',
    homeIntro: 'Help improve health services in Mombasa County.',
    surveyPrivacy: 'Your answers are anonymous.',
    staffCard: 'I work at a county facility', staffCardSub: 'Staff survey · about 5 minutes',
    patientCard: 'I am a patient or visitor', patientCardSub: 'Three quick questions about today',
    adminSignIn: 'Admin sign in',
    startSurvey: 'Start the staff survey',
    pnoLabel: 'Payroll Number (P/No) or National ID',
    pnoHelp: 'We use this only to check you are on the staff list and to stop double entries. It is removed before your answers are saved.',
    checkNumber: 'Continue', checking: 'Checking…',
    offlineVerify: "You're offline. You can fill the survey now; we'll check your number automatically when the connection returns.",
    step: 'Step {n} of {total}', next: 'Next', back: 'Back', submit: 'Submit my answers',
    selectUpTo: 'Choose up to {n}', limitReached: 'You have chosen {n}. Untick one to change your choice.',
    required: 'Please answer this question.', optional: 'Optional',
    charsLeft: '{n} characters left',
    s1: 'About you', s2: 'Your work and our patients', s3: 'Patient safety', s4: 'Designing the rewards', s5: 'Recognise a colleague',
    qFacility: 'Which facility do you work at?', qLevel: 'Facility level', qCadre: 'Your cadre', qTenure: 'How long have you worked for the county?',
    bottleneckHelp: 'Choose 1, 2 or 3.', bottleneckOther: 'What else slows you down? (optional)',
    delayOther: 'Where else do patients wait? (optional)',
    qBottlenecks: 'What slows down your daily work the most?', qDelays: 'Where do patients wait the longest?',
    qCustomer: 'How much do you agree?', qTeamwork: 'Teamwork at your facility',
    qServiceText: 'One thing that would make service better for patients',
    qSafetyFreq: 'How often does this happen at your facility?', qSafetyCulture: 'Reporting problems',
    qReports: 'How many safety incidents or near-misses did you report in the last 3 months?',
    qSafetyText: 'Anything else about patient safety',
    qMotivators: 'Which rewards would motivate you most?', qSplit: 'How should rewards be shared?',
    qTierFair: 'How should facilities be compared?', qMetrics: 'What should count when scoring a facility?',
    qDistrust: 'What would make you distrust a rewards programme?',
    qNominate: 'Would you like to nominate a colleague?', nomName: "Colleague's name", nomRole: 'Their role', nomReason: 'Why do they deserve recognition?',
    nominateYes: 'Yes, nominate someone', nominateNo: 'No, skip',
    qAdvice: 'Any final advice for the County Health team?',
    chooseFacility: 'Choose your facility', searchFacility: 'Search by facility or sub-county', noFacilityMatches: 'No matching facilities.',
    thanksTitle: 'Asante! Your answers are in.', thanksBody: 'Your survey was saved without your payroll number.',
    queuedTitle: 'Saved on this phone', queuedBody: "You're offline. Your survey is saved on this phone and will send itself when the internet is back. Keep the app installed until then.",
    alreadyDone: 'Our records show a survey was already submitted for this number in this cycle.',
    notEligible: 'This number is not on the active county staff list. Check it, or ask your in-charge.',
    pendingSync: '{n} saved {item} waiting to send', item1: 'submission', itemN: 'submissions',
    syncNow: 'Send now', syncing: 'Sending…', syncedAll: 'All saved submissions have been sent.',
    syncProblem: 'One saved submission could not be accepted: {msg}', dismiss: 'Dismiss',
    // patient
    patientFacility: 'Which facility did you visit?',
    pTitle: 'Tell us about your visit today', pCourtesy: 'How kind and respectful were our staff?',
    pClarity: 'How clear were the instructions, and how fair was the waiting time?',
    pDept: 'Which departments did you visit?', pDeptHelp: 'Select all that apply.', pComment: 'Anything else? (optional)',
    pCaptcha: 'To show you are a person, tap the {item}', pSend: 'Send', pThanks: 'Thank you! Asante sana!',
    pThanksSub: 'Your feedback helps this facility improve.', pAnother: 'Next patient',
    pUnknownFacility: 'This feedback link is missing its facility. Please scan the QR code on the wall poster again.',
    rating1: 'Very bad', rating2: 'Bad', rating3: 'Okay', rating4: 'Good', rating5: 'Very good',
    // auth & inspector
    signIn: 'Sign in', username: 'Username', password: 'Password', signOut: 'Sign out',
    spotCheck: 'Spot-check', flags: 'Supply-chain flags', newSpotCheck: 'New unannounced spot-check',
    visitDate: 'Visit date', facility: 'Facility', ipcSection: 'Infection prevention & control (20)',
    eqSection: 'Equipment & triage readiness (15)', yes: 'Yes', no: 'No', notes: 'Notes',
    saveSpotCheck: 'Save spot-check', spotSaved: 'Spot-check saved: {score}/35',
    flagThis: 'Flag as HQ delay', reportFlag: 'Report a stockout or broken equipment',
  },
  sw: {
    countyName: 'Kaunti ya Mombasa', departmentName: 'Idara ya Afya',
    deptTitle: 'Idara ya Afya – Kaunti ya Mombasa',
    online: 'Mtandaoni', offline: 'Nje ya mtandao – imehifadhiwa kwenye simu',
    offlineBanner: 'Uko nje ya mtandao. Chochote utakachotuma kinahifadhiwa kwenye simu hii na kitatumwa baadaye.',
    homeTitle: 'Tunafanyaje?',
    homeIntro: 'Saidia kuboresha huduma za afya Kaunti ya Mombasa.',
    surveyPrivacy: 'Majibu yako ni siri.',
    staffCard: 'Ninafanya kazi katika kituo cha kaunti', staffCardSub: 'Dodoso la wafanyakazi · dakika 5 hivi',
    patientCard: 'Mimi ni mgonjwa au mgeni', patientCardSub: 'Maswali matatu mafupi kuhusu leo',
    adminSignIn: 'Ingia kama msimamizi',
    startSurvey: 'Anza dodoso la wafanyakazi',
    pnoLabel: 'Nambari ya Mshahara (P/No) au Kitambulisho',
    pnoHelp: 'Tunaitumia tu kuthibitisha kuwa uko kwenye orodha ya wafanyakazi na kuzuia kujaza mara mbili. Inaondolewa kabla majibu yako kuhifadhiwa.',
    checkNumber: 'Endelea', checking: 'Inakagua…',
    offlineVerify: 'Uko nje ya mtandao. Unaweza kujaza dodoso sasa; tutakagua nambari yako mtandao ukirudi.',
    step: 'Hatua {n} kati ya {total}', next: 'Mbele', back: 'Nyuma', submit: 'Tuma majibu yangu',
    selectUpTo: 'Chagua hadi {n}', limitReached: 'Umechagua {n}. Ondoa moja ili ubadilishe.',
    required: 'Tafadhali jibu swali hili.', optional: 'Si lazima',
    charsLeft: 'Herufi {n} zimebaki',
    s1: 'Kuhusu wewe', s2: 'Kazi yako na wagonjwa wetu', s3: 'Usalama wa wagonjwa', s4: 'Kubuni zawadi', s5: 'Mtambue mwenzako',
    qFacility: 'Unafanya kazi kituo gani?', qLevel: 'Ngazi ya kituo', qCadre: 'Kada yako', qTenure: 'Umefanya kazi na kaunti kwa muda gani?',
    bottleneckHelp: 'Chagua 1, 2 au 3.', bottleneckOther: 'Ni nini kingine kinachokuchelewesha? (si lazima)',
    delayOther: 'Ni wapi pengine wagonjwa husubiri? (si lazima)',
    qBottlenecks: 'Ni nini kinachochelewesha kazi yako ya kila siku zaidi?', qDelays: 'Wagonjwa husubiri muda mrefu zaidi wapi?',
    qCustomer: 'Unakubaliana kwa kiasi gani?', qTeamwork: 'Ushirikiano katika kituo chako',
    qServiceText: 'Jambo moja ambalo lingeboresha huduma kwa wagonjwa',
    qSafetyFreq: 'Hili hutokea mara ngapi katika kituo chako?', qSafetyCulture: 'Kuripoti matatizo',
    qReports: 'Uliripoti matukio mangapi ya usalama au karibu-makosa miezi 3 iliyopita?',
    qSafetyText: 'Jambo lingine lolote kuhusu usalama wa wagonjwa',
    qMotivators: 'Ni zawadi zipi zingekuhamasisha zaidi?', qSplit: 'Zawadi zigawanywe vipi?',
    qTierFair: 'Vituo vilinganishwe vipi?', qMetrics: 'Nini kihesabiwe katika kupima kituo?',
    qDistrust: 'Nini kingekufanya usiamini mpango wa zawadi?',
    qNominate: 'Ungependa kumpendekeza mwenzako?', nomName: 'Jina la mwenzako', nomRole: 'Kazi yake', nomReason: 'Kwa nini anastahili kutambuliwa?',
    nominateYes: 'Ndiyo, pendekeza mtu', nominateNo: 'Hapana, ruka',
    qAdvice: 'Ushauri wowote wa mwisho kwa timu ya Afya ya Kaunti?',
    chooseFacility: 'Chagua kituo chako', searchFacility: 'Tafuta kituo au kaunti ndogo', noFacilityMatches: 'Hakuna kituo kilichopatikana.',
    thanksTitle: 'Asante! Majibu yako yamepokelewa.', thanksBody: 'Dodoso lako limehifadhiwa bila nambari yako ya mshahara.',
    queuedTitle: 'Imehifadhiwa kwenye simu hii', queuedBody: 'Uko nje ya mtandao. Dodoso lako limehifadhiwa kwenye simu hii na litajituma mtandao ukirudi. Usiondoe programu hadi wakati huo.',
    alreadyDone: 'Kumbukumbu zinaonyesha dodoso tayari limewasilishwa kwa nambari hii katika mzunguko huu.',
    notEligible: 'Nambari hii haipo kwenye orodha ya wafanyakazi wa kaunti. Ikague, au muulize msimamizi wako.',
    pendingSync: '{n} {item} zinasubiri kutumwa', item1: 'fomu', itemN: 'fomu',
    syncNow: 'Tuma sasa', syncing: 'Inatuma…', syncedAll: 'Fomu zote zilizohifadhiwa zimetumwa.',
    syncProblem: 'Fomu moja iliyohifadhiwa haikukubaliwa: {msg}', dismiss: 'Funga',
    patientFacility: 'Ulitembelea kituo gani?',
    pTitle: 'Tueleze kuhusu ziara yako leo', pCourtesy: 'Wafanyakazi wetu walikuwa wapole na wenye heshima kiasi gani?',
    pClarity: 'Maelekezo yalikuwa wazi kiasi gani, na muda wa kusubiri ulikuwa wa haki?',
    pDept: 'Ulitembelea idara gani?', pDeptHelp: 'Chagua idara zote ulizotembelea.', pComment: 'Jambo lingine? (si lazima)',
    pCaptcha: 'Kuonyesha wewe ni mtu, gusa {item}', pSend: 'Tuma', pThanks: 'Asante sana!',
    pThanksSub: 'Maoni yako yanasaidia kituo hiki kuboresha huduma.', pAnother: 'Mgonjwa anayefuata',
    pUnknownFacility: 'Kiungo hiki hakina kituo. Tafadhali changanua tena msimbo wa QR ulio ukutani.',
    rating1: 'Mbaya sana', rating2: 'Mbaya', rating3: 'Sawa', rating4: 'Nzuri', rating5: 'Nzuri sana',
    signIn: 'Ingia', username: 'Jina la mtumiaji', password: 'Nenosiri', signOut: 'Toka',
    spotCheck: 'Ukaguzi', flags: 'Taarifa za ugavi', newSpotCheck: 'Ukaguzi mpya wa ghafla',
    visitDate: 'Tarehe ya ziara', facility: 'Kituo', ipcSection: 'Kuzuia na kudhibiti maambukizi (20)',
    eqSection: 'Vifaa na utayari wa triage (15)', yes: 'Ndiyo', no: 'Hapana', notes: 'Maelezo',
    saveSpotCheck: 'Hifadhi ukaguzi', spotSaved: 'Ukaguzi umehifadhiwa: {score}/35',
    flagThis: 'Ripoti kama ucheleweshaji wa makao makuu', reportFlag: 'Ripoti ukosefu wa bidhaa au kifaa kibovu',
  },
};

const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem('chsirs.lang') || 'en'; } catch { return 'en'; }
  });
  useEffect(() => {
    document.documentElement.lang = lang;
    try { localStorage.setItem('chsirs.lang', lang); } catch { /* ignore */ }
  }, [lang]);
  const t = useCallback((key, vars = {}) => {
    const s = (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
    return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : `{${k}}`));
  }, [lang]);
  /** Label of a shared-definition option ({ en, sw }) */
  const L = useCallback((opt) => (opt ? opt[lang] || opt.en : ''), [lang]);
  const value = useMemo(() => ({ lang, setLang, t, L }), [lang, t, L]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
