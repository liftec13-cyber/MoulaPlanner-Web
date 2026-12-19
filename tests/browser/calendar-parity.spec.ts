import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';

test('event title and arrow expand sign-ups in Calendar without opening Comps', async ({
  page,
}) => {
  const s = await setup(page);
  const event = page.getByRole('article', { name: 'Onyxia + r10', exact: true });
  await event.locator('.event-main').click();
  const detail = event.getByRole('region', { name: 'Sign-ups Onyxia + r10', exact: true });
  await expect(detail).toBeVisible();
  await expect(page.locator('.subnav .active')).toHaveText('Calendar');
  await expect(event.getByLabel('All: 12', { exact: true })).toBeVisible();
  await expect(detail.getByRole('region', { name: 'Tank sign-ups', exact: true })).toContainText(
    'Arden',
  );
  await expect(
    detail.getByRole('region', { name: 'Heal sign-ups', exact: true }).locator('.calendar-player'),
  ).toHaveCount(2);
  await expect(
    detail.getByRole('region', { name: 'DPS sign-ups', exact: true }).locator('.calendar-player'),
  ).toHaveCount(5);
  for (const [status, player] of [
    ['Tentative', 'Veyra'],
    ['Late', 'Borin'],
    ['Bench', 'Kael'],
    ['Absent', 'Eryn'],
  ]) {
    await expect(
      detail.getByRole('region', { name: status + ' sign-ups', exact: true }),
    ).toContainText(player);
    await expect(
      detail.getByRole('region', { name: 'DPS sign-ups', exact: true }),
    ).not.toContainText(player);
  }
  await expect(detail.locator('.calendar-description')).toContainText('Guild raid');
  const reads = s.calls.filter((c) => c.name.includes('snapshot')).length;
  await page.screenshot({ path: 'test-results/calendar-expanded-desktop.png', fullPage: true });
  await event.getByRole('button', { name: 'Collapse Onyxia + r10', exact: true }).click();
  await expect(detail).toHaveCount(0);
  await event.getByRole('button', { name: 'Expand Onyxia + r10', exact: true }).click();
  await expect(detail).toBeVisible();
  expect(s.calls.filter((c) => c.name.includes('snapshot')).length).toBe(reads);
  expect(s.model.writes).toBe(0);
  expect(
    s.calls.some((c) => c.body.action === 'COMMAND' || c.name === 'event_comps_apply_v1'),
  ).toBeFalsy();
});

test('only one event expands, action menu stays independent, explicit Comps navigation preserved', async ({
  page,
}) => {
  const s = await setup(page);
  const first = page.getByRole('article', { name: 'Onyxia + r10', exact: true });
  const second = page.getByRole('article', { name: 'Progress Hyjal', exact: true });
  await first.locator('.event-main').click();
  await second.locator('.event-main').click();
  await expect(first.locator('.calendar-detail')).toHaveCount(0);
  await expect(
    second.getByRole('region', { name: 'Sign-ups Progress Hyjal', exact: true }),
  ).toBeVisible();
  await expect(second.locator('.calendar-description')).toContainText('Hyjal');
  await second.getByRole('button', { name: 'Event actions Progress Hyjal', exact: true }).click();
  await expect(second.getByRole('button', { name: 'Edit Event', exact: true })).toBeEnabled();
  await expect(second.locator('.calendar-detail')).toBeVisible();
  await second.getByRole('button', { name: 'COMPS', exact: true }).click();
  await expect(page.locator('.subnav .active')).toHaveText('Comps');
  await expect(page.getByRole('combobox', { name: 'Event', exact: true })).toHaveValue(
    s.model.events[1].id,
  );
  expect(s.model.writes).toBe(0);
});

test('month selection opens the same sign-ups below the calendar; mobile stays readable', async ({
  page,
}) => {
  await setup(page);
  await page.getByRole('button', { name: 'MONTH' }).click();
  await page
    .locator('.month-calendar')
    .getByRole('button', { name: /Onyxia/ })
    .click();
  await expect(
    page.getByRole('region', { name: 'Sign-ups Onyxia + r10', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.subnav .active')).toHaveText('Calendar');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/calendar-expanded-mobile.png', fullPage: true });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page
    .locator('.month-calendar')
    .getByRole('button', { name: /Onyxia/ })
    .click();
  await expect(page.locator('.calendar-detail')).toHaveCount(0);
});

test('shuffled backend raids display A B C D for 10, 20 and 40, including Publish', async ({
  page,
}) => {
  const s = await setup(page, { shuffledRaids: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  for (const format of [10, 20, 40]) {
    await page.getByRole('button', { name: 'RAID ' + format, exact: true }).click();
    await expect(page.locator('.raid-card .raid-heading > b')).toHaveText([
      'RAID A',
      'RAID B',
      'RAID C',
      'RAID D',
    ]);
    await expect(
      page.getByRole('article', { name: 'RAID A', exact: true }).locator('.group'),
    ).toHaveCount(format / 5);
    await expect(page.getByLabel('RAID A group 1 slot 1 Arden', { exact: true })).toBeVisible();
    if (format === 10)
      await page.screenshot({ path: 'test-results/raids-ordered-10.png', fullPage: true });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.locator('.publish-raid h3')).toHaveText([
      'RAID A',
      'RAID B',
      'RAID C',
      'RAID D',
    ]);
    if (format === 10) {
      await page.screenshot({ path: 'test-results/publish-ordered-10.png', fullPage: true });
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Save image', exact: true }).click();
      await (await download).saveAs('test-results/publish-ordered-10.png-export.png');
    }
    await page.getByRole('button', { name: 'Close', exact: true }).click();
  }
  expect(s.model.writes).toBe(0);
  expect(s.calls.some((c) => c.name === 'moula-comps-publish')).toBeFalsy();
});
