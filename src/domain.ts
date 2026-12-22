import type {
  Composition,
  EventDetail,
  Format,
  Json,
  LocalCopy,
  Player,
  RaidEvent,
  Signup,
  Slot,
} from './types.ts';
import catalog from './catalog.json' with { type: 'json' };
export const CLASS_COLORS: Record<string, string> = {
  WARRIOR: '#c69b6d',
  PALADIN: '#f48cba',
  HUNTER: '#aad372',
  ROGUE: '#fff468',
  PRIEST: '#ffffff',
  SHAMAN: '#3a92f0',
  MAGE: '#3fc7eb',
  WARLOCK: '#8788ee',
  DRUID: '#ff7c0a',
};
export const STATUS_COLORS: Record<string, string> = {
  REGISTERED: '#4cc38a',
  TENTATIVE: '#69b9ff',
  BENCH: '#f4bd44',
  ABSENT: '#ff5469',
  LATE: '#b495ff',
  UNKNOWN: '#949dac',
};
export const CLASSES = Object.keys(CLASS_COLORS);
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const rules: Record<
  string,
  { name: string; role: string; icon: string; aliases: string[] }[]
> = catalog;
export function specRule(cls: string | null, spec: string | null) {
  return cls && spec
    ? rules[cls]?.find(
        (r) =>
          r.name.toLowerCase() === spec.toLowerCase() ||
          r.aliases.some((a) => a.toLowerCase() === spec.toLowerCase()),
      )
    : undefined;
}
export function specs(cls: string | null) {
  return cls ? rules[cls] || [] : [];
}
export function specFile(cls: string | null, spec: string | null) {
  const r = specRule(cls, spec);
  return r && cls
    ? `Specs/${cls.toLowerCase()}-${r.name.toLowerCase() === 'beastmastery' ? 'beast-mastery' : r.name.toLowerCase()}`
    : cls
      ? `Classes/${cls.toLowerCase()}`
      : 'Shapes/ring';
}
export function signup(value: unknown): Signup {
  const s = String(value || 'UNKNOWN').toUpperCase();
  return s === 'CONFIRMED'
    ? 'REGISTERED'
    : s === 'ABSENCE'
      ? 'ABSENT'
      : ['WITHDRAWN', 'UNREGISTERED', 'DECLINED'].includes(s)
        ? 'UNREGISTERED'
        : ['REGISTERED', 'TENTATIVE', 'LATE', 'BENCH', 'ABSENT'].includes(s)
          ? (s as Signup)
          : 'UNKNOWN';
}
export function movable(p: Player) {
  return !['ABSENT', 'BENCH', 'UNREGISTERED'].includes(p.status);
}
export function canonical(v: unknown): string {
  if (v === null) return 'null';
  if (typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
  if (typeof v === 'number' && Number.isFinite(v)) return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (typeof v === 'object' && v)
    return (
      '{' +
      Object.keys(v)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical((v as Json)[k]))
        .join(',') +
      '}'
    );
  throw Error('Invalid canonical value');
}
export async function digest(v: unknown) {
  const bytes =
    typeof v === 'string' ? new TextEncoder().encode(v) : new TextEncoder().encode(canonical(v));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
}
export function normalizeEvent(r: Json): RaidEvent {
  if (!UUID.test(r.id) || !String(r.revision).match(/^\d+$/)) throw Error('Invalid event response');
  return {
    id: r.id,
    title: String(r.title || 'Untitled event'),
    startsAt: r.start_at || null,
    description: r.source_document?.event?.description || '',
    revision: String(r.revision),
    channelId: r.source_document?.event?.channelId || null,
    archived: r.archive?.state === 'ARCHIVED',
    raw: r,
  };
}
export function normalizePlayer(r: Json, names: Map<string, string>): Player {
  let cls = CLASSES.includes(r.class_code) ? r.class_code : null;
  const rawSpecs = Array.isArray(r.specs) ? r.specs : [];
  if (
    !cls &&
    ['Melee', 'Ranged', 'Tank', 'Healer', 'Tentative', 'Late', 'Bench', 'Absence'].includes(
      r.class_raw,
    ) &&
    rawSpecs.length
  ) {
    const possible = CLASSES.filter((c) => rawSpecs.every((s: Json) => specRule(c, s.raw)));
    if (possible.length === 1) cls = possible[0];
  }
  const rule = specRule(cls, rawSpecs[0]?.raw || null);
  const role = rule?.role || r.role_code || 'UNKNOWN';
  const change = r.comps_spec_change;
  const originalClass =
    change && CLASSES.includes(change.originalClassCode) ? change.originalClassCode : cls;
  const original = change
    ? change.schema === 1 && change.classCode === cls
      ? specRule(originalClass, change.originalSpec)?.name || null
      : null
    : rawSpecs.length === 1
      ? rule?.name || null
      : null;
  return {
    id: r.id,
    person: r.discord_user_id || null,
    name: names.get(r.discord_user_id) || 'Discord member',
    class: cls,
    spec: rule?.name || null,
    originalSpec: original,
    originalClass,
    characterId: null,
    status: signup(r.status),
    revision: String(r.revision),
    role: role === 'HEALER' ? 'HEAL' : role,
    category:
      role === 'TANK'
        ? 'TANK'
        : ['HEAL', 'HEALER'].includes(role)
          ? 'HEAL'
          : role === 'DPS_MELEE'
            ? 'MELEE'
            : role === 'DPS_RANGED'
              ? 'CASTER'
              : 'UNKNOWN',
  };
}
export function normalizeComposition(r: Json): Composition {
  if (!UUID.test(r.id) || ![10, 20, 40].includes(r.format))
    throw Error('Invalid composition response');
  return {
    id: r.id,
    eventId: r.event_id,
    name: r.name,
    format: r.format,
    revision: String(r.revision),
    origin: r.origin_key || '',
    slots: Array.isArray(r.content?.slots) ? r.content.slots : [],
    roleOverrides: Array.isArray(r.content?.roleOverrides) ? r.content.roleOverrides : [],
  };
}
// Presentation order only. Do not reorder a persisted draft or change raid identities.
export function orderedCompositions(compositions: Composition[], format?: Format) {
  const rank = (name: string) => {
    const match = /^RAID ([A-Z]+)$/i.exec(name.trim());
    return match
      ? [...match[1].toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)
      : Number.MAX_SAFE_INTEGER;
  };
  return compositions
    .filter((c) => format === undefined || c.format === format)
    .sort(
      (a, b) =>
        rank(a.name) - rank(b.name) ||
        a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }) ||
        a.id.localeCompare(b.id),
    );
}
export function reserve(detail: EventDetail, format: Format) {
  const placed = new Set(
    detail.compositions
      .filter((c) => c.format === format)
      .flatMap((c) => c.slots.map((s) => s.registrationId)),
  );
  return detail.players.filter((p) => p.status !== 'UNREGISTERED' && !placed.has(p.id));
}
export function move(
  comps: Composition[],
  players: Player[],
  format: Format,
  id: string,
  target: string | null,
  group?: number,
  slot?: number,
): Composition[] {
  const p = players.find((p) => p.id === id);
  if (!p || !movable(p)) throw Error('This signup cannot be placed');
  const c = target ? comps.find((c) => c.id === target && c.format === format) : null;
  if (
    target &&
    (!c ||
      !group ||
      !slot ||
      !Number.isInteger(group) ||
      !Number.isInteger(slot) ||
      group < 1 ||
      slot < 1 ||
      group > format / 5 ||
      slot > 5)
  )
    throw Error('Invalid destination');
  const source = comps.find(
    (c) => c.format === format && c.slots.some((s) => s.registrationId === id),
  );
  const old = source?.slots.find((s) => s.registrationId === id);
  const occupant = c?.slots.find((s) => s.group === group && s.slot === slot);
  if (occupant?.registrationId === id) return comps;
  return comps.map((comp) => {
    if (comp.format !== format) return comp;
    let rows = comp.slots.filter(
      (s) =>
        s.registrationId !== id && !(comp.id === target && s.group === group && s.slot === slot),
    );
    if (comp.id === target)
      rows = [
        ...rows,
        { group: group!, slot: slot!, registrationId: id, characterId: p.characterId },
      ];
    if (occupant && source && old && comp.id === source.id)
      rows = [
        ...rows,
        {
          ...old,
          registrationId: occupant.registrationId,
          characterId: players.find((p) => p.id === occupant.registrationId)!.characterId,
        },
      ];
    return { ...comp, slots: rows.sort((a, b) => a.group - b.group || a.slot - b.slot) };
  });
}
export function makeCopy(c: Composition, players: Player[], sourceEvent: string): LocalCopy {
  return {
    sourceEvent,
    format: c.format,
    slots: c.slots.flatMap((s) => {
      const p = players.find((p) => p.id === s.registrationId);
      return p?.person ? [{ group: s.group, slot: s.slot, person: p.person, name: p.name }] : [];
    }),
  };
}
export function paste(copy: LocalCopy, detail: EventDetail, target: Composition) {
  if (copy.format !== target.format)
    throw Error('Copy and destination must use the same RAID format');
  const skipped: string[] = [];
  const rows: Slot[] = [];
  for (const s of copy.slots) {
    const matches = detail.players.filter(
      (p) => p.person === s.person && p.status !== 'UNREGISTERED',
    );
    if (matches.length !== 1 || !movable(matches[0])) {
      skipped.push(s.name);
      continue;
    }
    rows.push({
      group: s.group,
      slot: s.slot,
      registrationId: matches[0].id,
      characterId: matches[0].characterId,
    });
  }
  const ids = new Set(rows.map((s) => s.registrationId));
  return {
    skipped,
    compositions: detail.compositions.map((c) =>
      c.format !== target.format
        ? c
        : c.id === target.id
          ? { ...c, slots: rows }
          : { ...c, slots: c.slots.filter((s) => !ids.has(s.registrationId)) },
    ),
  };
}
export function compositionIntent(c: Composition) {
  const groups = Array.from({ length: c.format / 5 }, () => Array<string | false>(5).fill(false));
  for (const s of c.slots) groups[s.group - 1][s.slot - 1] = s.registrationId;
  return {
    name: c.name,
    format: c.format,
    groups,
    roleOverrides: [...c.roleOverrides].sort((a, b) =>
      a.registrationId.localeCompare(b.registrationId),
    ),
  };
}
export const parisParts = (date: string) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(date))
      .map((p) => [p.type, p.value]),
  );
