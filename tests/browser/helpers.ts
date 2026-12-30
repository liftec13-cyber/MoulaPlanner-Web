import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sign, createHash, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { canonical } from '../../src/domain.ts';
import { initialArchives, archiveFixture, PHASE2 } from '../archive-fixtures.ts';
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
    linkedCharacters?: boolean;
    rejectBindings?: boolean;
    otherRejection?: boolean;
    role?: string;
    signedOut?: boolean;
    rateLimit?: boolean;
    conflict?: boolean;
    changingConflicts?: boolean;
    slow?: number;
    dropAck?: boolean;
    pendingSpec?: boolean;
    shuffledRaids?: boolean;
    existingSpecChange?: boolean;
    badArchiveSignature?: boolean;
    noteReadDenied?: boolean;
    noteWriteDenied?: boolean;
    rejectNoteOnce?: boolean;
    strictStaffReads?: boolean;
    limitStaffStateOnce?: boolean;
    limitStaffReceiptOnce?: boolean;
    staffUnavailable?: boolean;
    badPublishMessageHash?: boolean;
    eventCreateUnavailableOnce?: boolean;
    eventCreateUnavailableAlways?: boolean;
    pendingEventReceipt?: boolean;
    rejectEventDocumentOnce?: boolean;
  } = {},
) {
  const calls: { name: string; body: any }[] = [],
    model = {
      basis: structuredClone(basis),
      deltaChanged: false,
      refused: new Map<string, any>(),
      regs: structuredClone(registrations),
      bindings: new Map(
        registrations.map((r, i) => [
          r.id,
          opts.linkedCharacters
            ? 'cccccccc-cccc-4ccc-8ccc-' + String(i + 1).padStart(12, '0')
            : null,
        ]),
      ),
      linkRevision: '1',
      linksActive: true,
      events: structuredClone(eventRows),
      comps: structuredClone(compositions),
      receipts: [] as any[],
      writes: 0,
      acks: new Map<string, any>(),
      dropped: false,
      limited: false,
      sequence: 20,
      eventCreateRejected: false,
      eventCreateEffects: 0,
      archives: initialArchives(),
      archivesVersion: 1,
      rejectedNote: false,
      archiveReadDenied: false,
      staffStateAt: 0,
      staffStateVersion: 0,
      staffStateLimited: false,
      staffReceiptLimited: false,
      notes: new Map(
        initialArchives().map((r) => [
          r.eventId,
          {
            revision: '1',
            text: 'Private staff instruction',
            archiveRevision: '3',
            updatedAt: '2026-12-12T19:00:00Z',
            canWrite: true,
          },
        ]),
      ),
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
  const projectionPackages = new Map<string, any>();
  let projectionVersion = 0,
    projectionHead: any = null;
  const buildProjection = (source: any, view: string, eventId: string | null) => {
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const expiry = new Date(Date.now() + 3600000).toISOString().replace(/\.\d+Z$/, 'Z');
    const id = randomUUID();
    const d = {
      contract: 'MPRAID_MPT_V1',
      project: PROJECT,
      guildId: GUILD,
      configRevision: '1',
      publicationSequence: String(100 + model.archivesVersion),
      publicationId: id,
      view,
      eventId,
      issuedAt: now,
      expiresAt: expiry,
      ...source,
    };
    const raw = canonical(d),
      root = createHash('sha256').update(raw).digest('hex');
    const payload = [
      'MPEVT1',
      PROJECT,
      GUILD,
      '1',
      d.publicationSequence,
      id,
      view,
      eventId || '-',
      now,
      expiry,
      root,
    ].join('\n');
    let signature = sign(
      'RSA-SHA256',
      Buffer.from(payload),
      readFileSync(resolve('../Build/WebappE2E/private-test.pem')),
    ).toString('hex');
    if (opts.badArchiveSignature)
      signature = (signature.startsWith('00') ? '11' : '00') + signature.slice(2);
    const pkg = {
      doc: d,
      bytes: Buffer.from(raw),
      root,
      proof: { schema: 1, kid: 'web-e2e-only', payload, signature },
    };
    projectionPackages.set(id, pkg);
    return pkg;
  };
  const updateProjection = () => {
    if (projectionVersion === model.archivesVersion) return;
    const refs = model.archives.map((doc) => {
      const pkg = buildProjection(doc, 'EVENT', doc.eventId);
      return {
        ...doc.events[0],
        detailPublicationId: pkg.doc.publicationId,
        detailSha256: pkg.root,
      };
    });
    projectionHead = buildProjection(
      { events: refs, participants: [], officialCompositions: [] },
      'INDEX',
      null,
    );
    projectionVersion = model.archivesVersion;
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
    if (name === 'event_projection_head_v1') {
      if (model.archiveReadDenied) return ok({ code: 'ACCESS_DENIED' }, 403);
      updateProjection();
      return ok({
        status: 'OK',
        publicationId: projectionHead.doc.publicationId,
        sequence: projectionHead.doc.publicationSequence,
        kid: 'web-e2e-only',
      });
    }
    if (name === 'event_projection_v1') {
      const pkg = projectionPackages.get(body.publication_);
      if (!pkg) throw Error('Unknown fixture publication');
      const chunk = pkg.bytes.subarray(
        body.offset_,
        Math.min(pkg.bytes.length, body.offset_ + body.n),
      );
      return ok({
        status: 'OK',
        publicationId: body.publication_,
        offset: body.offset_,
        totalBytes: pkg.bytes.length,
        rootSha256: pkg.root,
        proof: pkg.proof,
        chunkBase64: chunk.toString('base64'),
        nextOffset:
          body.offset_ + chunk.length < pkg.bytes.length ? body.offset_ + chunk.length : null,
      });
    }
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
            : body.section_ === 'RESOLUTIONS'
              ? model.regs
                  .filter((r) => model.bindings.get(r.id))
                  .map((r) => ({
                    id: r.id,
                    event_id: body.e,
                    registration_id: body.e === OTHER ? r.id.replace('aaaaaaaa', 'bbbbbbbb') : r.id,
                    character_id: model.bindings.get(r.id),
                    eligibility: 'PROVISIONAL',
                    link_revision: model.linkRevision,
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
        sourceBasis: opts.linkedCharacters
          ? {
              ...model.basis,
              resolutionHead: '2' + model.linkRevision + (model.linksActive ? '1' : '0'),
            }
          : model.basis,
        token: 'a'.repeat(64),
        throughSequence: '10',
        nextKey: null,
      });
    }
    if (name === 'prof_characters_v1')
      return ok({
        schema: 1,
        characters: model.regs
          .filter((r) => model.bindings.get(r.id))
          .map((r) => ({
            id: model.bindings.get(r.id),
            guid: 'Player-Test-' + r.id,
            realm: 'TestRealm',
            class: r.class_code,
            name: r.name,
          })),
        next: null,
      });
    if (name === 'mpt_character_links_read_v1')
      return ok({
        schema: 1,
        guild: 'moulaplanner-' + GUILD,
        revision: model.linkRevision,
        links: model.regs
          .filter((r) => model.bindings.get(r.id))
          .map((r) => ({
            guid: 'Player-Test-' + r.id,
            realm: 'TestRealm',
            class: r.class_code,
            discordId: r.discord_user_id,
            revision: model.linkRevision,
            status: model.linksActive ? 'active' : 'revoked',
          })),
      });
    if (name === 'mpt_directory_v1')
      return ok({
        schema: 1,
        guild: GUILD,
        revision: '1',
        members: Object.fromEntries(
          model.regs.map((r) => [
            r.discord_user_id,
            { id: r.discord_user_id, username: r.name, status: 'active' },
          ]),
        ),
      });
    if (name === 'event_delta_v1')
      return ok({
        status: 'OK',
        entries: model.deltaChanged ? [{ sequence: '11' }] : [],
        throughSequence: model.deltaChanged ? '11' : '10',
      });
    if (name === 'event_comps_apply_v1') {
      if (model.acks.has(body.op.operationId)) return ok(model.acks.get(body.op.operationId));
      if (model.refused.has(body.op.operationId)) return ok(model.refused.get(body.op.operationId));
      if (opts.rateLimit && !model.limited) {
        model.limited = true;
        return ok({ code: 'RATE_LIMIT' }, 429, { 'retry-after': '2' });
      }
      if (opts.slow) await new Promise((r) => setTimeout(r, opts.slow));
      if (opts.conflict) {
        if (opts.changingConflicts) {
          const current = model.comps.find((c) => c.id === body.op.command.compositionId);
          if (current) current.revision = String(Number(current.revision) + 1);
        }
        return ok({ status: 'REVISION_CONFLICT' });
      }
      const op = body.op,
        c = op.command,
        prior = model.comps.find((x) => x.id === c.compositionId);
      if (opts.otherRejection) return ok({ code: 'P0001', message: 'INVALID_BODY' }, 400);
      if (opts.rejectBindings) return ok({ code: 'P0001', message: 'RESOLUTION_CHANGED' }, 400);
      if (
        c.sourceBasis.sourceHead !== model.basis.sourceHead ||
        c.sourceBasis.configRevision !== model.basis.configRevision
      ) {
        const result = { status: 'SOURCE_CHANGED' };
        model.refused.set(op.operationId, result);
        return ok(result);
      }
      if (op.expectedRevision !== (prior?.revision || '0')) {
        const result = { status: 'REVISION_CONFLICT' };
        model.refused.set(op.operationId, result);
        return ok(result);
      }
      if (opts.linkedCharacters && c.kind !== 'DELETE') {
        const bad = c.slots.some((slot: any) => {
          const id = slot.registrationId.replace('bbbbbbbb', 'aaaaaaaa');
          return slot.characterId !== (model.linksActive ? model.bindings.get(id) || null : null);
        });
        if (bad) return ok({ code: 'P0001', message: 'RESOLUTION_CHANGED' }, 400);
      }
      const rev = String(Number(prior?.revision || 0) + 1);
      if (c.kind === 'DELETE') {
        if (!prior) return ok({ status: 'COMPOSITION_NOT_FOUND' }, 404);
        prior.revision = rev;
        prior.content = { ...prior.content, deleted: true } as any;
      } else if (prior) {
        prior.revision = rev;
        prior.content = {
          slots: structuredClone(c.slots),
          roleOverrides: structuredClone(c.roleOverrides),
        };
      } else
        model.comps.push({
          id: c.compositionId,
          event_id: c.eventId,
          name: c.name,
          format: c.format,
          revision: rev,
          origin_key: c.originKey,
          content: {
            slots: structuredClone(c.slots),
            roleOverrides: structuredClone(c.roleOverrides),
          },
        });
      model.writes++;
      const ack = {
        status: 'ACK',
        revision: rev,
        operationId: op.operationId,
        compositionId: c.compositionId,
        guildId: GUILD,
        actor: OWNER,
        intentHash: c.intentHash ?? null,
        clientRevision: c.clientRevision ?? null,
        operationKind: c.kind,
        sourceBasis: { ...model.basis },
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
        if (
          i.kind === 'CREATE_EVENT' &&
          (opts.eventCreateUnavailableAlways ||
            (opts.eventCreateUnavailableOnce && !model.eventCreateRejected))
        ) {
          model.eventCreateRejected = true;
          return ok({ status: 'EVENT_REQUEST_UNAVAILABLE' }, 503);
        }
        // Match the revised SQL bound instead of accepting any web revision.
        if (!/^[1-9][0-9]{0,9}$/.test(i.clientRevision) || Number(i.clientRevision) > 2147483646)
          return ok({ status: 'EVENT_REQUEST_UNAVAILABLE' }, 503);
        const prior = model.receipts.find((r) => r.operationId === i.operationId);
        if (!prior) {
          const rejectedDocument =
            i.kind === 'CREATE_EVENT' &&
            (!/^🗓️[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*$/u.test(i.document.channelName) ||
              i.document.channelName !== i.document.channelName.toLowerCase() ||
              (opts.rejectEventDocumentOnce && !model.eventCreateRejected));
          if (rejectedDocument) model.eventCreateRejected = true;
          else if (i.kind === 'CREATE_EVENT') model.eventCreateEffects++;
          model.receipts.push({
            operationId: i.operationId,
            eventId: i.eventId,
            actor: OWNER,
            intentHash: body.intentHash,
            clientRevision: i.clientRevision,
            kind: i.kind,
            status: rejectedDocument
              ? 'FAILED'
              : opts.pendingEventReceipt && i.kind === 'CREATE_EVENT'
                ? 'PENDING'
                : 'ACK',
            ...(rejectedDocument ? { reason: 'EVENT_DOCUMENT_INVALID' } : {}),
          });
        } else if (prior.intentHash !== body.intentHash) {
          return ok({ status: 'EVENT_UUID_REUSED' }, 400);
        }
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
      if (body.action === 'STATE') {
        if (opts.staffUnavailable) return ok({ status: 'UNAVAILABLE' }, 503);
        if (opts.limitStaffStateOnce && !model.staffStateLimited) {
          model.staffStateLimited = true;
          return ok({ status: 'READ_RATE_LIMIT' }, 429, { 'retry-after': '10' });
        }
        if (
          opts.strictStaffReads &&
          Date.now() - model.staffStateAt < 60000 &&
          model.staffStateVersion === model.archivesVersion
        )
          return ok({ status: 'READ_RATE_LIMIT' }, 429, { 'retry-after': '60' });
        model.staffStateAt = Date.now();
        model.staffStateVersion = model.archivesVersion;
      }
      if (body.action === 'RECEIPTS' && opts.limitStaffReceiptOnce && !model.staffReceiptLimited) {
        model.staffReceiptLimited = true;
        return ok({ status: 'READ_RATE_LIMIT' }, 429, { 'retry-after': '3' });
      }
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
        const rejectNote = opts.rejectNoteOnce && i.kind === 'STAFF_NOTE' && !model.rejectedNote;
        if (rejectNote) {
          model.rejectedNote = true;
          Object.assign(model.receipts[model.receipts.length - 1], {
            status: 'REJECTED',
            reason: 'REVISION_CONFLICT',
          });
        }
        if (i.contract === 'MPARCHIVE_OP_V1' && !rejectNote) {
          const doc = model.archives.find((r) => r.eventId === i.eventId);
          if (i.kind === 'STAFF_NOTE') {
            const note = model.notes.get(i.eventId)!;
            note.text = i.noteText;
            note.revision = String(Number(note.revision) + 1);
          } else if (i.kind === 'DELETE_ARCHIVE')
            model.archives = model.archives.filter((r) => r.eventId !== i.eventId);
          else if (i.kind === 'EDIT_ARCHIVE' && doc) {
            const m = JSON.parse(i.metadataJson);
            Object.assign(doc.events[0], {
              title: m.title,
              startsAt: m.startsAt,
              endsAt: m.endsAt,
              description: m.description,
            });
            const rev = String(Number(doc.events[0].archive.revision) + 1);
            doc.events[0].archive.revision = rev;
            doc.archiveDetails.archiveRevision = rev;
            model.notes.get(i.eventId)!.archiveRevision = rev;
            if (i.phaseId)
              doc.archivePhase = {
                id: i.phaseId,
                name: i.phaseId === PHASE2 ? 'Phase 2' : 'Phase 1',
                order: i.phaseId === PHASE2 ? 2 : 1,
              };
          } else if (i.kind === 'ARCHIVE') {
            const event = model.events.find((e) => e.id === i.eventId)!;
            const frozen = archiveFixture(
              i.eventId,
              event.title,
              i.phaseId,
              i.phaseId === PHASE2 ? 'Phase 2' : 'Phase 1',
            );
            model.archives.push(frozen);
            model.notes.set(i.eventId, {
              revision: '0',
              text: '',
              archiveRevision: '3',
              updatedAt: '2026-12-12T19:00:00Z',
              canWrite: true,
            });
            event.archive.state = 'ARCHIVED';
          }
          // Staff notes are private and do not republish the public archive snapshot.
          if (i.kind !== 'STAFF_NOTE') model.archivesVersion++;
        }
        if (i.contract === 'MPCOMPS_SPEC_OP_V1') {
          const r = model.regs.find((r) => r.id === i.registrationId)!;
          r.comps_spec_change = {
            schema: 1,
            classCode: i.classCode,
            originalClassCode: (r.comps_spec_change as any)?.originalClassCode || r.class_code,
            currentClassCode: i.classCode,
            originalSpec: r.comps_spec_change ? r.comps_spec_change.originalSpec : r.specs[0].raw,
            currentSpec: i.specName,
          } as any;
          r.class_code = i.classCode;
          r.class_raw = i.classCode;
          r.specs = [{ raw: i.specName }];
        }
      }
      return ok(
        signed('MPREG_STAFF_V7', {
          providerWritesEnabled: true,
          staffAccess: { role: 'STAFF', permissions: opts.noteReadDenied ? [] : permissions },
          events: [
            ...model.events.map((e) => ({
              eventId: e.id,
              archive: { canArchive: true, revision: '0' },
            })),
            ...model.archives.map((doc) => ({
              eventId: doc.eventId,
              archive: {
                state: 'ARCHIVED',
                revision: doc.events[0].archive.revision,
                canEdit: !opts.noteWriteDenied,
                canDelete: !opts.noteWriteDenied,
              },
              staffNote: { ...model.notes.get(doc.eventId), canWrite: !opts.noteWriteDenied },
            })),
          ],
          receipts: opts.pendingSpec
            ? model.receipts.filter((r) => r.kind !== 'STATUS')
            : model.receipts,
        }),
      );
    }
    if (name === 'moula-archive-loot') {
      if (body.action !== 'READ') throw Error('Unexpected loot mutation in generic archive test');
      const archive = model.archives.find((r) => r.eventId === body.eventId);
      if (!archive) return ok({ status: 'ARCHIVE_NOT_FOUND' }, 404);
      const issuedAt = new Date().toISOString().slice(0, 19) + 'Z',
        expiresAt = new Date(Date.now() + 180000).toISOString().slice(0, 19) + 'Z';
      const d = {
        contract: 'MPARCHIVE_RCLOOT_V1',
        project: PROJECT,
        guildId: GUILD,
        recipientUserId: OWNER,
        eventId: body.eventId,
        requestId: body.requestId,
        action: 'READ',
        canImport: !opts.noteWriteDenied,
        issuedAt,
        expiresAt,
        archiveRevision: String(archive.events[0].archive.revision),
        revision: archive.events[0].archive.revision + ':0',
        unchanged: false,
        compositions: archive.officialCompositions.map((c: any) => ({
          id: c.compositionId,
          name: c.name,
          format: c.format,
        })),
        batches: [],
      };
      const json = canonical(d),
        payload = [
          'MPARCHIVELOOT1',
          PROJECT,
          GUILD,
          OWNER,
          body.eventId,
          body.requestId,
          issuedAt,
          expiresAt,
          createHash('sha256').update(json).digest('hex'),
        ].join('\n');
      const signature = sign(
        'RSA-SHA256',
        Buffer.from(payload),
        readFileSync(resolve('../Build/WebappE2E/private-test.pem')),
      ).toString('hex');
      return ok({ json, proof: { schema: 1, kid: 'web-e2e-only', payload, signature } });
    }
    if (name === 'moula-comps-publish')
      return ok({
        schema: 4,
        status: 'ACK',
        operationId: body.operationId,
        channelId: body.expectedChannelId,
        pngSha256: 'a'.repeat(64),
        snapshotSha256: opts.badPublishMessageHash ? 'invalid' : 'b'.repeat(64),
        messageSha256: createHash('sha256').update(body.messageText).digest('hex'),
        revisions: model.comps
          .filter((c: any) => c.format === body.format)
          .map((c: any) => ({ id: c.id, name: c.name, revision: String(c.revision) })),
        confirmedAt: new Date().toISOString(),
        renderer: 'MOULA_SERVER_PNG_1',
        messageId: '123456789012345679',
      });
    throw Error('Unexpected mocked API request: ' + name);
  });
  await page.route('https://discord.com/**', (r) => r.abort());
  await page.goto('/');
  return { calls, model };
}
