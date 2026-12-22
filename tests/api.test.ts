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

test('known staff STATE limit leaves compositions and receipts available', async () => {
  const paths: string[] = [];
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    async (url) => {
      paths.push(String(url));
      return String(url).endsWith('/moula-registration-staff') && paths.length === 1
        ? new Response('{"status":"READ_RATE_LIMIT"}', {
            status: 429,
            headers: { 'retry-after': '120' },
          })
        : Response.json({ status: 'ACK' });
    },
  );
  await assert.rejects(
    api.edge('moula-registration-staff', { action: 'STATE' }, true),
    (e) => e instanceof ApiError && e.scope === 'staff:STATE' && e.retryAt > Date.now() + 119000,
  );
  assert.equal(api.pauseUntil, 0);
  await assert.rejects(api.edge('moula-registration-staff', { action: 'STATE' }, true));
  await api.rpc('event_comps_apply_v1', { op: {} }, false);
  await api.edge('moula-registration-staff', { action: 'RECEIPTS' }, true);
  assert.equal(paths.length, 3);
});

test('receipt limit has a short independent fallback; explicit Retry-After wins', async () => {
  for (const header of [null, '120']) {
    const api = new Api(
      'https://unit.invalid',
      'public',
      async () => 'token',
      async () =>
        new Response('{"status":"READ_RATE_LIMIT"}', {
          status: 429,
          headers: header ? { 'retry-after': header } : {},
        }),
    );
    await assert.rejects(api.edge('moula-registration-staff', { action: 'RECEIPTS' }, true));
    const remaining =
      api.retryAt('/functions/v1/moula-registration-staff', { action: 'RECEIPTS' }) - Date.now();
    assert.ok(remaining > (header ? 119000 : 4000) && remaining <= (header ? 120000 : 5000));
    assert.equal(api.retryAt('/functions/v1/moula-registration-staff', { action: 'COMMAND' }), 0);
    assert.equal(api.pauseUntil, 0);
  }
});

test('unknown platform limit remains global and late shorter pauses cannot shorten it', async () => {
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    async () =>
      new Response('{"status":"BUSY"}', { status: 429, headers: { 'retry-after': '120' } }),
  );
  await assert.rejects(api.edge('moula-registration-staff', { action: 'STATE' }, true));
  assert.ok(api.pauseUntil > Date.now() + 119000);
  await assert.rejects(api.rpc('event_comps_apply_v1', {}, false));
  api.reset();
  assert.equal(api.pauseUntil, 0);
  assert.equal(api.pauses.size, 0);
});

test('a pause received while obtaining the token is checked before sending', async () => {
  let release!: (v: string) => void,
    calls = 0;
  const api = new Api(
    'https://unit.invalid',
    'public',
    () =>
      new Promise((r) => {
        release = r;
      }),
    async () => {
      calls++;
      return Response.json({});
    },
  );
  const waiting = api.rpc('event_comps_apply_v1', {}, false);
  api.pauseUntil = Date.now() + 10000;
  release('token');
  await assert.rejects(waiting, (e) => e instanceof ApiError && e.code === 'WAIT');
  assert.equal(calls, 0);
});

test('binding business reasons are preserved without exposing arbitrary database messages', async () => {
  for (const message of ['RESOLUTION_CHANGED', 'LINK_REVOKED', 'private diagnostic text']) {
    const api = new Api(
      'https://unit.invalid',
      'public',
      async () => 'token',
      async () => Response.json({ code: 'P0001', message }, { status: 400 }),
    );
    await assert.rejects(
      api.rpc('event_comps_apply_v1', {}, false),
      (e) =>
        e instanceof ApiError &&
        e.code === (message === 'private diagnostic text' ? 'P0001' : message),
    );
  }
});

test('detail reads coherent resolutions and caches the registry only under the central binding basis', async () => {
  const { registrations, basis, EVENT } = await import('./fixtures.ts');
  const character = 'cccccccc-cccc-4ccc-8ccc-000000000001';
  let registryReads = 0,
    head = '1',
    char = character,
    changed = false;
  const api = new Api(
    'https://unit.invalid',
    'public',
    async () => 'token',
    async (url, init) => {
      const path = new URL(String(url)).pathname;
      const body = JSON.parse(String(init?.body));
      if (path.endsWith('/prof_characters_v1')) {
        registryReads++;
        return Response.json({
          schema: 1,
          characters: [{ id: char, guid: 'Player-1', realm: 'Test', class: 'WARRIOR' }],
          next: null,
        });
      }
      if (path.endsWith('/mpt_character_links_read_v1'))
        return Response.json({
          schema: 1,
          guild: 'moulaplanner-1549887981014360166',
          links: [
            {
              discordId: registrations[0].discord_user_id,
              guid: 'Player-1',
              realm: 'Test',
              class: 'WARRIOR',
              status: 'active',
              revision: head,
            },
          ],
        });
      if (path.endsWith('/mpt_directory_v1')) return Response.json({ members: {} });
      if (body.section_ === 'COMPOSITION' && changed) {
        changed = false;
        return Response.json({ status: 'SNAPSHOT_CHANGED' });
      }
      return Response.json({
        status: 'OK',
        token: 'coherent',
        throughSequence: '1',
        sourceBasis: { ...basis, resolutionHead: head },
        nextKey: null,
        documents:
          body.section_ === 'REGISTRATIONS'
            ? registrations
            : body.section_ === 'RESOLUTIONS'
              ? [
                  {
                    registration_id: registrations[0].id,
                    character_id: char,
                    eligibility: 'PROVISIONAL',
                    link_revision: head,
                  },
                ]
              : [],
      });
    },
  );
  const initial = await api.detail(EVENT);
  assert.equal(initial.bindingsVersion, 1);
  assert.equal(initial.players[0].characterId, character);
  await api.detail(EVENT);
  assert.equal(registryReads, 1);
  head = '2';
  char = 'cccccccc-cccc-4ccc-8ccc-000000000002';
  changed = true;
  assert.equal((await api.detail(EVENT)).players[0].characterId, char);
  assert.equal(registryReads, 2);
  api.reset();
  await api.detail(EVENT);
  assert.equal(registryReads, 3);
});

test('known archive Loot contention has a short independent pause and leaves composition requests available',async()=>{const api=new Api('https://unit.invalid','public',async()=>'token',async(url)=>url.toString().includes('moula-archive-loot')?new Response('{"status":"LOOT_BUSY"}',{status:429}):Response.json({status:'OK'}));await assert.rejects(api.call('/functions/v1/moula-archive-loot',{}));assert.equal(api.pauseUntil,0);assert.ok(api.pauses.get('archive-loot')!<Date.now()+6000);await api.call('/functions/v1/other',{});});
