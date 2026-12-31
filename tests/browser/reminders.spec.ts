import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { batchFor } from '../../src/reminders.ts';
import { OWNER, EVENT, CHANNEL } from '../fixtures.ts';
const members = [
  { id: '123456789012345679', name: 'Kzey Jones' },
  { id: '123456789012345680', name: 'Drabe' },
  { id: '123456789012345681', name: 'Cyst' },
];
async function open(page: any, option = '') {
  const s = await setup(page);
  const sent: any[] = [];
  const sendTimes: number[] = [];
  const history = new Map<string, string>();
  const records = new Map<string, any>();
  const batches = new Map<string, { operationId: string; ids: string[] }>();
  let pauseSent = false;
  if (option === 'history') history.set(EVENT, '2026-12-27T19:05:00Z');
  await page.route('**/functions/v1/moula-reminders', async (route: any) => {
    const b = route.request().postDataJSON();
    if (b.action === 'PREPARE') {
      for (const id of b.recipientIds) {
        const key = b.eventId + '|' + id;
        if (records.get(key)?.operationId !== b.operationId)
          records.set(key, {
            recipientId: id,
            operationId: b.operationId,
            state: 'PENDING',
            updatedAt: new Date().toISOString(),
          });
      }
      batches.set(b.eventId, { operationId: b.operationId, ids: b.recipientIds });
      const all = Object.fromEntries([...records.values()].map((r) => [r.recipientId, r]));
      return route.fulfill({
        json: {
          schema: 1,
          actorId: OWNER,
          eventId: b.eventId,
          operationId: b.operationId,
          prepared: true,
          deliveries: [...records].filter(([k]) => k.startsWith(b.eventId + '|')).map(([, v]) => v),
          batch: batchFor(b.operationId, b.recipientIds, all),
        },
      });
    }
    if (b.action === 'LIST')
      return route.fulfill({
        json: {
          schema: 1,
          actorId: OWNER,
          eventId: b.eventId,
          event: {
            id: b.eventId,
            title: 'Hyjal',
            startsAt: '2026-12-24T19:40:00Z',
            channelId: CHANNEL,
            channelUrl: `https://discord.com/channels/1549887981014360166/${CHANNEL}`,
          },
          checkedAt: new Date().toISOString(),
          canSend: true,
          message: 'Example reminder',
          lastSentAt: history.get(b.eventId) || null,
          members,
          deliveries: [...records].filter(([k]) => k.startsWith(b.eventId + '|')).map(([, v]) => v),
          batch: batches.has(b.eventId)
            ? batchFor(
                batches.get(b.eventId)!.operationId,
                batches.get(b.eventId)!.ids,
                Object.fromEntries([...records.values()].map((r) => [r.recipientId, r])),
              )
            : null,
        },
      });
    sent.push(b);
    sendTimes.push(Date.now());
    if (option === 'pause' || (option === 'pauseOnce' && !pauseSent)) {
      pauseSent = true;
      return route.fulfill({
        status: 429,
        headers: { 'retry-after': option === 'pauseOnce' ? '1' : '5' },
        json: { status: 'REMINDERS_DISCORD_WAIT' },
      });
    }
    const state =
      option === 'unknown' ? 'UNKNOWN' : b.recipientId === members[1].id ? 'REFUSED' : 'SENT';
    if (state === 'SENT') history.set(b.eventId, '2026-12-28T20:15:00Z');
    records.set(b.eventId + '|' + b.recipientId, {
      recipientId: b.recipientId,
      operationId: b.operationId,
      state,
      updatedAt: new Date().toISOString(),
      ...(state === 'SENT'
        ? { messageId: '123456789012345690', sentAt: '2026-12-28T20:15:00Z' }
        : {}),
    });
    return route.fulfill({
      json: {
        schema: 1,
        actorId: OWNER,
        eventId: b.eventId,
        operationId: b.operationId,
        recipientId: b.recipientId,
        state,
        ...(b.recipientId === members[1].id
          ? { reason: 'DM_CLOSED' }
          : { messageId: '123456789012345690' }),
        ...(state === 'SENT' ? { sentAt: '2026-12-28T20:15:00Z' } : {}),
      },
    });
  });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByRole('button', { name: 'Non inscrits', exact: true }).click();
  await expect(page.getByLabel('Rappeler Kzey Jones')).toBeVisible();
  return { ...s, sent, sendTimes };
}
test('nonregistered checkboxes replace A-Z; send only checked and show each result', async ({
  page,
}) => {
  const s = await open(page);
  await expect(page.getByRole('button', { name: 'A-Z', exact: true })).toHaveCount(0);
  const send = page.getByRole('button', { name: 'SEND MP', exact: true });
  await expect(send).toBeDisabled();
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Drabe').check();
  await send.click();
  await expect(page.getByText(/^Envoyé ·/)).toBeVisible();
  await expect(page.getByText('MP refusé', { exact: true })).toBeVisible();
  expect(s.sent.map((b: any) => b.recipientId)).toEqual(members.slice(0, 2).map((m) => m.id));
  expect(s.sent.every((b: any) => b.eventId === EVENT)).toBeTruthy();
  expect(new Set(s.sent.map((b: any) => b.operationId)).size).toBe(1);
  await expect(page.getByLabel('Rappeler Cyst')).toBeEnabled();
  await page.screenshot({ path: '../Build/ReminderDelivery131/web-reminders.png' });
});
test('private reminder pause does not disable normal reserve or a player move', async ({
  page,
}) => {
  const s = await open(page, 'pause');
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('en pause');
  await page.getByRole('button', { name: 'Role', exact: true }).click();
  await expect(page.locator('.reserve-player').first()).toBeVisible();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBeGreaterThan(0);
});
test('filter search preserves checkbox selection; event switch clears it', async ({ page }) => {
  await open(page);
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByRole('textbox', { name: 'Search reserve' }).fill('Drabe');
  await expect(page.getByLabel('Rappeler Kzey Jones')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Search reserve' }).fill('');
  await expect(page.getByLabel('Rappeler Kzey Jones')).toBeChecked();
  await page.getByRole('combobox', { name: 'Event', exact: true }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Non inscrits', exact: true }).click();
  await expect(page.getByLabel('Rappeler Kzey Jones')).not.toBeChecked();
});

test('phone selects and sends a reminder by taps without horizontal overflow', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  try {
    const s = await open(page);
    const label = page.getByLabel('Rappeler Kzey Jones');
    await label.locator('..').tap();
    await expect(label).toBeChecked();
    expect((await label.locator('..').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: 'SEND MP', exact: true }).tap();
    await expect(page.getByText(/^Envoyé ·/)).toBeVisible();
    expect(s.sent).toHaveLength(1);
    await expect(page.getByLabel('Dernier MP envoyé')).toHaveText('SEND AT : 21:15 28/12/2026');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    ).toBeTruthy();
    await page.screenshot({
      path: '../Build/ReminderDelivery131/web-reminders-phone.png',
      fullPage: true,
    });
  } finally {
    await context.close();
  }
});

