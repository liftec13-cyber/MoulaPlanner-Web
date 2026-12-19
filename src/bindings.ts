import type { Composition, EventDetail, Json, Player } from './types.ts';
import { canonical, compositionIntent, UUID } from './domain.ts';
// Transport identity only: never choose/resolve another character or edit a signup.
export function bindPlayers(
  players: Player[],
  resolutions: Json[],
  characters: Json[],
  links: Json[],
) {
  const byRegistration = new Map(resolutions.map((r) => [r.registration_id, r]));
  const byCharacter = new Map(characters.map((c) => [c.id, c]));
  return players.map((p) => {
    const r = byRegistration.get(p.id),
      c = byCharacter.get(r?.character_id);
    const linked =
      r &&
      c &&
      UUID.test(c.id) &&
      ['ELIGIBLE', 'PROVISIONAL'].includes(r.eligibility) &&
      links.some(
        (l) =>
          l.discordId === p.person &&
          ['active', 'corrected'].includes(l.status) &&
          l.guid === c.guid &&
          String(l.realm).toLowerCase() === String(c.realm).toLowerCase() &&
          l.class === c.class &&
          String(l.revision) === String(r.link_revision),
      );
    return { ...p, characterId: linked ? c.id : null };
  });
}
export function bindComposition(c: Composition, players: Player[]): Composition {
  const index = new Map(players.map((p) => [p.id, p]));
  return {
    ...c,
    slots: c.slots.map((slot) => {
      const p = index.get(slot.registrationId);
      if (!p || p.characterId === undefined)
        throw Error('Refresh the event before saving this composition.');
      return { ...slot, characterId: p.characterId };
    }),
  };
}
// Binding-only recovery is allowed only with unchanged central business state.
// A different revision, signup, placement, role, raid identity or config remains a conflict.
export function unchangedForBindingRecovery(base: EventDetail, fresh: EventDetail) {
  const state = (d: EventDetail) => ({
    eventId: d.eventId,
    sourceHead: d.basis.sourceHead,
    configRevision: d.basis.configRevision,
    players: d.players
      .map((p) => ({
        id: p.id,
        person: p.person,
        revision: p.revision,
        class: p.class,
        spec: p.spec,
        status: p.status,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    compositions: d.compositions
      .map((c) => ({
        id: c.id,
        eventId: c.eventId,
        revision: c.revision,
        origin: c.origin,
        ...compositionIntent(c),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
  return canonical(state(base)) === canonical(state(fresh));
}
