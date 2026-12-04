import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, test } from 'vitest';
import { enqueue, listQueue, queueCount, flushQueue, listNotices, _resetDbForTests, BATCH_SIZE } from '../src/offline/queue.js';

beforeEach(async () => {
  await _resetDbForTests();
  globalThis.indexedDB = new IDBFactory(); // fresh database per test
});

const staffPayload = (pno) => ({ identifier: pno, answers: { facilityId: 21 } });
const offline = async () => { throw new TypeError('Failed to fetch'); };
const serverSays = (statusFor) => async (items) => ({
  results: items.map((i) => ({ clientSubmissionId: i.clientSubmissionId, ...statusFor(i) })),
});

describe('offline queue', () => {
  test('submissions made offline are stored with a client id and timestamp', async () => {
    await enqueue('staff_survey', staffPayload('100002'), 1000);
    const [item] = await listQueue();
    expect(item.clientSubmissionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(item).toMatchObject({ type: 'staff_survey', queuedAt: 1000, attempts: 0 });
    expect(await queueCount()).toBe(1);
  });

  test('while still offline, a flush keeps everything queued and counts the attempt', async () => {
    await enqueue('staff_survey', staffPayload('100002'));
    const summary = await flushQueue(offline);
    expect(summary.networkError).toBe(true);
    const [item] = await listQueue();
    expect(item.attempts).toBe(1);
    expect(item.lastError).toMatch(/Failed to fetch/);
  });

  test('when connectivity returns, accepted items are removed (auto-sync)', async () => {
    await enqueue('staff_survey', staffPayload('100002'));
    await enqueue('patient_feedback', { facilityId: 21, courtesyRating: 5 });
    const sent = [];
    const summary = await flushQueue(async (items) => { sent.push(...items); return serverSays(() => ({ status: 'accepted' }))(items); });
    expect(summary).toMatchObject({ sent: 2, accepted: 2, networkError: false });
    expect(await queueCount()).toBe(0);
    expect(sent[0]).toHaveProperty('queuedAt');
    expect(sent[0]).not.toHaveProperty('attempts'); // only what the API needs goes over the wire
  });

  test('items are sent oldest first', async () => {
    await enqueue('patient_feedback', { n: 2 }, 2000);
    await enqueue('patient_feedback', { n: 1 }, 1000);
    const order = [];
    await flushQueue(async (items) => { order.push(...items.map((i) => i.payload.n)); return serverSays(() => ({ status: 'accepted' }))(items); });
    expect(order).toEqual([1, 2]);
  });

  test('duplicate and rejected items leave the queue and become user notices; retry items stay', async () => {
    const a = await enqueue('staff_survey', staffPayload('A'));
    const b = await enqueue('staff_survey', staffPayload('B'));
    const c = await enqueue('staff_survey', staffPayload('C'));
    const statuses = { A: 'duplicate', B: 'rejected', C: 'retry' };
    const summary = await flushQueue(serverSays((i) => ({ status: statuses[i.payload.identifier], code: 'X', message: 'm' })));
    expect(summary).toMatchObject({ duplicate: 1, rejected: 1, retry: 1 });
    const remaining = await listQueue();
    expect(remaining.map((i) => i.clientSubmissionId)).toEqual([c.clientSubmissionId]);
    expect(remaining[0].attempts).toBe(1);
    const notices = await listNotices();
    expect(notices.map((n) => n.clientSubmissionId).sort()).toEqual([a.clientSubmissionId, b.clientSubmissionId].sort());
  });

  test('a missing result for an item is treated as retry, never as success', async () => {
    await enqueue('staff_survey', staffPayload('A'));
    await flushQueue(async () => ({ results: [] }));
    expect(await queueCount()).toBe(1);
  });

  test('large queues are sent in batches the API accepts', async () => {
    for (let i = 0; i < BATCH_SIZE + 5; i += 1) await enqueue('patient_feedback', { i }, i);
    const sizes = [];
    await flushQueue(async (items) => { sizes.push(items.length); return serverSays(() => ({ status: 'accepted' }))(items); });
    expect(sizes).toEqual([BATCH_SIZE, 5]);
    expect(await queueCount()).toBe(0);
  });

  test('replaying a flush after a lost response re-sends the same client ids (server dedupes)', async () => {
    const item = await enqueue('staff_survey', staffPayload('A'));
    await flushQueue(offline); // response lost
    const seen = [];
    await flushQueue(async (items) => { seen.push(items[0].clientSubmissionId); return serverSays(() => ({ status: 'accepted' }))(items); });
    expect(seen).toEqual([item.clientSubmissionId]);
  });
});

test('patient offline fallback keeps the submission ID from the online request', async () => {
  const clientSubmissionId = '47c57c35-b60b-45df-9b44-74f9a7a06be6';
  const payload = { clientSubmissionId, facilityId: 21 };
  await enqueue('patient_feedback', payload);
  await enqueue('patient_feedback', payload);
  const items = await listQueue();
  expect(items.map(item => item.clientSubmissionId)).toEqual([clientSubmissionId]);
});