test('Refresh immediately requests a fresh list and preserves eligible selections', async ({
  page,
}) => {
  await open(page);
  await page.getByLabel('Rappeler Kzey Jones').check();
  let forced = false;
  await page.route('**/functions/v1/moula-reminders', async (route) => {
    const b = route.request().postDataJSON();
    expect(b.action).toBe('LIST');
    forced = b.refresh === true;
    await route.fulfill({
      json: {
        schema: 1,
        actorId: OWNER,
        eventId: b.eventId,
        event: {
          id: b.eventId,
          title: 'Hyjal',
          startsAt: '2026-12-24T19:40:00Z',
          channelId: CHANNEL,
          channelUrl: `https://discord.com/channels/1549887981014360166/${CHANNEL}`,
        },
        checkedAt: new Date().toISOString(),
        canSend: true,
        message: 'Reminder',
        members: [members[0], { id: '123456789012345699', name: 'New Member' }],
      },
    });
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByLabel('Rappeler New Member')).toBeVisible();
  expect(forced).toBeTruthy();
  await expect(page.getByLabel('Rappeler Kzey Jones')).toBeChecked();
  await expect(page.getByLabel('Rappeler Drabe')).toHaveCount(0);
  await page.screenshot({ path: '../Build/RemindersRefresh127-Web057/web-refresh.png' });
});
test('real Retry-After countdown retains rows and automatically reloads after expiry', async ({
  page,
}) => {
  await open(page);
  await page.clock.install();
  await page.getByLabel('Rappeler Kzey Jones').check();
  let reads = 0;
  await page.route('**/functions/v1/moula-reminders', async (route) => {
    const b = route.request().postDataJSON();
    expect(b.action).toBe('LIST');
    reads++;
    if (reads === 1)
      return route.fulfill({
        status: 429,
        headers: { 'retry-after': '2' },
        json: { status: 'REMINDERS_PROVIDER_WAIT' },
      });
    await route.fulfill({
      json: {
        schema: 1,
        actorId: OWNER,
        eventId: b.eventId,
        event: {
          id: b.eventId,
          title: 'Hyjal',
          startsAt: '2026-12-24T19:40:00Z',
          channelId: CHANNEL,
          channelUrl: `https://discord.com/channels/1549887981014360166/${CHANNEL}`,
        },
        checkedAt: new Date().toISOString(),
        canSend: true,
        message: 'Reminder',
        members,
      },
    });
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('en pause');
  await expect(page.getByLabel('Rappeler Kzey Jones')).toBeVisible();
  await expect(page.getByRole('button', { name: 'SEND MP', exact: true })).toBeDisabled();
  await page.clock.fastForward(1100);
  await expect(page.getByRole('status')).toContainText('1 s');
  await page.clock.fastForward(1100);
  await expect.poll(() => reads).toBe(2);
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Rappeler Kzey Jones')).toBeChecked();
  await expect(page.getByRole('button', { name: 'SEND MP', exact: true })).toBeEnabled();
});

test('historical send time is restored above SEND MP without sending any message', async ({
  page,
}) => {
  const s = await open(page, 'history');
  const label = page.getByLabel('Dernier MP envoyé');
  await expect(label).toHaveText('SEND AT : 20:05 27/12/2026');
  const box = await label.boundingBox(),
    button = await page.getByRole('button', { name: 'SEND MP', exact: true }).boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(button!.y);
  expect(s.sent).toHaveLength(0);
  await page.screenshot({ path: '../Build/ReminderDelivery131/web-send-at.png', fullPage: true });
});
test('only a confirmed successful send advances the date, including a partial batch', async ({
  page,
}) => {
  await open(page);
  const label = page.getByLabel('Dernier MP envoyé');
  await expect(label).toHaveText('SEND AT : —');
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Drabe').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByText('MP refusé', { exact: true })).toBeVisible();
  await expect(label).toHaveText('SEND AT : 21:15 28/12/2026');
  await page.screenshot({
    path: '../Build/ReminderDelivery131/web-send-at-confirmed.png',
    fullPage: true,
  });
});
for (const option of ['pause', 'unknown'])
  test(option + ' does not create a successful send timestamp', async ({ page }) => {
    await open(page, option);
    await page.getByLabel('Rappeler Kzey Jones').check();
    await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
    await expect(page.getByLabel('Dernier MP envoyé')).toHaveText('SEND AT : —');
  });
test('send time is event-scoped and restored when returning to the first event', async ({
  page,
}) => {
  await open(page, 'history');
  await expect(page.getByLabel('Dernier MP envoyé')).toHaveText('SEND AT : 20:05 27/12/2026');
  await page.getByRole('combobox', { name: 'Event', exact: true }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Non inscrits', exact: true }).click();
  await expect(page.getByLabel('Dernier MP envoyé')).toHaveText('SEND AT : —');
  await page.getByRole('combobox', { name: 'Event', exact: true }).selectOption({ index: 0 });
  await page.getByRole('button', { name: 'Non inscrits', exact: true }).click();
  await expect(page.getByLabel('Dernier MP envoyé')).toHaveText('SEND AT : 20:05 27/12/2026');
});

test('confirmed recipient proof and batch survive a full page reload', async ({ page }) => {
  await open(page);
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Drabe').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('1 / 2 envoyé(s)');
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('1 refusé(s)');
  await page.reload();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByRole('button', { name: 'Non inscrits', exact: true }).click();
  await expect(page.getByText(/^Envoyé · 21:15 28\/12\/2026/)).toBeVisible();
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('1 refusé(s)');
  await page.screenshot({ path: '../Build/ReminderDelivery131/web-delivery-proof.png' });
});
test('a server pause resumes the same recipient and continues with the remaining checked players', async ({
  page,
}) => {
  const s = await open(page, 'pauseOnce');
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Cyst').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('2 / 2 envoyé(s)', {
    timeout: 12000,
  });
  expect(s.sent.map((b: any) => b.recipientId)).toEqual([
    members[0].id,
    members[0].id,
    members[2].id,
  ]);
});
test('leaving the reserve filter does not cancel the selected batch', async ({ page }) => {
  const s = await open(page, 'pauseOnce');
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Cyst').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('en pause');
  await page.getByRole('button', { name: 'Role', exact: true }).click();
  await expect.poll(() => s.sent.length, { timeout: 10000 }).toBe(3);
  await page.getByRole('button', { name: 'Non inscrits', exact: true }).click();
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('2 / 2 envoyé(s)');
  expect(new Set(s.sent.map((b: any) => b.operationId)).size).toBe(1);
});

test('Calendar navigation keeps the explicit batch running and restores its confirmations', async ({
  page,
}) => {
  const s = await open(page, 'pauseOnce');
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Cyst').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('en pause');
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect.poll(() => s.sent.length, { timeout: 10000 }).toBe(3);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByRole('button', { name: 'Non inscrits', exact: true }).click();
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('2 / 2 envoyé(s)');
});

test('a same-account token refresh and composition refresh keep the batch alive', async ({
  page,
}) => {
  const s = await open(page, 'pauseOnce');
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('sb-itwmcneyryrnaoqnsvdk-auth-token')!),
  );
  await page.route(new RegExp('/auth/v1/token'), (route) =>
    route.fulfill({
      json: { ...stored, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600 },
    }),
  );
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Cyst').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('en pause');
  await page.evaluate(async () => {
    const { planner, client } = await import('/src/planner.ts');
    const before = planner.epoch;
    const r = await client!.auth.refreshSession();
    if (r.error) throw r.error;
    if (planner.epoch !== before) throw Error('Same owner restarted authentication');
    await planner.refreshDetail();
  });
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('2 / 2 envoyé(s)', {
    timeout: 10000,
  });
  expect(s.sent.map((b: any) => b.recipientId)).toEqual([
    members[0].id,
    members[0].id,
    members[2].id,
  ]);
});

