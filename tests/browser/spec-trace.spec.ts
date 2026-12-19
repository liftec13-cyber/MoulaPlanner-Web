import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';

test('pre-existing MPD changes are visible after first read and full browser reload', async ({
  page,
}) => {
  const s = await setup(page, { existingSpecChange: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  const trace = page.locator('.raid-card[aria-label="RAID A"] .spec-trace');
  await expect(trace.getByText('Arden', { exact: true })).toHaveCount(1);
  await expect(trace.getByAltText('Protection')).toBeVisible();
  await expect(trace.getByAltText('Fury')).toBeVisible();
  expect(
    s.calls.some((c) => c.name === 'event_snapshot_v1' && c.body.section_ === 'REGISTRATIONS'),
  ).toBeTruthy();
  expect(
    s.calls.some((c) => c.name === 'mpd_web_snapshot_v1' && c.body.section_ === 'REGISTRATIONS'),
  ).toBeFalsy();
  await page.reload();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(trace.getByAltText('Protection')).toBeVisible();
  await expect(trace.getByAltText('Fury')).toBeVisible();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('dialog .spec-trace').getByAltText('Protection')).toBeVisible();
  await expect(page.locator('dialog .spec-trace').getByAltText('Fury')).toBeVisible();
  expect(s.model.writes).toBe(0);
});

test('latest spec trace survives ACK, native refresh, reload and Publish without duplicate lines', async ({
  page,
}) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  const trace = page.locator('.raid-card[aria-label="RAID A"] .spec-trace');
  for (const [index, spec] of ['Fury', 'Arms'].entries()) {
    await page
      .getByLabel('RAID A group 1 slot 1 Arden', { exact: true })
      .click({ button: 'right' });
    await page.getByRole('menuitemradio', { name: spec, exact: true }).click();
    await expect
      .poll(
        () =>
          s.calls.filter(
            (c) => c.name === 'moula-registration-staff' && c.body.action === 'COMMAND',
          ).length,
      )
      .toBe(index + 1);
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    await expect(trace.getByAltText('Protection')).toBeVisible();
    await expect(trace.getByAltText(spec)).toBeVisible();
    await expect(trace.getByText('Arden', { exact: true })).toHaveCount(1);
  }
  await page.reload();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(trace.getByAltText('Protection')).toBeVisible();
  await expect(trace.getByAltText('Arms')).toBeVisible();
  await expect(trace.getByAltText('Fury')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/spec-trace-after-refresh.png', fullPage: true });
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('dialog .spec-trace').getByAltText('Protection')).toBeVisible();
  await expect(page.locator('dialog .spec-trace').getByAltText('Arms')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  await (await download).saveAs('test-results/spec-trace-export.png');
  await expect(page.locator('dialog .spec-trace').getByText('Arden', { exact: true })).toHaveCount(
    1,
  );
});

test('return to original signup hides trace and next change reuses the same original', async ({
  page,
}) => {
  const s = await setup(page, { existingSpecChange: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  const trace = page.locator('.raid-card[aria-label="RAID A"] .spec-trace');
  await expect(trace.getByAltText('Fury')).toBeVisible();
  await page.getByLabel('RAID A group 1 slot 1 Arden', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitemradio', { name: 'Protection', exact: true }).click();
  await expect.poll(() => s.model.regs[0].specs[0].raw).toBe('Protection');
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await expect(trace.getByText('Arden', { exact: true })).toHaveCount(0);
  await page.getByLabel('RAID A group 1 slot 1 Arden', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitemradio', { name: 'Arms', exact: true }).click();
  await expect.poll(() => s.model.regs[0].specs[0].raw).toBe('Arms');
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await expect(trace.getByAltText('Protection')).toBeVisible();
  await expect(trace.getByAltText('Arms')).toBeVisible();
});

test('Paladin, Druid and Rogue preserve their own initial class spec after confirmation', async ({
  page,
}) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  const trace = page.locator('.raid-card[aria-label="RAID A"] .spec-trace');
  for (const [slot, name, before, after] of [
    [2, 'Saria', 'Holy', 'Protection'],
    [5, 'Liora', 'Restoration', 'Balance'],
    [4, 'Talen', 'Subtlety', 'Combat'],
  ] as const) {
    await page
      .getByLabel(`RAID A group 1 slot ${slot} ${name}`, { exact: true })
      .click({ button: 'right' });
    await page.getByRole('menuitemradio', { name: after, exact: true }).click();
    await expect.poll(() => s.model.regs.find((r) => r.name === name)!.specs[0].raw).toBe(after);
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    const row = trace
      .locator(':scope > span')
      .filter({ has: page.getByText(name, { exact: true }) });
    await expect(row).toHaveCount(1);
    await expect(row.getByAltText(before)).toBeVisible();
    await expect(row.getByAltText(after)).toBeVisible();
  }
});
