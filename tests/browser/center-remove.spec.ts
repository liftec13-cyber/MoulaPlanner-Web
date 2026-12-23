import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { setup } from './helpers.ts';
import { COMP } from '../fixtures.ts';
async function open(page: any, options: any = {}) {
  const s = await setup(page, options);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  return s;
}
async function menu(page: any) {
  await page.getByRole('button', { name: 'Manage raid compositions', exact: true }).click();
}
const deletes = (s: any) =>
  s.calls.filter(
    (c: any) => c.name === 'event_comps_apply_v1' && c.body.op.command.kind === 'DELETE',
  );
test('composition area and controls share the screen center; reserve has three columns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page);
  const layout = (await page.locator('.comps-layout').boundingBox())!,
    toolbar = (await page.locator('.comps-toolbar').boundingBox())!;
  expect(Math.abs(layout.x + layout.width / 2 - 960)).toBeLessThan(2);
  expect(Math.abs(toolbar.x - layout.x)).toBeLessThan(1);
  await page.locator('.reserve').getByRole('button', { name: 'Class', exact: true }).click();
  const rows = await page.locator('.reserve-player').evaluateAll((els) =>
    els.map((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y };
    }),
  );
  expect(rows).toHaveLength(4);
  expect(
    await page
      .locator('.reserve-players')
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
  ).toBe(3);
  expect(rows.every((row) => row.x >= layout.x && row.y > 0)).toBeTruthy();
  await menu(page);
  await expect(page.getByRole('menuitem', { name: 'Remove RAID A', exact: true })).toBeVisible();
  await page.screenshot({ path: '../Build/WebCenter-032/centered-menu.png', fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Raid compositions' })).toHaveCount(0);
});
test('remove cancellation is silent; confirmation returns only this raid players to reserve', async ({
  page,
}) => {
  const s = await open(page);
  const registrations = structuredClone(s.model.regs);
  await menu(page);
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('menuitem', { name: 'Remove RAID A', exact: true }).click();
  expect(deletes(s)).toHaveLength(0);
  await expect(page.getByRole('article', { name: 'RAID A', exact: true })).toBeVisible();
  await menu(page);
  page.once('dialog', async (d) => {
    expect(d.message()).toContain('RAID A (RAID 20)');
    await d.accept();
  });
  await page.getByRole('menuitem', { name: 'Remove RAID A', exact: true }).click();
  await expect.poll(() => deletes(s).length).toBe(1);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await expect(page.getByRole('article', { name: 'RAID A', exact: true })).toHaveCount(0);
  await expect(page.locator('.reserve-player').filter({ hasText: 'Arden' })).toBeVisible();
  await expect(page.locator('.reserve').getByText('Orin', { exact: true })).toHaveCount(0);
  expect(s.model.regs).toEqual(registrations);
  const wire = deletes(s)[0].body.op;
  expect(wire.expectedRevision).toBe('2');
  expect(Object.keys(wire.command).sort()).toEqual([
    'compositionId',
    'explicitDecisions',
    'kind',
    'profile',
    'sourceBasis',
  ]);
  await writeFile('../Build/WebCenter-032/delete-wire.json', JSON.stringify(wire));
  await page.reload();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(page.getByRole('article', { name: 'RAID A', exact: true })).toHaveCount(0);
  await expect(page.getByRole('article', { name: 'RAID B', exact: true })).toBeVisible();
});
test('create and remove stay scoped to the selected 10 and 40 formats', async ({ page }) => {
  const s = await open(page);
  for (const format of [10, 40]) {
    await page.getByRole('button', { name: 'RAID ' + format, exact: true }).click();
    await menu(page);
    await page.getByRole('menuitem', { name: 'Create composition', exact: true }).click();
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    await expect(page.getByRole('article', { name: 'RAID A', exact: true })).toBeVisible();
    await menu(page);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('menuitem', { name: 'Remove RAID A', exact: true }).click();
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    await expect(page.getByRole('article', { name: 'RAID A', exact: true })).toHaveCount(0);
  }
  expect(deletes(s)).toHaveLength(2);
  expect(s.model.comps.filter((c) => c.format === 20 && !(c.content as any).deleted)).toHaveLength(
    2,
  );
});
test('lost removal ACK reuses one UUID and never restores the raid after reload', async ({
  page,
}) => {
  const s = await open(page, { dropAck: true });
  await menu(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('menuitem', { name: 'Remove RAID A', exact: true }).click();
  await expect.poll(() => deletes(s).length, { timeout: 10000 }).toBe(2);
  expect(s.model.writes).toBe(1);
  expect(deletes(s)[0].body).toEqual(deletes(s)[1].body);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await page.reload();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(page.getByRole('article', { name: 'RAID A', exact: true })).toHaveCount(0);
});
test('removal waits for an in-flight save and uses its newly confirmed revision', async ({
  page,
}) => {
  const s = await open(page, { slow: 600 });
  await page.getByLabel('RAID A group 1 slot 1 Arden').click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect.poll(() => s.calls.filter((c) => c.name === 'event_comps_apply_v1').length).toBe(1);
  await menu(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('menuitem', { name: 'Remove RAID A', exact: true }).click();
  await expect.poll(() => deletes(s).length).toBe(1);
  expect(deletes(s)[0].body.op.expectedRevision).toBe('3');
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  expect(s.model.writes).toBe(2);
});
test('conflicting removal preserves pending work and the server composition', async ({ page }) => {
  const s = await open(page, { conflict: true });
  await menu(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('menuitem', { name: 'Remove RAID A', exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  expect((s.model.comps.find((c) => c.id === COMP)!.content as any).deleted).toBeUndefined();
  const pending = await page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([k]) => k.startsWith('moula-web:outbox:'))
      .flatMap(([, v]) => JSON.parse(v)),
  );
  expect(
    pending.some((op: any) => op.state === 'CONFLICT' && op.body.op.command.kind === 'DELETE'),
  ).toBeTruthy();
  expect(s.model.writes).toBe(0);
});
