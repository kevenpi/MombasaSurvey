/**
 * Offline outbox (IndexedDB).
 * Every staff survey (and patient feedback when the network is down) is written here first, then
 * flushed to POST /api/sync. Items leave the outbox only when the server gives a final answer:
 *   accepted | duplicate | rejected  -> removed (rejected ones are kept in `notices` so the user is told)
 *   retry / network failure           -> stay queued, attempts++
 */
import { openDB } from 'idb';

const DB_NAME = 'chsirs-offline';
const DB_VERSION = 1;
export const BATCH_SIZE = 50;

let dbPromise = null;
export function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const outbox = db.createObjectStore('outbox', { keyPath: 'clientSubmissionId' });
        outbox.createIndex('queuedAt', 'queuedAt');
        db.createObjectStore('notices', { keyPath: 'clientSubmissionId' });
      },
    });
  }
  return dbPromise;
}

/** For tests: forget the cached connection. */
export async function _resetDbForTests() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

export const uuid = () => (globalThis.crypto && globalThis.crypto.randomUUID
  ? globalThis.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  }));

export async function enqueue(type, payload, now = Date.now()) {
  const item = { clientSubmissionId: payload.clientSubmissionId || uuid(), type, payload, queuedAt: now, attempts: 0, lastError: null };
  const db = await getDb();
  await db.put('outbox', item);
  return item;
}

export async function listQueue() {
  const db = await getDb();
  return db.getAllFromIndex('outbox', 'queuedAt');
}

export async function queueCount() {
  const db = await getDb();
  return db.count('outbox');
}

export async function listNotices() {
  const db = await getDb();
  return db.getAll('notices');
}

export async function clearNotice(id) {
  const db = await getDb();
  await db.delete('notices', id);
}

/**
 * Flush queued items. `send(items)` must POST { items } to /api/sync and resolve to { results }.
 * Returns a summary. Network errors leave everything queued and rethrow nothing.
 */
export async function flushQueue(send, { now = Date.now() } = {}) {
  const summary = { sent: 0, accepted: 0, duplicate: 0, rejected: 0, retry: 0, networkError: false, outcomes: [] };
  const items = await listQueue();
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE);
    let response;
    try {
      response = await send(batch.map(({ clientSubmissionId, type, payload, queuedAt }) => ({ clientSubmissionId, type, payload, queuedAt })));
    } catch (err) {
      summary.networkError = true;
      const db = await getDb();
      const tx = db.transaction('outbox', 'readwrite');
      for (const it of batch) await tx.store.put({ ...it, attempts: it.attempts + 1, lastError: String(err && err.message ? err.message : err) });
      await tx.done;
      return summary;
    }
    const byId = new Map((response.results || []).map((r) => [r.clientSubmissionId, r]));
    const db = await getDb();
    const tx = db.transaction(['outbox', 'notices'], 'readwrite');
    for (const it of batch) {
      const r = byId.get(it.clientSubmissionId) || { status: 'retry', message: 'No result returned' };
      summary.sent += 1;
      summary[r.status] = (summary[r.status] || 0) + 1;
      summary.outcomes.push({ clientSubmissionId: it.clientSubmissionId, type: it.type, ...r });
      if (r.status === 'retry') {
        await tx.objectStore('outbox').put({ ...it, attempts: it.attempts + 1, lastError: r.message || 'retry' });
      } else {
        await tx.objectStore('outbox').delete(it.clientSubmissionId); // P/No leaves the device here
        if (r.status !== 'accepted') {
          await tx.objectStore('notices').put({ clientSubmissionId: it.clientSubmissionId, type: it.type, status: r.status, code: r.code, message: r.message, at: now });
        }
      }
    }
    await tx.done;
  }
  return summary;
}
