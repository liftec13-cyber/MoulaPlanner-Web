import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { registrations, compositions, basis, OWNER, EVENT, COMP } from '../fixtures.ts';
import {
  canonical,
  compositionIntent,
  digest,
  normalizePlayer,
  normalizeComposition,
} from '../../src/domain.ts';
for (const linked of [true, false])
  test(`successive moves remain possible with ${linked ? 'linked' : 'unresolved'} identities`, async ({
    page,
  }) => {
    const s = await setup(page, { linkedCharacters: linked });
    await page.getByRole('button', { name: 'Comps', exact: true }).click();
    await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
    await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
    await expect.poll(() => s.model.writes).toBe(1);
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    const op = s.calls.find((c) => c.name === 'event_comps_apply_v1')!.body.op;
    expect(
      op.command.slots.every(
        (slot: any) => slot.characterId === s.model.bindings.get(slot.registrationId),
      ),
    ).toBeTruthy();
    await page.locator('.reserve-player').filter({ hasText: 'Veyra' }).click();
    await page.getByLabel('RAID A group 2 slot 2', { exact: true }).click();
    await expect.poll(() => s.model.writes).toBe(2);
    expect(
      s.model.comps[0].content.slots.some((x) => x.registrationId === registrations[5].id),
    ).toBeTruthy();
  });

