import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';

test('mouse placement still works when browser native dragging is cancelled', async ({ page }) => {
  await page.addInitScript(() =>
    document.addEventListener('dragstart', (event) => event.preventDefault(), true),
  );
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page
    .locator('.reserve-player')
    .filter({ hasText: 'Borin' })
    .dragTo(page.getByLabel('RAID A group 2 slot 1', { exact: true }));
  await expect(page.getByLabel('RAID A group 2 slot 1 Borin', { exact: true })).toBeVisible();
  await expect.poll(() => s.model.writes).toBe(1);
});

for (const start of ['row', 'name', 'icon']) {
  test(`desktop drag starts on ${start}, saves, swaps and returns to reserve`, async ({ page }) => {
    const s = await setup(page);
    await page.getByRole('button', { name: 'Comps', exact: true }).click();
    const reserve = page.locator('.reserve-player').filter({ hasText: 'Borin' });
    const source =
      start === 'name'
        ? reserve.locator('.player-name')
        : start === 'icon'
          ? reserve.locator('img')
          : reserve;
    await source.dragTo(page.getByLabel('RAID A group 2 slot 1', { exact: true }));
    await expect(page.getByLabel('RAID A group 2 slot 1 Borin', { exact: true })).toBeVisible();
    await expect.poll(() => s.model.writes).toBe(1);
    await page
      .getByLabel('RAID A group 2 slot 1 Borin', { exact: true })
      .dragTo(page.getByLabel('RAID A group 1 slot 1 Arden', { exact: true }));
    await expect(page.getByLabel('RAID A group 1 slot 1 Borin', { exact: true })).toBeVisible();
    await expect(page.getByLabel('RAID A group 2 slot 1 Arden', { exact: true })).toBeVisible();
    await expect.poll(() => s.model.writes).toBe(2);
    await page
      .getByLabel('RAID A group 1 slot 1 Borin', { exact: true })
      .dragTo(page.locator('.reserve').getByRole('heading'));
    await expect(page.locator('.reserve-player').filter({ hasText: 'Borin' })).toBeVisible();
    await expect.poll(() => s.model.writes).toBe(3);
  });
}

test('cross-raid mouse drag saves removal and destination without duplicating a player', async ({
  page,
}) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page
    .getByLabel('RAID A group 1 slot 1 Arden', { exact: true })
    .dragTo(page.getByLabel('RAID B group 2 slot 1', { exact: true }));
  await expect(page.getByLabel('RAID B group 2 slot 1 Arden', { exact: true })).toBeVisible();
  await expect(page.getByLabel('RAID A group 1 slot 1', { exact: true })).toBeVisible();
  await expect.poll(() => s.model.writes).toBe(2);
  const rows = s.model.comps.flatMap((c) => c.content.slots);
  expect(rows.filter((r) => r.registrationId === s.model.regs[0].id)).toHaveLength(1);
});

for (const cancel of ['escape', 'outside']) {
  test(`mouse ${cancel} cancellation preserves placements and allows another drag`, async ({
    page,
  }) => {
    const s = await setup(page);
    await page.getByRole('button', { name: 'Comps', exact: true }).click();
    const source = page.locator('.reserve-player').filter({ hasText: 'Borin' });
    const a = (await source.boundingBox())!,
      b = (await page.getByLabel('RAID A group 2 slot 1', { exact: true }).boundingBox())!;
    await page.mouse.move(a.x + 30, a.y + 10);
    await page.mouse.down();
    await page.mouse.move(b.x + 30, b.y + 10, { steps: 8 });
    await expect(page.locator('.player-drag-preview')).toBeVisible();
    await expect(page.locator('[data-drop-active="true"]')).toHaveCount(1);
    if (cancel === 'escape') await page.keyboard.press('Escape');
    else await page.mouse.move(5, 5, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.player-drag-preview')).toHaveCount(0);
    await expect(page.locator('[data-drop-active="true"]')).toHaveCount(0);
    await expect(source).toBeVisible();
    expect(s.model.writes).toBe(0);
    await source.dragTo(page.getByLabel('RAID A group 2 slot 1', { exact: true }));
    await expect.poll(() => s.model.writes).toBe(1);
    await expect(page.locator('.picked')).toHaveCount(0);
  });
}

test('click selection and two-click placement still work without dragging', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await expect(page.locator('.reserve-player.picked')).toContainText('Borin');
  expect(s.model.writes).toBe(0);
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBe(1);
  await expect(page.getByLabel('RAID A group 2 slot 1 Borin', { exact: true })).toBeVisible();
});

for (const name of ['Eryn', 'Kael']) {
  test(`unplaceable signup ${name} cannot be mouse-dragged`, async ({ page }) => {
    const s = await setup(page);
    await page.getByRole('button', { name: 'Comps', exact: true }).click();
    await page
      .locator('.reserve-player')
      .filter({ hasText: name })
      .dragTo(page.getByLabel('RAID A group 2 slot 1', { exact: true }));
    await expect(page.locator('.player-drag-preview')).toHaveCount(0);
    await expect(page.getByLabel('RAID A group 2 slot 1', { exact: true })).toBeVisible();
    expect(s.model.writes).toBe(0);
  });
}

test('changing raid format cancels an active mouse drag before any save', async ({ page }) => {
  const s = await setup(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  const a = (await page.locator('.reserve-player').filter({ hasText: 'Borin' }).boundingBox())!;
  await page.mouse.move(a.x + 25, a.y + 10);
  await page.mouse.down();
  await page.mouse.move(a.x - 100, a.y + 15, { steps: 8 });
  await expect(page.locator('.player-drag-preview')).toBeVisible();
  await page.getByRole('button', { name: 'RAID 10', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.mouse.up();
  await expect(page.locator('.player-drag-preview')).toHaveCount(0);
  expect(s.model.writes).toBe(0);
});
