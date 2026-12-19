import { test, expect, type Browser } from '@playwright/test';
import { setup } from './helpers.ts';
async function phone(browser: Browser, width = 390, height = 844) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const s = await setup(page);
  await expect(page.getByRole('button', { name: 'MOBILE', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  return { context, page, s };
}
async function hold(page: any, target: any, move = false) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!,
    x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const input = await page.context().newCDPSession(page);
  await input.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 0 }],
  });
  if (move)
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: y - 70, id: 0 }],
    });
  await page.waitForTimeout(700);
  await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await input.detach();
}
test('MOBILE sits before the Discord name, persists and preserves centered desktop settings', async ({
  page,
}) => {
  const s = await setup(page);
  const button = page.getByRole('button', { name: 'MOBILE', exact: true });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  const a = (await button.boundingBox())!,
    b = (await page.locator('.account').boundingBox())!;
  expect(a.x + a.width).toBeLessThan(b.x);
  await button.click();
  await expect(page.locator('.app-shell')).toHaveClass(/touch-mode/);
  expect((await page.locator('.app-shell').boundingBox())!.width).toBeLessThanOrEqual(640);
  await page.reload();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  expect(
    await page
      .locator('.reserve-players')
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
  ).toBe(3);
  expect(s.model.writes).toBe(0);
});
test('phone automatically enables touch mode and moves reserve players by two real taps', async ({
  browser,
}) => {
  const { context, page, s } = await phone(browser);
  try {
    await page.getByRole('button', { name: 'Comps', exact: true }).tap();
    const player = page.locator('.reserve-player').filter({ hasText: 'Borin' });
    await expect(player).toHaveAttribute('draggable', 'false');
    expect((await player.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await player.tap();
    await expect(page.locator('.mobile-guide')).toContainText('Selected: Borin');
    await page.getByLabel('RAID A group 2 slot 1', { exact: true }).tap();
    await expect.poll(() => s.model.writes).toBe(1);
    await expect(page.getByLabel('RAID A group 2 slot 1 Borin')).toBeVisible();
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    await page.screenshot({ path: '../Build/WebMobile-040/mobile-comps.png', fullPage: true });
  } finally {
    await context.close();
  }
});
test('phone cancels a selection, swaps two players and returns one to reserve', async ({
  browser,
}) => {
  const { context, page, s } = await phone(browser);
  try {
    await page.getByRole('button', { name: 'Comps', exact: true }).tap();
    const arden = page.getByLabel('RAID A group 1 slot 1 Arden');
    await arden.tap();
    await arden.tap();
    await expect(page.locator('.mobile-guide')).not.toContainText('Selected:');
    expect(s.model.writes).toBe(0);
    await arden.tap();
    await page.getByLabel('RAID A group 1 slot 4 Talen').tap();
    await expect.poll(() => s.model.writes).toBe(1);
    await expect(page.getByLabel('RAID A group 1 slot 1 Talen')).toBeVisible();
    await page.getByLabel('RAID A group 1 slot 4 Arden').tap();
    await page.getByRole('button', { name: 'Move selected player to reserve', exact: true }).tap();
    await expect.poll(() => s.model.writes).toBe(2);
    await expect(page.locator('.reserve').getByText('Arden', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});
test('trusted touch long-press opens class specializations without selecting or moving', async ({
  browser,
}) => {
  const { context, page, s } = await phone(browser);
  try {
    await page.getByRole('button', { name: 'Comps', exact: true }).tap();
    await hold(page, page.locator('.reserve-player').filter({ hasText: 'Veyra' }));
    await expect(
      page.getByRole('menuitemradio', { name: 'Demonology', exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: '../Build/WebMobile-040/mobile-specs.png', fullPage: true });
    await page.getByRole('menuitemradio', { name: 'Demonology', exact: true }).tap();
    await expect
      .poll(() => s.calls.filter((c) => c.body.intent?.specName === 'Demonology').length)
      .toBe(1);
    expect(s.model.writes).toBe(0);
  } finally {
    await context.close();
  }
});
test('finger scrolling cancels the long-press without a move or a staff command', async ({
  browser,
}) => {
  const { context, page, s } = await phone(browser);
  try {
    await page.getByRole('button', { name: 'Comps', exact: true }).tap();
    await hold(page, page.locator('.reserve-player').filter({ hasText: 'Veyra' }), true);
    await expect(page.getByRole('menuitemradio')).toHaveCount(0);
    expect(s.model.writes).toBe(0);
    expect(s.calls.some((c) => c.body.action === 'COMMAND')).toBeFalsy();
  } finally {
    await context.close();
  }
});
test('phone sizes and landscape keep formats, sign-ups and archive tabs within the screen', async ({
  browser,
}) => {
  const { context, page } = await phone(browser);
  try {
    await page.getByRole('button', { name: 'Comps', exact: true }).tap();
    for (const size of [
      { width: 320, height: 740 },
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(size);
      for (const format of [10, 20, 40]) {
        await page.getByRole('button', { name: 'RAID ' + format, exact: true }).tap();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBeTruthy();
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Calendar', exact: true }).tap();
    await page.getByRole('heading', { name: 'Onyxia + r10', exact: true }).tap();
    await expect(page.getByRole('region', { name: 'Sign-ups Onyxia + r10' })).toContainText(
      'Arden',
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    await page.getByRole('button', { name: 'Archives', exact: true }).tap();
    await expect(page.getByRole('heading', { name: 'Frozen Hyjal', exact: true })).toBeVisible();
    for (const name of ['Register', 'Comps', 'Loot', 'Staff Note']) {
      await page.getByRole('button', { name, exact: true }).tap();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy();
    }
    await page.screenshot({ path: '../Build/WebMobile-040/mobile-archives.png', fullPage: true });
  } finally {
    await context.close();
  }
});
test('phone Publish supports editing and image download without sending a Discord message', async ({
  browser,
}) => {
  const { context, page, s } = await phone(browser);
  try {
    await page.getByRole('button', { name: 'Comps', exact: true }).tap();
    await page.getByRole('button', { name: 'Publish', exact: true }).tap();
    await page
      .getByRole('textbox', { name: 'Discord Message BOT', exact: true })
      .fill('Phone publication preview');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save image', exact: true }).tap();
    await (await download).saveAs('../Build/WebMobile-040/mobile-publish.png');
    expect(s.calls.some((c) => c.name === 'moula-comps-publish')).toBeFalsy();
  } finally {
    await context.close();
  }
});
test('phone + menu creates and removes with confirmation using the same synced transport', async ({
  browser,
}) => {
  const { context, page, s } = await phone(browser);
  try {
    await page.getByRole('button', { name: 'Comps', exact: true }).tap();
    await page.getByRole('button', { name: 'RAID 10', exact: true }).tap();
    await page.getByRole('button', { name: 'Manage raid compositions', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Create composition', exact: true }).tap();
    await expect.poll(() => s.model.writes).toBe(1);
    await page.getByRole('button', { name: 'Manage raid compositions', exact: true }).tap();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('menuitem', { name: 'Remove RAID A', exact: true }).tap();
    await expect.poll(() => s.model.writes).toBe(2);
    await expect(page.getByRole('article', { name: 'RAID A', exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
