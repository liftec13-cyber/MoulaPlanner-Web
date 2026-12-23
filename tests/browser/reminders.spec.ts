import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { OWNER, EVENT, CHANNEL } from '../fixtures.ts';
const members = [
  { id: '123456789012345679', name: 'Kzey Jones' },
  { id: '123456789012345680', name: 'Drabe' },
  { id: '123456789012345681', name: 'Cyst' },
];
async function open(page: any, option = '') {
  const s = await setup(page);
  const sent: any[] = [];
  await page.route('**/functions/v1/moula-reminders', async (route: any) => {
    const b = route.request().postDataJSON();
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
          members,
        },
      });
    sent.push(b);
    if (option === 'pause')
      return route.fulfill({
        status: 429,
        headers: { 'retry-after': '5' },
        json: { status: 'REMINDERS_DISCORD_WAIT' },
      });
    return route.fulfill({
      json: {
        schema: 1,
        actorId: OWNER,
        eventId: b.eventId,
        operationId: b.operationId,
        recipientId: b.recipientId,
        state: b.recipientId === members[1].id ? 'REFUSED' : 'SENT',
        ...(b.recipientId === members[1].id
          ? { reason: 'DM_CLOSED' }
          : { messageId: '123456789012345690' }),
      },
    });
  });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByRole('button', { name: 'Non inscrits', exact: true }).click();
  await expect(page.getByLabel('Rappeler Kzey Jones')).toBeVisible();
  return { ...s, sent };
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
  await expect(page.getByText('Envoyé', { exact: true })).toBeVisible();
  await expect(page.getByText('MP refusé', { exact: true })).toBeVisible();
  expect(s.sent.map((b: any) => b.recipientId)).toEqual(members.slice(0, 2).map((m) => m.id));
  expect(s.sent.every((b: any) => b.eventId === EVENT)).toBeTruthy();
  expect(new Set(s.sent.map((b: any) => b.operationId)).size).toBe(1);
  await expect(page.getByLabel('Rappeler Cyst')).toBeEnabled();
  await page.screenshot({ path: '../Build/Unregistered126-Web056/web-reminders.png' });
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
    await expect(page.getByText('Envoyé', { exact: true })).toBeVisible();
    expect(s.sent).toHaveLength(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    ).toBeTruthy();
    await page.screenshot({
      path: '../Build/Unregistered126-Web056/web-reminders-phone.png',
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
