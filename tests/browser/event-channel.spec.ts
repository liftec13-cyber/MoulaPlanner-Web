import { test, expect } from '@playwright/test';
import { setup } from './helpers.ts';
import { OWNER } from '../fixtures.ts';
const commands = (s: any) =>
  s.calls.filter((c: any) => c.name === 'moula-event-lifecycle' && c.body.action === 'COMMAND');
async function submit(page: any, title = 'RAID 20 - Ony + Hyjal') {
  await page.getByRole('button', { name: '+ NEW EVENT' }).click();
  await page.getByLabel('Date', { exact: true }).fill('2027-12-30');
  await page.getByLabel('Event Name', { exact: true }).fill(title);
  await page.getByRole('checkbox', { name: 'Onyxia', exact: true }).check();
  await page
    .getByLabel('Discord Message BOT')
    .fill('@Officiers @Goopeur fou\n**GOOP GOOP**\nINSCRIVEZ-VOUS !\nCordialement');
  await page.getByRole('button', { name: 'Create & Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm publication', exact: true }).click();
}
const active = (page: any) =>
  page.evaluate(
    (owner: string) => JSON.parse(localStorage.getItem('moula-web:outbox:1:' + owner) || '[]'),
    OWNER,
  );
const history = (page: any) =>
  page.evaluate(
    (owner: string) =>
      JSON.parse(localStorage.getItem('moula-web:rejected-events:1:' + owner) || '[]'),
    OWNER,
  );
test('date preset is readable and the dispatched channel satisfies the real lowercase contract', async ({
  page,
}) => {
  const s = await setup(page);
  await submit(page);
  await expect.poll(() => commands(s).length).toBe(1);
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  const d = commands(s)[0].body.intent.document;
  expect(d.channelName).toBe('🗓️jeudi-30dec');
  expect(d.signupMode).toBe('UNLIMITED');
  expect(d.discordMessage).toBe(
    '@Officiers @Goopeur fou\n**GOOP GOOP**\nINSCRIVEZ-VOUS !\nCordialement',
  );
  expect(s.model.eventCreateEffects).toBe(1);
  await page.screenshot({ path: 'test-results/event-channel-normalized.png', fullPage: true });
});
test('a definite refusal releases the queue and a later create requires manual confirmation and a new UUID', async ({
  page,
}) => {
  const s = await setup(page, { rejectEventDocumentOnce: true });
  await submit(page);
  await expect.poll(() => active(page)).toHaveLength(0);
  await expect.poll(() => history(page)).toHaveLength(1);
  const first = commands(s)[0].body;
  expect(s.model.eventCreateEffects).toBe(0);
  await page.waitForTimeout(1200);
  expect(commands(s)).toHaveLength(1);
  await submit(page, 'New manual request');
  await expect(page.getByLabel('Synchronization details')).toHaveText('SYNC');
  expect(commands(s)).toHaveLength(2);
  expect(commands(s)[1].body.intent.operationId).not.toBe(first.intent.operationId);
  expect(s.model.eventCreateEffects).toBe(1);
  expect(await history(page)).toHaveLength(1);
});
test('the existing conflicted web request is retired on reload by receipt reads only', async ({
  page,
}) => {
  const s = await setup(page, { rejectEventDocumentOnce: true });
  await submit(page);
  await expect.poll(() => history(page)).toHaveLength(1);
  await page.evaluate((owner: string) => {
    const saved = JSON.parse(localStorage.getItem('moula-web:rejected-events:1:' + owner)!)[0]
      .operation;
    saved.state = 'CONFLICT';
    saved.reason = 'EVENT_DOCUMENT_INVALID';
    localStorage.setItem('moula-web:outbox:1:' + owner, JSON.stringify([saved]));
    localStorage.removeItem('moula-web:rejected-events:1:' + owner);
  }, OWNER);
  await page.reload();
  await expect(page.getByRole('button', { name: '+ NEW EVENT' })).toBeVisible();
  await expect.poll(() => active(page)).toHaveLength(0);
  await expect.poll(() => history(page)).toHaveLength(1);
  expect(commands(s)).toHaveLength(1);
  expect(s.model.eventCreateEffects).toBe(0);
  await page.screenshot({ path: 'test-results/event-refusal-retired.png', fullPage: true });
});