test('linked players can swap between raids and paste between events using target character identities', async ({
  page,
}) => {
  const s = await setup(page, { linkedCharacters: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.getByLabel('RAID A group 1 slot 1 Arden').click();
  await page.getByLabel('RAID B group 1 slot 1 Orin').click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  await expect.poll(() => s.model.writes).toBeGreaterThanOrEqual(3);
  expect(
    s.calls
      .filter((c) => c.name === 'event_comps_apply_v1')
      .every((c) =>
        c.body.op.command.slots.every(
          (slot: any) => slot.characterId === s.model.bindings.get(slot.registrationId),
        ),
      ),
  ).toBeTruthy();
  await page
    .getByRole('article', { name: 'RAID A', exact: true })
    .getByRole('button', { name: 'Copy', exact: true })
    .click();
  await page
    .getByLabel('Event', { exact: true })
    .selectOption('44444444-4444-4444-8444-444444444444');
  await page.getByRole('button', { name: '+ Add RAID A', exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('article', { name: 'RAID A', exact: true })
    .getByRole('button', { name: 'Paste', exact: true })
    .click();
  await expect
    .poll(() => s.model.comps.find((c) => c.event_id !== EVENT)?.content.slots.length)
    .toBe(5);
  const last = s.calls.filter((c) => c.name === 'event_comps_apply_v1').at(-1)!.body.op.command;
  expect(
    last.slots.every(
      (slot: any) =>
        slot.characterId ===
        s.model.bindings.get(slot.registrationId.replace('bbbbbbbb', 'aaaaaaaa')),
    ),
  ).toBeTruthy();
});
test('a binding change is refreshed once without changing placements or losing a later move', async ({
  page,
}) => {
  const s = await setup(page, { linkedCharacters: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  s.model.linkRevision = '2';
  s.model.bindings.set(registrations[6].id, 'cccccccc-cccc-4ccc-8ccc-999999999999');
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBe(1);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
  expect(calls).toHaveLength(2);
  expect(calls[0].body.op.operationId).not.toBe(calls[1].body.op.operationId);
  expect(calls[0].body.op.expectedRevision).toBe(calls[1].body.op.expectedRevision);
  expect(calls[0].body.op.command.intentHash).toBe(calls[1].body.op.command.intentHash);
  expect(
    calls[1].body.op.command.slots.find((x: any) => x.registrationId === registrations[6].id)
      .characterId,
  ).toBe('cccccccc-cccc-4ccc-8ccc-999999999999');
  await page.locator('.reserve-player').filter({ hasText: 'Veyra' }).click();
  await page.getByLabel('RAID A group 2 slot 2', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBe(2);
});
test('revoked links send an unresolved identity rather than retaining a revoked character', async ({
  page,
}) => {
  const s = await setup(page, { linkedCharacters: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  s.model.linksActive = false;
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect.poll(() => s.model.writes).toBe(1);
  const last = s.calls.filter((c) => c.name === 'event_comps_apply_v1').at(-1)!.body.op.command;
  expect(last.slots.every((x: any) => x.characterId === null)).toBeTruthy();
});
test('a real concurrent revision remains a conflict; error survives successful reads and Retry', async ({
  page,
}) => {
  const s = await setup(page, { linkedCharacters: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  s.model.linkRevision = '2';
  s.model.bindings.set(registrations[6].id, 'cccccccc-cccc-4ccc-8ccc-999999999999');
  // Another raid changes: recovery must not merge our desired event with it.
  s.model.comps[1].revision = '3';
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  await expect(page.getByRole('alert')).toContainText('Your move is retained');
  await page.getByRole('alert').getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Your move is retained');
  await page.screenshot({
    path: '../Build/WebCompsBinding-043/retained-conflict.png',
    fullPage: true,
  });
  expect(s.model.writes).toBe(0);
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(1);
});
test('a second binding refusal stops; unrelated P0001 is not automatically reinterpreted', async ({
  page,
}) => {
  const s = await setup(page, { linkedCharacters: true, rejectBindings: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  await page.waitForTimeout(1000);
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(2);
  expect(s.model.writes).toBe(0);
});
for (const legacy of ['missing', 'null'] as const)
  test(`the legacy rejected envelope is checked once, then its unchanged intent recovers after reload (${legacy})`, async ({
    page,
  }) => {
    const s = await setup(page, { linkedCharacters: true });
    await page.getByRole('button', { name: 'Comps', exact: true }).click();
    const names = new Map(registrations.map((r) => [r.discord_user_id, r.name]));
    const players = registrations.map((r) => {
      const p: any = normalizePlayer(r, names);
      if (legacy === 'missing') delete p.characterId;
      return p;
    });
    const base = {
      eventId: EVENT,
      players,
      compositions: compositions.map(normalizeComposition),
      basis,
      token: 'a'.repeat(64),
    };
    const desired = structuredClone(base.compositions);
    desired[0].slots.push({
      group: 2,
      slot: 1,
      registrationId: registrations[6].id,
      characterId: null,
    });
    const operationId = '99999999-9999-4999-8999-999999999999';
    const c = desired[0];
    const wire = {
      contract: 'MPCOMP_OP_V1',
      guildId: '1549887981014360166',
      operationId,
      expectedRevision: c.revision,
      command: {
        kind: 'DRAFT',
        compositionId: c.id,
        eventId: EVENT,
        name: c.name,
        originKey: c.origin,
        format: c.format,
        slots: c.slots,
        roleOverrides: [],
        sourceBasis: basis,
        profile: null,
        clientRevision: '123',
        intentHash: await digest(compositionIntent(c)),
      },
    };
    const reason = 'The server did not confirm the request. Your changes are retained. (P0001)';
    await page.evaluate(
      ({ OWNER, EVENT, COMP, wire, base, desired, reason }) => {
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
              reason,
            },
          ]),
        );
        localStorage.setItem(
          'moula-web:drafts:1:' + OWNER,
          JSON.stringify({ [EVENT]: { base, compositions: desired, conflict: reason } }),
        );
      },
      { OWNER, EVENT, COMP, wire, base, desired, reason },
    );
    await page.reload();
    await expect.poll(() => s.model.writes).toBe(1);
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
    expect(calls).toHaveLength(2);
    expect(canonical(calls[0].body.op)).toBe(canonical(wire));
    await page.getByRole('button', { name: 'Comps', exact: true }).click();
    await expect(page.getByLabel('RAID A group 2 slot 1 Borin')).toBeVisible();
  });
test('linked phone players make several successive moves in either display mode', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    const s = await setup(page, { linkedCharacters: true });
    await page.getByRole('button', { name: 'Comps', exact: true }).tap();
    for (const [i, name] of ['Borin', 'Veyra'].entries()) {
      await page.locator('.reserve-player').filter({ hasText: name }).tap();
      await page.getByLabel('RAID A group 2 slot ' + (i + 1), { exact: true }).tap();
      await expect.poll(() => s.model.writes).toBe(i + 1);
    }
    await page.getByRole('button', { name: 'MOBILE', exact: true }).tap();
    await page.getByLabel('RAID A group 2 slot 1 Borin').tap();
    await page.getByLabel('RAID A group 2 slot 3', { exact: true }).tap();
    await expect.poll(() => s.model.writes).toBe(3);
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    await page.screenshot({
      path: '../Build/WebCompsBinding-043/linked-phone.png',
      fullPage: true,
    });
  } finally {
    await context.close();
  }
});

test('unrelated database refusal is retained without a binding retry, including after reload', async ({
  page,
}) => {
  const s = await setup(page, { linkedCharacters: true, otherRejection: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(1);
  await page.reload();
  await expect(page.getByLabel('Synchronization details')).toHaveText('REVIEW');
  expect(s.calls.filter((c) => c.name === 'event_comps_apply_v1')).toHaveLength(1);
  expect(s.model.writes).toBe(0);
});
test('lost ACK with linked players reuses exactly the same envelope and writes once', async ({
  page,
}) => {
  const s = await setup(page, { linkedCharacters: true, dropAck: true });
  await page.getByRole('button', { name: 'Comps', exact: true }).click();
  await page.locator('.reserve-player').filter({ hasText: 'Borin' }).click();
  await page.getByLabel('RAID A group 2 slot 1', { exact: true }).click();
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC', { timeout: 10000 });
  const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
  expect(calls).toHaveLength(2);
  expect(calls[0].body).toEqual(calls[1].body);
  expect(s.model.writes).toBe(1);
});

for (const legacy of ['missing', 'null'] as const)
  test(`legacy unsent drafts refresh bindings before their first envelope is created (${legacy})`, async ({
    page,
  }) => {
    const s = await setup(page, { linkedCharacters: true });
    await page.getByRole('button', { name: 'Comps', exact: true }).click();
    const names = new Map(registrations.map((r) => [r.discord_user_id, r.name]));
    const players = registrations.map((r) => {
      const p: any = normalizePlayer(r, names);
      if (legacy === 'missing') delete p.characterId;
      return p;
    });
    const base = {
      eventId: EVENT,
      players,
      compositions: compositions.map(normalizeComposition),
      basis,
      token: 'a'.repeat(64),
    };
    const desired = structuredClone(base.compositions);
    desired[0].slots.push({
      group: 2,
      slot: 1,
      registrationId: registrations[6].id,
      characterId: null,
    });
    await page.evaluate(
      ({ OWNER, EVENT, base, desired }) =>
        localStorage.setItem(
          'moula-web:drafts:1:' + OWNER,
          JSON.stringify({ [EVENT]: { base, compositions: desired } }),
        ),
      { OWNER, EVENT, base, desired },
    );
    await page.reload();
    await expect.poll(() => s.model.writes).toBe(1);
    await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
    const calls = s.calls.filter((c) => c.name === 'event_comps_apply_v1');
    expect(calls).toHaveLength(1);
    expect(
      calls[0].body.op.command.slots.every(
        (slot: any) => slot.characterId === s.model.bindings.get(slot.registrationId),
      ),
    ).toBeTruthy();
  });
test('a read-only tab never rewrites another tab pending legacy rejection', async ({ page }) => {
  await setup(page);
  await expect(page.getByRole('heading', { name: 'Onyxia + r10' })).toBeVisible();
  const untouched = await page.evaluate(async () => {
    const { planner } = await import('/src/planner.ts');
    const before = localStorage.getItem('moula-web:outbox:1:' + planner.user.id);
    const prior = planner.writeLease;
    planner.writeLease = false;
    try {
      planner.recheckLegacyBindingRejections();
      return localStorage.getItem('moula-web:outbox:1:' + planner.user.id) === before;
    } finally {
      planner.writeLease = prior;
    }
  });
  expect(untouched).toBeTruthy();
});
