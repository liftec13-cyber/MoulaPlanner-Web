import { TRUST } from './public-trust.ts';
import { GUILD, PROJECT } from './config.ts';
import { canonical, digest, UUID, specRule, signup } from './domain.ts';
import type { Format, Json, Player } from './types.ts';

export interface FrozenComposition {
  id: string;
  name: string;
  format: Format;
  revision: string;
  slots: { group: number; slot: number; player: Player }[];
}
export interface ArchivedRaid {
  id: string;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  description: string;
  revision: string;
  phases: { id: string; name: string; order: number }[];
  participants: Player[];
  registerRecorded: boolean;
  compositions: FrozenComposition[];
  loot: Json[];
  duration: number | null;
  attendance: number | null;
  snapshotAt: string | null;
}
export function archivePlayer(raw: Json): Player {
  if (!UUID.test(raw.registrationId || '')) throw Error('Invalid frozen signup identity');
  const cls = raw.classCode || null,
    spec =
      Array.isArray(raw.specs) && raw.specs.length === 1
        ? specRule(cls, raw.specs[0]?.raw)?.name || null
        : null;
  const role = raw.roleClassification?.effective || specRule(cls, spec)?.role || 'UNKNOWN';
  return {
    id: raw.registrationId,
    person: null,
    characterId: null,
    name: raw.wowName || raw.discordDisplayName || 'Unidentified signup',
    class: cls,
    spec,
    originalSpec: spec,
    status: signup(raw.signupState),
    revision: String(raw.registrationRevision || '0'),
    role,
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
export function normalizeArchive(doc: Json): ArchivedRaid {
  const e = doc.events?.[0];
  if (
    doc.view !== 'EVENT' ||
    !UUID.test(doc.eventId || '') ||
    doc.events?.length !== 1 ||
    e?.eventId !== doc.eventId ||
    e.archive?.state !== 'ARCHIVED'
  )
    throw Error('Invalid frozen archive scope');
  if (
    doc.participants !== undefined &&
    (!Array.isArray(doc.participants) || doc.participants.length > 1000)
  )
    throw Error('Invalid frozen registrations');
  const participants = (doc.participants || []).map(archivePlayer);
  if (new Set(participants.map((p: Player) => p.id)).size !== participants.length)
    throw Error('Duplicate frozen signup');
  const official = doc.officialCompositions !== undefined;
  const rows = official ? doc.officialCompositions : doc.validatedCompositions || [];
  if (!Array.isArray(rows) || rows.length > 78) throw Error('Invalid frozen compositions');
  const compositions: FrozenComposition[] = rows.map((c: Json) => {
    const revision = String(official ? c.confirmedRevision : c.validatedRevision);
    if (
      !UUID.test(c.compositionId || '') ||
      ![10, 20, 40].includes(c.format) ||
      !/^[1-9][0-9]*$/.test(revision) ||
      !Array.isArray(c.slots) ||
      c.slots.length > c.format ||
      (official && (c.eventId !== doc.eventId || c.snapshotKind !== 'CENTRAL_CONFIRMED'))
    )
      throw Error('Invalid frozen composition');
    const people = new Set(),
      positions = new Set();
    const slots = c.slots.map((s: Json) => {
      const position = s.group + ':' + s.slot;
      if (
        !Number.isInteger(s.group) ||
        !Number.isInteger(s.slot) ||
        s.group < 1 ||
        s.group > c.format / 5 ||
        s.slot < 1 ||
        s.slot > 5 ||
        !UUID.test(s.registrationId || '') ||
        people.has(s.registrationId) ||
        positions.has(position)
      )
        throw Error('Invalid frozen position');
      people.add(s.registrationId);
      positions.add(position);
      const frozen = participants.find((p: Player) => p.id === s.registrationId);
      const suffix = official ? 'Snapshot' : 'Validation';
      const player = archivePlayer({
        registrationId: s.registrationId,
        wowName: s['wowNameAt' + suffix] || frozen?.name,
        classCode: s['classAt' + suffix],
        specs: s['specsAt' + suffix] || [],
        signupState: frozen?.status || 'UNKNOWN',
      });
      return { group: s.group, slot: s.slot, player };
    });
    return {
      id: c.compositionId,
      name: String(c.name || 'Composition'),
      format: c.format,
      revision,
      slots,
    };
  });
  if (new Set(compositions.map((c) => c.id)).size !== compositions.length)
    throw Error('Duplicate frozen composition');
  const details = doc.archiveDetails;
  if (
    details &&
    (details.contract !== 'MPARCHIVE_DETAILS_V1' ||
      details.eventId !== doc.eventId ||
      String(details.archiveRevision) !== String(e.archive.revision) ||
      !Array.isArray(details.lootAttributions) ||
      details.lootAttributions.length > 1000)
  )
    throw Error('Invalid archive details');
  let phases: ArchivedRaid['phases'] = doc.archivePhase
    ? [doc.archivePhase]
    : (e.raidAssociations || []).map((a: Json) => ({
        id: a.phaseId,
        name:
          details?.phases?.find((p: Json) => p.id === a.phaseId)?.name ||
          a.phaseName ||
          'Historical phase',
        order: 0,
      }));
  phases = phases.filter((p, i, all) => p.id && all.findIndex((q) => q.id === p.id) === i);
  if (phases.some((p) => !UUID.test(p.id))) throw Error('Invalid archive phase');
  if (!phases.length) phases = [{ id: '~', name: 'No phase recorded', order: 9999 }];
  return {
    id: doc.eventId,
    title: String(e.title || 'Untitled archive'),
    startsAt: e.startsAt || null,
    endsAt: e.endsAt || null,
    description: e.description || '',
    revision: String(e.archive.revision),
    phases,
    participants,
    registerRecorded: Array.isArray(doc.participants),
    compositions,
    loot: details?.lootAttributions || [],
    duration: details?.durationSeconds ?? null,
    attendance: details?.attendance?.confirmed ? details.attendance.count : null,
    snapshotAt: details?.snapshotAt || null,
  };
}
export function archivedReserve(raid: ArchivedRaid, format: Format) {
  const placed = new Set(
    raid.compositions
      .filter((c) => c.format === format)
      .flatMap((c) => c.slots.map((s) => s.player.id)),
  );
  return raid.participants.filter((p) => p.status !== 'UNREGISTERED' && !placed.has(p.id));
}
export function archivePhases(raids: ArchivedRaid[], catalogue: Json | null) {
  const all = new Map<string, { id: string; name: string; order: number }>();
  for (const phase of catalogue?.phases || [])
    if (phase.active || raids.some((r) => r.phases.some((p) => p.id === phase.id)))
      all.set(phase.id, phase);
  for (const raid of raids)
    for (const phase of raid.phases) if (!all.has(phase.id)) all.set(phase.id, phase);
  return [...all.values()].sort(
    (a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name),
  );
}
const hex = (s: string) => Uint8Array.from(s.match(/../g)!, (x) => parseInt(x, 16));
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
export async function verifyArchiveProjection(
  pkg: Json,
  config: string,
  view: 'INDEX' | 'EVENT',
  eventId: string | null,
  trust = TRUST,
): Promise<Json> {
  const { json: raw, proof: p } = pkg;
  if (
    typeof raw !== 'string' ||
    new TextEncoder().encode(raw).length > 262144 ||
    !p ||
    p.schema !== 1 ||
    p.kid !== trust.kid ||
    typeof p.payload !== 'string' ||
    p.payload.length > 2048 ||
    !/^[a-f0-9]{512}$/.test(p.signature || '')
  )
    throw Error('Invalid archive signature');
  const l = p.payload.split('\n');
  if (
    l.length !== 11 ||
    l[0] !== 'MPEVT1' ||
    l[1] !== PROJECT ||
    l[2] !== GUILD ||
    l[3] !== config ||
    !/^\d+$/.test(l[4]) ||
    !UUID.test(l[5]) ||
    l[6] !== view ||
    l[7] !== (eventId || '-') ||
    l[10] !== (await digest(raw))
  )
    throw Error('Invalid archive proof scope');
  const issued = Date.parse(l[8]),
    expires = Date.parse(l[9]);
  if (
    !Number.isFinite(issued) ||
    !Number.isFinite(expires) ||
    issued > Date.now() + 120000 ||
    expires <= Date.now() ||
    expires <= issued ||
    expires - issued > 86400000
  )
    throw Error('Archive publication expired');
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: base64url(hex(trust.modulus)), e: 'AQAB', alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  if (
    !(await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      hex(p.signature),
      new TextEncoder().encode(p.payload),
    ))
  )
    throw Error('Invalid archive signature');
  const d = JSON.parse(raw);
  if (
    canonical(d) !== raw ||
    d.contract !== 'MPRAID_MPT_V1' ||
    d.project !== PROJECT ||
    d.guildId !== GUILD ||
    d.configRevision !== config ||
    d.publicationSequence !== l[4] ||
    d.publicationId !== l[5] ||
    d.view !== view ||
    (d.eventId || '-') !== l[7] ||
    d.issuedAt !== l[8] ||
    d.expiresAt !== l[9] ||
    !Array.isArray(d.events) ||
    d.events.length > 256 ||
    !Array.isArray(d.participants) ||
    d.participants.length > 1000 ||
    (view === 'INDEX' && (d.participants.length || new TextEncoder().encode(raw).length > 65536))
  )
    throw Error('Invalid signed archive document');
  return d;
}
export class ArchiveReader {
  generation = 0;
  highest = 0n;
  lastHead = '';
  cache = new Map<string, { doc: Json; hash: string; config: string }>();
  constructor(
    readonly rpc: (name: string, body: Json) => Promise<Json>,
    readonly config: () => string,
    readonly trust = TRUST,
  ) {}
  clear() {
    this.generation++;
    this.highest = 0n;
    this.lastHead = '';
    this.cache.clear();
  }
  async download(
    id: string,
    view: 'INDEX' | 'EVENT',
    eventId: string | null,
    hash?: string,
  ): Promise<Json> {
    const generation = this.generation,
      config = this.config(),
      prior = this.cache.get(id);
    if (
      prior &&
      prior.config === config &&
      Date.parse(prior.doc.expiresAt) > Date.now() &&
      (!hash || prior.hash === hash)
    )
      return prior.doc;
    let bytes = new Uint8Array(0),
      proof: Json | null = null,
      root = '',
      total = 0;
    for (let page = 0, offset = 0; page < 9; page++) {
      const r = await this.rpc('event_projection_v1', {
        g: GUILD,
        publication_: id,
        offset_: offset,
        n: 32768,
      });
      if (generation !== this.generation) throw Error('Session changed');
      if (
        r.status !== 'OK' ||
        r.publicationId !== id ||
        r.offset !== offset ||
        !Number.isInteger(r.totalBytes) ||
        r.totalBytes < 2 ||
        r.totalBytes > 262144 ||
        typeof r.chunkBase64 !== 'string'
      )
        throw Error('Invalid archive publication page');
      if (page === 0) {
        total = r.totalBytes;
        proof = r.proof;
        root = r.rootSha256;
        bytes = new Uint8Array(total);
      } else if (
        total !== r.totalBytes ||
        root !== r.rootSha256 ||
        canonical(proof) !== canonical(r.proof)
      )
        throw Error('Archive publication changed during download');
      const part = Uint8Array.from(atob(r.chunkBase64), (c) => c.charCodeAt(0));
      if (part.length !== Math.min(32768, total - offset)) throw Error('Invalid archive chunk');
      bytes.set(part, offset);
      offset += part.length;
      if (offset === total) {
        const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if ((await digest(raw)) !== root || (hash && root !== hash))
          throw Error('Archive publication hash mismatch');
        const doc = await verifyArchiveProjection(
          { json: raw, proof },
          config,
          view,
          eventId,
          this.trust,
        );
        if (doc.publicationId !== id || generation !== this.generation)
          throw Error('Archive session changed');
        if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(id, { doc, hash: root, config });
        return doc;
      }
      if (r.nextOffset !== offset) throw Error('Invalid archive continuation');
    }
    throw Error('Archive publication exceeds capacity');
  }
  async read(): Promise<ArchivedRaid[]> {
    const generation = this.generation;
    const head = await this.rpc('event_projection_head_v1', { g: GUILD });
    if (generation !== this.generation) throw Error('Archive session changed');
    if (head.status === 'EMPTY')
      throw Error('Archives have not been published yet. Previously verified data is retained.');
    if (
      head.status !== 'OK' ||
      head.kid !== this.trust.kid ||
      !UUID.test(head.publicationId || '') ||
      !/^\d+$/.test(head.sequence) ||
      BigInt(head.sequence) < this.highest
    )
      throw Error('Archive authority unavailable or superseded');
    const index = await this.download(head.publicationId, 'INDEX', null);
    if (index.publicationSequence !== head.sequence) throw Error('Archive index mismatch');
    const refs = index.events.filter((e: Json) => e.archive?.state === 'ARCHIVED');
    if (refs.length > 128) throw Error('Too many archives in the publication');
    const raids: ArchivedRaid[] = [];
    for (const ref of refs) {
      if (
        !UUID.test(ref.eventId || '') ||
        !UUID.test(ref.detailPublicationId || '') ||
        !/^[a-f0-9]{64}$/.test(ref.detailSha256 || '')
      )
        throw Error('Invalid archive reference');
      raids.push(
        normalizeArchive(
          await this.download(ref.detailPublicationId, 'EVENT', ref.eventId, ref.detailSha256),
        ),
      );
    }
    if (generation !== this.generation) throw Error('Archive session changed');
    this.highest = BigInt(head.sequence);
    this.lastHead = head.publicationId;
    return raids.sort(
      (a, b) => (a.startsAt || '~').localeCompare(b.startsAt || '~') || a.id.localeCompare(b.id),
    );
  }
}
