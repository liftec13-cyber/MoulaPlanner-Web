import { TRUST } from './public-trust.ts';
import { canonical, digest, UUID } from './domain.ts';
import { GUILD, PROJECT } from './config.ts';
import type { Json } from './types.ts';
export { parseDiscord, compositionLabel, rowKey, importIdentity } from './rcloot-core.mjs';
export type { RCLootRow } from './rcloot-core.mjs';
export async function verifyLoot(
  pkg: Json,
  owner: string,
  eventId: string,
  requestId: string,
  action: string,
  trust = TRUST,
): Promise<Json> {
  const raw = pkg?.json,
    p = pkg?.proof;
  if (
    typeof raw !== 'string' ||
    new TextEncoder().encode(raw).length > 1048576 ||
    !p ||
    p.schema !== 1 ||
    p.kid !== trust.kid ||
    typeof p.payload !== 'string' ||
    p.payload.length > 2048 ||
    !/^[a-f0-9]{512}$/.test(p.signature || '')
  )
    throw Error('Réponse Loot non vérifiée.');
  const l = p.payload.split('\n');
  if (
    l.length !== 9 ||
    l[0] !== 'MPARCHIVELOOT1' ||
    l[1] !== PROJECT ||
    l[2] !== GUILD ||
    l[3] !== owner ||
    l[4] !== eventId ||
    l[5] !== requestId ||
    l[8] !== (await digest(raw))
  )
    throw Error('La réponse Loot ne correspond pas à cette demande.');
  const issued = Date.parse(l[6]),
    expires = Date.parse(l[7]);
  if (
    !Number.isFinite(issued) ||
    !Number.isFinite(expires) ||
    issued > Date.now() + 120000 ||
    expires <= Date.now() ||
    expires <= issued ||
    expires - issued > 180000
  )
    throw Error('La réponse Loot a expiré.');
  const hex = (v: string) => Uint8Array.from(v.match(/../g)!, (x) => parseInt(x, 16));
  const base64 = (b: Uint8Array) =>
    btoa(String.fromCharCode(...b))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '');
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: base64(hex(trust.modulus)), e: 'AQAB', alg: 'RS256', ext: true },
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
    throw Error('Signature Loot invalide.');
  const d = JSON.parse(raw);
  if (
    canonical(d) !== raw ||
    d.contract !== 'MPARCHIVE_RCLOOT_V1' ||
    d.project !== PROJECT ||
    d.guildId !== GUILD ||
    d.recipientUserId !== owner ||
    d.eventId !== eventId ||
    d.requestId !== requestId ||
    d.action !== action ||
    d.issuedAt !== l[6] ||
    d.expiresAt !== l[7] ||
    typeof d.canImport !== 'boolean' ||
    !/^[1-9][0-9]{0,17}$/.test(d.archiveRevision) ||
    !/^\d{1,18}:\d{1,18}$/.test(d.revision) ||
    typeof d.unchanged !== 'boolean'
  )
    throw Error('Données Loot invalides.');
  if (!d.unchanged) {
    if (
      !Array.isArray(d.compositions) ||
      d.compositions.length > 78 ||
      !Array.isArray(d.batches) ||
      d.batches.length > 1000
    )
      throw Error('Liste Loot invalide.');
    const ids = new Set<string>();
    for (const c of d.compositions) {
      if (
        !UUID.test(c.id) ||
        ids.has(c.id) ||
        ![10, 20, 40].includes(c.format) ||
        typeof c.name !== 'string' ||
        !c.name ||
        c.name.length > 128
      )
        throw Error('Composition Loot invalide.');
      ids.add(c.id);
    }
    let total = 0;
    const batches = new Set<string>();
    for (const b of d.batches) {
      if (
        !UUID.test(b.id) ||
        batches.has(b.id) ||
        !ids.has(b.compositionId) ||
        !Number.isFinite(Date.parse(b.importedAt)) ||
        !/^[a-f0-9]{64}$/.test(b.sourceHash) ||
        !Array.isArray(b.awards) ||
        b.awards.length < 1
      )
        throw Error('Import Loot invalide.');
      batches.add(b.id);
      for (const r of b.awards) {
        if (
          ++total > 1000 ||
          typeof r.id !== 'string' ||
          r.id.length > 64 ||
          !Number.isInteger(r.itemId) ||
          r.itemId < 1 ||
          r.itemId > 2147483647 ||
          typeof r.itemName !== 'string' ||
          r.itemName.length > 256 ||
          !r.itemName ||
          typeof r.recipientName !== 'string' ||
          !r.recipientName ||
          r.recipientName.length > 128 ||
          typeof r.reason !== 'string' ||
          !r.reason ||
          r.reason.length > 128 ||
          r.disenchant !== /^disenchant$/i.test(r.reason) ||
          (r.classCode !== null &&
            ![
              'WARRIOR',
              'PALADIN',
              'HUNTER',
              'ROGUE',
              'PRIEST',
              'SHAMAN',
              'MAGE',
              'WARLOCK',
              'DRUID',
            ].includes(r.classCode))
        )
          throw Error('Attribution Loot invalide.');
      }
    }
  }
  if (
    action === 'IMPORT' &&
    (!d.receipt ||
      d.receipt.operationId !== requestId ||
      !UUID.test(d.receipt.batchId) ||
      !/^[a-f0-9]{64}$/.test(d.receipt.sourceHash) ||
      typeof d.receipt.duplicate !== 'boolean' ||
      !Number.isInteger(d.receipt.added) ||
      d.receipt.added < 0 ||
      d.receipt.added > 1000)
  )
    throw Error('Confirmation de l’import invalide.');
  return d;
}
