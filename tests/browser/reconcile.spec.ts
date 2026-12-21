import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { registrations, compositions, basis, OWNER, EVENT, COMP, COMB } from '../fixtures.ts';
import { normalizeComposition, normalizePlayer } from '../../src/domain.ts';
import { compCommand } from '../../src/commands.ts';

const borin = registrations[6].id,
  veyra = registrations[5].id;
async function ready(page: any) {
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await expect(page.getByLabel('RAID A group 2 slot 1', { exact: true })).toBeVisible();
}
async function localMove(page: any) {
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
}
test('a source roster update automatically refreshes and saves the compatible move once', async ({
  page,
}) => {
  const s = await setup(page);
  await ready(page);
  s.model.basis.sourceHead = '11';
  s.model.regs[0].specs = [{ raw: 'Fury' }];
  await localMove(page);
  await expect.poll(() => s.model.writes).toBe(1);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
  expect(calls).toHaveLength(2);
  expect(calls[0].body.op.operationId).not.toBe(calls[1].body.op.operationId);
  expect(calls[1].body.op.command.sourceBasis.sourceHead).toBe('11');
  expect(s.model.comps[0].content.slots.some((s) => s.registrationId === borin)).toBeTruthy();
  await expect(page.getByLabel('RAID A group 2 slot 1 Borin')).toBeVisible();
});
test('a separate MPD placement in the same raid survives the web move and subsequent moves remain possible', async ({
  page,
}) => {
  const s = await setup(page);
  await ready(page);
  s.model.comps[0].content.slots.push({
    group: 2,
    slot: 2,
    registrationId: veyra,
    characterId: null,
  });
  s.model.comps[0].revision = '3';
  await localMove(page);
  await expect.poll(() => s.model.writes).toBe(1);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  expect(s.model.comps[0].content.slots.find((s) => s.registrationId === veyra)?.slot).toBe(2);
  await page.getByLabel('RAID A group 2 slot 1 Borin').click();
  await page.getByLabel('RAID A group 2 slot 3', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBe(2);
  expect(s.model.comps[0].content.slots.find((s) => s.registrationId === veyra)?.slot).toBe(2);
  expect(s.model.comps[0].content.slots.find((s) => s.registrationId === borin)?.slot).toBe(3);
});
for (const collision of ['destination', 'player'])
  test(`a real ${collision} conflict preserves the draft without overwriting MPD`, async ({
    page,
  }) => {
    const s = await setup(page);
    await ready(page);
    s.model.comps[0].content.slots.push({
      group: 2,
      slot: 1,
      registrationId: collision === 'destination' ? veyra : borin,
      characterId: null,
    });
    if (collision === 'player') s.model.comps[0].content.slots.at(-1)!.slot = 3;
    s.model.comps[0].revision = '3';
    await localMove(page);
    await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
    expect(s.model.writes).toBe(0);
    await page.waitForTimeout(1100);
    expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(1);
    const pending = await page.evaluate(async () => {
      const { planner } = await import('/src/planner.ts');
      return JSON.parse(planner.exportPending());
    });
    expect(
      pending.drafts[EVENT].compositions[0].slots.some(
        (s: any) => s.registrationId === borin && s.slot === 1,
      ),
    ).toBeTruthy();
  });
test('an existing retained SOURCE_CHANGED draft resumes after reload without Discard local draft', async ({
  page,
}) => {
  const s = await setup(page);
  await ready(page);
  const names = new Map(registrations.map((r) => [r.discord_user_id, r.name]));
  const base = {
    eventId: EVENT,
    players: registrations.map((r) => normalizePlayer(r, names)),
    compositions: compositions.map(normalizeComposition),
    basis: { ...basis },
    token: 'a'.repeat(64),
  };
  const desired = structuredClone(base.compositions);
  desired[0].slots.push({ group: 2, slot: 1, registrationId: borin, characterId: null });
  const wire = await compCommand(desired[0], base, OWNER);
  s.model.basis.sourceHead = '12';
  await page.evaluate(
    ({ base, desired, wire, OWNER, EVENT, COMP }) => {
      localStorage.setItem(
        'moula-web:outbox:1:' + OWNER,
        JSON.stringify([
          {
            operationId: wire.operationId,
            path: 'rpc:event_comps_apply_v1',
            body: { op: wire },
            kind: 'comps',
            eventId: EVENT,
            compositionId: COMP,
            createdAt: Date.now(),
            state: 'CONFLICT',
            reason: 'SOURCE_CHANGED',
          },
        ]),
      );
      localStorage.setItem(
        'moula-web:drafts:1:' + OWNER,
        JSON.stringify({ [EVENT]: { base, compositions: desired, conflict: 'SOURCE_CHANGED' } }),
      );
    },
    { base, desired, wire, OWNER, EVENT, COMP },
  );
  await page.reload();
  await expect.poll(() => s.model.writes).toBe(1);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(1);
  expect(s.calls.find((c) => c.name === 'event_comps_apply_v1')!.body.op.operationId).not.toBe(
    wire.operationId,
  );
});
test('repeated central refusals stop after three refreshes instead of spinning indefinitely', async ({
  page,
}) => {
  const s = await setup(page, { conflict: true, changingConflicts: true });
  await ready(page);
  await localMove(page);
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  await expect.poll(() => s.calls.filter((c) => c.name === 'event_comps_apply_v1').length).toBe(4);
  await page.waitForTimeout(1100);
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(4);
  expect(s.model.writes).toBe(0);
});
test('an archived event cannot be revived by compatible replay', async ({ page }) => {
  const s = await setup(page);
  await ready(page);
  s.model.basis.sourceHead = '11';
  s.model.events[0].archive.state = 'ARCHIVED';
  await localMove(page);
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  expect(s.model.writes).toBe(0);
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(1);
});
test('a 429 pauses a known rejected move before automatic recovery, then resumes once', async ({
  page,
}) => {
  const s = await setup(page, { rateLimit: true });
  await ready(page);
  s.model.basis.sourceHead = '11';
  await localMove(page);
  await expect.poll(() => s.model.limited).toBe(true);
  await page.waitForTimeout(600);
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(1);
  await expect.poll(() => s.model.writes, { timeout: 10000 }).toBe(1);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
});
test('a lost ACK keeps the identical request even if MPD changes a different slot meanwhile', async ({
  page,
}) => {
  const s = await setup(page, { dropAck: true });
  await ready(page);
  await localMove(page);
  await expect.poll(() => s.model.writes).toBe(1);
  s.model.comps[0].content.slots.push({
    group: 2,
    slot: 2,
    registrationId: veyra,
    characterId: null,
  });
  s.model.comps[0].revision = '4';
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC', { timeout: 10000 });
  const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
  expect(calls).toHaveLength(2);
  expect(calls[0].body).toEqual(calls[1].body);
  expect(s.model.writes).toBe(1);
  expect(s.model.comps[0].content.slots.find((s) => s.registrationId === veyra)?.slot).toBe(2);
});
test('the 30-second refresh accepts remote changes while a compatible unsent draft exists', async ({
  page,
}) => {
  await page.clock.install();
  const s = await setup(page);
  await ready(page);
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  // Hold only the synthetic worker, leaving the real 30-second reader active.
  await page.evaluate(async () => {
    const { planner } = await import('/src/planner.ts');
    planner.busy = true;
  });
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  s.model.comps[1].content.slots.push({
    group: 2,
    slot: 2,
    registrationId: veyra,
    characterId: null,
  });
  s.model.comps[1].revision = '3';
  s.model.deltaChanged = true;
  await page.evaluate(async () => {
    const { planner } = await import('/src/planner.ts');
    planner.busy = false;
    if (planner.worker) clearTimeout(planner.worker);
  });
  await page.clock.runFor(31000);
  await expect(page.getByLabel('RAID B group 2 slot 2 Veyra')).toBeVisible();
  await expect(page.getByLabel('RAID A group 2 slot 1 Borin')).toBeVisible();
  await page.clock.runFor(1500);
  await expect.poll(() => s.model.writes).toBe(1);
});
