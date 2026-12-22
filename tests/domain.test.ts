import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  channelName,
  parisToUtc,
  normalizePlayer,
  normalizeComposition,
  orderedCompositions,
  trace,
  move,
  paste,
  makeCopy,
  reserve,
  compositionIntent,
  canonical,
  specs,
} from '../src/domain.ts';
import { createDocument, deleteCompCommand, specCommand } from '../src/commands.ts';
import { registrations, compositions, EVENT, profile, catalogue, DID } from './fixtures.ts';
const names = new Map(registrations.map((r) => [r.discord_user_id, r.name])),
  players = registrations.map((r) => normalizePlayer(r, names)),
  comps = compositions.map(normalizeComposition),
  detail = { eventId: EVENT, players, compositions: comps, basis: {}, token: 'a' };
test('native nine-class catalogue and status class inference', () => {
  for (const cls of [
    'WARRIOR',
    'ROGUE',
    'PALADIN',
    'MAGE',
    'PRIEST',
    'WARLOCK',
    'DRUID',
    'SHAMAN',
    'HUNTER',
  ])
    assert.ok(specs(cls).length >= 3);
  assert.equal(players[5].status, 'TENTATIVE');
  assert.equal(players[7].status, 'ABSENT');
  assert.equal(
    normalizePlayer(
      { ...registrations[0], class_code: null, class_raw: 'Tank', specs: [{ raw: 'Fury' }] },
      names,
    ).class,
    'WARRIOR',
  );
});
test('shared reserve across both raids, each format independent', () => {
  assert.equal(reserve(detail, 20).length, 4);
  assert.equal(reserve(detail, 10).length, 12);
  assert.ok(!reserve(detail, 20).some((p) => p.id === players[10].id));
});
test('move and swap retain slots and remove duplicates', () => {
  const out = move(comps, players, 20, players[0].id, comps[1].id, 1, 1);
  assert.equal(out[1].slots[0].registrationId, players[0].id);
  assert.equal(out[0].slots[0].registrationId, players[9].id);
  assert.equal(out.flatMap((c) => c.slots).length, 8);
  assert.throws(() => move(comps, players, 20, players[7].id, comps[0].id, 1, 1));
});
test('copy local identities remap registration IDs; missing players skipped', () => {
  const copy = makeCopy(comps[0], players, 'source'),
    other = {
      ...detail,
      players: players.slice(1).map((p) => ({ ...p, id: p.id.replace('aaaa', 'bbbb') })),
    };
  const out = paste(copy, other, comps[1]);
  assert.deepEqual(out.skipped, ['Arden']);
  assert.equal(out.compositions[1].slots.length, 4);
  assert.ok(out.compositions[1].slots[0].registrationId.startsWith('bbbb'));
});
test('channel dates French weekday, English month; Paris DST', () => {
  assert.equal(channelName('2026-12-22'), 'Mardi-22dec');
  assert.equal(channelName('2026-12-28'), 'Lundi-28dec');
  assert.equal(channelName('2027-02-01'), 'Lundi-1feb');
  assert.equal(parisToUtc('2026-12-21', '20:40'), '2026-12-21T19:40:00Z');
  assert.equal(parisToUtc('2027-07-01', '20:40'), '2027-07-01T18:40:00Z');
  assert.throws(() => parisToUtc('2027-03-28', '02:30'));
});
test('spec changes preserve attendance and meet bounded revision contract', async () => {
  const op = await specCommand(players[5], 'Demonology', EVENT, profile);
  assert.equal(op.intent.targetStatus, 'TENTATIVE');
  assert.match(op.intent.clientRevision, /^[1-9][0-9]{0,9}$/);
  assert.equal(op.intent.contract, 'MPCOMPS_SPEC_OP_V1');
});
test('canonical group intent has exactly 5 slots in each group', () => {
  const i = compositionIntent(comps[0]);
  assert.equal(i.groups.length, 4);
  assert.equal(i.groups[1][0], false);
  assert.equal(canonical({ z: 1, a: 2 }), '{' + '"a":2,"z":1}');
});

test('ambiguous autumn times require an explicit correction', () => {
  assert.throws(() => parisToUtc('2027-10-31', '02:30'));
});

test('raid presentation sorts each format by label without changing persisted order or identities', () => {
  const input = [10, 20, 40].flatMap((format) =>
    ['B', 'D', 'C', 'A'].map((letter, i) => ({
      ...comps[0],
      id: `${format}-${i}`,
      format: format as 10 | 20 | 40,
      name: 'RAID ' + letter,
    })),
  );
  const prior = structuredClone(input);
  for (const format of [10, 20, 40] as const) {
    const result = orderedCompositions(input, format);
    assert.deepEqual(
      result.map((c) => c.name),
      ['RAID A', 'RAID B', 'RAID C', 'RAID D'],
    );
    assert.equal(result[0].id, `${format}-3`);
    assert.equal(result[0].slots, input.find((c) => c.id === `${format}-3`)!.slots);
  }
  assert.deepEqual(input, prior);
});

