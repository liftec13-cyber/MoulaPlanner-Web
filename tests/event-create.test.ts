import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, type EventForm } from '../src/commands.ts';
import { catalogue, DID } from './fixtures.ts';
const context = { catalogue, leaderDiscordId: DID };
const form = (): EventForm => ({
  title: 'RAID 20 - Ony + Hyjal',
  description: '',
  date: '2027-12-30',
  time: '20:40',
  channel: 'Mercredi-30dec',
  message: '@Officiers @Goopeur fou\n**GOOP GOOP**\nINSCRIVEZ-VOUS !\nCordialement',
  raidIds: [catalogue.raids[0].id],
});
test('generated French weekday reaches the server as a canonical Discord channel', () => {
  const f = form(),
    before = structuredClone(f),
    doc = createDocument(f, context);
  assert.equal(doc.channelName, '🗓️mercredi-30dec');
  assert.equal(doc.discordMessage, f.message);
  assert.equal(doc.title, f.title);
  assert.equal(doc.startsAt, '2027-12-30T19:40:00Z');
  assert.equal(doc.signupMode, 'UNLIMITED');
  assert.equal(doc.categoryId, '1549887982725505164');
  assert.equal(doc.templateId, 'wowforever2');
  assert.deepEqual(f, before);
});
for (const [input, expected] of [
  ['lundi-28dec', '🗓️lundi-28dec'],
  ['  Lundi-28dec  ', '🗓️lundi-28dec'],
  ['🗓️Lundi-28dec', '🗓️lundi-28dec'],
  ['🗓️ 🗓️ Mercredi-30dec', '🗓️mercredi-30dec'],
  ['  RAID  -- Hyjal  ID 2  ', '🗓️raid-hyjal-id-2'],
  ['E\u0301TE\u0301 27', '🗓️été-27'],
  ['x'.repeat(97), '🗓️' + 'x'.repeat(97)],
] as const)
  test('Discord channel normalization: ' + input, () => {
    assert.equal(createDocument({ ...form(), channel: input }, context).channelName, expected);
  });
for (const input of ['', '🗓️', 'raid/name', 'raid__name', '@raid', 'x'.repeat(98)])
  test('invalid Discord channel is refused before queuing: ' + input, () => {
    assert.throws(() => createDocument({ ...form(), channel: input }, context));
  });
