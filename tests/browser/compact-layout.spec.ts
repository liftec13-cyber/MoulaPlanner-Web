import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers.ts';

async function dense(page: Page) {
  const s = await setup(page);
  const seeds = structuredClone(s.model.regs);
  const extraSeeds = [2, 2, 5, 3, 3, 0, 7, 7, 10, 6, 6];
  const statuses = [
    'registered',
    'registered',
    'tentative',
    'registered',
    'registered',
    'registered',
    'absent',
    'absent',
    'absent',
    'late',
    'bench',
  ];
  s.model.regs = Array.from({ length: 51 }, (_, i) => {
    const r = structuredClone(seeds[i < 40 ? i % seeds.length : extraSeeds[i - 40]]);
    r.id = 'aaaaaaaa-aaaa-4aaa-8aaa-' + String(i + 1).padStart(12, '0');
    r.discord_user_id = String(123456789012345678n + BigInt(i));
    r.name = i === 0 ? 'Alexandria Stormbringer' : r.name + ' ' + (i + 1);
    r.status = i < 40 ? 'registered' : statuses[i - 40];
    r.source_status = r.status.toUpperCase();
    r.source_position = i;
    return r;
  });
  const template = structuredClone(s.model.comps[0]);
  s.model.comps = ([10, 20, 40] as const).flatMap((format) =>
    Array.from({ length: 40 / format }, (_, n) => ({
      ...structuredClone(template),
      id: 'dddddddd-dddd-4ddd-8ddd-' + String(format * 100 + n).padStart(12, '0'),
      name: 'RAID ' + String.fromCharCode(65 + n),
      format,
      content: {
        roleOverrides: [],
        slots: s.model.regs.slice(n * format, (n + 1) * format).map((r, i) => ({
          group: Math.floor(i / 5) + 1,
          slot: (i % 5) + 1,
          registrationId: r.id,
          characterId: null,
        })),
      },
    })),
  );
  for (const archive of s.model.archives) {
    archive.participants = s.model.regs.map((r) => ({
      registrationId: r.id,
      wowName: 'Frozen ' + r.name,
      discordDisplayName: r.name,
      classCode: r.class_code,
      specs: r.specs,
      signupState: r.status,
      roleClassification: { effective: r.role_code },
      registrationRevision: r.revision,
      characterId: null,
    }));
    archive.officialCompositions = s.model.comps.map((c) => ({
      compositionId: c.id,
      eventId: archive.eventId,
      name: c.name,
      format: c.format,
      confirmedRevision: c.revision,
      confirmedAt: '2026-12-12T19:00:00Z',
      snapshotKind: 'CENTRAL_CONFIRMED',
      roleOverrides: [],
      slots: c.content.slots.map((slot) => {
        const r = s.model.regs.find((r) => r.id === slot.registrationId)!;
        return {
          ...slot,
          wowNameAtSnapshot: 'Frozen ' + r.name,
          classAtSnapshot: r.class_code,
          specsAtSnapshot: r.specs,
        };
      }),
    }));
  }
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Onyxia + r10', exact: true })).toBeVisible();
  return s;
}
async function comps(page: Page) {
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(page.locator('.player-slot').first()).toBeVisible();
}
async function archives(page: Page) {
  await page.getByRole('button', { name: 'Archives', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Frozen Hyjal', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
}
test('wide compositions keep readable rows while halving unused width', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await dense(page);
  await comps(page);
  const sizes = await page.locator('.player-slot').evaluateAll((rows) =>
    rows.map((r) => ({
      width: r.getBoundingClientRect().width,
      font: getComputedStyle(r).fontSize,
      icon: r.querySelector('img')!.getBoundingClientRect().width,
    })),
  );
  expect(sizes).toHaveLength(40);
  for (const size of sizes) {
    expect(size.width).toBeGreaterThan(140);
    expect(size.width).toBeLessThan(190);
    expect(size.font).toBe('12px');
    expect(size.icon).toBe(18);
  }
  await expect(page.locator('.raid-card').first()).toContainText('20 / 20');
  await page.screenshot({ path: '../Build/WebCompact-031/comps-desktop.png', fullPage: true });
});
test('reserve pairs players, spans headings and keeps each status beside its name', async ({
  page,
}) => {
  await dense(page);
  await comps(page);
  const reserve = page.locator('.reserve');
  for (const sort of ['Role', 'Class', 'A-Z']) {
    await reserve.getByRole('button', { name: sort, exact: true }).click();
    const rows = await reserve.locator('.reserve-player').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect(),
          n = el.querySelector('.player-name')!.getBoundingClientRect(),
          state = el.querySelector('small')?.getBoundingClientRect();
        return { x: r.x, y: r.y, right: r.right, gap: state ? state.x - n.right : null };
      }),
    );
    expect(rows).toHaveLength(11);
    expect(
      rows.some((r, i) =>
        rows.some((o, j) => i !== j && Math.abs(o.y - r.y) < 1 && o.x > r.x + 100),
      ),
    ).toBeTruthy();
    for (const row of rows)
      if (row.gap !== null) {
        expect(row.gap).toBeGreaterThanOrEqual(4);
        expect(row.gap).toBeLessThanOrEqual(6);
      }
    for (const h of await reserve.locator('.reserve-category').all())
      expect((await h.boundingBox())!.width).toBeGreaterThan(300);
  }
  await reserve.getByRole('button', { name: 'Role', exact: true }).click();
  await reserve.getByRole('textbox', { name: 'Search reserve' }).fill('Veyra');
  await expect(reserve.locator('.reserve-player')).toHaveCount(1);
  await reserve.getByRole('textbox', { name: 'Search reserve' }).fill('');
  await expect(reserve.locator('.reserve-player')).toHaveCount(11);
  await page.screenshot({ path: '../Build/WebCompact-031/reserve.png', fullPage: true });
});
test('10, 20 and 40 layouts stay inside desktop, tablet and phone viewports', async ({ page }) => {
  await dense(page);
  await comps(page);
  for (const width of [1920, 1440, 1280, 1100, 1024, 850, 768, 560, 390]) {
    await page.setViewportSize({ width, height: 1080 });
    for (const format of [10, 20, 40]) {
      await page.getByRole('button', { name: 'RAID ' + format, exact: true }).click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy();
      const layout = await page.locator('.comps-layout').boundingBox();
      for (const row of await page
        .locator('.player-slot,.reserve-player,.copy-paste button')
        .all()) {
        const box = (await row.boundingBox())!;
        expect(box.width).toBeGreaterThan(0);
        expect(box.x).toBeGreaterThanOrEqual(layout!.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      }
    }
  }
  await page.screenshot({ path: '../Build/WebCompact-031/comps-mobile.png', fullPage: true });
});
test('archive pairs A/B then C/D, keeps shared reserve and collapsible cards', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const s = await dense(page);
  await archives(page);
  const format = page.getByRole('region', { name: 'Archived RAID 10', exact: true });
  const cards = format.locator('.archive-comp');
  await expect(cards).toHaveCount(4);
  const boxes = await cards.evaluateAll((els) =>
    els.map((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y };
    }),
  );
  expect(Math.abs(boxes[0].y - boxes[1].y)).toBeLessThan(1);
  expect(boxes[0].x).toBeLessThan(boxes[1].x);
  expect(Math.abs(boxes[2].y - boxes[3].y)).toBeLessThan(1);
  expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
  expect(boxes[2].x).toBe(boxes[0].x);
  await expect(format.locator('.archive-comp-heading')).toHaveText([
    'RAID A · 10 / 10 Players',
    'RAID B · 10 / 10 Players',
    'RAID C · 10 / 10 Players',
    'RAID D · 10 / 10 Players',
  ]);
  await expect(format.locator('.archive-reserve')).toHaveCount(1);
  await expect(format.locator('.archive-reserve h4')).toHaveText('Reserve · 11 Players');
  const heading = cards.first().locator('.archive-comp-heading');
  await heading.click();
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await expect(cards.first().locator('.archived-person')).toHaveCount(0);
  await heading.click();
  await expect(cards.first().locator('.archived-person')).toHaveCount(10);
  expect(s.model.writes).toBe(0);
  await page.screenshot({ path: '../Build/WebCompact-031/archives-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  const mobile = await cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
  expect(new Set(mobile)).toHaveProperty('size', 1);
  await page.screenshot({ path: '../Build/WebCompact-031/archives-mobile.png', fullPage: true });
});
