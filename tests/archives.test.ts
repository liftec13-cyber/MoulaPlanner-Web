import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash, randomUUID } from 'node:crypto';
import {
  ArchiveReader,
  normalizeArchive,
  archivedReserve,
  verifyArchiveProjection,
} from '../src/archives.ts';
import { canonical } from '../src/domain.ts';
import { archiveFixture, ARCHIVE } from './archive-fixtures.ts';

test('frozen registration, composition and loot names never use the current roster', () => {
  const raid = normalizeArchive(archiveFixture());
  assert.equal(raid.participants[0].name, 'Frozen Arden');
  assert.equal(raid.compositions[0].slots[0].player.name, 'Frozen Arden');
  assert.equal(raid.loot[0].itemName, 'Frozen Sword');
  assert.equal(raid.phases[0].name, 'Phase 1');
  assert.equal(raid.attendance, 8);
  assert.equal(raid.duration, 7200);
});
test('archived reserves exclude every occupied raid of the same format', () => {
  const raid = normalizeArchive(archiveFixture());
  assert.deepEqual(
    archivedReserve(raid, 20).map((p) => p.name),
    ['Frozen Veyra', 'Frozen Borin', 'Frozen Eryn', 'Frozen Kael'],
  );
  assert.equal(archivedReserve(raid, 10).length, 12);
  const forty = { ...raid.compositions[0], format: 40 as const, id: 'forty' };
  raid.compositions.push(forty, { ...raid.compositions[1], format: 40, id: 'forty-b' });
  assert.equal(archivedReserve(raid, 40).length, 4);
});
test('malformed frozen positions and foreign archive scope fail closed', () => {
  const doc = archiveFixture();
  doc.officialCompositions[0].slots.push(doc.officialCompositions[0].slots[0]);
  assert.throws(() => normalizeArchive(doc));
  const other = archiveFixture();
  other.officialCompositions[0].eventId = randomUUID();
  assert.throws(() => normalizeArchive(other));
  const stale = archiveFixture();
  stale.archiveDetails.archiveRevision = '99';
  assert.throws(() => normalizeArchive(stale));
});
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = keys.publicKey.export({ format: 'jwk' });
const trust = { kid: 'unit-archive', modulus: Buffer.from(jwk.n!, 'base64url').toString('hex') };
function bundle(source: any, view = 'EVENT', eventId: string | null = ARCHIVE) {
  const issuedAt = new Date().toISOString(),
    expiresAt = new Date(Date.now() + 3600000).toISOString();
  const d = {
    contract: 'MPRAID_MPT_V1',
    project: 'itwmcneyryrnaoqnsvdk',
    guildId: '1549887981014360166',
    configRevision: '1',
    publicationSequence: '100',
    publicationId: randomUUID(),
    view,
    eventId,
    issuedAt,
    expiresAt,
    ...source,
  };
  const json = canonical(d),
    root = createHash('sha256').update(json).digest('hex');
  const payload = [
    'MPEVT1',
    d.project,
    d.guildId,
    '1',
    '100',
    d.publicationId,
    view,
    eventId || '-',
    issuedAt,
    expiresAt,
    root,
  ].join('\n');
  const proof = {
    schema: 1,
    kid: trust.kid,
    payload,
    signature: sign('RSA-SHA256', Buffer.from(payload), keys.privateKey).toString('hex'),
  };
  return { json, proof, root, doc: d };
}
test('native archive signature binds project, guild, catalogue, view and event', async () => {
  const pkg = bundle(archiveFixture());
  assert.equal((await verifyArchiveProjection(pkg, '1', 'EVENT', ARCHIVE, trust)).eventId, ARCHIVE);
  await assert.rejects(verifyArchiveProjection(pkg, '2', 'EVENT', ARCHIVE, trust));
  await assert.rejects(verifyArchiveProjection(pkg, '1', 'INDEX', null, trust));
  await assert.rejects(
    verifyArchiveProjection(
      { ...pkg, json: pkg.json.replace('Frozen Hyjal', 'altered title') },
      '1',
      'EVENT',
      ARCHIVE,
      trust,
    ),
  );
  await assert.rejects(
    verifyArchiveProjection(
      { ...pkg, proof: { ...pkg.proof, signature: '00'.repeat(256) } },
      '1',
      'EVENT',
      ARCHIVE,
      trust,
    ),
  );
});
test('paged native archives are verified and unchanged publications are reused', async () => {
  const doc = archiveFixture();
  doc.events[0].description = 'Large UTF-8 snapshot 😀 '.repeat(2000);
  const detail = bundle(doc);
  const index = bundle(
    {
      events: [
        {
          ...doc.events[0],
          detailPublicationId: detail.doc.publicationId,
          detailSha256: detail.root,
        },
      ],
      participants: [],
    },
    'INDEX',
    null,
  );
  const packages = new Map([
    [index.doc.publicationId, index],
    [detail.doc.publicationId, detail],
  ]);
  let pages = 0,
    heads = 0;
  const rpc = async (name: string, body: any) => {
    if (name === 'event_projection_head_v1') {
      heads++;
      return {
        status: 'OK',
        kid: trust.kid,
        publicationId: index.doc.publicationId,
        sequence: '100',
      };
    }
    pages++;
    const p = packages.get(body.publication_)!;
    const bytes = Buffer.from(p.json),
      part = bytes.subarray(body.offset_, body.offset_ + body.n),
      next = body.offset_ + part.length;
    return {
      status: 'OK',
      publicationId: body.publication_,
      offset: body.offset_,
      totalBytes: bytes.length,
      rootSha256: p.root,
      proof: p.proof,
      chunkBase64: part.toString('base64'),
      nextOffset: next < bytes.length ? next : null,
    };
  };
  const reader = new ArchiveReader(rpc, () => '1', trust);
  assert.equal((await reader.read())[0].participants.length, 12);
  const before = pages;
  assert.ok(pages >= 3);
  await reader.read();
  assert.equal(pages, before);
  assert.equal(heads, 2);
});
test('a late archive head is discarded after account reset', async () => {
  let finish!: (v: any) => void;
  const reader = new ArchiveReader(
    async () =>
      new Promise((r) => {
        finish = r;
      }),
    () => '1',
    trust,
  );
  const request = reader.read();
  reader.clear();
  finish({ status: 'EMPTY' });
  await assert.rejects(request);
  assert.equal(reader.cache.size, 0);
});
