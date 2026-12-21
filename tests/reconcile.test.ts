import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileCompositions } from '../src/reconcile.ts';
import {
  normalizePlayer,
  normalizeComposition,
  move,
  compositionIntent,
  canonical,
} from '../src/domain.ts';
import { registrations, compositions, EVENT, basis, COMP, COMB } from './fixtures.ts';
import type { EventDetail, Composition, Format } from '../src/types.ts';
const names = new Map(registrations.map((r) => [r.discord_user_id, r.name]));
function fixture(format: Format = 20): EventDetail {
  return {
    bindingsVersion: 1,
    eventId: EVENT,
    basis: { ...basis },
    token: 'test',
    players: registrations.map((r) => normalizePlayer(r, names)),
    compositions: compositions.map((c) => ({ ...normalizeComposition(c), format })),
  };
}
const at = (c: Composition[], id: string, player: string) =>
  c.find((c) => c.id === id)?.slots.find((s) => s.registrationId === player);
const borin = registrations[6].id,
  veyra = registrations[5].id,
  arden = registrations[0].id;
for (const format of [10, 20, 40] as const) {
  test(`format ${format}: unrelated roster/source change preserves the intended move and remote specialization`, () => {
    const b = fixture(format),
      f = structuredClone(b);
    const d = move(b.compositions, b.players, format, borin, COMP, 2, 1);
    f.basis.sourceHead = '99';
    f.basis.resolutionHead = '888';
    f.players[0].spec = 'Fury';
    f.players[0].originalSpec = 'Protection';
    f.players[0].revision = '88';
    f.players[6].characterId = 'cccccccc-cccc-4ccc-8ccc-000000000001';
    const r = reconcileCompositions(b, d, f);
    assert.equal(at(r, COMP, borin)?.characterId, f.players[6].characterId);
    assert.equal(at(r, COMP, borin)?.group, 2);
    assert.equal(f.players[0].spec, 'Fury');
    assert.equal(b.players[0].spec, 'Protection');
  });
  test(`format ${format}: separate MPD placement is preserved with the local move`, () => {
    const b = fixture(format),
      f = structuredClone(b);
    const d = move(b.compositions, b.players, format, borin, COMP, 2, 1);
    f.compositions = move(f.compositions, f.players, format, veyra, COMB, 2, 2);
    f.compositions[0].revision = '9';
    f.compositions[1].revision = '10';
    const r = reconcileCompositions(b, d, f);
    assert.ok(at(r, COMP, borin));
    assert.equal(at(r, COMB, veyra)?.slot, 2);
    assert.equal(r.find((c) => c.id === COMP)?.revision, '9');
  });
  test(`format ${format}: conflicting destination or player is retained`, () => {
    const b = fixture(format),
      d = move(b.compositions, b.players, format, borin, COMP, 2, 1),
      f = structuredClone(b);
    f.compositions = move(f.compositions, f.players, format, veyra, COMP, 2, 1);
    assert.throws(() => reconcileCompositions(b, d, f), /destination was filled/);
    f.compositions = move(b.compositions, b.players, format, borin, COMB, 2, 1);
    assert.throws(() => reconcileCompositions(b, d, f), /same player/);
  });
}
test('a remote move already matching the request requires no extra write', () => {
  const b = fixture(),
    d = move(b.compositions, b.players, 20, borin, COMP, 2, 1),
    f = structuredClone(b);
  f.compositions = structuredClone(d);
  f.compositions[0].revision = '3';
  assert.deepEqual(reconcileCompositions(b, d, f), f.compositions);
});
test('cross-raid swaps are simultaneous and preserve disjoint remote slots', () => {
  const b = fixture(),
    f = structuredClone(b);
  const d = move(b.compositions, b.players, 20, arden, COMB, 1, 1);
  f.compositions = move(f.compositions, f.players, 20, borin, COMP, 2, 1);
  const r = reconcileCompositions(b, d, f);
  assert.ok(at(r, COMB, arden));
  assert.ok(at(r, COMP, borin));
  assert.equal(
    new Set(r.flatMap((c) => c.slots.map((s) => s.registrationId))).size,
    r.flatMap((c) => c.slots).length,
  );
});
test('a partially acknowledged cross-raid move can resume against its updated base', () => {
  const initial = fixture(),
    desired = move(initial.compositions, initial.players, 20, arden, COMB, 1, 1);
  const b = structuredClone(initial);
  b.compositions[0].slots = b.compositions[0].slots.filter((s) => s.registrationId !== arden);
  b.compositions[0].revision = '3';
  const f = structuredClone(b);
  f.basis.sourceHead = '11';
  assert.ok(at(reconcileCompositions(b, desired, f), COMB, arden));
});
test('withdrawn or changed registration identity prevents replay; no matching by display name', () => {
  const b = fixture(),
    d = move(b.compositions, b.players, 20, borin, COMP, 2, 1);
  for (const kind of ['ABSENT', 'UNREGISTERED', 'BENCH', 'person', 'removed']) {
    const f = structuredClone(b);
    if (kind === 'person') f.players[6].person = 'other';
    else if (kind === 'removed') f.players = f.players.filter((p) => p.id !== borin);
    else f.players[6].status = kind as any;
    assert.throws(() => reconcileCompositions(b, d, f), /registration changed/);
  }
});
test('remote deletions and new raid names are not silently undone', () => {
  const b = fixture(),
    d = move(b.compositions, b.players, 20, borin, COMP, 2, 1),
    f = structuredClone(b);
  f.compositions = f.compositions.filter((c) => c.id !== COMP);
  assert.throws(() => reconcileCompositions(b, d, f), /raid was removed/);
  const n = {
    ...structuredClone(b.compositions[0]),
    id: 'new',
    name: 'RAID C',
    revision: '0',
    slots: [],
  };
  f.compositions = [...b.compositions, { ...n, id: 'remote' }];
  assert.throws(() => reconcileCompositions(b, [...b.compositions, n], f), /name was created/);
});
test('removal is compatible only when the remote raid content is unchanged', () => {
  const b = fixture(),
    f = structuredClone(b),
    d = b.compositions.filter((c) => c.id !== COMB);
  f.compositions[1].revision = '3';
  assert.equal(reconcileCompositions(b, d, f).length, 1);
  f.compositions = move(f.compositions, f.players, 20, borin, COMB, 2, 1);
  assert.throws(() => reconcileCompositions(b, d, f), /before removal/);
});
test('new raid creation, untouched remote creation and remote role settings are retained', () => {
  const b = fixture(),
    f = structuredClone(b);
  f.compositions[0].roleOverrides = [{ registrationId: arden, role: 'HEAL' }];
  f.compositions.push({
    ...structuredClone(b.compositions[0]),
    id: 'remote',
    name: 'RAID D',
    slots: [],
  });
  const n = {
    ...structuredClone(b.compositions[0]),
    id: 'new',
    name: 'RAID C',
    revision: '0',
    origin: '',
    slots: [],
  };
  const r = reconcileCompositions(b, [...b.compositions, n], f);
  assert.equal(r.length, 4);
  assert.deepEqual(r[0].roleOverrides, f.compositions[0].roleOverrides);
});
test('ambiguous duplicates and changed configuration are rejected without mutating inputs', () => {
  const b = fixture(),
    f = structuredClone(b),
    before = canonical(b);
  f.basis.configRevision = '99';
  assert.throws(() => reconcileCompositions(b, b.compositions, f), /configuration/);
  f.basis = { ...basis };
  f.compositions[0].slots.push({ ...f.compositions[0].slots[0] });
  assert.throws(() => reconcileCompositions(b, b.compositions, f), /ambiguous/);
  assert.equal(canonical(b), before);
});
test('formats are independent and an unchanged remote raid removal is accepted', () => {
  const b = fixture(),
    f = structuredClone(b);
  const ten = { ...structuredClone(b.compositions[0]), id: 'ten', format: 10 as const };
  b.compositions.push(ten);
  f.compositions.push(structuredClone(ten));
  const d = move(b.compositions, b.players, 20, borin, COMP, 2, 1);
  f.compositions = f.compositions.filter((c) => c.id !== COMB);
  const r = reconcileCompositions(b, d, f);
  assert.ok(at(r, COMP, borin));
  assert.equal(r.find((c) => c.id === 'ten')?.slots.length, 5);
  assert.equal(
    r.some((c) => c.id === COMB),
    false,
  );
});
