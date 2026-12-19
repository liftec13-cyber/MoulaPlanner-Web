import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindPlayers, bindComposition, unchangedForBindingRecovery } from '../src/bindings.ts';
import { normalizePlayer, normalizeComposition, move, paste, makeCopy } from '../src/domain.ts';
import { registrations, compositions, EVENT, basis } from './fixtures.ts';
const names = new Map(registrations.map((r) => [r.discord_user_id, r.name]));
const players = registrations.map((r) => normalizePlayer(r, names));
const character = {
  id: 'cccccccc-cccc-4ccc-8ccc-000000000001',
  guid: 'Player-Test-1',
  realm: 'Test',
  class: 'WARRIOR',
};
const resolution = {
  registration_id: players[0].id,
  character_id: character.id,
  eligibility: 'PROVISIONAL',
  link_revision: '7',
};
const link = {
  discordId: players[0].person,
  guid: character.guid,
  realm: 'TEST',
  class: character.class,
  status: 'corrected',
  revision: '7',
};
test('current eligible resolution needs the matching active link and revision; no automatic alternate', () => {
  assert.equal(
    bindPlayers(players, [resolution], [character], [link])[0].characterId,
    character.id,
  );
  for (const changed of [
    { status: 'revoked' },
    { revision: '8' },
    { discordId: players[1].person },
    { guid: 'Other' },
    { class: 'MAGE' },
    { realm: 'Other' },
  ])
    assert.equal(
      bindPlayers(players, [resolution], [character], [{ ...link, ...changed }])[0].characterId,
      null,
    );
  assert.equal(
    bindPlayers(players, [{ ...resolution, eligibility: 'UNRESOLVED' }], [character], [link])[0]
      .characterId,
    null,
  );
  assert.equal(bindPlayers(players, [], [character], [link])[0].characterId, null);
  assert.equal(bindPlayers(players, [resolution], [], [link])[0].characterId, null);
});
test('move, swap, paste and final envelope rebinding use the target central player identity', () => {
  const linked = bindPlayers(players, [resolution], [character], [link]);
  const comps = compositions.map(normalizeComposition);
  const moved = move(comps, linked, 20, players[0].id, comps[1].id, 2, 1);
  assert.equal(
    moved[1].slots.find((s) => s.registrationId === players[0].id)?.characterId,
    character.id,
  );
  const stale = {
    ...comps[0],
    slots: comps[0].slots.map((s) => ({
      ...s,
      characterId: 'dddddddd-dddd-4ddd-8ddd-000000000001',
    })),
  };
  const rebound = bindComposition(stale, linked);
  assert.equal(rebound.slots[0].characterId, character.id);
  assert.equal(rebound.slots[1].characterId, null);
  assert.throws(() => bindComposition(stale, []));
  const copy = makeCopy(comps[0], players, EVENT);
  const d = { eventId: EVENT, players: linked, compositions: comps, basis, token: 'token' };
  assert.equal(paste(copy, d, comps[1]).compositions[1].slots[0].characterId, character.id);
});
test('binding recovery accepts identity-only changes and refuses each independent business divergence', () => {
  const base = {
    eventId: EVENT,
    players,
    compositions: compositions.map(normalizeComposition),
    basis,
    token: 'token',
  };
  const fresh = structuredClone(base);
  fresh.players[0].characterId = character.id;
  fresh.basis = { ...basis, resolutionHead: '3' };
  fresh.token = 'new-token';
  assert.equal(unchangedForBindingRecovery(base, fresh), true);
  const cases = [
    (d: any) => (d.compositions[0].revision = '3'),
    (d: any) => d.compositions[0].slots.pop(),
    (d: any) => d.compositions.pop(),
    (d: any) => (d.compositions[0].name = 'RAID E'),
    (d: any) => (d.players[0].revision = '5'),
    (d: any) => (d.players[0].status = 'ABSENT'),
    (d: any) => (d.players[0].spec = 'Fury'),
    (d: any) => (d.basis.sourceHead = '11'),
    (d: any) => (d.basis.configRevision = '2'),
  ];
  for (const change of cases) {
    const altered = structuredClone(fresh);
    change(altered);
    assert.equal(unchangedForBindingRecovery(base, altered), false);
  }
});
