import { useI18n } from '../lib/i18n.jsx';
import { useSync } from '../offline/SyncProvider.jsx';

/** Offline / auto-sync banner. Gold = waiting to send, sky blue = synced. */
export default function SyncBanner() {
  const { t } = useI18n();
  const { online, pending, syncing, syncNow, notices, dismissNotice, lastSyncedAt } = useSync();
  const showSynced = pending === 0 && lastSyncedAt && Date.now() - lastSyncedAt < 15000;
  return (
    <div aria-live="polite" className="print:hidden">
      {!online && pending === 0 && (
        <div className="bg-gold-light px-4 py-2 text-sm text-gold-dark">
          <p className="mx-auto max-w-5xl font-bold">{t('offlineBanner')}</p>
        </div>
      )}
      {pending > 0 && (
        <div className="bg-gold px-4 py-2.5 text-white">
          <div className="mx-auto flex max-w-5xl items-center gap-3">
            <p className="font-bold">{t('pendingSync', { n: pending, item: pending === 1 ? t('item1') : t('itemN') })}</p>
            <button type="button" onClick={syncNow} disabled={syncing || !online}
              className="ml-auto min-h-tap rounded-lg bg-white px-4 font-bold text-gold-dark disabled:opacity-60">
              {syncing ? t('syncing') : t('syncNow')}
            </button>
          </div>
        </div>
      )}
      {showSynced && (
        <div className="bg-sky px-4 py-2 text-sm font-bold text-white"><p className="mx-auto max-w-5xl">{t('syncedAll')}</p></div>
      )}
      {notices.map((n) => (
        <div key={n.clientSubmissionId} className="border-b border-danger/20 bg-red-50 px-4 py-2 text-sm text-danger">
          <div className="mx-auto flex max-w-5xl items-center gap-3">
            <p>{t('syncProblem', { msg: n.code === 'ALREADY_SUBMITTED' ? t('alreadyDone') : n.code === 'NOT_ELIGIBLE' ? t('notEligible') : n.message })}</p>
            <button type="button" className="ml-auto min-h-tap px-3 font-bold underline" onClick={() => dismissNotice(n.clientSubmissionId)}>{t('dismiss')}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
