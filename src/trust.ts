import { TRUST } from './public-trust.ts';
import { GUILD, PROJECT } from './config.ts';
import { canonical, digest, UUID } from './domain.ts';
import type { Json } from './types.ts';
export interface Binding {
  owner: string;
  profile: Json;
  config: string;
  discord: string;
}
const hex = (s: string) => {
  if (!/^(?:[a-f0-9]{2})+$/.test(s)) throw Error('Invalid proof');
  return Uint8Array.from(s.match(/../g)!, (x) => parseInt(x, 16));
};
const b64 = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
export async function verifyDocument(
  pkg: Json,
  contract: string,
  b: Binding,
  trust = TRUST,
): Promise<Json> {
  const raw = pkg.json,
    p = pkg.proof;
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
    throw Error('Invalid signed authority');
  const l = p.payload.split('\n'),
    prefix = contract === 'MPREG_STAFF_V7' ? 'MPREG_STAFF1' : 'MPEVENT1';
  if (
    l.length !== 11 ||
    l[0] !== prefix ||
    l[1] !== PROJECT ||
    l[2] !== GUILD ||
    l[3] !== b.config ||
    l[6] !== b.owner ||
    l[7] !== b.profile.sourceId ||
    !/^\d+$/.test(l[4]) ||
    !UUID.test(l[5]) ||
    l[10] !== (await digest(raw))
  )
    throw Error('Signed authority does not match this session');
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
    throw Error('Signed authority expired');
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: b64(hex(trust.modulus)), e: 'AQAB', alg: 'RS256', ext: true },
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
    throw Error('Invalid server signature');
  const d = JSON.parse(raw);
  if (
    canonical(d) !== raw ||
    d.contract !== contract ||
    d.project !== l[1] ||
    d.guildId !== l[2] ||
    d.configRevision !== l[3] ||
    d.publicationSequence !== l[4] ||
    d.publicationId !== l[5] ||
    d.recipientUserId !== b.owner ||
    d.sourceId !== l[7] ||
    d.actorGuid !== b.profile.guid ||
    d.realm?.toLowerCase() !== b.profile.realm.toLowerCase() ||
    d.issuedAt !== l[8] ||
    d.expiresAt !== l[9] ||
    (contract === 'MPREG_STAFF_V7' && d.discordUserId !== b.discord)
  )
    throw Error('Invalid signed document binding');
  return d;
}
