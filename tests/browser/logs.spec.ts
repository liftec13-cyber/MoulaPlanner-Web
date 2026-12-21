import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { OWNER } from '../fixtures.ts';
const id = '22222222-2222-4222-8222-222222222222',
  guildId = '1549887981014360166';
const input = {
  report: 'AbCdEfGh12345678',
  mode: 'bosses',
  fight: 'all',
  noWipes: false,
  zoneVisit: null,
};
const config = {
  schema: 1,
  guildId,
  configured: true,
  revision: 1,
  updatedAt: null,
  canWrite: true,
};
function result() {
  return {
    schema: 1,
    guildId,
    id,
    status: 'DONE',
    input,
    progress: { phase: 'done', label: 'Analyse terminée', done: 1, total: 1 },
    retryAt: 0,
    output: {
      schema: 1,
      report: input.report,
      title: 'Synthetic Hyjal',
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
              rows: [{ label: 'Major Mana Potion', cells: [3] }],
            },
          ],
        })),
      ),
    },
  };
}
test('Logs tab sits after Archives, credentials are masked and cleared after saving', async ({
  page,
}) => {
  await setup(page);
  const calls: any[] = [];
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    const b = r.request().postDataJSON();
    calls.push(b);
    await r.fulfill({ json: b.action === 'CONFIGURE' ? { ...config, revision: 2 } : config });
  });
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page.getByText('Connexion Warcraft Logs', { exact: false }).first().click();
  await expect(page.getByLabel('Client ID', { exact: true })).toHaveAttribute('type', 'password');
  await expect(page.getByLabel('Client Secret', { exact: true })).toHaveAttribute(
    'type',
    'password',
  );
  await page.getByLabel('Client ID', { exact: true }).fill('syntheticClient');
  await page.getByLabel('Client Secret', { exact: true }).fill('syntheticSecret');
  await page.getByRole('button', { name: 'Vérifier et enregistrer' }).click();
  await expect(page.getByText('Connexion vérifiée et enregistrée pour la guilde.')).toBeVisible();
  await expect(page.getByLabel('Client Secret', { exact: true })).toHaveValue('');
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(storage).not.toContain('syntheticSecret');
  expect(storage).not.toContain('syntheticClient');
  expect(calls.filter((c) => c.action === 'CONFIGURE')).toHaveLength(1);
});
test('invalid replacement explains preservation, clears the secret and never auto retries', async ({
  page,
}) => {
  await setup(page);
  let writes = 0;
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    if (r.request().postDataJSON().action === 'CONFIGURE') {
      writes++;
      await r.fulfill({ status: 503, json: { status: 'WCL_ACCESS_DENIED' } });
    } else await r.fulfill({ json: config });
  });
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page.locator('.logs-connection summary').click();
  await page.getByLabel('Client ID', { exact: true }).fill('syntheticClient');
  await page.getByLabel('Client Secret', { exact: true }).fill('wrongSecret');
  await page.getByRole('button', { name: 'Vérifier et enregistrer' }).click();
  await expect(
    page.getByText(
      'Identifiants refusés par Warcraft Logs. La connexion précédente est conservée.',
    ),
  ).toBeVisible();
  await expect(page.getByLabel('Client Secret', { exact: true })).toHaveValue('');
  expect(writes).toBe(1);
});
test('read-only staff cannot enter a replacement credential', async ({ page }) => {
  await setup(page);
  await page.route('**/functions/v1/moula-logs-analytics', (r) =>
    r.fulfill({ json: { ...config, canWrite: false } }),
  );
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page.locator('.logs-connection summary').click();
  await expect(page.getByLabel('Client Secret', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Vérifier et enregistrer' })).toBeDisabled();
});
test('analysis resumes from the central checkpoint and displays the metric table', async ({
  page,
}) => {
  await setup(page);
  const calls: string[] = [];
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    const action = r.request().postDataJSON().action;
    calls.push(action);
    await r.fulfill({
      json:
        action === 'CONFIG'
          ? config
          : action === 'START'
            ? { ...result(), status: 'RUNNING', output: undefined }
            : result(),
    });
  });
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page
    .getByLabel('Rapport Warcraft Logs', { exact: true })
    .fill('https://forever.warcraftlogs.com/reports/' + input.report);
  await page.getByRole('button', { name: 'Analyser', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic Hyjal' })).toBeVisible();
  await expect(page.getByRole('row', { name: 'Major Mana Potion 3' })).toBeVisible();
  expect(calls.filter((a) => a === 'PUMP')).toHaveLength(1);
  await page.screenshot({ path: '../Build/LogsAnalytics-051/logs-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Event', exact: true }).click();
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic Hyjal' })).toBeVisible();
  expect(calls.filter((a) => a === 'START')).toHaveLength(1);
  expect(calls).toContain('GET');
});
test('analysis quota pause leaves Event and compositions usable with no premature pump', async ({
  page,
}) => {
  const { calls } = await setup(page);
  let pumps = 0;
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    const action = r.request().postDataJSON().action;
    if (action === 'PUMP') pumps++;
    await r.fulfill({
      json:
        action === 'CONFIG'
          ? config
          : { ...result(), status: 'WAITING', output: undefined, retryAt: Date.now() + 60000 },
    });
  });
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page.getByLabel('Rapport Warcraft Logs', { exact: true }).fill(input.report);
  await page.getByRole('button', { name: 'Analyser', exact: true }).click();
  await expect(page.getByText(/Pause demandée par Warcraft Logs/)).toBeVisible();
  await page.getByRole('button', { name: 'Event', exact: true }).click();
  await page.getByRole('button', { name: 'Comps', exact: true }).first().click();
  await expect(page.getByText('RAID A', { exact: true }).first()).toBeVisible();
  expect(pumps).toBe(0);
  expect(calls.some((c) => c.name.includes('snapshot'))).toBe(true);
});
test('mobile credentials and analysis controls fit the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await page.route('**/functions/v1/moula-logs-analytics', (r) => r.fulfill({ json: config }));
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page.locator('.logs-connection summary').click();
  expect(await page.locator('.logs-page').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await expect(page.getByLabel('Client Secret', { exact: true })).toBeVisible();
  await page.screenshot({ path: '../Build/LogsAnalytics-051/logs-mobile.png', fullPage: true });
});

