import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { CLASSES, specs } from '../../src/domain.ts';
const label = (c: string) => c[0] + c.slice(1).toLowerCase();
async function choose(page: any, player: string, cls: string, spec: string) {
  await page.getByRole('button', { name: player, exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: label(cls), exact: true }).click();
  await page.getByRole('menuitemradio', { name: spec, exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
}
test('all nine class submenus offer their own complete spec lists', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByLabel('RAID A group 1 slot 1 Arden', { exact: true }).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Spec', exact: true })).toBeVisible();
  for (const cls of CLASSES) {
    await page.getByRole('menuitem', { name: label(cls), exact: true }).click();
    expect(await page.getByRole('menuitemradio').allTextContents()).toEqual(
      specs(cls).map((s) => s.name + (cls === 'WARRIOR' && s.name === 'Protection' ? '✓' : '')),
    );
  }
  await page.keyboard.press('Escape');
  expect(s.model.writes).toBe(0);
});
test('cross-class choice persists, keeps one original trace, and exports both correct icons', async ({
  page,
}) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  const before = JSON.stringify(s.model.comps);
  await choose(page, 'RAID A group 1 slot 1 Arden', 'ROGUE', 'Subtlety');
  const row = page.locator('.raid-card[aria-label="RAID A"] .spec-trace');
  await expect(row.getByText('Arden', { exact: true })).toHaveCount(1);
  await expect(row.getByAltText('Protection')).toHaveAttribute('src', /warrior-protection/);
  await expect(row.getByAltText('Subtlety')).toHaveAttribute('src', /rogue-subtlety/);
  expect(s.model.regs[0].class_code).toBe('ROGUE');
  expect(JSON.stringify(s.model.comps)).toBe(before);
  await choose(page, 'RAID A group 1 slot 1 Arden', 'PRIEST', 'Holy');
  await choose(page, 'RAID A group 1 slot 1 Arden', 'PALADIN', 'Holy');
  expect(s.model.regs[0].class_code).toBe('PALADIN');
  await expect(row.getByText('Arden', { exact: true })).toHaveCount(1);
  await expect(row.getByAltText('Holy')).toHaveAttribute('src', /paladin-holy/);
  await page.reload();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(row.getByAltText('Protection')).toHaveAttribute('src', /warrior-protection/);
  await expect(row.getByAltText('Holy')).toHaveAttribute('src', /paladin-holy/);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('dialog .spec-trace').getByAltText('Protection')).toHaveAttribute(
    'src',
    /warrior-protection/,
  );
  await expect(page.locator('dialog .spec-trace').getByAltText('Holy')).toHaveAttribute(
    'src',
    /paladin-holy/,
  );
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  await (await download).saveAs('../Build/ClassSpec-123-20261222/web-publish.png');
  expect(s.calls.some((c) => c.name === 'moula-comps-publish')).toBeFalsy();
});
test('returning to the original class and spec hides trace without losing its origin', async ({
  page,
}) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await choose(page, 'RAID A group 1 slot 1 Arden', 'ROGUE', 'Combat');
  await choose(page, 'RAID A group 1 slot 1 Arden', 'WARRIOR', 'Protection');
  await expect(page.locator('.spec-trace')).toHaveCount(0);
  await choose(page, 'RAID A group 1 slot 1 Arden', 'MAGE', 'Fire');
  await expect(page.locator('.spec-trace').getByAltText('Protection')).toHaveAttribute(
    'src',
    /warrior-protection/,
  );
  expect(s.model.regs[0].comps_spec_change?.originalSpec).toBe('Protection');
});
for (const name of ['Borin', 'Veyra', 'Eryn', 'Kael'])
  test(`class changes preserve ${name}'s attendance and placements`, async ({ page }) => {
    const s = await setup(page);
    const r = s.model.regs.find((r) => r.name === name)!;
    const status = r.status;
    await page.getByRole('button', { name: 'Comps', exact: true }).click();
    const before = JSON.stringify(s.model.comps);
    await page.locator('.reserve-player').filter({ hasText: name }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Paladin', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Holy', exact: true }).click();
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    expect(r.status).toBe(status);
    expect(r.class_code).toBe('PALADIN');
    expect(JSON.stringify(s.model.comps)).toBe(before);
    const intent = s.calls.find((c) => c.body.intent?.registrationId === r.id)!.body.intent;
    expect(intent.targetStatus).toBe(status === 'absent' ? 'ABSENCE' : status.toUpperCase());
    expect(intent.classCode).toBe('PALADIN');
  });
test('class submenu fits desktop and narrow phone widths and keyboard can enter current specs', async ({
  page,
}) => {
  await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  for (const width of [1920, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page
      .getByLabel('RAID A group 1 slot 1 Arden', { exact: true })
      .click({ button: 'right' });
    const box = (await page.locator('.spec-menu').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    await page.getByRole('menuitem', { name: 'Spec', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menuitemradio', { name: 'Arms', exact: true })).toBeFocused();
    if (width === 1920)
      await page.screenshot({ path: '../Build/ClassSpec-123-20261222/web-menu.png' });
    await page.keyboard.press('Escape');
  }
});
