import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers.ts';
import { ARCHIVE, ARCHIVE2 } from '../archive-fixtures.ts';
const id = '22222222-2222-4222-8222-222222222222',
  savedId = '99999999-9999-4999-8999-999999999999',
  guildId = '1549887981014360166';
const input = {
  report: 'AbCdEfGh12345678',
  mode: 'bosses',
  fight: 'all',
  noWipes: false,
  zoneVisit: null,
};
const output = {
  schema: 1,
  report: input.report,
  title: 'Synthetic saved raid',
  engineVersion: 'test',
  raidDuration: 3600000,
  participantCount: 1,
  warnings: [],
  visits: [],
  fights: [],
  views: ['General', 'Caster', 'Healer', 'Physical', 'Tank'].flatMap((role) =>
    [false, ...(role === 'General' ? [] : [true])].map((casts) => ({
      id: role + (casts ? '-casts' : ''),
      role,
      casts,
      columns: [{ type: 'player', id: 1, name: 'Synthetic Rogue', class: 'Rogue' }],
      sections: [
        {
          id: 'consumables',
          title: 'Consumables',
          rows: [
            { label: 'Synthetic Potion', cells: [3] },
            { label: 'temporary enchant uptime', cells: ['92%'] },
          ],
        },
      ],
    })),
  ),
};
const job = {
  schema: 1,
  guildId,
  id,
  status: 'DONE',
  input,
  progress: { phase: 'done', label: 'Done', done: 1, total: 1 },
  retryAt: 0,
  output,
};
const entry = {
  id: savedId,
  eventId: ARCHIVE,
  sourceJobId: id,
  archiveRevision: '3',
  savedAt: '2026-12-21T14:00:00Z',
  input,
  title: output.title,
  engineVersion: 'test',
  participantCount: 1,
};
async function backend(
  page: Page,
  opts: { preSaved?: boolean; failOnce?: boolean; wrongScope?: boolean; gear?: unknown } = {},
) {
  const calls: any[] = [];
  let saved = opts.preSaved === true,
    failed = false;
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    const b = r.request().postDataJSON();
    calls.push(b);
    if (b.action === 'CONFIG')
      return r.fulfill({
        json: {
          schema: 1,
          guildId,
          configured: true,
          revision: 1,
          updatedAt: null,
          canWrite: true,
        },
      });
    if (b.action === 'ARCHIVE_ADD') {
      if (opts.failOnce && !failed) {
        failed = true;
        return r.fulfill({ status: 503, json: { status: 'ANALYTICS_UNAVAILABLE' } });
      }
      saved = true;
      return r.fulfill({
        json: { schema: 1, guildId, eventId: b.eventId, entry: { ...entry, eventId: b.eventId } },
      });
    }
    if (b.action === 'ARCHIVE_LIST')
      return r.fulfill({
        json: {
          schema: 1,
          guildId,
          eventId: b.eventId,
          analyses: saved ? [{ ...entry, eventId: b.eventId }] : [],
        },
      });
    if (b.action === 'ARCHIVE_GET')
      return r.fulfill({
        json: {
          schema: 1,
          guildId,
          eventId: opts.wrongScope ? ARCHIVE2 : b.eventId,
          entry: {
            ...entry,
            eventId: b.eventId,
            output: { ...output, ...(opts.gear ? { gearIssues: opts.gear } : {}) },
          },
        },
      });
    return r.fulfill({ json: job });
  });
  return calls;
}
async function analyse(page: Page) {
  await page
    .getByRole('navigation', { name: 'Main pages' })
    .getByRole('button', { name: 'Logs Analytics', exact: true })
    .click();
  await page.getByLabel('Rapport Warcraft Logs', { exact: true }).fill(input.report);
  await page.getByRole('button', { name: 'Analyser', exact: true }).click();
  await expect(page.getByRole('heading', { name: output.title })).toBeVisible();
}
async function archive(page: Page) {
  await page.getByRole('button', { name: 'Archives', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Frozen Hyjal', exact: true })).toBeVisible();
  await page
    .locator('.archive-content-tabs')
    .getByRole('button', { name: 'Logs Analytics', exact: true })
    .click();
}
test('completed analysis attaches to the chosen archive and can be retrieved after a reload without recalculation', async ({
  page,
}) => {
  await setup(page);
  const calls = await backend(page);
  await analyse(page);
  await page.getByRole('button', { name: 'Add to Archives event', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await page.getByLabel('Événement archivé pour les logs').selectOption(ARCHIVE);
  await dialog.getByRole('button', { name: 'Add to Archives event', exact: true }).click();
  await expect(page.getByText('Analyse sauvegardée dans « Frozen Hyjal ».')).toBeVisible();
  expect(calls.filter((c) => c.action === 'ARCHIVE_ADD')).toEqual([
    { action: 'ARCHIVE_ADD', eventId: ARCHIVE, id, revision: '3' },
  ]);
  await page.reload();
  await archive(page);
  await expect(page.getByRole('heading', { name: output.title })).toBeVisible();
  await expect(page.getByRole('row', { name: 'Synthetic Potion 3' })).toBeVisible();
  expect(calls.filter((c) => c.action === 'START')).toHaveLength(1);
  expect(calls.filter((c) => c.action === 'PUMP')).toHaveLength(0);
  await page.screenshot({
    path: '../Build/LogsAnalytics-Percentages/archive-logs.png',
    fullPage: true,
  });
});
test('an unfinished analysis cannot be added and no archive is changed merely by opening the dialog', async ({
  page,
}) => {
  await setup(page);
  const calls = await backend(page);
  await page
    .getByRole('navigation', { name: 'Main pages' })
    .getByRole('button', { name: 'Logs Analytics', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Add to Archives event', exact: true }),
  ).toBeDisabled();
  await analyse(page);
  await page.getByRole('button', { name: 'Add to Archives event', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(calls.some((c) => c.action === 'ARCHIVE_ADD')).toBe(false);
});
test('failed attachment preserves the selection and only retries after a second explicit click', async ({
  page,
}) => {
  await setup(page);
  const calls = await backend(page, { failOnce: true });
  await analyse(page);
  await page.getByRole('button', { name: 'Add to Archives event', exact: true }).click();
  await page.getByLabel('Événement archivé pour les logs').selectOption(ARCHIVE);
  const button = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Add to Archives event', exact: true });
  await button.click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Événement archivé pour les logs')).toHaveValue(ARCHIVE);
  expect(calls.filter((c) => c.action === 'ARCHIVE_ADD')).toHaveLength(1);
  await button.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(calls.filter((c) => c.action === 'ARCHIVE_ADD')).toHaveLength(2);
});
test('archive result preserves the same reversible item filter and reading it never starts a provider analysis', async ({
  page,
}) => {
  await setup(page);
  const calls = await backend(page, { preSaved: true });
  await archive(page);
  await expect(page.getByRole('button', { name: 'Synthetic Potion', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Synthetic Potion', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Synthetic Potion', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(calls.every((c) => ['ARCHIVE_LIST', 'ARCHIVE_GET'].includes(c.action))).toBe(true);
});
test('foreign archive response is refused and does not render its saved report', async ({
  page,
}) => {
  await setup(page);
  await backend(page, { preSaved: true, wrongScope: true });
  await archive(page);
  await expect(page.getByRole('alert')).toContainText('rattachement');
  await expect(page.getByRole('heading', { name: output.title })).toHaveCount(0);
});
test('mobile archive has the fifth tab and the saved report stays within the page width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await backend(page, { preSaved: true });
  await archive(page);
  await expect(page.getByRole('heading', { name: output.title })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: '../Build/LogsAnalytics-Percentages/archive-logs-mobile.png',
    fullPage: true,
  });
});

test('a previously saved archive receives the same percentage appreciation without recalculating it', async ({
  page,
}) => {
  await setup(page);
  const calls = await backend(page, { preSaved: true });
  await archive(page);
  const row = page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'temporary enchant uptime', exact: true }) });
  await expect(row.getByRole('cell').first().locator('.logs-percent-good')).toHaveText('92%');
  expect(calls.every((c) => ['ARCHIVE_LIST', 'ARCHIVE_GET'].includes(c.action))).toBe(true);
});

const bossGear = {
  schema: 1,
  rulesVersion: 'test-combats',
  configVersion: 'test',
  provenance: 'combat-summary',
  scope: 'bosses',
  combats: [
    { id: 1, bossId: 100, kind: 'boss', name: 'Synthetic Boss One', attempt: 1, startsAt: null },
    { id: 2, bossId: 100, kind: 'boss', name: 'Synthetic Boss One', attempt: 2, startsAt: null },
    { id: 3, bossId: 200, kind: 'boss', name: 'Synthetic Boss Two', attempt: 1, startsAt: null },
    { id: 4, bossId: 300, kind: 'boss', name: 'Synthetic Boss Three', attempt: 1, startsAt: null },
  ],
  players: [
    {
      id: 1,
      name: 'Synthetic Warrior',
      class: 'Warrior',
      available: true,
      checkedCombatIds: [1, 2, 3, 4],
      good: [],
      issues: [
        {
          kind: 'missing',
          itemId: 12345,
          slot: 0,
          item: 'Single Boss Head',
          enchant: null,
          enchantName: '',
          reason: 'Enchantement manquant',
          combatIds: [1],
        },
        {
          kind: 'missing',
          itemId: 12346,
          slot: 4,
          item: 'Multiple Boss Chest',
          enchant: null,
          enchantName: '',
          reason: 'Enchantement manquant',
          combatIds: [1, 2, 3, 4],
        },
        {
          kind: 'missing',
          itemId: 12347,
          slot: 8,
          item: 'Repeated Boss Wrist',
          enchant: null,
          enchantName: '',
          reason: 'Enchantement manquant',
          combatIds: [1, 2],
        },
      ],
    },
  ],
};
test('archive gear cards show one boss, a distinct boss count, and every fight in the hover detail', async ({
  page,
}) => {
  await setup(page);
  const calls = await backend(page, { preSaved: true, gear: bossGear });
  await archive(page);
  await page.getByRole('tab', { name: /^Gear Issues/ }).click();
  const cards = page.locator('.logs-gear-issue');
  await expect(
    cards.filter({ hasText: 'Single Boss Head' }).locator('.logs-gear-combats'),
  ).toHaveText('⚔ Synthetic Boss One · Essai 1');
  const multi = cards.filter({ hasText: 'Multiple Boss Chest' });
  await expect(multi.locator('.logs-gear-combats')).toHaveText('⚔ 3 boss');
  await expect(multi).toHaveAttribute(
    'title',
    /Synthetic Boss One · Essai 2[\s\S]*Synthetic Boss Three · Essai 1/,
  );
  await expect(
    cards.filter({ hasText: 'Repeated Boss Wrist' }).locator('.logs-gear-combats'),
  ).toHaveText('⚔ Synthetic Boss One · 2 essais');
  expect(calls.every((c) => ['ARCHIVE_LIST', 'ARCHIVE_GET'].includes(c.action))).toBe(true);
  await page.screenshot({ path: '../Build/GearCombatProvenance/gear-bosses.png', fullPage: true });
});
test('boss-only gear provenance remains readable on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await backend(page, { preSaved: true, gear: bossGear });
  await archive(page);
  await page.getByRole('tab', { name: /^Gear Issues/ }).click();
  await expect(page.locator('.logs-gear-combats').filter({ hasText: '3 boss' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: '../Build/GearCombatProvenance/gear-bosses-mobile.png',
    fullPage: true,
  });
});

test('trash-only analysis has no boss gear verdict and does not invent a clean result', async ({
  page,
}) => {
  await setup(page);
  await backend(page, { preSaved: true, gear: { ...bossGear, combats: [], players: [] } });
  await archive(page);
  await page.getByRole('tab', { name: /^Gear Issues/ }).click();
  await expect(
    page.getByText('Gear Issues contrôle uniquement les combats de boss.', { exact: false }),
  ).toBeVisible();
  await expect(page.locator('.logs-gear-issue')).toHaveCount(0);
});