test('native MPD spec traces preserve original signup and collapse repeated choices', () => {
  const before = registrations[0];
  const raw = {
    ...before,
    specs: [{ raw: 'Fury' }],
    comps_spec_change: {
      schema: 1,
      classCode: 'WARRIOR',
      originalSpec: 'Protection',
      currentSpec: 'Fury',
    },
  };
  const p = normalizePlayer(raw, names);
  assert.equal(p.originalSpec, 'Protection');
  assert.equal(p.spec, 'Fury');
  assert.equal(trace(comps[0], [p]).length, 1);
  const latest = normalizePlayer(
    {
      ...raw,
      specs: [{ raw: 'Arms' }],
      comps_spec_change: { ...raw.comps_spec_change, currentSpec: 'Arms' },
    },
    names,
  );
  assert.deepEqual(
    trace(comps[0], [latest]).map((t) => [t.before, t.after]),
    [['Protection', 'Arms']],
  );
  const restored = normalizePlayer({ ...raw, specs: [{ raw: 'Protection' }] }, names);
  assert.equal(trace(comps[0], [restored]).length, 0);
});

test('missing or foreign-class original specs never fabricate a trace', () => {
  for (const change of [
    { schema: 1, classCode: 'WARRIOR', originalSpec: null },
    { schema: 1, classCode: 'MAGE', originalSpec: 'Frost' },
    { schema: 9, classCode: 'WARRIOR', originalSpec: 'Protection' },
  ]) {
    const p = normalizePlayer(
      { ...registrations[0], specs: [{ raw: 'Fury' }], comps_spec_change: change },
      names,
    );
    assert.equal(p.originalSpec, null);
    assert.equal(trace(comps[0], [p]).length, 0);
  }
});

test('removal uses the native strict DELETE contract and confirmed revision', async () => {
  const op = await deleteCompCommand(comps[0], detail);
  assert.equal(op.contract, 'MPCOMP_OP_V1');
  assert.equal(op.expectedRevision, comps[0].revision);
  assert.deepEqual(Object.keys(op.command).sort(), [
    'compositionId',
    'explicitDecisions',
    'kind',
    'profile',
    'sourceBasis',
  ]);
  assert.equal(op.command.kind, 'DELETE');
  assert.equal(op.command.compositionId, comps[0].id);
  assert.deepEqual(op.command.explicitDecisions, []);
  assert.equal(op.command.profile, null);
  await assert.rejects(deleteCompCommand({ ...comps[0], revision: '0' }, detail));
  await assert.rejects(deleteCompCommand({ ...comps[0], eventId: 'foreign' }, detail));
});

test('cross-class intent changes destination but keeps basis bound to current class/spec', async () => {
  const p = players[0];
  const command = await specCommand(p, 'Subtlety', EVENT, profile, 'ROGUE');
  const original = await specCommand(p, 'Fury', EVENT, profile);
  assert.equal(command.intent.basis, original.intent.basis);
  assert.equal(command.intent.classCode, 'ROGUE');
  assert.equal(command.intent.specName, 'Subtlety');
  assert.equal(command.intent.registrationId, p.id);
  assert.equal(command.intent.expectedRevision, p.revision);
  assert.equal(command.intent.targetStatus, p.status);
  assert.equal(p.class, 'WARRIOR');
  await assert.rejects(specCommand(p, 'Holy', EVENT, profile, 'ROGUE'));
});

test('cross-class trace uses separate original and current icons even for a shared spec name', () => {
  const raw = {
    ...registrations[0],
    class_code: 'PALADIN',
    specs: [{ raw: 'Holy' }],
    comps_spec_change: {
      schema: 1,
      classCode: 'PALADIN',
      originalClassCode: 'PRIEST',
      originalSpec: 'Holy',
      currentSpec: 'Holy',
    },
  };
  const p = normalizePlayer(raw, names),
    t = trace(comps[0], [p, p]);
  assert.equal(p.originalClass, 'PRIEST');
  assert.equal(p.originalSpec, 'Holy');
  assert.equal(t.length, 1);
  assert.equal(t[0].beforeClass, 'PRIEST');
  assert.equal(t[0].afterClass, 'PALADIN');
  const restored = normalizePlayer(
    {
      ...raw,
      class_code: 'PRIEST',
      comps_spec_change: { ...raw.comps_spec_change, classCode: 'PRIEST' },
    },
    names,
  );
  assert.equal(trace(comps[0], [restored]).length, 0);
});
