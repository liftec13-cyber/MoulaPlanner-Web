import {
  EVENT,
  OTHER,
  PHASE,
  COMP,
  COMB,
  registrations,
  compositions,
  catalogue,
} from './fixtures.ts';
import type { Json } from '../src/types.ts';
export const ARCHIVE = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
export const ARCHIVE2 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
export const PHASE2 = '77777777-7777-4777-8777-777777777778';
export function archiveFixture(
  id = ARCHIVE,
  title = 'Frozen Hyjal',
  phase = PHASE,
  phaseName = 'Phase 1',
): Json {
  const participants = registrations.map((r) => ({
    registrationId: r.id,
    wowName: 'Frozen ' + r.name,
    discordDisplayName: r.name,
    classCode: r.class_code,
    specs: r.specs,
    signupState: r.status,
    roleClassification: { effective: r.role_code },
    registrationRevision: r.revision,
    characterId: null,
  }));
  const official = compositions.map((c) => ({
    compositionId: c.id,
    eventId: id,
    name: c.name,
    format: c.format,
    confirmedRevision: c.revision,
    confirmedAt: '2026-12-12T19:00:00Z',
    snapshotKind: 'CENTRAL_CONFIRMED',
    sourceBasis: { sourceHead: '10' },
    roleOverrides: [],
    slots: c.content.slots.map((s) => {
      const r = registrations.find((r) => r.id === s.registrationId)!;
      return {
        ...s,
        wowNameAtSnapshot: 'Frozen ' + r.name,
        classAtSnapshot: r.class_code,
        specsAtSnapshot: r.specs,
      };
    }),
  }));
  return {
    view: 'EVENT',
    eventId: id,
    events: [
      {
        eventId: id,
        title,
        startsAt: '2026-12-10T19:40:00Z',
        endsAt: null,
        description: 'Frozen event description',
        archive: {
          state: 'ARCHIVED',
          revision: '3',
          changedAt: '2026-12-12T19:00:00Z',
          operationId: EVENT,
        },
        raidAssociations: [{ id: catalogue.raids[0].id, name: 'Hyjal', phaseId: phase, phaseName }],
      },
    ],
    participants,
    officialCompositions: [
      ...official,
      {
        ...official[0],
        compositionId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
        name: 'RAID A',
        format: 10,
        slots: [],
      },
    ],
    validatedCompositions: [],
    archivePhase: { id: phase, name: phaseName, order: phase === PHASE ? 1 : 2 },
    archiveDetails: {
      contract: 'MPARCHIVE_DETAILS_V1',
      eventId: id,
      archiveRevision: '3',
      snapshotAt: '2026-12-12T19:00:00Z',
      durationSeconds: 7200,
      attendance: { confirmed: true, count: 8 },
      phases: [{ id: phase, name: phaseName, order: 1 }],
      lootAttributions: [
        {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          itemId: 17075,
          itemName: 'Frozen Sword',
          quality: 4,
          recipientName: 'Frozen Arden',
          classCode: 'WARRIOR',
          raidName: 'Hyjal',
          bossName: 'Frozen boss',
          awardedAt: '2026-12-10T21:40:00Z',
        },
      ],
    },
  };
}
export function initialArchives(): Json[] {
  return [archiveFixture(), archiveFixture(ARCHIVE2, 'Frozen Onyxia', PHASE2, 'Phase 2')];
}