export function channelName(date: string) {
  const d = new Date(date + 'T12:00:00Z');
  if (!Number.isFinite(+d)) return '';
  const day = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'][
    d.getUTCDay()
  ];
  const month = [
    'jan',
    'feb',
    'mar',
    'apr',
    'may',
    'jun',
    'jul',
    'aug',
    'sep',
    'oct',
    'nov',
    'dec',
  ][d.getUTCMonth()];
  return `${day}-${d.getUTCDate()}${month}`;
}
export function parisToUtc(date: string, time: string) {
  const raw = Date.parse(date + 'T' + time + ':00Z');
  if (!Number.isFinite(raw)) throw Error('Choose a valid date and time');
  let t = raw;
  for (let i = 0; i < 3; i++) {
    const p = parisParts(new Date(t).toISOString());
    const interpreted = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
    t += raw - interpreted;
  }
  const p = parisParts(new Date(t).toISOString());
  if (`${p.year}-${p.month}-${p.day}` !== date || `${p.hour}:${p.minute}` !== time)
    throw Error('This Paris time does not exist');
  for (const candidate of [t - 3600000, t + 3600000]) {
    const other = parisParts(new Date(candidate).toISOString());
    if (
      `${other.year}-${other.month}-${other.day}` === date &&
      `${other.hour}:${other.minute}` === time
    )
      throw Error('This Paris time is ambiguous. Choose another time.');
  }
  return new Date(t).toISOString().replace('.000Z', 'Z');
}
export function trace(c: Composition, players: Player[]) {
  return [...new Set(c.slots.map((s) => s.registrationId))].flatMap((id) => {
    const p = players.find((p) => p.id === id);
    const before = p && specRule(p.originalClass ?? p.class, p.originalSpec),
      after = p && specRule(p.class, p.spec);
    return p &&
      before &&
      after &&
      ((p.originalClass ?? p.class) !== p.class || before.name !== after.name)
      ? [
          {
            player: p,
            before: before.name,
            after: after.name,
            beforeClass: p.originalClass ?? p.class,
            afterClass: p.class,
          },
        ]
      : [];
  });
}
