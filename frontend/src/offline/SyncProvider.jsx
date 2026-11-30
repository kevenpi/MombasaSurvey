import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { flushQueue, queueCount, listNotices, clearNotice } from './queue.js';
import { syncSend } from '../lib/api.js';

const SyncContext = createContext(null);
const RETRY_MS = 30000;

async function serverReachable() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    return res.ok;
  } catch { return false; }
}

export function SyncProvider({ children }) {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [notices, setNotices] = useState([]);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    setPending(await queueCount());
    setNotices(await listNotices());
  }, []);

  const syncNow = useCallback(async () => {
    if (busy.current) return null;
    busy.current = true;
    setSyncing(true);
    try {
      if ((await queueCount()) === 0) return null;
      const summary = await flushQueue(syncSend);
      if (summary.networkError) setOnline(false);
      else { setOnline(true); setLastSyncedAt(Date.now()); }
      return summary;
    } finally {
      busy.current = false;
      setSyncing(false);
      await refresh();
    }
  }, [refresh]);

  useEffect(() => {
    refresh();
    const goOnline = async () => { if (await serverReachable()) { setOnline(true); syncNow(); } };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    const timer = setInterval(async () => {
      if ((await queueCount()) > 0 && navigator.onLine) syncNow();
    }, RETRY_MS);
    if (navigator.onLine) syncNow();
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      clearInterval(timer);
    };
  }, [refresh, syncNow]);

  const dismissNotice = useCallback(async (id) => { await clearNotice(id); await refresh(); }, [refresh]);

  return (
    <SyncContext.Provider value={{ online, setOnline, pending, syncing, notices, lastSyncedAt, syncNow, refresh, dismissNotice }}>
      {children}
    </SyncContext.Provider>
  );
}

export const useSync = () => useContext(SyncContext);
