import { GUILD, CATEGORY } from './config.ts';
import { bindComposition } from './bindings.ts';
import { canonical, digest, compositionIntent, parisToUtc, specRule } from './domain.ts';
import type { Composition, EventDetail, Json, Player, RaidEvent } from './types.ts';
let lastRevision = 0;
export const revision = () => {
  const storage = typeof localStorage === 'undefined' ? null : localStorage;
  lastRevision =
    Math.max(
      lastRevision,
      Number(storage?.getItem('moula-web:revision:1') || 0),
      Math.floor(Date.now() / 1000),
    ) + 1;
  if (lastRevision >= 2147483646) throw Error('Client revision limit reached');
  storage?.setItem('moula-web:revision:1', String(lastRevision));
  return String(lastRevision);
};
export async function compCommand(c: Composition, d: EventDetail, owner: string) {
  c = bindComposition(c, d.players);
  const operationId = crypto.randomUUID();
  const op = {
    contract: 'MPCOMP_OP_V1',
    guildId: GUILD,
    operationId,
    expectedRevision: c.revision,
    command: {
      kind: 'DRAFT',
      compositionId: c.id,
      eventId: c.eventId,
      name: c.name,
      originKey: c.origin || `MPD|${owner}|${c.id}`,
      format: c.format,
      slots: [...c.slots].sort((a, b) => a.group - b.group || a.slot - b.slot),
      roleOverrides: [...c.roleOverrides].sort((a, b) =>
        a.registrationId.localeCompare(b.registrationId),
      ),
      sourceBasis: d.basis,
      profile: null,
      clientRevision: revision(),
      intentHash: await digest(compositionIntent(c)),
    },
  };
  return op;
}
export async function deleteCompCommand(c: Composition, d: EventDetail) {
  if (c.eventId !== d.eventId || c.revision === '0')
    throw Error('A confirmed composition is required for removal');
  return {
    contract: 'MPCOMP_OP_V1',
    guildId: GUILD,
    operationId: crypto.randomUUID(),
    expectedRevision: c.revision,
    command: {
      kind: 'DELETE',
      compositionId: c.id,
      sourceBasis: d.basis,
      profile: null,
      explicitDecisions: [],
    },
  };
}
export async function specCommand(
  p: Player,
  spec: string,
  eventId: string,
  profile: Json,
  targetClass = p.class,
) {
  const prior = specRule(p.class, p.spec)?.name || '';
  if (!specRule(targetClass, spec)) throw Error('Invalid specialization');
  const intent = {
    contract: 'MPCOMPS_SPEC_OP_V1',
    kind: 'STATUS',
    operationId: crypto.randomUUID(),
    guildId: GUILD,
    sourceId: profile.sourceId,
    actorGuid: profile.guid,
    realm: profile.realm,
    eventId,
    registrationId: p.id,
    expectedRevision: p.revision,
    targetStatus: p.status === 'ABSENT' ? 'ABSENCE' : p.status,
    basis: await digest({ classCode: p.class, specName: prior }),
    clientRevision: revision(),
    classCode: targetClass,
    className: targetClass,
    specName: spec,
  };
  return { action: 'COMMAND', profile, intent, intentHash: await digest(intent) };
}
export interface EventForm {
  title: string;
  description: string;
  date: string;
  time: string;
  channel: string;
  message: string;
  raidIds: string[];
}
export function normalizeEventChannel(input: string) {
  const prefix = '🗓️';
  let name = input.normalize('NFC').trim();
  while (name.startsWith(prefix)) name = name.slice(prefix.length).trim();
  name = name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (
    !name ||
    !/^[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*$/u.test(name) ||
    name.length + prefix.length > 100
  )
    throw Error(
      'Enter a Discord channel name using letters, numbers, spaces or hyphens (maximum 97 characters).',
    );
  return prefix + name;
}
export function createDocument(f: EventForm, context: Json) {
  const raids =
    context.catalogue?.raids?.filter(
      (r: Json) => f.raidIds.includes(r.id) && r.active && r.publishable,
    ) || [];
  if (
    raids.length !== f.raidIds.length ||
    !raids.length ||
    raids.some((r: Json) => r.templateId !== 'wowforever2')
  )
    throw Error('Select an available wowforever2 raid');
  if (
    !f.title.trim() ||
    f.title.length > 256 ||
    f.description.length > 16384 ||
    f.message.length > 2000
  )
    throw Error('Check the title, description and Discord message (maximum 2,000 characters)');
  const startsAt = parisToUtc(f.date, f.time);
  if (Date.parse(startsAt) <= Date.now()) throw Error('Choose a future date');
  return {
    contract: 'MPEVENT_CREATE_V4',
    discordMessage: f.message,
    title: f.title.trim(),
    description: f.description,
    instanceReference: raids[0].providerReference,
    templateId: 'wowforever2',
    leaderDiscordId: context.leaderDiscordId,
    channelName: normalizeEventChannel(f.channel),
    categoryId: CATEGORY,
    signupMode: 'UNLIMITED',
    startsAt,
    timeZone: 'Europe/Paris',
    capacity: raids[0].capacity,
    bannerReference: null,
    raidIds: f.raidIds,
    catalogueRevision: context.catalogue.revision,
  };
}
export async function eventCommand(
  kind: string,
  document: Json | null,
  event: RaidEvent | null,
  profile: Json,
) {
  const intent = {
    contract: 'MPEVENT_INTENT_V2',
    operationId: crypto.randomUUID(),
    guildId: GUILD,
    sourceId: profile.sourceId,
    actorGuid: profile.guid,
    realm: profile.realm,
    kind,
    eventId: event?.id || null,
    expectedRevision: event?.revision || '0',
    clientRevision: revision(),
    document,
  };
  return { action: 'COMMAND', profile, intent, intentHash: await digest(intent) };
}
export function modifyDocument(f: EventForm, base: Json, context: Json) {
  const changes: Json = {};
  for (const [k, v] of Object.entries({
    title: f.title.trim(),
    description: f.description,
    startsAt: parisToUtc(f.date, f.time),
    raidIds: f.raidIds,
  })) {
    const before = k === 'raidIds' ? base.raidSnapshots.map((r: Json) => r.id) : base[k];
    if (canonical(before) !== canonical(v)) {
      if (before === null) throw Error('An unknown original field must be preserved');
      changes[k] = v;
    }
  }
  if (!Object.keys(changes).length) throw Error('There are no changes to save');
  return {
    contract: 'MPEVENT_MODIFY_V1',
    baseDigest: base.baseDigest,
    catalogueRevision: context.catalogue.revision,
    changes,
  };
}
