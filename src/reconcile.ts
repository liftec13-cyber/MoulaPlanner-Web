import { bindComposition } from './bindings.ts';
import { canonical, compositionIntent, movable } from './domain.ts';
import type { Composition, EventDetail, Slot } from './types.ts';

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const place = (id: string, s: Slot) => `${id}/${s.group}/${s.slot}`;
const key = (c: Composition, s: Slot) => `${c.format}/${s.registrationId}`;
function locations(comps: Composition[]) {
  const result = new Map<string, { composition: string; slot: Slot; place: string }>();
  const ids = new Set<string>();
  for (const c of comps) {
    if (ids.has(c.id)) throw Error('A raid identity is ambiguous. Your changes are retained.');
    ids.add(c.id);
    const occupied = new Set<string>();
    for (const s of c.slots) {
      const location = place(c.id, s),
        player = key(c, s);
      if (
        result.has(player) ||
        occupied.has(location) ||
        s.group < 1 ||
        s.group > c.format / 5 ||
        s.slot < 1 ||
        s.slot > 5 ||
        !Number.isInteger(s.group) ||
        !Number.isInteger(s.slot)
      )
        throw Error('A placement is ambiguous. Your changes are retained.');
      occupied.add(location);
      result.set(player, { composition: c.id, slot: s, place: location });
    }
  }
  return result;
}

// Replay only the user's changes against a coherent central read. Whole stale
// snapshots are never copied over remote edits. Registration IDs, not names,
// identify players; CAS/source guards still validate every resulting command.
export function reconcileCompositions(
  base: EventDetail,
  desired: Composition[],
  fresh: EventDetail,
): Composition[] {
  if (
    base.eventId !== fresh.eventId ||
    !same(base.basis.configRevision, fresh.basis.configRevision)
  )
    throw Error('The event configuration changed. Your changes are retained.');
  if (
    [...base.compositions, ...desired, ...fresh.compositions].some(
      (c) => c.eventId !== base.eventId,
    )
  )
    throw Error('The raid belongs to another event. Your changes are retained.');
  const before = locations(base.compositions),
    wanted = locations(desired),
    current = locations(fresh.compositions);
  const oldById = new Map(base.compositions.map((c) => [c.id, c]));
  const wantedById = new Map(desired.map((c) => [c.id, c]));
  const result = structuredClone(fresh.compositions);
  for (const old of base.compositions) {
    const next = wantedById.get(old.id),
      now = result.find((c) => c.id === old.id);
    if (!next) {
      if (!now) continue;
      if (now.origin !== old.origin || !same(compositionIntent(old), compositionIntent(now)))
        throw Error('This raid was edited elsewhere before removal. Your changes are retained.');
      result.splice(result.indexOf(now), 1);
    } else {
      const edited = !same(compositionIntent(old), compositionIntent(next));
      if (!now) {
        if (edited)
          throw Error('This raid was removed on another client. Your changes are retained.');
        continue;
      }
      if (
        edited &&
        (now.origin !== old.origin || now.format !== old.format || next.format !== old.format)
      )
        throw Error('This raid identity changed. Your changes are retained.');
      for (const field of ['name', 'roleOverrides'] as const) {
        if (!same(old[field], next[field])) {
          if (!same(now[field], old[field]) && !same(now[field], next[field]))
            throw Error('The same raid settings changed elsewhere. Your changes are retained.');
          if (field === 'name') now.name = next.name;
          else now.roleOverrides = structuredClone(next.roleOverrides);
        }
      }
    }
  }
  for (const next of desired.filter((c) => !oldById.has(c.id))) {
    const now = result.find((c) => c.id === next.id);
    if (now) {
      if (!same(compositionIntent(now), compositionIntent(next)))
        throw Error('This raid was created differently elsewhere. Your changes are retained.');
    } else {
      if (result.some((c) => c.format === next.format && c.name === next.name))
        throw Error('A raid with this name was created elsewhere. Your changes are retained.');
      result.push({ ...structuredClone(next), slots: [] });
    }
  }
  const touched = [...new Set([...before.keys(), ...wanted.keys()])].filter(
    (id) => before.get(id)?.place !== wanted.get(id)?.place,
  );
  const players = new Map(fresh.players.map((p) => [p.id, p]));
  if (players.size !== fresh.players.length)
    throw Error('A registration identity is ambiguous. Your changes are retained.');
  for (const id of touched) {
    const old = before.get(id),
      next = wanted.get(id),
      now = current.get(id);
    if (now?.place !== old?.place && now?.place !== next?.place)
      throw Error('The same player was moved elsewhere. Your move is retained.');
    if (next) {
      const p = players.get(next.slot.registrationId);
      const prior = base.players.find((p) => p.id === next.slot.registrationId);
      if (!p || !prior || p.person !== prior.person || !movable(p))
        throw Error(
          'The player registration changed or no longer allows this move. Your move is retained.',
        );
      if (!result.some((c) => c.id === next.composition))
        throw Error('The destination raid was removed. Your move is retained.');
    }
  }
  const changed = new Set(touched);
  for (const c of result) c.slots = c.slots.filter((s) => !changed.has(key(c, s)));
  for (const id of touched) {
    const next = wanted.get(id);
    if (!next) continue;
    const c = result.find((c) => c.id === next.composition)!;
    if (c.slots.some((s) => s.group === next.slot.group && s.slot === next.slot.slot))
      throw Error('The destination was filled on another client. Your move is retained.');
    c.slots.push(structuredClone(next.slot));
  }
  locations(result);
  return result.map((c) => bindComposition(c, fresh.players));
}
