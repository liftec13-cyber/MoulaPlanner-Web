import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Api, ApiError } from '../src/api.ts';
import { generateKeyPairSync, sign } from 'node:crypto';
import { verifyDocument } from '../src/trust.ts';
import { canonical, digest } from '../src/domain.ts';
import { profile, OWNER, DID } from './fixtures.ts';
test('429 respects Retry-After; no second request during pause', async () => {
  let calls = 0;
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    async () => {
      calls++;
      return new Response('{"code":"RATE_LIMIT"}', {
        status: 429,
        headers: { 'retry-after': '5' },
      });
    },
  );
  await assert.rejects(api.rpc('a'), (e) => e instanceof ApiError && e.status === 429);
  await assert.rejects(api.rpc('b'));
  assert.equal(calls, 1);
  assert.ok(api.pauseUntil > Date.now() + 4000);
});
test('logout generation rejects a late read response', async () => {
  let finish!: (r: Response) => void;
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  const request = api.rpc('a');
  await new Promise((r) => setTimeout(r, 1));
  api.reset();
  finish(new Response('{}'));
  await assert.rejects(request, (e) => e instanceof ApiError && e.code === 'SESSION_CHANGED');
});
test('coherent snapshot retries only once on a changed token', async () => {
  let calls = 0;
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    async () => {
      calls++;
      return new Response(JSON.stringify({ status: 'SNAPSHOT_CHANGED' }));
    },
  );
  await assert.rejects(api.detail('id'));
  assert.equal(calls, 2);
});
test('real RSA verification binds owner, scope, profile, expiry and content', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }),
    jwk = publicKey.export({ format: 'jwk' }),
    trust = { kid: 'test', modulus: Buffer.from(jwk.n!, 'base64url').toString('hex') };
  const issuedAt = new Date().toISOString(),
    expiresAt = new Date(Date.now() + 60000).toISOString();
  const d = {
    contract: 'MPREG_STAFF_V7',
    project: 'itwmcneyryrnaoqnsvdk',
    guildId: '1549887981014360166',
    configRevision: '1',
    publicationSequence: '1',
    publicationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    recipientUserId: OWNER,
    discordUserId: DID,
    sourceId: profile.sourceId,
    actorGuid: profile.guid,
    realm: profile.realm,
    issuedAt,
    expiresAt,
  };
  const json = canonical(d),
    payload = [
      'MPREG_STAFF1',
      d.project,
      d.guildId,
      '1',
      '1',
      d.publicationId,
      OWNER,
      profile.sourceId,
      issuedAt,
      expiresAt,
      await digest(json),
    ].join('\n'),
    pkg = {
      json,
      proof: {
        schema: 1,
        kid: 'test',
        payload,
        signature: sign('RSA-SHA256', Buffer.from(payload), privateKey).toString('hex'),
      },
    };
  const binding = { owner: OWNER, profile, config: '1', discord: DID };
  assert.equal((await verifyDocument(pkg, d.contract, binding, trust)).recipientUserId, OWNER);
  await assert.rejects(
    verifyDocument({ ...pkg, json: json.replace(OWNER, 'wrong') }, d.contract, binding, trust),
  );
  await assert.rejects(verifyDocument(pkg, d.contract, { ...binding, owner: 'different' }, trust));
  await assert.rejects(verifyDocument(pkg, d.contract, binding));
});

test('registration reads use the existing native snapshot with unchanged coherence and page scope', async () => {
  const calls: { path: string; body: any }[] = [];
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    async (url, init) => {
      const path = new URL(String(url)).pathname;
      const body = JSON.parse(String(init?.body));
      calls.push({ path, body });
      const document = {
        status: 'OK',
        documents: [],
        token: 'native-token',
        throughSequence: '9',
        nextKey: null,
        sourceBasis: {},
      };
      return new Response(JSON.stringify(document));
    },
  );
  await api.section('REGISTRATIONS', 'event-id', null);
  await api.section('COMPOSITION', 'event-id', 'native-token');
  assert.equal(calls[0].path, '/rest/v1/rpc/event_snapshot_v1');
  assert.equal(calls[0].body.e, 'event-id');
  assert.equal(calls[0].body.n, 64);
  assert.equal(calls[1].path, '/rest/v1/rpc/mpd_web_snapshot_v1');
  assert.equal(calls[1].body.token_, 'native-token');
});
