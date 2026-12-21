import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { OWNER } from '../fixtures.ts';

test.setTimeout(65000);
async function submit(page: any) {
  await page.getByRole('button', { name: '+ NEW EVENT' }).click();
  await page.getByLabel('Date', { exact: true }).fill('2027-12-20');
  await page.getByLabel('Event Name', { exact: true }).fill('Manual event request');
  await page.getByRole('checkbox', { name: 'Onyxia', exact: true }).check();
  await page.getByRole('button', { name: 'Create & Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm publication' }).click();
}
const commands = (s: any) =>
  s.calls.filter((c: any) => c.name === 'moula-event-lifecycle' && c.body.action === 'COMMAND');
async function legacy(
  page: any,
  foreign = false,
  reason = 'No confirmed result yet. Check the connection to resume receipt verification; do not submit a duplicate.',
) {
  await page.evaluate(
    ({ owner, foreign, reason }) => {
      const key = 'moula-web:outbox:1:' + owner;
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      list[0].state = 'FAILED';
      list[0].reads = 8;
      list[0].reason = reason;
      list[0].createdAt = Date.parse('2026-12-20T22:45:21.903Z');
      if (foreign) list[0].body.profile.sourceId = 'WEB-other-profile';
      localStorage.setItem(key, JSON.stringify(list));
    },
    { owner: OWNER, foreign, reason },
  );
  await page.reload();
  await expect(page.getByRole('button', { name: '+ NEW EVENT' })).toBeVisible();
}
const outbox = (page: any) =>
  page.evaluate(
    (owner: string) => JSON.parse(localStorage.getItem('moula-web:outbox:1:' + owner) || '[]'),
    OWNER,
  );

test('new ten-digit create is accepted once', async ({ page }) => {
  const s = await setup(page);
  await submit(page);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  expect(commands(s)).toHaveLength(1);
  expect(commands(s)[0].body.intent.clientRevision).toMatch(/^[1-9][0-9]{9}$/);
  expect(s.model.eventCreateEffects).toBe(1);
});

test('failed create is not automatically sent again', async ({ page }) => {
  const s = await setup(page, { eventCreateUnavailableAlways: true });
  await submit(page);
  await expect.poll(() => commands(s).length).toBe(1);
  await page.waitForTimeout(17000);
  expect(commands(s)).toHaveLength(1);
  expect(s.model.eventCreateEffects).toBe(0);
});

test('old rejected create is retired after signed absence; fresh manual create works', async ({
  page,
}) => {
  const s = await setup(page, { eventCreateUnavailableOnce: true });
  await submit(page);
  await expect.poll(() => commands(s).length).toBe(1);
  await legacy(page);
  await expect.poll(() => outbox(page)).toHaveLength(0);
  expect(commands(s)).toHaveLength(1);
  expect(s.model.eventCreateEffects).toBe(0);
  await submit(page);
  await expect.poll(() => commands(s).length).toBe(2);
  expect(commands(s)[1].body.intent.operationId).not.toBe(commands(s)[0].body.intent.operationId);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  expect(s.model.eventCreateEffects).toBe(1);
  await page.screenshot({ path: 'test-results/event-manual-create.png', fullPage: true });
});

test('existing pending receipt is preserved without a second create', async ({ page }) => {
  const s = await setup(page, { pendingEventReceipt: true });
  await submit(page);
  await expect.poll(() => commands(s).length).toBe(1);
  await legacy(page);
  await expect
    .poll(
      () =>
        s.calls.filter((c: any) => c.name === 'moula-event-lifecycle' && c.body.action === 'STATE')
          .length,
    )
    .toBeGreaterThan(1);
  const saved = await outbox(page);
  expect(saved).toHaveLength(1);
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const { planner } = await import('/src/planner.ts');
        return planner.ops[0]?.state;
      }),
    )
    .toBe('PENDING');
  // The durable checkpoint can still be SENDING while the known pending
  // receipt is being read. The loader must restore it as PENDING, without
  // discarding its original envelope or issuing another CREATE.
  const restored = await page.evaluate(async (owner: string) => {
    const { readOutbox } = await import('/src/outbox.ts');
    return readOutbox(owner);
  }, OWNER);
  expect(restored).toHaveLength(1);
  expect(restored[0].state).toBe('PENDING');
  expect(restored[0].body).toEqual(commands(s)[0].body);
  expect(commands(s)).toHaveLength(1);
  expect(s.model.eventCreateEffects).toBe(1);
});

for (const [label, foreign, reason] of [
  ['foreign profile', true, undefined],
  ['other failure', false, 'A different unresolved failure'],
] as const)
  test(`${label} is neither discarded nor replayed`, async ({ page }) => {
    const s = await setup(page, { eventCreateUnavailableAlways: true });
    await submit(page);
    await expect.poll(() => commands(s).length).toBe(1);
    await legacy(page, foreign, reason);
    await page.waitForTimeout(500);
    const saved = await outbox(page);
    expect(saved).toHaveLength(1);
    expect(saved[0].state).toBe('FAILED');
    expect(commands(s)).toHaveLength(1);
    expect(s.model.eventCreateEffects).toBe(0);
  });
