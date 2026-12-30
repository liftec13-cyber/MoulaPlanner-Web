import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { setup } from './helpers.ts';
const DEFAULT = '@Officiers @Goopeur Compos raid';
async function open(page: any) {
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
}
test('Publish has a prefilled multiline Discord message in place of Note', async ({ page }) => {
  const s = await setup(page);
  await open(page);
  const input = page.getByRole('textbox', { name: 'Discord Message BOT', exact: true });
  await expect(input).toHaveValue(DEFAULT);
  await expect(input).toHaveAttribute('rows', '5');
  await expect(input).toHaveAttribute('maxlength', '2000');
  await expect(page.getByLabel('Publication note')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/publish-message-default.png', fullPage: true });
  await input.fill(
    'Ligne 1\nLigne 2\nLigne 3\nLigne 4\nLigne 5\nLigne 6\nLigne 7\nLigne 8\nLigne 9\nLigne 10',
  );
  await expect(input).toHaveValue(/Ligne 10$/);
  expect(s.calls.some((c) => c.name === 'moula-comps-publish')).toBeFalsy();
  await page.screenshot({ path: 'test-results/publish-message-web.png', fullPage: true });
});
test('bot text is separate from the downloadable composition PNG', async ({ page }) => {
  const s = await setup(page);
  await open(page);
  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  const first = await (await download).path();
  await page
    .getByRole('textbox', { name: 'Discord Message BOT', exact: true })
    .fill('Different bot message, same image');
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save image', exact: true }).click();
  const second = await (await download).path();
  expect(await readFile(first!)).toEqual(await readFile(second!));
  expect(s.calls.some((c) => c.name === 'moula-comps-publish')).toBeFalsy();
});
for (const target of ['Publish Off', 'Publish Channel'])
  test(target + ' binds PNG, message, destination and one explicit send', async ({ page }) => {
    const s = await setup(page);
    await open(page);
    const message = '@Officiers @Membres Compos raid\nPensez aux consommables !';
    await page.getByRole('textbox', { name: 'Discord Message BOT', exact: true }).fill(message);
    page.once('dialog', (d) => {
      expect(d.message()).toContain('\n\n' + message);
      void d.accept();
    });
    await page.getByRole('button', { name: target, exact: true }).click();
    await expect(page.getByText('Published ·', { exact: false })).toBeVisible();
    const calls = s.calls.filter((c) => c.name === 'moula-comps-publish');
    expect(calls).toHaveLength(1);
    const b = calls[0].body;
    expect(b.schema).toBe(4);
    expect(b.messageText).toBe(message);
    expect(b.destination).toBe(target === 'Publish Off' ? 'OFF' : 'EVENT');
    expect(b.pngBase64).toBeUndefined();
    expect(b.pngSha256).toBeUndefined();
    expect(b.client).toBe('WEB');
    const stored = await page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([key]) => key.startsWith('moula-web:publish:4:'))
        .map(([, value]) => JSON.parse(value)),
    );
    expect(stored[0].revisions.length).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: target, exact: true })).toBeDisabled();
  });
test('a message hash mismatch is never reported as a successful publication or retried', async ({
  page,
}) => {
  const s = await setup(page, { badPublishMessageHash: true });
  await open(page);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Publish Channel', exact: true }).click();
  await expect(page.getByText('Publication not confirmed.', { exact: false })).toBeVisible();
  await expect(page.getByText('Published ·', { exact: false })).toHaveCount(0);
  expect(s.calls.filter((c) => c.name === 'moula-comps-publish')).toHaveLength(1);
});
test('cancelling the publication confirmation sends no image or mention', async ({ page }) => {
  const s = await setup(page);
  await open(page);
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'Publish Channel', exact: true }).click();
  expect(s.calls.some((c) => c.name === 'moula-comps-publish')).toBeFalsy();
  await expect(page.getByRole('textbox', { name: 'Discord Message BOT', exact: true })).toHaveValue(
    DEFAULT,
  );
});
