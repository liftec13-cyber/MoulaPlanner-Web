import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Api } from '../src/api.ts';
import {
  readUnregistered,
  sendReminder,
  deliveryLabel,
  reminderSendLabel,
  latestReminderSent,
} from '../src/reminders.ts';
import { OWNER, EVENT, DID } from './fixtures.ts';
const op = '44444444-4444-4444-8444-444444444444',
  recipient = '123456789012345679';
for (const code of ['REMINDERS_BUSY', 'REMINDERS_DISCORD_WAIT', 'REMINDERS_PROVIDER_WAIT'])
  test(code + ' pauses reminders only', async () => {
    const api = new Api(
      'https://unit.invalid',
      'public',
      async () => 'synthetic',
      async (u) =>
        u.toString().includes('moula-reminders')
          ? Response.json({ status: code }, { status: 429, headers: { 'retry-after': '17' } })
          : Response.json({ ok: true }),
    );
    await assert.rejects(api.edge('moula-reminders', { action: 'LIST', eventId: EVENT }));
    assert.equal(api.pauseUntil, 0);
    assert.ok(api.pauses.get('reminders')! > Date.now());
    await api.rpc('event_comps_apply_v1', {});
  });
test('unknown platform limiter still has shared scope', async () => {
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'synthetic',
    async () => Response.json({ status: 'UNKNOWN_PLATFORM_LIMIT' }, { status: 429 }),
  );
  await assert.rejects(api.edge('moula-reminders', { action: 'LIST', eventId: EVENT }));
  assert.ok(api.pauseUntil > Date.now());
});
test('list checks actor, event and matching channel', async () => {
  const data = {
    schema: 1,
    actorId: OWNER,
    eventId: EVENT,
    event: {
      id: EVENT,
      channelId: DID,
      channelUrl: `https://discord.com/channels/1549887981014360166/${DID}`,
    },
    members: [{ id: recipient, name: 'Kzey' }],
    canSend: true,
    message: 'Reminder',
    checkedAt: new Date().toISOString(),
  };
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'synthetic',
    async () => Response.json(data),
  );
  assert.equal((await readUnregistered(api, OWNER, EVENT)).members[0].id, recipient);
  data.actorId = op;
  await assert.rejects(readUnregistered(api, OWNER, EVENT));
});
test('SEND binds operation and recipient and requires Discord message ID for SENT', async () => {
  const data = {
    schema: 1,
    actorId: OWNER,
    eventId: EVENT,
    operationId: op,
    recipientId: recipient,
    state: 'SENT',
    messageId: DID,
  };
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'synthetic',
    async () => Response.json(data),
  );
  assert.equal((await sendReminder(api, OWNER, EVENT, op, recipient)).state, 'SENT');
  data.recipientId = DID;
  await assert.rejects(sendReminder(api, OWNER, EVENT, op, recipient));
});
test('per-recipient result labels keep closed and unknown separate from sent', () => {
  assert.equal(deliveryLabel('REFUSED'), 'MP refusé');
  assert.equal(deliveryLabel('UNKNOWN'), 'Envoi non confirmé');
  assert.equal(deliveryLabel('SKIPPED', 'ALREADY_RESPONDED'), 'Déjà inscrit');
  assert.equal(deliveryLabel('SENT'), 'Envoyé');
});

test('last send uses Paris winter and summer time in the requested format', () => {
  assert.equal(reminderSendLabel('2026-12-28T20:15:00Z'), 'SEND AT : 21:15 28/12/2026');
  assert.equal(reminderSendLabel('2027-07-01T19:15:00Z'), 'SEND AT : 21:15 01/07/2027');
  assert.equal(reminderSendLabel('2026-12-28T23:15:00Z'), 'SEND AT : 00:15 29/12/2026');
  assert.equal(reminderSendLabel(null), 'SEND AT : —');
});
test('an older list or empty read cannot move a confirmed send time backwards', () => {
  const time = '2026-12-28T20:15:00Z';
  assert.equal(latestReminderSent(time, '2026-12-27T20:15:00Z'), time);
  assert.equal(latestReminderSent(time, null), time);
  assert.equal(latestReminderSent(null, time), time);
  assert.equal(latestReminderSent(time, '2026-12-28T20:16:00Z'), '2026-12-28T20:16:00Z');
});
test('invalid timestamps are rejected by the client protocol', async () => {
  const data = {
    schema: 1,
    actorId: OWNER,
    eventId: EVENT,
    event: {
      id: EVENT,
      channelId: DID,
      channelUrl: `https://discord.com/channels/1549887981014360166/${DID}`,
    },
    members: [],
    canSend: true,
    message: 'Reminder',
    checkedAt: new Date().toISOString(),
    lastSentAt: '28/12/2026',
  };
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'synthetic',
    async () => Response.json(data),
  );
  await assert.rejects(readUnregistered(api, OWNER, EVENT));
  assert.equal(reminderSendLabel('invalid'), 'SEND AT : —');
});

import {
  readDeliveryHistory,
  batchFor,
  batchLabel,
  deliveryHistoryLabel,
} from '../src/reminders.ts';
test('proof requires a real Discord message ID and confirmed time', () => {
  const r = {
    recipientId: '123456789012345679',
    operationId: '44444444-4444-4444-8444-444444444444',
    state: 'SENT',
    updatedAt: '2026-12-28T20:15:00Z',
    sentAt: '2026-12-28T20:15:00Z',
    messageId: '123456789012345690',
  };
  assert.equal(readDeliveryHistory({ deliveries: [r] }).deliveries.length, 1);
  assert.throws(() => readDeliveryHistory({ deliveries: [{ ...r, messageId: null }] }));
  assert.equal(deliveryHistoryLabel(r as any), 'Envoyé · 21:15 28/12/2026');
});
test('unprocessed members are counted separately from confirmed deliveries', () => {
  const op = '44444444-4444-4444-8444-444444444444';
  const b = batchFor(op, ['one', 'two'], { one: { operationId: op, state: 'SENT' } as any });
  assert.equal(b.sent, 1);
  assert.equal(b.pending, 1);
  assert.match(batchLabel(b), /1 non traité/);
  assert.throws(() => readDeliveryHistory({ batch: { ...b, total: 99 } }));
});