test('a hidden browser document does not cancel an already requested batch', async ({ page }) => {
  const s = await open(page);
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Cyst').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect.poll(() => s.sent.length).toBe(1);
  await page.evaluate(() =>
    Object.defineProperty(document, 'hidden', { configurable: true, value: true }),
  );
  await expect.poll(() => s.sent.length).toBe(2);
  await page.evaluate(() =>
    Object.defineProperty(document, 'hidden', { configurable: true, value: false }),
  );
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('2 / 2 envoyé(s)');
});

test('changing event stops the pending players instead of sending into a new context', async ({
  page,
}) => {
  const s = await open(page, 'pauseOnce');
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Cyst').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('en pause');
  await page.getByRole('combobox', { name: 'Event', exact: true }).selectOption({ index: 1 });
  await page.waitForTimeout(2600);
  expect(s.sent).toHaveLength(1);
  expect(s.sent[0].eventId).toBe(EVENT);
});

test('signing out stops pending recipients without automatically resending', async ({ page }) => {
  const s = await open(page, 'pauseOnce');
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Cyst').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('en pause');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.waitForTimeout(2600);
  expect(s.sent).toHaveLength(1);
});

test('checked players are sent one at a time with the existing two-second delay', async ({
  page,
}) => {
  const s = await open(page);
  await page.getByLabel('Rappeler Kzey Jones').check();
  await page.getByLabel('Rappeler Cyst').check();
  await page.getByRole('button', { name: 'SEND MP', exact: true }).click();
  await expect(page.getByLabel('Bilan du dernier lot')).toContainText('2 / 2 envoyé(s)');
  expect(s.sendTimes).toHaveLength(2);
  expect(s.sendTimes[1] - s.sendTimes[0]).toBeGreaterThanOrEqual(2000);
});
