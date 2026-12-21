import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers.ts';
const classes = [
  'Druid',
  'Hunter',
  'Mage',
  'Paladin',
  'Priest',
  'Rogue',
  'Shaman',
  'Warlock',
  'Warrior',
];
function fixture() {
  const columns = classes.flatMap((c, i) => [
    { type: 'class', class: c },
    ...Array.from({ length: i < 2 ? 3 : 2 }, (_, j) => ({
      type: 'player',
      id: i * 3 + j + 1,
      name: j === 0 ? `Synthetic ${c} Longname` : `Example ${c}`,
      class: c,
    })),
  ]);
  const players = columns.filter((c) => c.type === 'player');
  const sections = [
    {
      id: 'engineering',
      title: 'Engineering · usages et impacts',
      rows: Array.from({ length: 25 }, (_, r) => ({
        label: r === 0 ? 'Goblin Sapper Charge' : `Synthetic tracked metric ${r + 1}`,
        cells: columns.map((c, i) =>
          c.type === 'class' ? '' : r % 3 === 0 ? (i % 4 ? '' : '6 (ø8)') : i % 7 === 0 ? 0 : '',
        ),
      })),
    },
  ];
  const castRows = Array.from({ length: 8 }, (_, r) => ({
    label: '',
    cells: columns.map((c) =>
      c.type === 'class'
        ? r < 5
          ? `${c.class} spell ${r + 1}`
          : ''
        : r === 0
          ? 0
          : r === 1
            ? 4
            : '',
    ),
  }));
  const issue = {
    kind: 'missing',
    itemId: 900001,
    slot: 0,
    item: 'Synthetic Helm',
    enchant: null,
    enchantName: '',
    reason: 'Enchantement manquant',
  };
  return {
    schema: 1,
    guildId: '1549887981014360166',
    id: '22222222-2222-4222-8222-222222222222',
    status: 'DONE',
    input: {
      report: 'AbCdEfGh12345678',
      mode: 'bosses',
      fight: 'all',
      noWipes: false,
      zoneVisit: null,
    },
    progress: { phase: 'done', label: 'Analyse terminée', done: 20, total: 20 },
    retryAt: 0,
    output: {
      schema: 1,
      report: 'AbCdEfGh12345678',
      title: 'Synthetic Hyjal',
      engineVersion: 'test',
      raidDuration: 8302000,
      participantCount: 20,
      warnings: [],
      visits: [],
      fights: [],
      gearIssues: {
        schema: 1,
        rulesVersion: 'test',
        configVersion: '0.9.3-c1',
        players: [
          {
            id: 1,
            name: 'Synthetic Rogue Longname',
            class: 'Rogue',
            available: true,
            issues: [issue],
            good: [
              {
                ...issue,
                kind: 'good',
                item: 'Synthetic Chest',
                slot: 4,
                enchant: '1891',
                reason: 'All Stats +4',
              },
            ],
          },
          {
            id: 2,
            name: 'Synthetic Mage Longname',
            class: 'Mage',
            available: true,
            issues: [],
            good: [],
          },
          {
            id: 3,
            name: 'Synthetic Priest Longname',
            class: 'Priest',
            available: false,
            issues: [],
            good: [],
          },
        ],
      },
      views: ['General', 'Caster', 'Healer', 'Physical', 'Tank'].flatMap((role) =>
        [false, ...(role === 'General' ? [] : [true])].map((casts) => ({
          id: role + (casts ? '-casts' : ''),
          role,
          casts,
          columns,
          sections: casts
            ? [{ id: 'singleTargetCasts', title: 'Single target casts', rows: castRows }]
            : sections,
        })),
      ),
    },
  };
}
async function open(page: Page) {
  const { calls } = await setup(page);
  await page.route('**/functions/v1/moula-logs-analytics', async (r) =>
    r.fulfill({
      json:
        r.request().postDataJSON().action === 'CONFIG'
          ? {
              schema: 1,
              guildId: '1549887981014360166',
              configured: true,
              revision: 1,
              updatedAt: null,
              canWrite: true,
            }
          : fixture(),
    }),
  );
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page.getByLabel('Rapport Warcraft Logs', { exact: true }).fill('AbCdEfGh12345678');
  await page.getByRole('button', { name: 'Analyser', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic Hyjal' })).toBeVisible();
  return calls;
}
test('1920 desktop fits twenty players and all metric rows without a vertical inner scrollbar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page);
  await expect(page.locator('.logs-player-heading')).toHaveCount(20);
  expect(
    await page.locator('.logs-matrix-wrap').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThan(3);
  expect(await page.locator('.logs-matrix tbody tr').first().locator('td').count()).toBe(20);
  expect(await page.locator('.logs-matrix tbody tr').count()).toBe(25);
  expect(
    await page.locator('.logs-matrix-wrap').evaluate((e) => e.scrollHeight - e.clientHeight),
  ).toBeLessThan(3);
  const table = await page.locator('.logs-matrix').boundingBox();
  const frame = await page.locator('.logs-matrix-wrap').boundingBox();
  expect(table!.y + table!.height).toBeLessThanOrEqual(frame!.y + frame!.height + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)).toBe(true);
  await page.screenshot({
    path: '../Build/LogsAnalytics-Layout/logs-compact-1920.png',
    fullPage: true,
  });
  await page.getByLabel('Rechercher un joueur dans les logs').fill('Rogue');
  await expect(page.locator('.logs-player-heading')).toHaveCount(2);
});
test('1440 layout contains overflow inside the matrix and leaves the first metric visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  const before = await page.locator('.logs-matrix tbody th').first().boundingBox();
  await page.locator('.logs-matrix-wrap').evaluate((e) => {
    e.scrollLeft = 300;
  });
  const after = await page.locator('.logs-matrix tbody th').first().boundingBox();
  expect(Math.abs(after!.x - before!.x)).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: '../Build/LogsAnalytics-Layout/logs-compact-1440.png',
    fullPage: true,
  });
});
test('class-specific cast panels retain spell names and zero usage without empty padding', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('tab', { name: /Caster/ }).click();
  await page.getByLabel('Sorts / activité').check();
  await expect(page.locator('.logs-class-panel')).toHaveCount(9);
  const mage = page
    .locator('.logs-class-panel')
    .filter({ has: page.locator('header strong').getByText('Mage', { exact: true }) });
  await expect(mage.getByRole('row', { name: /Mage spell 1/ })).toBeVisible();
  await expect(mage.locator('tbody tr')).toHaveCount(5);
  await expect(
    mage
      .getByRole('row', { name: /Mage spell 1/ })
      .getByRole('cell')
      .first(),
  ).toHaveText('0');
  await page.screenshot({ path: '../Build/LogsAnalytics-Layout/logs-casts.png', fullPage: true });
});
test('Gear Issues filters preserve the unknown verdict and show conforming enchants only on request', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('tab', { name: /Gear Issues/ }).click();
  await expect(page.locator('.logs-gear-player')).toHaveCount(3);
  await expect(page.getByText('Synthetic Helm', { exact: true })).toBeVisible();
  await expect(page.getByText('Synthetic Chest', { exact: true })).toHaveCount(0);
  await page.getByLabel('Afficher les enchantements conformes').check();
  await expect(page.getByText('Synthetic Chest', { exact: true })).toBeVisible();
  await page.getByLabel('Afficher les joueurs sans problème').uncheck();
  await expect(page.locator('.logs-gear-player')).toHaveCount(2);
  await expect(page.getByText(/Warcraft Logs ne fournit pas l’équipement/)).toBeVisible();
  await page.getByLabel('Rechercher un joueur dans les logs').fill('Rogue');
  await expect(page.locator('.logs-gear-player')).toHaveCount(1);
  await page.screenshot({ path: '../Build/LogsAnalytics-Layout/logs-gear.png', fullPage: true });
});
test('mobile Gear Issues and matrices have no page overflow and existing Event actions stay usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('tab', { name: /Gear Issues/ }).click();
  await expect(page.getByText('Synthetic Helm', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: '../Build/LogsAnalytics-Layout/logs-gear-mobile.png',
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Event', exact: true }).click();
  await page.getByRole('button', { name: 'Comps', exact: true }).first().click();
  await expect(page.getByText('RAID A', { exact: true }).first()).toBeVisible();
});

test('clicking the left item hides unused players, packs users left and toggles back without any request', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page);
  let calls = 0;
  page.on('request', (r) => {
    if (r.url().includes('moula-logs-analytics')) calls++;
  });
  const row = page.getByRole('button', { name: 'Goblin Sapper Charge', exact: true });
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  const expected = fixture().output.views[0].columns.filter(
    (c, i) => c.type === 'player' && fixture().output.views[0].sections[0].rows[0].cells[i] !== '',
  ).length;
  await expect(page.locator('.logs-player-heading')).toHaveCount(expected);
  expect((await page.locator('.logs-matrix').boundingBox())!.width).toBeLessThan(1200);
  await page.screenshot({
    path: '../Build/LogsAnalytics-Layout/logs-item-filter.png',
    fullPage: true,
  });
  await row.click();
  await expect(page.locator('.logs-player-heading')).toHaveCount(20);
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Synthetic tracked metric 2', exact: true }).click();
  await expect(page.locator('.logs-player-heading')).toHaveCount(0);
  await page.getByRole('button', { name: 'Synthetic tracked metric 2', exact: true }).click();
  await expect(page.locator('.logs-player-heading')).toHaveCount(20);
  expect(calls).toBe(0);
});
test('spell filtering stays inside its class and an empty result remains reversible by keyboard', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('tab', { name: /Caster/ }).click();
  await page.getByLabel('Sorts / activité').check();
  const spell = page.getByRole('button', { name: 'Mage spell 1', exact: true });
  await spell.click();
  await expect(page.locator('.logs-player-heading')).toHaveCount(0);
  await expect(spell).toBeVisible();
  await spell.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.logs-player-heading')).toHaveCount(20);
  await page.getByRole('button', { name: 'Mage spell 2', exact: true }).click();
  await expect(page.locator('.logs-class-panel')).toHaveCount(1);
  await expect(page.locator('.logs-player-heading')).toHaveCount(2);
  await page.getByLabel('Sorts / activité').uncheck();
  await expect(page.locator('.logs-player-heading')).toHaveCount(20);
});
