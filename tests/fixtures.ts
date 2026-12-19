// Synthetic users, events and sessions. Never contacts Discord or production.
export const OWNER = '11111111-1111-4111-8111-111111111111',
  SESSION = '22222222-2222-4222-8222-222222222222',
  EVENT = '33333333-3333-4333-8333-333333333333',
  OTHER = '44444444-4444-4444-8444-444444444444',
  COMP = '55555555-5555-4555-8555-555555555555',
  COMB = '66666666-6666-4666-8666-666666666666',
  PHASE = '77777777-7777-4777-8777-777777777777',
  RAID = '88888888-8888-4888-8888-888888888888',
  DID = '123456789012345678',
  CHANNEL = '1549887982423777358';
export const profile = {
  sourceId: 'WEB-99999999-9999-4999-8999-999999999999',
  guid: 'Player-Web-' + OWNER,
  realm: 'Discord',
};
export const user = {
  id: OWNER,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'synthetic@example.invalid',
  app_metadata: { provider: 'discord', providers: ['discord'] },
  user_metadata: { provider_id: DID, sub: DID, name: 'Staff Preview' },
  created_at: '2026-01-01T00:00:00Z',
};
export const permissions = [
  'events.read',
  'events.create',
  'events.manage',
  'events.delete',
  'events.archive',
  'archives.read',
  'registrations.read',
  'registrations.manage',
  'characters.read',
  'compositions.read',
  'compositions.manage',
  'directory.read',
];
export const basis = { configRevision: '1', sourceHead: '10', resolutionHead: '2' };
const seed = [
  ['Arden', 'WARRIOR', 'Protection', 'TANK', 'registered'],
  ['Saria', 'PALADIN', 'Holy', 'HEAL', 'registered'],
  ['Neris', 'MAGE', 'Frost', 'DPS_RANGED', 'registered'],
  ['Talen', 'ROGUE', 'Subtlety', 'DPS_MELEE', 'registered'],
  ['Liora', 'DRUID', 'Restoration', 'HEAL', 'registered'],
  ['Veyra', 'WARLOCK', 'Affliction', 'DPS_RANGED', 'tentative'],
  ['Borin', 'WARRIOR', 'Fury', 'DPS_MELEE', 'late'],
  ['Eryn', 'PRIEST', 'Shadow', 'DPS_RANGED', 'absent'],
  ['Kael', 'HUNTER', 'Marksmanship', 'DPS_RANGED', 'bench'],
  ['Orin', 'SHAMAN', 'Enhancement', 'DPS_MELEE', 'registered'],
  ['Mira', 'PALADIN', 'Retribution', 'DPS_MELEE', 'registered'],
  ['Renn', 'ROGUE', 'Combat', 'DPS_MELEE', 'registered'],
];
export const registrations = seed.map(([name, cls, spec, role, status], i) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i + 1).padStart(12, '0')}`,
  event_id: EVENT,
  discord_user_id: String(BigInt(DID) + BigInt(i)),
  status,
  source_status: status.toUpperCase(),
  revision: '4',
  class_code: cls,
  class_raw: cls,
  specs: [{ raw: spec }],
  role_code: role,
  source_position: i,
  name,
}));
export const eventRows = [
  {
    id: EVENT,
    title: 'Onyxia + r10',
    start_at: '2026-12-21T19:40:00Z',
    revision: '5',
    source_presence: 'ACTIVE',
    source_document: { event: { description: 'Guild raid', channelId: CHANNEL } },
    archive: { state: 'ACTIVE' },
  },
  {
    id: OTHER,
    title: 'Progress Hyjal',
    start_at: '2026-12-22T19:40:00Z',
    revision: '2',
    source_presence: 'ACTIVE',
    source_document: { event: { description: 'Hyjal', channelId: CHANNEL } },
    archive: { state: 'ACTIVE' },
  },
];
export const compositions = [
  {
    id: COMP,
    event_id: EVENT,
    name: 'RAID A',
    format: 20,
    revision: '2',
    origin_key: 'MPT|sample|' + EVENT + '|20|A',
    content: {
      slots: registrations
        .slice(0, 5)
        .map((p, i) => ({ group: 1, slot: i + 1, registrationId: p.id, characterId: null })),
      roleOverrides: [],
    },
  },
  {
    id: COMB,
    event_id: EVENT,
    name: 'RAID B',
    format: 20,
    revision: '2',
    origin_key: 'MPT|sample|' + EVENT + '|20|B',
    content: {
      slots: registrations
        .slice(9, 12)
        .map((p, i) => ({ group: 1, slot: i + 1, registrationId: p.id, characterId: null })),
      roleOverrides: [],
    },
  },
];
export const catalogue = {
  contract: 'MPRAID_CATALOGUE_V1',
  revision: '1',
  canManage: true,
  phases: [
    { id: PHASE, name: 'Phase 1', active: true, order: 1 },
    { id: '77777777-7777-4777-8777-777777777778', name: 'Phase 2', active: true, order: 2 },
  ],
  raids: [
    {
      id: RAID,
      name: 'Onyxia',
      active: true,
      publishable: true,
      capacity: 40,
      templateId: 'wowforever2',
      providerReference: 'onyxia',
      eventCapacities: [10, 20, 40],
      phaseId: PHASE,
    },
  ],
  bosses: [],
};
