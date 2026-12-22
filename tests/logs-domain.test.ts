import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reportReference,
  validateAnalyticsJob,
  gearIssueCombatSummary,
} from '../src/logs-domain.ts';
import { Api, ApiError } from '../src/api.ts';
test('Forever URL validation strips query noise and preserves fight hints', () => {
  assert.deepEqual(
    reportReference('https://forever.warcraftlogs.com/reports/AbCdEfGh12345678#fight=last'),
    { code: 'AbCdEfGh12345678', fight: 'last' },
  );
  for (const s of [
    'http://forever.warcraftlogs.com/reports/AbCdEfGh12345678',
    'https://foreign.invalid/reports/AbCdEfGh12345678',
    'https://user:pass@forever.warcraftlogs.com/reports/AbCdEfGh12345678',
    'javascript:alert(1)',
  ])
    assert.throws(() => reportReference(s));
});
test('analysis job is bound to the guild and requested job', () => {
  const job = {
    schema: 1,
    guildId: 'guild',
    id: '11111111-1111-4111-8111-111111111111',
    status: 'QUEUED',
    input: { report: 'AbCdEfGh12345678' },
    progress: { label: 'Start' },
    retryAt: 0,
  };
  assert.equal(validateAnalyticsJob(job, 'guild').id, job.id);
  assert.throws(() => validateAnalyticsJob(job, 'another'));
  assert.throws(() => validateAnalyticsJob(job, 'guild', 'different'));
  assert.throws(() =>
    validateAnalyticsJob({ ...job, status: 'DONE', output: { views: [] } }, 'guild'),
  );
});
test('known analysis limiter does not pause Event/Comps traffic', async () => {
  const calls: string[] = [];
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    async (url) => {
      calls.push(String(url));
      return String(url).includes('moula-logs-analytics')
        ? Response.json(
            { status: 'ANALYTICS_BUSY' },
            { status: 429, headers: { 'retry-after': '5' } },
          )
        : Response.json({ ok: true });
    },
  );
  await assert.rejects(
    api.edge('moula-logs-analytics', { action: 'PUMP' }),
    (e) => e instanceof ApiError && e.scope === 'analytics',
  );
  assert.equal(api.pauseUntil, 0);
  assert.deepEqual(await api.rpc('event_read'), { ok: true });
  assert.equal(calls.length, 2);
});
test('unknown platform limiter still protects every endpoint', async () => {
  let calls = 0;
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    async () => {
      calls++;
      return Response.json(
        { status: 'PLATFORM_RATE_LIMIT' },
        { status: 429, headers: { 'retry-after': '5' } },
      );
    },
  );
  await assert.rejects(
    api.edge('moula-logs-analytics', { action: 'PUMP' }),
    (e) => e instanceof ApiError && e.scope === 'global',
  );
  await assert.rejects(api.rpc('event_read'));
  assert.equal(calls, 1);
});

const gearCombats = [
  { id: 1, bossId: 100, kind: 'boss' as const, name: 'Boss One', attempt: 1, startsAt: null },
  { id: 2, bossId: 100, kind: 'boss' as const, name: 'Boss One', attempt: 2, startsAt: null },
  { id: 3, bossId: 200, kind: 'boss' as const, name: 'Boss Two', attempt: 1, startsAt: null },
];
const gearIssue = {
  kind: 'missing' as const,
  itemId: 12345,
  slot: 0,
  item: 'Synthetic Head',
  enchant: null,
  enchantName: '',
  reason: 'Missing',
};
test('one boss shows its name and attempt; repeated attempts do not increase the distinct boss count', () => {
  assert.equal(
    gearIssueCombatSummary({ ...gearIssue, combatIds: [1] }, gearCombats).text,
    'Boss One · Essai 1',
  );
  const repeated = gearIssueCombatSummary({ ...gearIssue, combatIds: [1, 2] }, gearCombats);
  assert.equal(repeated.text, 'Boss One · 2 essais');
  assert.match(repeated.details, /Essai 1\nBoss One · Essai 2/);
});
test('multiple distinct bosses use the compact count while hover details retain every fight', () => {
  const value = gearIssueCombatSummary({ ...gearIssue, combatIds: [1, 2, 3] }, gearCombats);
  assert.equal(value.text, '2 boss');
  assert.match(value.details, /Boss Two · Essai 1/);
  assert.equal(value.details.split('\n').length, 3);
});
function gearJob() {
  return {
    schema: 1,
    guildId: 'guild',
    id: '11111111-1111-4111-8111-111111111111',
    status: 'DONE',
    input: { report: 'AbCdEfGh12345678' },
    progress: { label: 'Done' },
    retryAt: 0,
    output: {
      schema: 1,
      report: 'AbCdEfGh12345678',
      title: 'Test',
      raidDuration: 1000,
      participantCount: 1,
      warnings: [],
      visits: [],
      fights: [],
      views: Array.from({ length: 9 }, (_, i) => ({ id: String(i), columns: [], sections: [] })),
      gearIssues: {
        schema: 1,
        rulesVersion: 'test',
        configVersion: 'test',
        provenance: 'combat-summary',
        scope: 'bosses',
        combats: structuredClone(gearCombats),
        players: [
          {
            id: 1,
            name: 'Synthetic',
            class: 'Warrior',
            available: true,
            checkedCombatIds: [1],
            issues: [{ ...gearIssue, combatIds: [1] }],
            good: [],
          },
        ],
      },
    },
  };
}
test('gear provenance rejects unknown fights, duplicate fights, trash and invalid attempts', () => {
  assert.equal(validateAnalyticsJob(gearJob(), 'guild').status, 'DONE');
  for (const mutate of [
    (g: any) => (g.players[0].issues[0].combatIds = [999]),
    (g: any) => (g.players[0].issues[0].combatIds = [1, 1]),
    (g: any) => (g.combats[0].kind = 'trash'),
    (g: any) => (g.combats[0].attempt = 0),
    (g: any) => g.combats.push(g.combats[0]),
  ]) {
    const job = gearJob();
    mutate(job.output.gearIssues);
    assert.throws(() => validateAnalyticsJob(job, 'guild'));
  }
});
