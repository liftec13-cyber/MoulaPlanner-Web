import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { EventDetail, Json, RaidEvent, StaffAccess } from './types.ts';
import { GUILD } from './config.ts';
import { ArchiveReader } from './archives.ts';
import { verifyDocument, type Binding } from './trust.ts';
import { normalizeComposition, normalizeEvent, normalizePlayer } from './domain.ts';
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public retryAt = 0,
    public scope = 'global',
  ) {
    super(
      code === 'PGRST202'
        ? 'The web app is not activated yet. Please contact an officer.'
        : status === 429
          ? scope === 'staff:STATE'
            ? 'Staff information refresh is paused. Your changes are retained.'
            : 'Server limit reached. Your changes are retained.'
          : status === 403
            ? 'Your permissions no longer allow this action.'
            : status === 401
              ? 'Sign in again to continue.'
              : code === 'SNAPSHOT_CHANGED'
                ? 'The event changed during refresh. Please retry.'
                : 'The server did not confirm the request. Your changes are retained.',
    );
  }
}
export class Api {
  archives = new ArchiveReader(
    (name, body) => this.rpc(name, body),
    () => this.binding?.config || '',
  );
  binding: Binding | null = null;
  highest = new Map<string, bigint>();
  pauseUntil = 0;
  generation = 0;
  pauses = new Map<string, number>();
  onPause: (until: number, scope: string) => void = () => {};
  requestScope(path: string, body: Json) {
    return path === '/functions/v1/moula-registration-staff' &&
      ['STATE', 'RECEIPTS', 'COMMAND'].includes(body.action)
      ? 'staff:' + body.action
      : 'global';
  }
  retryAt(path: string, body: Json) {
    return Math.max(this.pauseUntil, this.pauses.get(this.requestScope(path, body)) || 0);
  }
  constructor(
    readonly url: string,
    readonly key: string,
    readonly token: () => Promise<string | null>,
    readonly http: typeof fetch = (...args) => fetch(...args),
  ) {}
  reset() {
    this.generation++;
    this.archives.clear();
    this.pauseUntil = 0;
    this.pauses.clear();
    this.binding = null;
    this.highest.clear();
  }
  async call(path: string, body: Json, read = false): Promise<Json> {
    const scope = this.requestScope(path, body);
    const checkPause = () => {
      const until = this.retryAt(path, body);
      if (Date.now() < until)
        throw new ApiError(429, 'WAIT', until, this.pauseUntil >= until ? 'global' : scope);
    };
    checkPause();
    const version = this.generation;
    const token = await this.token();
    if (version !== this.generation) throw new ApiError(401, 'SESSION_CHANGED');
    if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
    checkPause();
    let response: Response;
    try {
      response = await this.http(this.url + path, {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + token,
          apikey: this.key,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(read ? 20000 : 40000),
      });
    } catch {
      if (version !== this.generation) throw new ApiError(401, 'SESSION_CHANGED');
      throw new ApiError(0, 'NETWORK_UNKNOWN');
    }
    if (version !== this.generation) throw new ApiError(401, 'SESSION_CHANGED');
    const raw = await response.text();
    if (raw.length > 5 * 1024 * 1024) throw new ApiError(413, 'RESPONSE_CAPACITY');
    let data: Json = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      throw new ApiError(502, 'INVALID_RESPONSE');
    }
    if (!response.ok) {
      let until = 0,
        pauseScope = 'global';
      const code = String(data.code || data.message || data.status || 'REQUEST_FAILED').slice(
        0,
        128,
      );
      if (response.status === 429) {
        // Only the application's known per-action limiter is isolated. Unknown
        // gateway/platform limits continue to pause all requests.
        if (
          scope !== 'global' &&
          ['READ_RATE_LIMIT', 'STAFF_RATE_LIMIT', 'RECEIPTS_RATE_LIMIT'].includes(code)
        )
          pauseScope = scope;
        const fallback = pauseScope === 'staff:RECEIPTS' ? 5 : 65;
        const h = response.headers.get('retry-after');
        const seconds =
          h && Number.isFinite(Number(h))
            ? Number(h)
            : h
              ? Math.max(0, (Date.parse(h) - Date.now()) / 1000)
              : fallback;
        until = Date.now() + Math.min(86400, Math.max(1, seconds || fallback)) * 1000;
        if (pauseScope === 'global') this.pauseUntil = Math.max(this.pauseUntil, until);
        else this.pauses.set(pauseScope, Math.max(this.pauses.get(pauseScope) || 0, until));
        until = pauseScope === 'global' ? this.pauseUntil : this.pauses.get(pauseScope)!;
        this.onPause(until, pauseScope);
      }
      throw new ApiError(response.status, code, until, pauseScope);
    }
    return data;
  }
  rpc(name: string, body: Json = {}, read = true) {
    return this.call('/rest/v1/rpc/' + name, body, read);
  }
  edge(name: string, body: Json, read = false) {
    return this.call('/functions/v1/' + name, body, read);
  }
  async staff(device: string): Promise<StaffAccess> {
    const a = await this.rpc('mpd_web_session_v1');
    if (
      a.schema !== 1 ||
      a.role !== 'STAFF' ||
      !Array.isArray(a.permissions) ||
      !a.permissions.every((p: unknown) => typeof p === 'string')
    )
      throw new ApiError(403, 'STAFF_REQUIRED');
    const web = await this.rpc('mpd_web_bootstrap_v1', { device_: device });
    if (
      web.schema !== 1 ||
      !web.profile ||
      !/^WEB-[0-9a-f-]{36}$/.test(web.profile.sourceId) ||
      !/^Player-Web-[0-9a-f-]{36}$/.test(web.profile.guid) ||
      web.profile.realm !== 'Discord' ||
      !Number.isFinite(Date.parse(web.expiresAt)) ||
      Date.parse(web.expiresAt) <= Date.now() ||
      typeof web.configRevision !== 'string'
    )
      throw new ApiError(403, 'WEB_ACTIVATION_REQUIRED');
    return {
      role: 'STAFF',
      permissions: a.permissions,
      policyRevision: String(a.policyRevision),
      configRevision: web.configRevision || null,
      profile: web.profile || null,
      profileExpiresAt: web.expiresAt || null,
    };
  }
  async section(section: string, eventId: string | null, token: string | null) {
    let after: string | null = null,
      documents: Json[] = [],
      basis: Json = {},
      coherence = token,
      through = '0';
    for (let i = 0; i < 80; i++) {
      // The native snapshot already includes the authoritative signup -> current
      // specialization trace. The legacy web registration overlay rewrites its
      // originalSpec with the current spec and must not be applied a second time.
      const reader = section === 'REGISTRATIONS' ? 'event_snapshot_v1' : 'mpd_web_snapshot_v1';
      const r = await this.rpc(reader, {
        g: GUILD,
        section_: section,
        e: eventId,
        token_: coherence,
        after_: after,
        n: 64,
      });
      if (r.status === 'SNAPSHOT_CHANGED') throw new ApiError(409, 'SNAPSHOT_CHANGED');
      if (
        r.status !== 'OK' ||
        !Array.isArray(r.documents) ||
        r.documents.length > 64 ||
        typeof r.token !== 'string'
      )
        throw new ApiError(502, 'INVALID_SNAPSHOT');
      if (coherence && r.token !== coherence) throw new ApiError(409, 'SNAPSHOT_CHANGED');
      coherence = r.token;
      documents.push(...r.documents);
      if (documents.length > 5000) throw new ApiError(413, 'SNAPSHOT_CAPACITY');
      basis = r.sourceBasis || {};
      through = String(r.throughSequence);
      if (!r.nextKey) return { documents, basis, token: coherence!, through };
      if (after === r.nextKey) throw new ApiError(502, 'SNAPSHOT_LOOP');
      after = r.nextKey;
    }
    throw new ApiError(413, 'SNAPSHOT_PAGES');
  }
  async index(): Promise<{ events: RaidEvent[]; cursor: string }> {
    const r = await this.section('INDEX', null, null);
    return {
      events: r.documents
        .map(normalizeEvent)
        .filter((e) => !e.archived && e.raw.source_presence !== 'DELETED'),
      cursor: r.through,
    };
  }
  async detail(eventId: string): Promise<EventDetail> {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await this.section('REGISTRATIONS', eventId, null);
        const c = await this.section('COMPOSITION', eventId, r.token);
        let directory: Json = {};
        try {
          directory = await this.rpc('mpt_directory_v1', { known_revision: null });
        } catch (e) {
          if (!(e instanceof ApiError) || e.status !== 403) throw e;
        }
        const names = new Map<string, string>();
        for (const m of Object.values(directory.members || {}) as Json[])
          names.set(
            m.discordId || m.discord_user_id || m.id,
            m.nickname || m.display || m.username || 'Discord member',
          );
        if (Array.isArray(directory.members))
          for (const m of directory.members)
            names.set(
              m.discordUserId || m.discord_user_id,
              m.nickname || m.globalDisplayName || m.username,
            );
        const players = r.documents.map((p) => normalizePlayer(p, names));
        return {
          eventId,
          players,
          compositions: c.documents.filter((c) => !c.content?.deleted).map(normalizeComposition),
          basis: c.basis,
          token: r.token,
        };
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== 'SNAPSHOT_CHANGED' || attempt >= 1) throw e;
      }
    }
  }
  async lifecycle(profile: Json, ids: string[] = []) {
    const r = await this.edge(
      'moula-event-lifecycle',
      { action: 'STATE', profile, operationIds: ids },
      true,
    );
    return this.document(r, 'MPEVENT_LIFECYCLE_V3');
  }
  async staffState(profile: Json, ids: string[] = []) {
    const r = await this.edge(
      'moula-registration-staff',
      {
        action: 'STATE',
        profile,
        operationIds: ids,
        staffContract: 'MPREG_STAFF_V7',
        choiceContract: 'MPREG_CHOICE_V3',
      },
      true,
    );
    return this.document(r, 'MPREG_STAFF_V7');
  }
  async document(r: Json, contract: string) {
    if (!this.binding) throw new ApiError(403, 'WEB_ACTIVATION_REQUIRED');
    const d = await verifyDocument(r, contract, this.binding);
    const seq = BigInt(d.publicationSequence);
    if (seq < (this.highest.get(contract) || 0n)) throw new ApiError(409, 'AUTHORITY_REPLAY');
    this.highest.set(contract, seq);
    return d;
  }
}
export function sessionToken(client: SupabaseClient) {
  return async () => {
    const { data } = await client.auth.getSession();
    return (data.session as Session | null)?.access_token || null;
  };
}
