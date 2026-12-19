import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sign, createHash, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { canonical } from '../../src/domain.ts';
import {
  OWNER,
  SESSION,
  EVENT,
  OTHER,
  COMP,
  DID,
  profile,
  user,
  permissions,
  basis,
  registrations,
  eventRows,
  compositions,
  catalogue,
} from '../fixtures.ts';
const PROJECT = 'itwmcneyryrnaoqnsvdk',
  GUILD = '1549887981014360166';
export async function setup(
  page: Page,
  opts: {
    role?: string;
    signedOut?: boolean;
    rateLimit?: boolean;
    conflict?: boolean;
    slow?: number;
    dropAck?: boolean;
    pendingSpec?: boolean;
    shuffledRaids?: boolean;
    existingSpecChange?: boolean;
  } = {},
) {
  const calls: { name: string; body: any }[] = [],
    model = {
      regs: structuredClone(registrations),
      events: structuredClone(eventRows),
      comps: structuredClone(compositions),
      receipts: [] as any[],
      writes: 0,
      acks: new Map<string, any>(),
      dropped: false,
      limited: false,
      sequence: 20,
    };
  if (opts.existingSpecChange) {
    const r = model.regs[0];
    r.comps_spec_change = {
      schema: 1,
      classCode: 'WARRIOR',
      originalSpec: 'Protection',
      currentSpec: 'Fury',
    } as any;
    r.specs = [{ raw: 'Fury' }];
  }
  if (opts.shuffledRaids) {
    model.comps = [10, 20, 40].flatMap((format) =>
      [1, 3, 2, 0].map((i) => ({
        ...structuredClone(compositions[0]),
        id: 'dddddddd-dddd-4ddd-8ddd-' + String(format * 10 + i).padStart(12, '0'),
        name: 'RAID ' + String.fromCharCode(65 + i),
        format,
        content: {
          slots: i === 0 ? structuredClone(compositions[0].content.slots) : [],
          roleOverrides: [],
        },
      })),
    );
  }
  const encode = (x: any) => Buffer.from(JSON.stringify(x)).toString('base64url'),
    jwt =
      encode({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      encode({
        sub: OWNER,
        aud: 'authenticated',
        role: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
        session_id: SESSION,
      }) +
      '.test_signature_for_synthetic_session';
  if (!opts.signedOut)
    await page.addInitScript(
      ({ token, user }) => {
        localStorage.setItem(
          'sb-itwmcneyryrnaoqnsvdk-auth-token',
          JSON.stringify({
            access_token: token,
            refresh_token: 'synthetic-refresh-only',
            token_type: 'bearer',
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user,
          }),
        );
      },
      { token: jwt, user },
    );
  const signed = (contract: string, extra: any) => {
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
      expiry = new Date(Date.now() + 600000).toISOString().replace(/\.\d+Z$/, 'Z'),
      id = randomUUID(),
      sequence = String(++model.sequence);
    const d = {
      contract,
      project: PROJECT,
      guildId: GUILD,
      configRevision: '1',
      publicationSequence: sequence,
      publicationId: id,
      recipientUserId: OWNER,
      discordUserId: DID,
      sourceId: profile.sourceId,
      actorGuid: profile.guid,
      realm: profile.realm,
      issuedAt: now,
      expiresAt: expiry,
      ...extra,
    };
    const json = canonical(d),
      payload = [
        contract === 'MPREG_STAFF_V7' ? 'MPREG_STAFF1' : 'MPEVENT1',
        PROJECT,
        GUILD,
        '1',
        sequence,
        id,
        OWNER,
        profile.sourceId,
        now,
        expiry,
        createHash('sha256').update(json).digest('hex'),
      ].join('\n');
    const signature = sign(
      'RSA-SHA256',
      Buffer.from(payload),
      readFileSync(resolve('../Build/WebappE2E/private-test.pem')),
    ).toString('hex');
    return { json, proof: { schema: 1, kid: 'web-e2e-only', payload, signature } };
  };
  await page.route('https://' + PROJECT + '.supabase.co/**', async (route) => {
    const request = route.request(),
      name = new URL(request.url()).pathname.split('/').pop()!,
      body = request.postDataJSON() || {};
    calls.push({ name, body });
    const ok = (v: any, status = 200, headers: any = {}) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:5173',
          'access-control-allow-headers': 'authorization,apikey,content-type,x-client-info',
          'access-control-allow-methods': 'GET,POST,OPTIONS',
          'access-control-expose-headers': 'Retry-After',
          ...headers,
        },
        body: JSON.stringify(v),
      });
    if (request.method() === 'OPTIONS') return ok({});
    if (name === 'authorize') return route.abort();
    if (name === 'logout') return ok({});
    if (name === 'user') return ok(user);
    if (name === 'mpd_web_session_v1')
      return ok({
        schema: 1,
        role: opts.role || 'STAFF',
        permissions: opts.role === 'MEMBER' ? [] : permissions,
        policyRevision: '1',
      });
    if (name === 'mpd_web_bootstrap_v1')
      return ok({
        schema: 1,
        profile,
        expiresAt: new Date(Date.now() + 600000).toISOString(),
        configRevision: '1',
      });
    if (name === 'mpd_web_snapshot_v1' || name === 'event_snapshot_v1') {
      const docs =
        body.section_ === 'INDEX'
          ? model.events
          : body.section_ === 'REGISTRATIONS'
            ? model.regs.map((r) => ({
                ...r,
                event_id: body.e,
                id: body.e === OTHER ? r.id.replace('aaaaaaaa', 'bbbbbbbb') : r.id,
              }))
            : model.comps.filter((c) => c.event_id === body.e);
      // Reproduce the deployed legacy wrapper defect: the native registration
      // reader must be used or a confirmed trace disappears on the next read.
      const wireDocs =
        name === 'mpd_web_snapshot_v1' && body.section_ === 'REGISTRATIONS'
          ? docs.map((r: any) =>
              r.comps_spec_change
                ? { ...r, comps_spec_change: { originalSpec: r.specs[0]?.raw, revision: '1' } }
                : r,
            )
          : docs;
      return ok({
        status: 'OK',
        documents: wireDocs,
        sourceBasis: basis,
        token: 'a'.repeat(64),
        throughSequence: '10',
        nextKey: null,
      });
    }
    if (name === 'mpt_directory_v1')
      return ok({
        schema: 1,
        guild: GUILD,
        revision: '1',
        members: Object.fromEntries(
          registrations.map((r) => [
            r.discord_user_id,
            { id: r.discord_user_id, username: r.name, status: 'active' },
          ]),
        ),
      });
    if (name === 'event_delta_v1') return ok({ status: 'OK', entries: [], throughSequence: '10' });
    if (name === 'event_comps_apply_v1') {
      if (model.acks.has(body.op.operationId)) return ok(model.acks.get(body.op.operationId));
      if (opts.rateLimit && !model.limited) {
        model.limited = true;
        return ok({ code: 'RATE_LIMIT' }, 429, { 'retry-after': '2' });
      }
      if (opts.slow) await new Promise((r) => setTimeout(r, opts.slow));
      if (opts.conflict) return ok({ status: 'REVISION_CONFLICT' });
      const op = body.op,
        c = op.command,
        prior = model.comps.find((x) => x.id === c.compositionId);
      const rev = String(Number(prior?.revision || 0) + 1);
      if (prior) {
        prior.revision = rev;
        prior.content = { slots: c.slots, roleOverrides: c.roleOverrides };
      } else
        model.comps.push({
          id: c.compositionId,
          event_id: c.eventId,
          name: c.name,
          format: c.format,
          revision: rev,
          origin_key: c.originKey,
          content: { slots: c.slots, roleOverrides: c.roleOverrides },
        });
      model.writes++;
      const ack = {
        status: 'ACK',
        revision: rev,
        operationId: op.operationId,
        compositionId: c.compositionId,
        guildId: GUILD,
        actor: OWNER,
        intentHash: c.intentHash,
        clientRevision: c.clientRevision,
        sourceBasis: basis,
        requestDigest: createHash('sha256').update(canonical(op)).digest('hex'),
      };
      model.acks.set(op.operationId, ack);
      if (opts.dropAck && !model.dropped) {
        model.dropped = true;
        return route.abort();
      }
      return ok(ack);
    }
    if (name === 'moula-event-lifecycle') {
      if (body.action === 'COMMAND') {
        const i = body.intent;
        model.receipts.push({
          operationId: i.operationId,
          eventId: i.eventId,
          actor: OWNER,
          intentHash: body.intentHash,
          clientRevision: i.clientRevision,
          kind: i.kind,
          status: 'ACK',
        });
      }
      return ok(
        signed('MPEVENT_LIFECYCLE_V3', {
          canCreate: true,
          canModify: true,
          canDelete: true,
          leaderDiscordId: DID,
          catalogue,
          instances: [],
          channels: [],
          events: model.events.map((e) => ({
            eventId: e.id,
            revision: e.revision,
            canModify: true,
            canDelete: true,
            modify: {
              contract: 'MPEVENT_MODIFY_BASE_V1',
              eventId: e.id,
              revision: e.revision,
              title: e.title,
              description: e.source_document.event.description,
              startsAt: e.start_at,
              capacity: 40,
              channelId: DID,
              templateId: 'wowforever2',
              leaderDiscordId: DID,
              raidSnapshots: [{ id: catalogue.raids[0].id }],
              registrationIds: [],
              baseDigest: 'b'.repeat(64),
            },
          })),
          receipts: opts.pendingSpec
            ? model.receipts.filter((r) => r.kind !== 'STATUS')
            : model.receipts,
        }),
      );
    }
    if (name === 'moula-registration-staff') {
      if (body.action === 'COMMAND') {
        const i = body.intent;
        model.receipts.push({
          operationId: i.operationId,
          eventId: i.eventId,
          registrationId: i.registrationId ?? null,
          targetStatus: i.targetStatus ?? null,
          actor: OWNER,
          intentHash: body.intentHash,
          clientRevision: i.clientRevision,
          kind: i.kind,
          status: 'ACK',
        });
        if (i.contract === 'MPCOMPS_SPEC_OP_V1') {
          const r = model.regs.find((r) => r.id === i.registrationId)!;
          r.comps_spec_change = {
            schema: 1,
            classCode: r.class_code,
            originalSpec: r.comps_spec_change ? r.comps_spec_change.originalSpec : r.specs[0].raw,
            currentSpec: i.specName,
          } as any;
          r.specs = [{ raw: i.specName }];
        }
      }
      return ok(
        signed('MPREG_STAFF_V7', {
          providerWritesEnabled: true,
          staffAccess: { role: 'STAFF' },
          events: model.events.map((e) => ({
            eventId: e.id,
            archive: { canArchive: true, revision: '0' },
          })),
          receipts: opts.pendingSpec
            ? model.receipts.filter((r) => r.kind !== 'STATUS')
            : model.receipts,
        }),
      );
    }
    if (name === 'moula-comps-publish')
      return ok({
        status: 'ACK',
        operationId: body.operationId,
        channelId: body.expectedChannelId || '1549887982423777358',
        pngSha256: body.pngSha256,
        messageId: '123456789012345679',
      });
    throw Error('Unexpected mocked API request: ' + name);
  });
  await page.route('https://discord.com/**', (r) => r.abort());
  await page.goto('/');
  return { calls, model };
}
