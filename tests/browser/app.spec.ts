import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { COMP, COMB, EVENT, OTHER, registrations } from '../fixtures.ts';
test('Discord gate; member never reads private calendar', async ({ page }) => {
  const s = await setup(page, { role: 'MEMBER' });
  await expect(page.getByRole('heading', { name: 'Staff access required' })).toBeVisible();
  expect(s.calls.some((c) => c.name.includes('snapshot'))).toBeFalsy();
});
test('login uses Discord OAuth with PKCE', async ({ page }) => {
  await setup(page, { signedOut: true });
  const request = page.waitForRequest((r) => r.url().includes('/auth/v1/authorize'));
  await page.getByRole('button', { name: 'Sign in with Discord' }).click();
  const url = new URL((await request).url());
  expect(url.searchParams.get('provider')).toBe('discord');
  expect(url.searchParams.get('code_challenge')).toBeTruthy();
});
test('Calendar and dense MPD Comps design; real assets; screenshots', async ({ page }) => {
  await setup(page);
  await expect(page.getByRole('heading', { name: 'Onyxia + r10' })).toBeVisible();
  await page.screenshot({ path: 'test-results/calendar-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(page.getByLabel('RAID A group 1 slot 1 Arden')).toBeVisible();
  const reserve = page.locator('.reserve');
  await expect(reserve.getByText('Arden', { exact: true })).toHaveCount(0);
  await expect(reserve.getByText('[TENTATIVE]', { exact: true })).toBeVisible();
  expect(
    await page
      .locator('img')
      .evaluateAll((imgs) =>
        imgs.every(
          (i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0,
        ),
      ),
  ).toBeTruthy();
  await page.screenshot({ path: 'test-results/comps-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/comps-mobile.png', fullPage: true });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});
test('drag from reserve saves once, with scoped UUID and revision', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page
    .locator('.reserve-player')
    .filter({ hasText: 'Borin' })
    .dragTo(page.getByLabel('RAID A group 2 slot 1', { exact: true }));
  await expect.poll(() => s.model.writes).toBe(1);
  const c = s.calls.find((c) => c.name === 'event_comps_apply_v1')!.body.op;
  expect(c.expectedRevision).toBe('2');
  expect(c.command.eventId).toBe(EVENT);
  expect(c.command.slots.some((r: any) => r.registrationId === registrations[6].id)).toBeTruthy();
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
});
test('right click offers class specs; status remains; no Raid-Helper writes', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Veyra' }).click({ button: 'right' });
  await expect(page.getByRole('menuitemradio', { name: 'Demonology' })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'Protection' })).toHaveCount(0);
  await page.getByRole('menuitemradio', { name: 'Demonology' }).click();
  await expect
    .poll(
      () =>
        s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'COMMAND')
          .length,
    )
    .toBe(1);
  const i = s.calls.find(
    (c) => c.name === 'moula-registration-staff' && c.body.action === 'COMMAND',
  )!.body.intent;
  expect(i.targetStatus).toBe('TENTATIVE');
  expect(i.specName).toBe('Demonology');
  expect(Number(i.clientRevision)).toBeLessThan(2147483647);
  await expect(
    page.locator('.reserve-player').filter({ hasText: 'Veyra' }).getByAltText('Demonology'),
  ).toBeVisible();
});
test('429 pauses, retains work and resumes the same operation', async ({ page }) => {
  const s = await setup(page, { rateLimit: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('WAIT');
  await expect.poll(() => s.model.writes, { timeout: 8000 }).toBe(1);
  const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
  expect(calls).toHaveLength(2);
  expect(calls[0].body).toEqual(calls[1].body);
});
test('CAS conflict preserves draft and exposes review', async ({ page }) => {
  const s = await setup(page, { conflict: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  await expect(page.getByLabel('RAID A group 2 slot 1 Borin')).toBeVisible();
  await page.waitForTimeout(1200);
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(1);
});
test('create form defaults and date-driven Discord channel; confirm once', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: '+ NEW EVENT' }).click();
  await expect(page.getByLabel('Time Paris')).toHaveValue('20:40');
  await page.getByLabel('Date', { exact: true }).fill('2027-12-20');
  await expect(page.getByLabel('New Discord channel')).toHaveValue('Lundi-20dec');
  await page.getByLabel('Event Name', { exact: true }).fill('Guild test preview');
  await page.getByRole('checkbox', { name: 'Onyxia', exact: true }).check();
  await expect(page.getByLabel('Discord Message BOT')).toHaveValue(
    '@Officiers @Membres\n**GOOP GOOP**\nINSCRIVEZ-VOUS !\nCordialement',
  );
  await page.screenshot({ path: 'test-results/create-event.png', fullPage: true });
  await page.getByRole('button', { name: 'Create & Publish', exact: true }).click();
  expect(
    s.calls.filter((c) => c.name === 'moula-event-lifecycle' && c.body.action === 'COMMAND'),
  ).toHaveLength(0);
  await page.getByRole('button', { name: 'Confirm publication' }).click();
  await expect
    .poll(
      () =>
        s.calls.filter((c) => c.name === 'moula-event-lifecycle' && c.body.action === 'COMMAND')
          .length,
    )
    .toBe(1);
  const d = s.calls.find((c) => c.name === 'moula-event-lifecycle' && c.body.action === 'COMMAND')!
    .body.intent.document;
  expect(d.signupMode).toBe('UNLIMITED');
  expect(d.templateId).toBe('wowforever2');
  expect(d.channelName).toBe('🗓️Lundi-20dec');
});
test('publish preserves statuses; editable title and Discord message; PNG export', async ({
  page,
}) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(
    page.locator('.publish-reserves').getByText('TENTATIVE', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('.publish-reserves').getByText('ABSENT', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Publication title').fill('Guild roster · Onyxia');
  await page
    .getByRole('textbox', { name: 'Discord Message BOT', exact: true })
    .fill('Bring your consumables.');
  await page.screenshot({ path: 'test-results/publish.png', fullPage: true });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save image' }).click();
  await (await download).saveAs('test-results/publication.png');
  expect(s.calls.some((c) => c.name === 'moula-comps-publish')).toBeFalsy();
});
test('copy is local; paste skips missing signups and requires replacement confirmation', async ({
  page,
}) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page
    .getByRole('article', { name: 'RAID A', exact: true })
    .getByRole('button', { name: 'Copy', exact: true })
    .click();
  expect(s.calls.some((c) => c.name === 'event_comps_apply_v1')).toBeFalsy();
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('article', { name: 'RAID B', exact: true })
    .getByRole('button', { name: 'Paste', exact: true })
    .click();
  await expect.poll(() => s.model.writes, { timeout: 8000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByLabel('RAID B group 1 slot 1 Arden')).toBeVisible();
});
test('logout removes all private content', async ({ page }) => {
  await setup(page);
  await expect(page.getByRole('heading', { name: 'Onyxia + r10' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in with Discord' })).toBeVisible();
  await expect(page.getByText('Onyxia + r10', { exact: true })).toHaveCount(0);
});

test('real month grid and format-specific raid creation', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'MONTH' }).click();
  await expect(
    page.locator('.month-calendar').getByRole('heading', { name: 'December 2026' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(
    page.locator('.month-calendar').getByRole('heading', { name: 'January 2027' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByRole('button', { name: 'RAID 10', exact: true }).click();
  await page.getByRole('button', { name: '+ Add RAID A', exact: true }).click();
  await expect(
    page.getByRole('article', { name: 'RAID A', exact: true }).locator('.group'),
  ).toHaveCount(2);
  await expect.poll(() => s.model.writes).toBe(1);
  await page.getByRole('button', { name: 'RAID 40', exact: true }).click();
  await page.getByRole('button', { name: '+ Add RAID A', exact: true }).click();
  await expect(
    page.getByRole('article', { name: 'RAID A', exact: true }).locator('.group'),
  ).toHaveCount(8);
});
test('rapid edits retain both choices while a save is in flight', async ({ page }) => {
  const s = await setup(page, { slow: 600 });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect.poll(() => s.calls.filter((c) => c.name === 'event_comps_apply_v1').length).toBe(1);
  await page.getByLabel('RAID A group 1 slot 1 Arden').click();
  await page.getByLabel('RAID A group 2 slot 2', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBe(2);
  const rows = s.model.comps.find((c) => c.id === COMP)!.content.slots;
  expect(
    rows.some((r) => r.registrationId === registrations[0].id && r.group === 2 && r.slot === 2),
  ).toBeTruthy();
  expect(
    rows.some((r) => r.registrationId === registrations[6].id && r.group === 2 && r.slot === 1),
  ).toBeTruthy();
});
test('lost ACK retries the identical UUID without duplicate write', async ({ page }) => {
  const s = await setup(page, { dropAck: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect
    .poll(() => s.calls.filter((c) => c.name === 'event_comps_apply_v1').length, { timeout: 8000 })
    .toBe(2);
  expect(s.model.writes).toBe(1);
  const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
  expect(calls[0].body).toEqual(calls[1].body);
});
test('pending specialization does not block saving player movements', async ({ page }) => {
  const s = await setup(page, { pendingSpec: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Veyra' }).click({ button: 'right' });
  await page.getByRole('menuitemradio', { name: 'Demonology' }).click();
  await expect
    .poll(
      () =>
        s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'COMMAND')
          .length,
    )
    .toBe(1);
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBe(1);
});
test('second tab stays read-only and can take over when first closes', async ({
  page,
  context,
}) => {
  await setup(page);
  await expect(page.getByRole('heading', { name: 'Onyxia + r10' })).toBeVisible();
  const second = await context.newPage();
  await setup(second);
  await expect(
    second.getByText('Another tab is editing MoulaPlanner.', { exact: false }),
  ).toBeVisible();
  await second.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(second.getByRole('button', { name: 'Manage raid compositions' })).toBeDisabled();
  await page.close();
  await expect(second.getByRole('button', { name: 'Manage raid compositions' })).toBeEnabled({
    timeout: 8000,
  });
});
test('reload preserves Retry-After and the saved operation', async ({ page }) => {
  const s = await setup(page, { rateLimit: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('WAIT');
  page.on('dialog', (d) => d.accept());
  await page.reload();
  await expect(
    page.getByText('The server requested a pause until', { exact: false }),
  ).toBeVisible();
  await expect.poll(() => s.model.writes, { timeout: 8000 }).toBe(1);
  const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
  expect(calls[0].body).toEqual(calls[1].body);
});
test('archive phase and event modification are actionable', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Event actions Onyxia + r10' }).click();
  await page.getByRole('button', { name: 'Archive Event', exact: true }).click();
  await page.getByLabel('Archive phase').selectOption({ label: 'Phase 1' });
  await page.getByRole('button', { name: 'Confirm Archive' }).click();
  await expect
    .poll(
      () =>
        s.calls.filter(
          (c) => c.name === 'moula-registration-staff' && c.body.intent?.kind === 'ARCHIVE',
        ).length,
    )
    .toBe(1);
  await page.getByRole('button', { name: 'Event actions Progress Hyjal' }).click();
  await page.getByRole('button', { name: 'Edit Event', exact: true }).click();
  await page.getByLabel('Event Name', { exact: true }).fill('Progress Hyjal edited');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm publication' }).click();
  await expect
    .poll(
      () =>
        s.calls.filter(
          (c) => c.name === 'moula-event-lifecycle' && c.body.intent?.kind === 'MODIFY_EVENT',
        ).length,
    )
    .toBe(1);
});
test('mocked channel publication confirms the exact PNG and channel', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Publish Channel', exact: true }).click();
  await expect(page.getByText('Published successfully.', { exact: true })).toBeVisible();
  const request = s.calls.find((c) => c.name === 'moula-comps-publish')!;
  expect(request.body.schema).toBe(3);
  expect(request.body.messageText).toBe('@Officiers @Membres Compos raid');
  expect(request.body.destination).toBe('EVENT');
  const png = Buffer.from(request.body.pngBase64, 'base64');
  expect(png.readUInt32BE(16)).toBeLessThanOrEqual(4096);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
});

test('one specialization trace per player appears in Comps and Publish', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByLabel('RAID A group 1 slot 1 Arden').click({ button: 'right' });
  await page.getByRole('menuitemradio', { name: 'Fury' }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await page.getByLabel('RAID A group 1 slot 1 Arden').click({ button: 'right' });
  await page.getByRole('menuitemradio', { name: 'Arms' }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await expect(page.locator('.spec-trace').getByText('Arden', { exact: true })).toHaveCount(1);
  await expect(page.locator('.spec-trace').getByAltText('Protection')).toBeVisible();
  await page.screenshot({ path: 'test-results/comps-with-traces.png', fullPage: true });
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('dialog .spec-trace').getByAltText('Arms')).toBeVisible();
  await page.screenshot({ path: 'test-results/publish-with-traces.png', fullPage: true });
});
