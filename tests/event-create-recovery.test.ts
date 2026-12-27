import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Planner } from '../src/planner.ts';
import { Api } from '../src/api.ts';
import { eventCommand, createDocument } from '../src/commands.ts';
import { profile, user, permissions, OWNER, catalogue, DID } from './fixtures.ts';
import type { Operation } from '../src/types.ts';
const memory = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
    removeItem: (k: string) => memory.delete(k),
  },
});
async function fixture() {
  memory.clear();
  const body = await eventCommand(
    'CREATE_EVENT',
    createDocument(
      {
        title: 'RAID 20 - Ony + Hyjal',
        description: 'Original text',
        date: '2027-12-30',
        time: '20:40',
        channel: 'Mercredi-30dec',
        message: '@Officiers @Membres',
        raidIds: [catalogue.raids[0].id],
      },
      { catalogue, leaderDiscordId: DID },
    ),
    null,
    profile,
  );
  const op: Operation = {
    operationId: body.intent.operationId,
    path: 'moula-event-lifecycle',
    body,
    kind: 'event',
    eventId: '',
    createdAt: Date.now(),
    state: 'CONFLICT',
    reason: 'EVENT_DOCUMENT_INVALID',
  };
  const receipt: Record<string, any> = {
    operationId: op.operationId,
    eventId: null,
    actor: OWNER,
    intentHash: body.intentHash,
    clientRevision: body.intent.clientRevision,
    kind: 'CREATE_EVENT',
    status: 'FAILED',
    reason: 'EVENT_DOCUMENT_INVALID',
  };
  const p = new Planner();
  Object.assign(p, {
    phase: 'ready',
    user: structuredClone(user),
    access: { profile, permissions },
    accessAt: Date.now(),
    writeLease: true,
    ops: [op],
  });
  p.profile = async () => profile;
  let reads = 0,
    sends = 0;
  p.api = {
    pauseUntil: 0,
    lifecycle: async () => {
      reads++;
      return { receipts: [receipt] };
    },
    edge: async () => {
      sends++;
      throw Error('Must never resend');
    },
  } as unknown as Api;
  p.persist();
  return { p, op, receipt, reads: () => reads, sends: () => sends };
}
test('terminal invalid create is re-read, preserved in export and removed from the active queue', async () => {
  const f = await fixture(),
    original = structuredClone(f.op.body);
  f.p.recheckRejectedCreateDocuments();
  assert.equal(f.op.state, 'PENDING');
  await f.p.process();
  assert.equal(f.reads(), 1);
  assert.equal(f.sends(), 0);
  assert.equal(f.p.ops.length, 0);
  const history = f.p.rejectedCreates();
  assert.equal(history.length, 1);
  assert.equal(history[0].receipt.status, 'FAILED');
  assert.deepEqual(history[0].operation.body, original);
  assert.equal(JSON.parse(f.p.exportPending()).rejectedEventCreates.length, 1);
  assert.equal(f.p.pendingConflict(), '');
  assert.match(f.p.notice, /refused before publication/);
});
test('a rejected create does not authorize an automatic replacement', async () => {
  const f = await fixture();
  await f.p.reconcile(f.op);
  await f.p.process();
  assert.equal(f.sends(), 0);
  assert.equal(f.p.ops.length, 0);
});
for (const field of ['actor', 'intentHash', 'clientRevision', 'kind', 'eventId'] as const)
  test('mismatched receipt ' + field + ' cannot retire local work', async () => {
    const f = await fixture();
    f.receipt[field] = 'foreign';
    await assert.rejects(f.p.reconcile(f.op));
    assert.equal(f.p.ops.length, 1);
    assert.equal(f.p.rejectedCreates().length, 0);
  });
for (const status of ['PENDING', 'SENT', 'CONFLICT'])
  test(status + ' result remains pending or conflicted', async () => {
    const f = await fixture();
    f.receipt.status = status;
    await f.p.reconcile(f.op);
    assert.equal(f.p.ops.length, 1);
    assert.equal(f.p.rejectedCreates().length, 0);
  });
test('a different server refusal stays reviewable', async () => {
  const f = await fixture();
  f.receipt.reason = 'SOURCE_CHANGED';
  await f.p.reconcile(f.op);
  assert.equal(f.p.ops.length, 1);
  assert.equal(f.p.rejectedCreates().length, 0);
});
test('a foreign profile cannot be retired or queued for recheck', async () => {
  const f = await fixture();
  f.op.body.profile = { ...profile, sourceId: 'OTHER' };
  f.p.recheckRejectedCreateDocuments();
  assert.equal(f.op.state, 'CONFLICT');
  await f.p.reconcile(f.op);
  assert.equal(f.p.ops.length, 1);
  assert.equal(f.p.rejectedCreates().length, 0);
});
test('an altered intent cannot use an old valid receipt to retire work', async () => {
  const f = await fixture();
  f.op.body.intent.document.title = 'Changed locally';
  await f.p.reconcile(f.op);
  assert.equal(f.p.ops.length, 1);
  assert.equal(f.p.rejectedCreates().length, 0);
});
test('an unreadable local rejection archive preserves both the raw archive and active work', async () => {
  const f = await fixture(),
    key = 'moula-web:rejected-events:1:' + OWNER;
  memory.set(key, 'broken archive');
  await assert.rejects(f.p.reconcile(f.op));
  assert.equal(f.p.ops.length, 1);
  assert.equal(memory.get(key), 'broken archive');
  assert.equal(
    JSON.parse(memory.get('moula-web:outbox:1:' + OWNER)!)[0].operationId,
    f.op.operationId,
  );
});
test('read-only tabs leave the rejected request alone', async () => {
  const f = await fixture();
  f.p.writeLease = false;
  f.p.recheckRejectedCreateDocuments();
  assert.equal(f.op.state, 'CONFLICT');
  await f.p.reconcile(f.op);
  assert.equal(f.p.ops.length, 1);
  assert.equal(f.p.rejectedCreates().length, 0);
});
