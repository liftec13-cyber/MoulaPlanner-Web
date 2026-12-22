import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { ARCHIVE, PHASE2 } from '../archive-fixtures.ts';

async function open(page: any) {
  await page.getByRole('button', { name: 'Archives', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Frozen Hyjal', exact: true })).toBeVisible();
}
test('archives use the frozen MPD snapshots, phases, dense registrations and class sort', async ({
  page,
}) => {
  const s = await setup(page);
  await open(page);
  await expect(page.getByRole('region', { name: 'Registered registrations' })).toContainText(
    'Frozen Arden',
  );
  await expect(page.locator('.archive-register-grid .archived-person')).toHaveCount(12);
  await expect(
    page
      .getByRole('region', { name: 'Registered registrations' })
      .getByText('Registered', { exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Class', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Class', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.screenshot({ path: 'test-results/archives-register.png', fullPage: true });
  await page.getByRole('button', { name: 'Phase 2', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Frozen Onyxia', exact: true })).toBeVisible();
  expect(s.calls.some((c) => c.body.action === 'COMMAND')).toBeFalsy();
});
test('archived Comps share reserve across A and B; Loot stays frozen', async ({ page }) => {
  const s = await setup(page);
  await open(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  const format = page.getByRole('region', { name: 'Archived RAID 20', exact: true });
  await expect(format.getByRole('article', { name: 'RAID A RAID 20' })).toContainText(
    'Frozen Arden',
  );
  await expect(format.getByRole('article', { name: 'RAID B RAID 20' })).toContainText(
    'Frozen Orin',
  );
  await expect(format.locator('.archive-reserve')).not.toContainText('Frozen Orin');
  await expect(format.locator('.archive-reserve')).toContainText('Frozen Veyra');
  await page.screenshot({ path: 'test-results/archives-comps.png', fullPage: true });
  await page.getByRole('button', { name: 'Loot', exact: true }).click();
  await page.locator('.rc-raid').filter({ hasText: 'Historique conservé' }).locator('summary').click();
  await expect(page.getByRole('link', { name: 'Frozen Sword', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/archives-loot.png', fullPage: true });
  expect(s.model.writes).toBe(0);
});
test('Staff Note saves through signed staff receipts and survives switching/reload', async ({
  page,
}) => {
  const s = await setup(page);
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveValue(
    'Private staff instruction',
  );
  await page
    .getByRole('textbox', { name: 'Staff Note', exact: true })
    .fill('Raid assignments\nStaff only');
  await page.getByRole('button', { name: 'Save Note', exact: true }).click();
  await expect.poll(() => s.model.notes.get(ARCHIVE)!.text).toBe('Raid assignments\nStaff only');
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveValue(
    'Raid assignments\nStaff only',
  );
  await page.screenshot({ path: 'test-results/archives-staff-note.png', fullPage: true });
  await page.reload();
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveValue(
    'Raid assignments\nStaff only',
  );
});
test('unsaved Staff Note draft survives reload; a newer central note requires review', async ({
  page,
}) => {
  const s = await setup(page);
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Staff Note', exact: true })
    .fill('Preserved local draft');
  page.on('dialog', (d) => d.accept());
  await page.reload();
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveValue(
    'Preserved local draft',
  );
  const note = s.model.notes.get(ARCHIVE)!;
  note.text = 'Changed by another staff';
  note.revision = '2';
  await page.clock.install();
  await page.clock.fastForward(66000);
  await page.getByRole('button', { name: 'Save Note', exact: true }).click();
  await expect(page.getByText('The central version changed.', { exact: false })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveValue(
    'Preserved local draft',
  );
  expect(s.calls.filter((c) => c.body.intent?.kind === 'STAFF_NOTE')).toHaveLength(0);
  await page.getByRole('button', { name: 'Save Note', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm Save', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm Save', exact: true }).click();
  await expect.poll(() => s.model.notes.get(ARCHIVE)!.text).toBe('Preserved local draft');
});
test('right-click Edit changes archived metadata and phase without changing live event', async ({
  page,
}) => {
  const s = await setup(page);
  await open(page);
  await page
    .getByRole('button', { name: 'Archive Frozen Hyjal', exact: true })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await page.getByRole('textbox', { name: 'Event Name', exact: true }).fill('Frozen Hyjal edited');
  await page
    .getByRole('combobox', { name: 'Archive edit phase', exact: true })
    .selectOption(PHASE2);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => s.model.archives[0].events[0].title).toBe('Frozen Hyjal edited');
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await page.getByRole('button', { name: 'Phase 2', exact: true }).click();
  await page.getByRole('button', { name: 'Archive Frozen Hyjal edited', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Frozen Hyjal edited', exact: true }),
  ).toBeVisible();
  expect(s.model.events[0].title).toBe('Onyxia + r10');
});
test('Delete requires confirmation and only sends DELETE_ARCHIVE', async ({ page }) => {
  const s = await setup(page);
  await open(page);
  await page
    .getByRole('button', { name: 'Archive Frozen Hyjal', exact: true })
    .click({ button: 'right' });
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  expect(s.calls.some((c) => c.body.intent?.kind === 'DELETE_ARCHIVE')).toBeFalsy();
  await page
    .getByRole('button', { name: 'Archive Frozen Hyjal', exact: true })
    .click({ button: 'right' });
  page.once('dialog', (d) => d.accept());
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  await expect.poll(() => s.model.archives.some((r) => r.eventId === ARCHIVE)).toBeFalsy();
  await expect(page.getByRole('button', { name: 'Archive Frozen Hyjal', exact: true })).toHaveCount(
    0,
  );
  expect(s.calls.filter((c) => c.body.intent?.kind === 'DELETE_EVENT')).toHaveLength(0);
});
test('staff note and mutation capabilities remain protected', async ({ page }) => {
  const s = await setup(page, { noteReadDenied: true });
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveCount(0);
  await expect(page.getByText('Private staff instruction', { exact: true })).toHaveCount(0);
  expect(s.calls.some((c) => c.body.action === 'COMMAND')).toBeFalsy();
});
test('unverified archive signatures never render private snapshots', async ({ page }) => {
  await setup(page, { badArchiveSignature: true });
  await page.getByRole('button', { name: 'Archives', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid archive signature');
  await expect(page.getByText('Frozen Arden', { exact: true })).toHaveCount(0);
});
test('archives remain usable on mobile without horizontal overflow', async ({ page }) => {
  await setup(page);
  await open(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Staff Note', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/archives-mobile.png', fullPage: true });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});

test('signed read-only archive permissions disable Edit Delete and note writes', async ({
  page,
}) => {
  const s = await setup(page, { noteWriteDenied: true });
  await open(page);
  await page
    .getByRole('button', { name: 'Archive Frozen Hyjal', exact: true })
    .click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeDisabled();
  await expect(page.getByRole('menuitem', { name: 'Delete', exact: true })).toBeDisabled();
  await page.locator('.context-backdrop').click({ position: { x: 1, y: 1 } });
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveAttribute(
    'readonly',
    '',
  );
  await expect(page.getByRole('button', { name: 'Save Note', exact: true })).toBeDisabled();
  expect(s.calls.some((c) => c.body.action === 'COMMAND')).toBeFalsy();
});

test('Staff Note UTF-8 limit preserves text and sends no oversized command', async ({ page }) => {
  const s = await setup(page);
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  const body = 'é'.repeat(3000);
  await page.getByRole('textbox', { name: 'Staff Note', exact: true }).fill(body);
  await page.getByRole('button', { name: 'Save Note', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('4096 UTF-8 bytes');
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveValue(body);
  expect(s.calls.some((c) => c.body.intent?.kind === 'STAFF_NOTE')).toBeFalsy();
});

test('archiving a live event carries the selected phase into the archive list', async ({
  page,
}) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Event actions Onyxia + r10', exact: true }).click();
  await page.getByRole('button', { name: 'Archive Event', exact: true }).click();
  await page.getByRole('combobox', { name: 'Archive phase', exact: true }).selectOption(PHASE2);
  await page.getByRole('button', { name: 'Confirm Archive', exact: true }).click();
  await expect
    .poll(() => s.model.archives.some((r) => r.events[0].title === 'Onyxia + r10'))
    .toBeTruthy();
  await page.getByRole('button', { name: 'Archives', exact: true }).click();
  await page.getByRole('button', { name: 'Phase 2', exact: true }).click();
  await page.getByRole('button', { name: 'Archive Onyxia + r10', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Onyxia + r10', exact: true })).toBeVisible();
});

test('a confirmed note rejection preserves the draft and allows an explicit corrected submission', async ({
  page,
}) => {
  const s = await setup(page, { rejectNoteOnce: true });
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Staff Note', exact: true })
    .fill('Preserved rejected note');
  await page.getByRole('button', { name: 'Save Note', exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveValue(
    'Preserved rejected note',
  );
  await expect(page.getByRole('button', { name: 'Save Note', exact: true })).toBeEnabled();
  expect(s.calls.filter((c) => c.body.intent?.kind === 'STAFF_NOTE')).toHaveLength(1);
  await page.getByRole('button', { name: 'Save Note', exact: true }).click();
  await expect.poll(() => s.model.notes.get(ARCHIVE)!.text).toBe('Preserved rejected note');
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
});

test('revoked archive reads hide previously displayed frozen data and staff notes', async ({
  page,
}) => {
  const s = await setup(page);
  await open(page);
  await expect(page.getByText('Frozen Arden', { exact: true })).toBeVisible();
  s.model.archiveReadDenied = true;
  await page.getByRole('button', { name: 'Event', exact: true }).click();
  await page.getByRole('button', { name: 'Archives', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByText('Frozen Arden', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveCount(0);
});

test('opening note, menus and saving reuses one verified staff read within its window', async ({
  page,
}) => {
  const s = await setup(page, { strictStaffReads: true });
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page
    .getByRole('button', { name: 'Archive Frozen Hyjal', exact: true })
    .click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeEnabled();
  await page.locator('.context-backdrop').click({ position: { x: 2, y: 2 } });
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Staff Note', exact: true })
    .fill('One state read, protected write');
  await page.getByRole('button', { name: 'Save Note', exact: true }).click();
  await expect.poll(() => s.model.notes.get(ARCHIVE)!.text).toBe('One state read, protected write');
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(1);
  await expect(
    page.getByText('Staff information refresh is paused.', { exact: false }),
  ).toHaveCount(0);
});

test('staff STATE cooldown does not block composition edits and recovers automatically', async ({
  page,
}) => {
  const s = await setup(page, { limitStaffStateOnce: true });
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(
    page.getByText('Staff information refresh is paused.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Event', exact: true }).click();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBe(1);
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(1);
  await page.getByRole('button', { name: 'Archives', exact: true }).click();
  await page.clock.install();
  await page.clock.fastForward(11000);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toHaveValue(
    'Private staff instruction',
  );
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(2);
});

test('a throttled receipt is retried without resending the accepted archive command', async ({
  page,
}) => {
  const s = await setup(page, { limitStaffReceiptOnce: true });
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await page.getByRole('textbox', { name: 'Staff Note', exact: true }).fill('Accepted once');
  await page.getByRole('button', { name: 'Save Note', exact: true }).click();
  await expect.poll(() => s.model.staffReceiptLimited).toBeTruthy();
  await expect
    .poll(
      () =>
        s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'RECEIPTS')
          .length,
      { timeout: 20000 },
    )
    .toBe(2);
  expect(s.calls.filter((c) => c.body.intent?.kind === 'STAFF_NOTE')).toHaveLength(1);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
});

test('staff read cooldown survives reload without delaying sign-in or losing note drafts', async ({
  page,
}) => {
  const s = await setup(page, { limitStaffStateOnce: true });
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect.poll(() => s.model.staffStateLimited).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Archives', exact: true })).toBeVisible();
  await open(page);
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(1);
  await page.clock.install();
  await page.clock.fastForward(11000);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Staff Note', exact: true })).toBeVisible();
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(2);
});

test('staff read network failures do not cause a retry on every timer tick', async ({ page }) => {
  const s = await setup(page, { staffUnavailable: true });
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(
    page.getByText('The server did not confirm the request.', { exact: false }),
  ).toBeVisible();
  await page.clock.install();
  await page.clock.fastForward(11000);
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(1);
  await page.clock.fastForward(31000);
  await expect
    .poll(
      () =>
        s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE')
          .length,
    )
    .toBe(2);
});

test('ordinary archive tabs and linked logs never spend the optional staff STATE budget', async ({
  page,
}) => {
  const s = await setup(page, { staffUnavailable: true });
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    const body = r.request().postDataJSON();
    if (body.action !== 'ARCHIVE_LIST') throw Error('Unexpected analytics action');
    await r.fulfill({
      json: { schema: 1, guildId: '1549887981014360166', eventId: body.eventId, analyses: [] },
    });
  });
  await open(page);
  for (const name of ['Comps', 'Loot', 'Register', 'Logs Analytics']) {
    await page.locator('.archive-content-tabs').getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(0);
  await page.reload();
  await open(page);
  await expect(page.getByText('Frozen Arden', { exact: true })).toBeVisible();
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(0);
});

test('a paused staff note does not label valid frozen archives as failed and does not permit a write', async ({
  page,
}) => {
  const s = await setup(page, { limitStaffStateOnce: true });
  await open(page);
  await page.getByRole('button', { name: 'Staff Note', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Staff information refresh is paused.' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save Note', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await expect(page.getByText('Frozen Arden', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(s.calls.some((c) => c.body.action === 'COMMAND')).toBe(false);
  expect(
    s.calls.filter((c) => c.name === 'moula-registration-staff' && c.body.action === 'STATE'),
  ).toHaveLength(1);
  await page.screenshot({
    path: '../Build/ArchiveStaffRead054/archives-during-staff-pause.png',
    fullPage: true,
  });
});