test('connection state resumes after the concurrent report read receives a busy response', async ({
  page,
}) => {
  await setup(page);
  let reads = 0;
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    expect(r.request().postDataJSON().action).toBe('CONFIG');
    reads++;
    if (reads <= 2)
      await r.fulfill({
        status: 429,
        headers: { 'Retry-After': '1' },
        json: { status: 'ANALYTICS_BUSY' },
      });
    else await r.fulfill({ json: config });
  });
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page.locator('.logs-connection summary').click();
  await expect(
    page.getByText('Vérification différée ; reprise automatique en cours.'),
  ).toBeVisible();
  await expect(page.locator('.logs-connection summary')).toContainText('Configurée');
  await expect(page.getByLabel('Client ID', { exact: true })).toBeEnabled();
  expect(reads).toBe(3);
});
test('connection retries stop when leaving the logs page', async ({ page }) => {
  await setup(page);
  let reads = 0;
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    reads++;
    await r.fulfill({
      status: 429,
      headers: { 'Retry-After': '1' },
      json: { status: 'ANALYTICS_BUSY' },
    });
  });
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await page.locator('.logs-connection summary').click();
  await expect(
    page.getByText('Vérification différée ; reprise automatique en cours.'),
  ).toBeVisible();
  const beforeLeaving = reads;
  await page.getByRole('button', { name: 'Event', exact: true }).click();
  await page.waitForTimeout(2300);
  expect(reads).toBe(beforeLeaving);
});
test('denied connection state does not retry and no longer claims to be checking', async ({
  page,
}) => {
  await setup(page);
  let reads = 0;
  await page.route('**/functions/v1/moula-logs-analytics', async (r) => {
    reads++;
    await r.fulfill({ status: 403, json: { status: 'STAFF_REQUIRED' } });
  });
  await page.getByRole('button', { name: 'Logs Analytics', exact: true }).click();
  await expect(page.locator('.logs-connection summary')).toContainText('Indisponible');
  await page.locator('.logs-connection summary').click();
  await expect(page.getByLabel('Client Secret', { exact: true })).toBeDisabled();
  expect(reads).toBe(2);
});
