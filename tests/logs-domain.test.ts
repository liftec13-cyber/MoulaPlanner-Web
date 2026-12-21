import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportReference, validateAnalyticsJob } from '../src/logs-domain.ts';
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
