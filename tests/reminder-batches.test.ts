import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Api } from '../src/api.ts';
import { ReminderBatches } from '../src/reminder-batches.ts';
import type { ReminderList, DeliveryRecord, ReminderReceipt } from '../src/reminders.ts';
const O = '11111111-1111-4111-8111-111111111111',
  E = '33333333-3333-4333-8333-333333333333',
  A = '123456789012345679',
  B = '123456789012345680';
function setup() {
  let time = 0,
    allowed = true,
    operation = '',
    sent = 0,
    attempts = 0,
    pauseOnce = false,
    networkOnce = false;
  const listeners = new Set<() => void>(),
    calls: string[] = [],
    records = new Map<string, DeliveryRecord>();
  const list = {
    schema: 1,
    actorId: O,
    eventId: E,
    canSend: true,
    members: [
      { id: A, name: 'A' },
      { id: B, name: 'B' },
    ],
    deliveries: [],
    lastSentAt: null,
  } as unknown as ReminderList;
  let afterSend: () => void = () => {},
    afterSleep: () => void = () => {},
    beforePrepare: () => Promise<void> = async () => {};
  const runner = new ReminderBatches(
    {
      prepare: async (_api, _owner, _event, op, ids) => {
        operation = op;
        await beforePrepare();
        for (const id of ids)
          if (!records.has(id))
            records.set(id, {
              recipientId: id,
              operationId: op,
              state: 'PENDING',
              updatedAt: '2026-12-31T09:00:00Z',
            });
        return { deliveries: [...records.values()], batch: null };
      },
      send: async (_api, _owner, _event, op, id) => {
        attempts++;
        calls.push(id);
        if (pauseOnce && attempts === 1) throw { status: 429, retryAt: time + 1000 };
        sent++;
        const result = {
          schema: 1,
          actorId: O,
          eventId: E,
          operationId: op,
          recipientId: id,
          state: 'SENT',
          messageId: '123456789012345699',
          sentAt: '2026-12-31T09:04:22Z',
        } as ReminderReceipt;
        records.set(id, { ...result, updatedAt: '2026-12-31T09:04:22Z' });
        afterSend();
        if (networkOnce && attempts === 1) throw { status: 0, code: 'NETWORK_UNKNOWN' };
        return result;
      },
    },
    async (ms) => {
      time += ms;
      afterSleep();
    },
    () => time,
  );
  const options = (ids = [A, B]) => ({
    api: {} as Api,
    owner: O,
    eventId: E,
    ids,
    list,
    allowed: () => allowed,
    watch: (f: () => void) => {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
  });
  return {
    runner,
    options,
    calls,
    records,
    list,
    get sent() {
      return sent;
    },
    get operation() {
      return operation;
    },
    get listeners() {
      return listeners.size;
    },
    pause: () => {
      pauseOnce = true;
    },
    network: () => {
      networkOnce = true;
    },
    setAllowed: (next: boolean) => {
      allowed = next;
      for (const f of listeners) f();
    },
    onSend: (f: () => void) => {
      afterSend = f;
    },
    onSleep: (f: () => void) => {
      afterSleep = f;
    },
    onPrepare: (f: () => Promise<void>) => {
      beforePrepare = f;
    },
  };
}
test('batch continues with no sidebar subscribers and uses one durable operation', async () => {
  const f = setup();
  await f.runner.start(f.options());
  assert.deepEqual(f.calls, [A, B]);
  assert.equal(f.sent, 2);
  assert.equal(f.runner.get(O, E)?.outcome, 'DONE');
  assert.equal(f.listeners, 0);
});
test('same account notifications do not cancel a batch', async () => {
  const f = setup();
  f.onSend(() => f.setAllowed(true));
  await f.runner.start(f.options());
  assert.equal(f.sent, 2);
});
test('actual context changes stop pending players and retain the in-flight receipt', async () => {
  const f = setup();
  f.onSend(() => f.setAllowed(false));
  await f.runner.start(f.options());
  assert.deepEqual(f.calls, [A]);
  assert.equal(f.runner.get(O, E)?.outcome, 'STOPPED');
  assert.equal(f.runner.get(O, E)?.receipts[A].state, 'SENT');
});
test('changing context and returning cannot silently restart the old job', async () => {
  const f = setup();
  f.onSend(() => {
    f.setAllowed(false);
    f.setAllowed(true);
  });
  await f.runner.start(f.options());
  assert.deepEqual(f.calls, [A]);
});
test('Discord pause retries the same target, then continues with the remaining selection', async () => {
  const f = setup();
  f.pause();
  await f.runner.start(f.options());
  assert.deepEqual(f.calls, [A, A, B]);
  assert.equal(f.sent, 2);
  assert.equal(f.runner.get(O, E)?.retryAt, 0);
});
test('context changes during a pause stop before any further SEND', async () => {
  const f = setup();
  f.pause();
  f.onSleep(() => f.setAllowed(false));
  await f.runner.start(f.options());
  assert.deepEqual(f.calls, [A]);
  assert.equal(f.sent, 0);
});
test('lost ACK never automatically resends; explicit retry retains operation and skips server-confirmed recipient', async () => {
  const f = setup();
  f.network();
  await f.runner.start(f.options());
  assert.equal(f.runner.get(O, E)?.outcome, 'FAILED');
  assert.deepEqual(f.calls, [A]);
  const operation = f.operation;
  await f.runner.start(f.options());
  assert.equal(f.operation, operation);
  assert.deepEqual(f.calls, [A, B]);
  assert.equal(f.sent, 2);
});
test('a later explicit selection cannot send a player that has been unchecked', async () => {
  const f = setup();
  f.network();
  await f.runner.start(f.options());
  await f.runner.start(f.options([B]));
  assert.deepEqual(f.calls, [A, B]);
});
test('duplicate clicks during prepare do not start a second batch', async () => {
  const f = setup();
  let release!: () => void;
  f.onPrepare(
    () =>
      new Promise<void>((r) => {
        release = r;
      }),
  );
  const one = f.runner.start(f.options()),
    two = f.runner.start(f.options());
  assert.strictEqual(one, two);
  release();
  await one;
  assert.deepEqual(f.calls, [A, B]);
});
test('completed batch is reconciled with a later verified server history', async () => {
  const f = setup();
  await f.runner.start(f.options());
  f.runner.observe(O, E, { ...f.list, deliveries: [...f.records.values()] });
  assert.equal(f.runner.get(O, E), undefined);
});
test('invalid or unauthorized selection makes no request', async () => {
  const f = setup();
  await f.runner.start(f.options([]));
  await f.runner.start(f.options([A, A]));
  f.setAllowed(false);
  await f.runner.start(f.options());
  assert.equal(f.sent, 0);
  assert.equal(f.operation, '');
});

test('recipient sends remain sequential with at least 2.1 seconds between them', async () => {
  let time = 0,
    active = 0,
    maximum = 0;
  const starts: number[] = [];
  const f = setup();
  const runner = new ReminderBatches(
    {
      prepare: async () => ({ deliveries: [], batch: null }),
      send: async (_api, _owner, _event, operationId, recipientId) => {
        active++;
        maximum = Math.max(maximum, active);
        starts.push(time);
        await Promise.resolve();
        active--;
        return {
          schema: 1,
          actorId: O,
          eventId: E,
          operationId,
          recipientId,
          state: 'SENT',
          messageId: '123456789012345699',
          sentAt: '2026-12-31T09:04:22Z',
        };
      },
    },
    async (ms) => {
      time += ms;
    },
    () => time,
  );
  await runner.start(f.options());
  assert.equal(maximum, 1);
  assert.equal(starts.length, 2);
  assert.ok(starts[1] - starts[0] >= 2100);
});
