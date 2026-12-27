import { createClient, type Session, type User } from '@supabase/supabase-js';
import { Api, ApiError, sessionToken } from './api.ts';
import { bindComposition, unchangedForBindingRecovery } from './bindings.ts';
import { reconcileCompositions } from './reconcile.ts';
import { CONFIGURED, PUBLIC_KEY, SUPABASE_URL, GUILD } from './config.ts';
import { canonical, compositionIntent, digest, move, paste, specRule } from './domain.ts';
import { compCommand, deleteCompCommand, specCommand, eventCommand, revision } from './commands.ts';
import type { ArchivedRaid } from './archives.ts';
import { readOutbox, writeOutbox, deviceId } from './outbox.ts';
import type {
  Composition,
  EventDetail,
  Format,
  Json,
  LocalCopy,
  Operation,
  Player,
  RaidEvent,
  StaffAccess,
} from './types.ts';
export const client = CONFIGURED
  ? createClient(SUPABASE_URL, PUBLIC_KEY, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
interface Draft {
  base: EventDetail;
  compositions: Composition[];
  conflict?: string;
  reconciliations?: number;
  rebasedFrom?: string;
}
export class Planner {
  ownerScope = '';
  authTimer: ReturnType<typeof setTimeout> | null = null;
  user: User | null = null;
  access: StaffAccess | null = null;
  phase = 'loading';
  events: RaidEvent[] = [];
  detail: EventDetail | null = null;
  selected = '';
  archives: ArchivedRaid[] = [];
  archivesActive = false;
  archiveNotesActive = false;
  archivesLoading = false;
  archivesError = '';
  archiveStaffError = '';
  archivesBusy = false;
  noteDrafts: Record<
    string,
    { text: string; revision: string; archiveRevision: string; dirty: boolean }
  > = {};
  loading = false;
  notice = '';
  error = '';
  cooldown = 0;
  ops: Operation[] = [];
  drafts: Record<string, Draft> = {};
  copy: LocalCopy | null = null;
  lifecycle: Json | null = null;
  staffDocument: Json | null = null;
  staffStateAt = 0;
  staffRetryAt = 0;
  staffRead: { epoch: number; promise: Promise<Json> } | null = null;
  listeners = new Set<() => void>();
  version = 0;
  epoch = 0;
  cursor = '0';
  busy = false;
  worker: ReturnType<typeof setTimeout> | null = null;
  readTicket = 0;
  accessAt = 0;
  disposed = false;
  writeLease = false;
  releaseLease: (() => void) | null = null;
  readBusy = false;
  retryCount = 0;
  renewing: Promise<void> | null = null;
  api = new Api(SUPABASE_URL, PUBLIC_KEY, client ? sessionToken(client) : async () => null);
  emit = () => {
    this.version++;
    for (const f of this.listeners) f();
  };
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  snapshot = () => this.version;
  constructor() {
    this.api.onPause = (t, scope) => {
      if (scope === 'global') {
        this.cooldown = t;
        if (this.ownerScope)
          localStorage.setItem('moula-web:pause:1:' + this.ownerScope, String(t));
      } else {
        if (scope === 'staff:STATE') this.staffRetryAt = t;
        if (this.ownerScope)
          localStorage.setItem(
            'moula-web:pauses:1:' + this.ownerScope,
            JSON.stringify(Object.fromEntries(this.api.pauses)),
          );
      }
      this.emit();
    };
  }
  start() {
    this.disposed = false;
    if (!client) {
      this.phase = 'configuration';
      this.emit();
      return () => {};
    }
    let last = '';
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      const key = session?.user.id || '';
      if (key !== last || this.phase === 'loading') {
        last = key;
        queueMicrotask(() => void this.authenticate(session));
      }
    });
    const timer = setInterval(() => void this.tick(), 1000);
    return () => {
      this.disposed = true;
      data.subscription.unsubscribe();
      clearInterval(timer);
      if (this.authTimer) clearTimeout(this.authTimer);
      this.releaseLease?.();
      this.releaseLease = null;
      if (this.worker) clearTimeout(this.worker);
    };
  }
  async authenticate(session: Session | null) {
    const epoch = ++this.epoch;
    if (this.authTimer) clearTimeout(this.authTimer);
    this.ownerScope = session?.user.id || '';
    this.api.reset();
    this.releaseLease?.();
    this.releaseLease = null;
    this.writeLease = false;
    this.user = null;
    this.access = null;
    this.events = [];
    this.detail = null;
    this.selected = '';
    this.archives = [];
    this.noteDrafts = {};
    this.archivesBusy = false;
    this.archivesLoading = false;
    this.archivesError = '';
    this.lifecycle = null;
    this.staffDocument = null;
    this.archiveStaffError = '';
    this.staffStateAt = 0;
    this.staffRetryAt = 0;
    this.staffRead = null;
    this.ops = [];
    this.drafts = {};
    this.copy = null;
    this.phase = session ? 'loading' : 'signedOut';
    this.emit();
    if (!session || !client) return;
    try {
      const pauses = JSON.parse(
        localStorage.getItem('moula-web:pauses:1:' + session.user.id) || '{}',
      );
      for (const scope of ['staff:STATE', 'staff:RECEIPTS', 'staff:COMMAND', 'analytics']) {
        const t = pauses?.[scope];
        if (Number.isFinite(t) && t > Date.now() && t <= Date.now() + 86400000)
          this.api.pauses.set(scope, t);
      }
      this.staffRetryAt = this.api.pauses.get('staff:STATE') || 0;
    } catch {
      /* Invalid local cooldown data cannot authorize a request. */
    }
    const until = Number(localStorage.getItem('moula-web:pause:1:' + session.user.id) || 0);
    if (until > Date.now()) {
      this.cooldown = until;
      this.phase = 'waiting';
      this.authTimer = setTimeout(
        () => void this.authenticate(session),
        Math.min(until - Date.now() + 100, 86400000),
      );
      this.emit();
      return;
    }
    try {
      const { data, error } = await client.auth.getUser();
      if (error || !data.user) throw new ApiError(401, 'AUTH_REQUIRED');
      const access = await this.api.staff(deviceId());
      if (epoch !== this.epoch) return;
      this.user = data.user;
      this.access = access;
      await this.claimLease(data.user.id, epoch);
      this.accessAt = Date.now();
      this.bind();
      this.ops = readOutbox(this.user.id);
      this.loadDrafts();
      this.recheckLegacyBindingRejections();
      this.recheckLegacyRejectedCreates();
      this.recheckRejectedCreateDocuments();
      this.loadNoteDrafts();
      this.phase = 'ready';
      this.emit();
      await this.refreshIndex();
      if (epoch === this.epoch) this.schedule();
    } catch (e) {
      if (epoch !== this.epoch) return;
      this.phase = e instanceof ApiError && e.status === 403 ? 'denied' : 'authError';
      this.error = this.message(e);
      this.emit();
    }
  }
  bind() {
    if (this.user && this.access?.profile && this.access.configRevision)
      this.api.binding = {
        owner: this.user.id,
        profile: this.access.profile,
        config: this.access.configRevision,
        discord: String(this.user.user_metadata.provider_id || this.user.user_metadata.sub || ''),
      };
  }
  message(e: unknown) {
    return e instanceof ApiError
      ? `${e.message} (${e.code})`
      : e instanceof Error
        ? e.message
        : 'Request could not be completed';
  }
  async login() {
    if (!client) return;
    this.error = '';
    const { error } = await client.auth.signInWithOAuth({
      provider: 'discord',
      options: {
        redirectTo: new URL(import.meta.env.BASE_URL, location.href.split('?')[0].split('#')[0])
          .href,
        scopes: 'identify',
      },
    });
    if (error) {
      this.error = error.message;
      this.emit();
    }
  }
  async logout() {
    if (this.authTimer) clearTimeout(this.authTimer);
    this.ownerScope = '';
    this.epoch++;
    this.api.reset();
    this.releaseLease?.();
    this.releaseLease = null;
    this.writeLease = false;
    if (this.worker) clearTimeout(this.worker);
    this.user = null;
    this.access = null;
    this.events = [];
    this.detail = null;
    this.lifecycle = null;
    this.staffDocument = null;
    this.archiveStaffError = '';
    this.staffStateAt = 0;
    this.staffRetryAt = 0;
    this.staffRead = null;
    this.drafts = {};
    this.ops = [];
    this.copy = null;
    this.archives = [];
    this.noteDrafts = {};
    this.archivesBusy = false;
    this.archivesLoading = false;
    this.phase = 'signedOut';
    this.emit();
    await client?.auth.signOut({ scope: 'local' });
  }
  async rights() {
    if (!this.access || !this.user) throw new ApiError(401, 'AUTH_REQUIRED');
    if (
      Date.now() - this.accessAt < 55000 &&
      (!this.access.profileExpiresAt ||
        Date.parse(this.access.profileExpiresAt) > Date.now() + 60000)
    )
      return;
    if (this.renewing) return this.renewing;
    const epoch = this.epoch;
    this.renewing = (async () => {
      try {
        const a = await this.api.staff(deviceId());
        if (epoch !== this.epoch) throw new ApiError(401, 'SESSION_CHANGED');
        this.access = a;
        this.accessAt = Date.now();
        this.bind();
      } catch (e) {
        if (e instanceof ApiError && [401, 403].includes(e.status)) {
          this.access = null;
          this.detail = null;
          this.events = [];
          this.archives = [];
          this.noteDrafts = {};
          this.phase = 'denied';
          this.emit();
        }
        throw e;
      } finally {
        this.renewing = null;
      }
    })();
    return this.renewing;
  }
  can(permission: string) {
    return (
      !!this.access?.permissions.includes(permission) &&
      (permission.endsWith('.read') || this.writeLease)
    );
  }
  async claimLease(owner: string, epoch: number) {
    if (!navigator.locks) {
      this.writeLease = false;
      this.error =
        'This browser cannot safely coordinate editing tabs. Use a current Chrome, Edge or Firefox browser.';
      return;
    }
    await new Promise<void>((ready, reject) => {
      void navigator.locks
        .request('moula-web:edit:' + owner, { ifAvailable: true }, async (lock) => {
          if (epoch !== this.epoch) {
            ready();
            return;
          }
          this.writeLease = !!lock;
          if (!lock) {
            this.notice =
              'Another tab is editing MoulaPlanner. This tab is read-only until that tab is closed.';
            ready();
            this.emit();
            return;
          }
          ready();
          await new Promise<void>((release) => {
            this.releaseLease = release;
          });
        })
        .catch(reject);
    });
  }
  persist() {
    if (!this.user) throw Error('Sign in first');
    writeOutbox(this.user.id, this.ops);
    localStorage.setItem('moula-web:drafts:1:' + this.user.id, JSON.stringify(this.drafts));
  }
  loadDrafts() {
    if (!this.user) return;
    try {
      const d = JSON.parse(localStorage.getItem('moula-web:drafts:1:' + this.user.id) || '{}');
      if (Object.keys(d).length <= 32) this.drafts = d;
    } catch {
      this.error = 'Saved drafts could not be read. They have been preserved in this browser.';
    }
  }
  async refreshIndex() {
    if (this.phase !== 'ready' || this.readBusy || Date.now() < this.api.pauseUntil) return;
    this.readBusy = true;
    const epoch = this.epoch;
    try {
      const r = await this.api.index();
      if (epoch !== this.epoch) return;
      this.events = r.events.sort((a, b) => (a.startsAt || '').localeCompare(b.startsAt || ''));
      this.cursor = r.cursor;
      if (this.selected && !this.events.some((e) => e.id === this.selected)) {
        this.selected = '';
        this.detail = null;
      }
      if (!this.selected && this.events.length) await this.select(this.events[0].id);
      this.error = this.pendingConflict();
    } catch (e) {
      if (epoch === this.epoch) this.error = this.message(e);
    } finally {
      this.readBusy = false;
      this.emit();
    }
  }
  async select(id: string) {
    this.selected = id;
    this.detail = null;
    this.lifecycle = null;
    // The verified staff document covers all events for this same account/profile.
    // Changing the selected event must not cause another rate-limited STATE read.
    this.emit();
    await this.refreshDetail();
  }
  async refreshDetail() {
    const id = this.selected;
    if (!id || Date.now() < this.api.pauseUntil) return;
    const epoch = this.epoch,
      ticket = ++this.readTicket;
    this.loading = true;
    this.emit();
    try {
      const d = await this.api.detail(id);
      if (epoch !== this.epoch || ticket !== this.readTicket || id !== this.selected) return;
      const draft = this.drafts[id];
      if (draft) {
        const inFlight = this.ops.some((o) => o.kind === 'comps' && o.eventId === id);
        if (!inFlight && !draft.conflict && this.writeLease) {
          try {
            draft.compositions = reconcileCompositions(draft.base, draft.compositions, d);
            draft.base = d;
            this.schedule(350);
          } catch (e) {
            draft.conflict = this.message(e);
          }
          this.persist();
        }
        this.detail = { ...d, compositions: draft.compositions };
      } else this.detail = d;
      this.error = this.pendingConflict();
    } catch (e) {
      if (epoch === this.epoch && ticket === this.readTicket) this.error = this.message(e);
    } finally {
      if (epoch === this.epoch && ticket === this.readTicket) {
        this.loading = false;
        this.emit();
      }
    }
  }
  stage(compositions: Composition[]) {
    if (!this.detail || !this.can('compositions.manage'))
      throw Error('Your staff permissions do not allow composition changes');
    const id = this.detail.eventId;
    if (!this.drafts[id])
      this.drafts[id] = { base: structuredClone(this.detail), compositions: [] };
    if (this.drafts[id].conflict) throw Error(this.drafts[id].conflict);
    this.drafts[id].compositions = compositions;
    this.detail = { ...this.detail, compositions };
    this.readTicket++;
    this.loading = false;
    this.persist();
    this.emit();
    this.schedule(350);
  }
  move(id: string, format: Format, target: string | null, group?: number, slot?: number) {
    if (this.detail)
      this.stage(
        move(this.detail.compositions, this.detail.players, format, id, target, group, slot),
      );
  }
  paste(copy: LocalCopy, target: Composition) {
    if (!this.detail) return;
    const p = paste(copy, this.detail, target);
    this.stage(p.compositions);
    this.notice = p.skipped.length
      ? 'Not pasted: ' + p.skipped.join(', ')
      : 'Composition pasted. Saving…';
    this.emit();
  }
  addComposition(format: Format) {
    if (!this.detail) return;
    const names = new Set(
      this.detail.compositions.filter((c) => c.format === format).map((c) => c.name),
    );
    let i = 0;
    while (names.has('RAID ' + String.fromCharCode(65 + i))) i++;
    if (i > 25) throw Error('Maximum number of raids reached');
    const c: Composition = {
      id: crypto.randomUUID(),
      eventId: this.selected,
      name: 'RAID ' + String.fromCharCode(65 + i),
      format,
      revision: '0',
      origin: '',
      slots: [],
      roleOverrides: [],
    };
    this.stage([...this.detail.compositions, c]);
  }
  removeComposition(id: string) {
    if (!this.detail?.compositions.some((c) => c.id === id))
      throw Error('This composition is no longer available');
    this.stage(this.detail.compositions.filter((c) => c.id !== id));
  }
  schedule(ms = 0) {
    if (this.disposed) return;
    if (this.worker) clearTimeout(this.worker);
    this.worker = setTimeout(() => void this.process(), ms);
  }
  async process() {
    if (this.busy || this.phase !== 'ready' || !this.user || !this.writeLease) return;
    if (Date.now() < this.api.pauseUntil) {
      this.schedule(this.api.pauseUntil - Date.now() + 100);
      return;
    }
    this.busy = true;
    const epoch = this.epoch;
    let retryAt = 0;
    try {
      await this.rights();
      const rejected = this.ops.find((o) => this.canReconcile(o));
      if (rejected) {
        await this.recoverComposition(rejected.eventId, epoch, rejected);
        return;
      }
      let op = this.ops.find(
        (o) => o.kind === 'comps' && !['CONFLICT', 'FAILED'].includes(o.state),
      );
      if (!op) {
        for (const [id, draft] of Object.entries(this.drafts)) {
          if (draft.conflict) continue;
          if (draft.base.bindingsVersion !== 1) {
            if (!(await this.recoverComposition(id, epoch))) continue;
          }
          const base = draft.base.compositions,
            desired = draft.compositions;
          // Remove cross-raid placements first, then fill destinations. Never duplicate a player.
          let c: Composition | undefined = base.find(
            (old) => !desired.some((d) => d.id === old.id),
          );
          const removing = !!c;
          if (!c)
            for (const old of base) {
              const pruned = old.slots.filter(
                (s) =>
                  !desired.some(
                    (d) =>
                      d.id !== old.id &&
                      d.format === old.format &&
                      d.slots.some((t) => t.registrationId === s.registrationId),
                  ),
              );
              if (pruned.length !== old.slots.length) {
                c = { ...old, slots: pruned };
                break;
              }
            }
          if (!c) {
            const target = desired.find((d) => {
              const b = base.find((c) => c.id === d.id);
              return !b || canonical(compositionShape(d)) !== canonical(compositionShape(b));
            });
            if (target)
              c = { ...target, revision: base.find((b) => b.id === target.id)?.revision || '0' };
          }
          if (c) {
            const wire = removing
              ? await deleteCompCommand(c, draft.base)
              : await compCommand(c, draft.base, this.user.id);
            op = {
              operationId: wire.operationId,
              path: 'rpc:event_comps_apply_v1',
              body: { op: wire },
              kind: 'comps',
              eventId: id,
              compositionId: c.id,
              rebasedFrom: draft.rebasedFrom,
              createdAt: Date.now(),
              state: 'LOCAL_PENDING',
            };
            this.ops.push(op);
            this.persist();
            break;
          }
          delete this.drafts[id];
          this.persist();
        }
      }
      if (!op) op = this.ops.find((o) => !['CONFLICT', 'FAILED'].includes(o.state));
      if (!op) return;
      if (epoch !== this.epoch) return;
      const wasPending = op.state === 'PENDING';
      op.state = 'SENDING';
      this.persist();
      this.emit();
      let r: Json;
      if (op.kind === 'comps') {
        r = await this.api.rpc('event_comps_apply_v1', op.body, false);
        if (r.status === 'ACK') await this.compAck(op, r);
        else if (
          [
            'REVISION_CONFLICT',
            'SOURCE_CHANGED',
            'CONFLICT',
            'REJECTED',
            'FAILED',
            'ORIGIN_CONFLICT',
            'COMPOSITION_DELETED',
            'REGISTRATION_WITHDRAWN',
            'IDEMPOTENCY_KEY_REUSED',
          ].includes(r.status)
        ) {
          this.conflict(op, String(r.status));
          if (this.canReconcile(op)) await this.recoverComposition(op.eventId, epoch, op);
        } else throw new ApiError(502, 'UNCONFIRMED_COMPOSITION');
      } else {
        if (!wasPending) await this.api.edge(op.path, op.body);
        if (epoch !== this.epoch) return;
        op.state = 'PENDING';
        await this.reconcile(op);
      }
      this.retryCount = 0;
      this.error = this.pendingConflict();
    } catch (e) {
      if (epoch !== this.epoch) return;
      const op = this.ops.find((o) => o.state === 'SENDING');
      if (op) {
        if (
          e instanceof ApiError &&
          e.status === 400 &&
          ['RESOLUTION_CHANGED', 'LINK_REVOKED'].includes(e.code)
        ) {
          let recovered = false;
          try {
            recovered = await this.recoverBinding(op, epoch);
          } catch {
            /* The rejected move stays local if a fresh, coherent read is unavailable. */
          }
          if (epoch !== this.epoch) return;
          if (recovered) {
            this.retryCount = 0;
            this.error = this.pendingConflict();
            return;
          }
          this.conflict(
            op,
            'The character link changed. Your move is retained. Open SYNC to review it; no central composition was overwritten.',
          );
        } else if (e instanceof ApiError && [400, 403, 409, 422].includes(e.status))
          this.conflict(op, this.message(e));
        else {
          op.state = e instanceof ApiError && e.status === 429 ? 'LOCAL_PENDING' : 'PENDING';
          op.reason = this.message(e);
        }
      }
      this.error = this.pendingConflict() || this.message(e);
      if (e instanceof ApiError && e.status === 429) {
        retryAt = e.retryAt;
        this.retryCount = 0;
      } else this.retryCount++;
      this.persist();
    } finally {
      this.busy = false;
      this.emit();
      if (
        epoch === this.epoch &&
        (this.ops.some((o) => !['CONFLICT', 'FAILED'].includes(o.state) || this.canReconcile(o)) ||
          Object.values(this.drafts).some((d) => !d.conflict)) &&
        this.retryCount < 5
      )
        this.schedule(
          Math.max(
            this.api.pauseUntil - Date.now() + 100,
            retryAt - Date.now() + 100,
            this.retryCount > 0
              ? [500, 2000, 5000, 15000, 30000][this.retryCount] || 30000
              : Object.values(this.drafts).some((d) => !d.conflict)
                ? 350
                : retryAt > Date.now()
                  ? 0
                  : this.ops.some((o) => o.kind !== 'comps')
                    ? 15000
                    : [500, 2000, 5000, 15000, 30000][this.retryCount] || 30000,
          ),
        );
    }
  }
  canReconcile(op: Operation) {
    return (
      op.kind === 'comps' &&
      op.state === 'CONFLICT' &&
      !op.recoveryBlocked &&
      ['SOURCE_CHANGED', 'REVISION_CONFLICT'].includes(op.reason || '') &&
      !!this.drafts[op.eventId]
    );
  }
  async recoverComposition(id: string, epoch: number, rejected?: Operation) {
    const draft = this.drafts[id];
    if (
      !draft ||
      !this.can('compositions.manage') ||
      this.ops.some(
        (o) =>
          o.eventId === id &&
          o.kind === 'comps' &&
          o !== rejected &&
          !['CONFLICT', 'FAILED'].includes(o.state),
      )
    )
      return false;
    if ((draft.reconciliations || 0) >= 3) {
      if (rejected) rejected.recoveryBlocked = true;
      draft.conflict =
        'The event keeps changing. Your move is retained; review the current placements.';
      this.persist();
      return false;
    }
    // An uncertain write must retain its original UUID/body. Only a known
    // SOURCE_CHANGED/REVISION_CONFLICT rejection enters this read/rebase path.
    const index = await this.api.index();
    if (epoch !== this.epoch || !this.can('compositions.manage') || this.drafts[id] !== draft)
      return false;
    if (!index.events.some((e) => e.id === id)) {
      if (rejected) rejected.recoveryBlocked = true;
      draft.conflict = 'This event is archived or no longer active. Your changes are retained.';
      this.persist();
      return false;
    }
    const fresh = await this.api.detail(id);
    if (epoch !== this.epoch || !this.can('compositions.manage') || this.drafts[id] !== draft)
      return false;
    const previous = rejected?.body.op;
    const confirmed = fresh.compositions.find((c) => c.id === rejected?.compositionId);
    if (
      previous &&
      canonical(fresh.basis) === canonical(previous.command.sourceBasis) &&
      (confirmed?.revision || '0') === previous.expectedRevision
    ) {
      rejected!.recoveryBlocked = true;
      rejected!.reason =
        'No newer shared version was available to safely retry. Your move is retained.';
      draft.conflict = rejected!.reason;
      this.error = draft.conflict;
      this.persist();
      return false;
    }
    let updated: Composition[];
    try {
      updated = reconcileCompositions(draft.base, draft.compositions, fresh);
    } catch (e) {
      const reason = this.message(e);
      if (rejected) {
        rejected.recoveryBlocked = true;
        rejected.reason = reason;
      }
      draft.conflict = reason;
      this.error = reason;
      this.persist();
      return false;
    }
    draft.base = fresh;
    draft.compositions = updated;
    draft.reconciliations = (draft.reconciliations || 0) + 1;
    delete draft.conflict;
    if (rejected) {
      draft.rebasedFrom = rejected.operationId;
      this.ops = this.ops.filter((o) => o !== rejected);
    }
    this.retryCount = 0;
    if (this.detail?.eventId === id) this.detail = { ...fresh, compositions: updated };
    this.notice = 'Latest shared placements loaded. Saving your compatible move…';
    this.error = this.pendingConflict();
    this.persist();
    return true;
  }
  pendingConflict() {
    return (
      this.ops.find((o) => ['CONFLICT', 'FAILED'].includes(o.state))?.reason ||
      Object.values(this.drafts).find((d) => d.conflict)?.conflict ||
      ''
    );
  }
  recheckLegacyBindingRejections() {
    if (!this.writeLease) return;
    // Older builds stored P0001 and null character IDs, hiding both the
    // business reason and the missing binding read. Recheck that exact rejected
    // envelope once, keeping its UUID/CAS; never infer its business outcome.
    for (const op of this.ops) {
      const draft = this.drafts[op.eventId];
      if (
        op.kind === 'comps' &&
        op.state === 'CONFLICT' &&
        !op.legacyRechecked &&
        op.reason?.endsWith('(P0001)') &&
        op.body.op?.command?.kind === 'DRAFT' &&
        draft &&
        draft.base.bindingsVersion !== 1
      ) {
        op.legacyRechecked = true;
        op.state = 'LOCAL_PENDING';
      }
    }
    this.persist();
  }
  isLegacyRejectedCreate(op: Operation) {
    const i = op.body?.intent,
      p = this.access?.profile,
      old = op.body?.profile;
    return (
      !!p &&
      Number.isFinite(op.createdAt) &&
      op.createdAt <= Date.parse('2026-12-20T23:12:27Z') &&
      ['FAILED', 'PENDING', 'SENDING'].includes(op.state) &&
      (op.reason ===
        'No confirmed result yet. Check the connection to resume receipt verification; do not submit a duplicate.' ||
        !!op.reason?.includes('(EVENT_REQUEST_UNAVAILABLE)')) &&
      this.can('events.create') &&
      op.kind === 'event' &&
      op.path === 'moula-event-lifecycle' &&
      op.body.action === 'COMMAND' &&
      i?.contract === 'MPEVENT_INTENT_V2' &&
      i.kind === 'CREATE_EVENT' &&
      i.operationId === op.operationId &&
      i.guildId === GUILD &&
      i.eventId === null &&
      i.expectedRevision === '0' &&
      /^[1-9][0-9]{9}$/.test(i.clientRevision) &&
      Number(i.clientRevision) <= 2147483646 &&
      ['MPEVENT_CREATE_V3', 'MPEVENT_CREATE_V4'].includes(i.document?.contract) &&
      i.sourceId === p.sourceId &&
      i.actorGuid === p.guid &&
      i.realm === p.realm &&
      old?.sourceId === p.sourceId &&
      old.guid === p.guid &&
      old.realm === p.realm
    );
  }
  recheckLegacyRejectedCreates() {
    if (!this.writeLease) return;
    for (const op of this.ops) {
      if (this.isLegacyRejectedCreate(op)) {
        op.legacyEventRetirePending = true;
        op.state = 'PENDING';
        op.reads = 0;
      }
    }
    this.persist();
  }

  isOwnCreate(op: Operation) {
    const i = op.body?.intent,
      p = this.access?.profile,
      old = op.body?.profile;
    return (
      !!p &&
      op.kind === 'event' &&
      op.path === 'moula-event-lifecycle' &&
      op.body.action === 'COMMAND' &&
      i?.contract === 'MPEVENT_INTENT_V2' &&
      i.kind === 'CREATE_EVENT' &&
      i.operationId === op.operationId &&
      i.guildId === GUILD &&
      i.eventId === null &&
      i.expectedRevision === '0' &&
      i.sourceId === p.sourceId &&
      i.actorGuid === p.guid &&
      i.realm === p.realm &&
      old?.sourceId === p.sourceId &&
      old.guid === p.guid &&
      old.realm === p.realm
    );
  }
  recheckRejectedCreateDocuments() {
    if (!this.writeLease || !this.can('events.create')) return;
    for (const op of this.ops) {
      if (
        ['CONFLICT', 'FAILED'].includes(op.state) &&
        op.reason === 'EVENT_DOCUMENT_INVALID' &&
        this.isOwnCreate(op)
      ) {
        // Read a fresh signed receipt; PENDING never sends this command again.
        op.state = 'PENDING';
        op.reads = 0;
      }
    }
    this.persist();
  }
  rejectedCreates() {
    if (!this.user) return [];
    const raw = localStorage.getItem('moula-web:rejected-events:1:' + this.user.id);
    try {
      return JSON.parse(raw || '[]');
    } catch {
      return { unreadable: raw };
    }
  }
  async retireRejectedCreate(op: Operation, receipt: Json) {
    // This precise server refusal is recorded before enqueue/dispatch. Unknown
    // outcomes, other refusals and MODIFY/DELETE never enter this path.
    const epoch = this.epoch,
      owner = this.user?.id;
    if (
      !this.writeLease ||
      !this.isOwnCreate(op) ||
      receipt.status !== 'FAILED' ||
      receipt.reason !== 'EVENT_DOCUMENT_INVALID' ||
      op.body.intentHash !== (await digest(op.body.intent))
    )
      return false;
    if (
      epoch !== this.epoch ||
      owner !== this.user?.id ||
      !this.writeLease ||
      !this.isOwnCreate(op) ||
      !this.ops.includes(op)
    )
      throw Error('Session changed');
    const records = this.rejectedCreates();
    if (!Array.isArray(records))
      throw Error('Rejected event requests are preserved. Export pending work before continuing.');
    const prior = records.find((r: Json) => r.operation?.operationId === op.operationId);
    if (!prior && records.length >= 64)
      throw Error('Rejected event requests are preserved. Export pending work before continuing.');
    if (prior && prior.operation.body.intentHash !== op.body.intentHash)
      throw new ApiError(502, 'INVALID_RECEIPT');
    if (!prior)
      records.push({
        operation: { ...op, state: 'FAILED', reason: receipt.reason },
        receipt,
        confirmedAt: Date.now(),
      });
    // Keep an owner-scoped copy before removing anything from the active outbox.
    localStorage.setItem('moula-web:rejected-events:1:' + this.user!.id, JSON.stringify(records));
    const before = this.ops;
    this.ops = this.ops.filter((item) => item !== op);
    try {
      this.persist();
    } catch (error) {
      this.ops = before;
      throw error;
    }
    this.notice =
      'Event creation was refused before publication. You can create it again; the rejected request is retained in the local export.';
    return true;
  }

  async recoverBinding(op: Operation, epoch: number) {
    const draft = this.drafts[op.eventId],
      command = op.body.op?.command;
    if (op.kind !== 'comps' || op.recoveryOf || command?.kind !== 'DRAFT' || !draft) return false;
    // A definite binding refusal requires a fresh registry, even if its cached
    // basis was unchanged. Unknown outcomes never enter this recovery path.
    this.api.characterRegistry = null;
    const fresh = await this.api.detail(op.eventId);
    if (
      epoch !== this.epoch ||
      !this.can('compositions.manage') ||
      !unchangedForBindingRecovery(draft.base, fresh)
    )
      return false;
    const rejected: Composition = {
      id: command.compositionId,
      eventId: command.eventId,
      name: command.name,
      format: command.format,
      origin: command.originKey,
      revision: op.body.op.expectedRevision,
      slots: command.slots,
      roleOverrides: command.roleOverrides,
    };
    const wire = await compCommand(rejected, fresh, this.user!.id);
    if (epoch !== this.epoch) return false;
    // This is a new request only after a definite HTTP 400. Unknown outcomes keep
    // the original envelope/UUID. Placements and business intent are unchanged.
    if (wire.command.intentHash !== command.intentHash) return false;
    const rebound = draft.compositions.map((c) => bindComposition(c, fresh.players));
    draft.base = fresh;
    draft.compositions = rebound;
    delete draft.conflict;
    this.ops = this.ops.map((o) =>
      o === op
        ? {
            ...o,
            operationId: wire.operationId,
            body: { op: wire },
            state: 'LOCAL_PENDING',
            recoveryOf: op.operationId,
            reason: undefined,
          }
        : o,
    );
    if (this.detail?.eventId === op.eventId) this.detail = { ...fresh, compositions: rebound };
    this.notice = 'Character link refreshed. Saving your move…';
    this.persist();
    return true;
  }
  conflict(op: Operation, reason: string) {
    op.state = 'CONFLICT';
    op.reason = reason;
    if (this.drafts[op.eventId]) this.drafts[op.eventId].conflict = reason;
    this.error = reason;
    this.persist();
  }
  async compAck(op: Operation, r: Json) {
    const wire = op.body.op,
      c = wire.command,
      removing = c.kind === 'DELETE';
    if (
      r.operationId !== op.operationId ||
      r.compositionId !== c.compositionId ||
      r.guildId !== GUILD ||
      r.actor !== this.user?.id ||
      (removing
        ? r.operationKind !== 'DELETE' || r.intentHash !== null || r.clientRevision !== null
        : r.intentHash !== c.intentHash || r.clientRevision !== c.clientRevision) ||
      r.requestDigest !== (await digest(wire)) ||
      !/^\d+$/.test(r.revision) ||
      !r.sourceBasis
    )
      throw new ApiError(502, 'INVALID_ACK');
    const d = this.drafts[op.eventId];
    if (d) {
      delete d.conflict;
      d.reconciliations = 0;
      delete d.rebasedFrom;
      if (removing) {
        d.base.compositions = d.base.compositions.filter((item) => item.id !== c.compositionId);
        d.compositions = d.compositions.filter((item) => item.id !== c.compositionId);
      } else {
        const accepted: Composition = {
          id: c.compositionId,
          eventId: c.eventId,
          name: c.name,
          format: c.format,
          revision: r.revision,
          origin: c.originKey,
          slots: c.slots,
          roleOverrides: c.roleOverrides,
        };
        d.base.compositions = [
          ...d.base.compositions.filter((c) => c.id !== accepted.id),
          accepted,
        ];
        d.compositions = d.compositions.map((c) =>
          c.id === accepted.id ? { ...c, revision: r.revision, origin: accepted.origin } : c,
        );
      }
      d.base.basis = r.sourceBasis;
      if (this.detail?.eventId === op.eventId)
        this.detail = { ...this.detail, compositions: d.compositions, basis: r.sourceBasis };
    }
    this.ops = this.ops.filter((o) => o !== op);
    this.readTicket++;
    this.loading = false;
    this.persist();
  }
  async readProfile() {
    await this.rights();
    if (!this.access?.profile || !this.api.binding)
      throw Error('The secure web connection must be active.');
    return this.access.profile;
  }
  async profile() {
    await this.rights();
    if (!this.writeLease) throw Error('This tab is read-only because another tab is editing.');
    if (!this.access?.profile || !this.api.binding)
      throw Error('The secure web connection must be activated on the server before this action.');
    return this.access.profile;
  }
  async context() {
    const p = await this.profile();
    const epoch = this.epoch;
    const d = await this.api.lifecycle(p);
    if (epoch !== this.epoch) throw Error('Session changed');
    this.lifecycle = d;
    this.emit();
    return d;
  }
  async staffContext(confirmedChange = false): Promise<Json> {
    const epoch = this.epoch;
    const p = await this.readProfile();
    if (epoch !== this.epoch) throw Error('Session changed');
    if (this.staffRead?.epoch === epoch) return this.staffRead.promise;
    const cached = this.staffDocument;
    const valid =
      cached &&
      cached.recipientUserId === this.user?.id &&
      cached.configRevision === this.api.binding?.config &&
      cached.sourceId === p.sourceId &&
      cached.actorGuid === p.guid &&
      cached.realm === p.realm &&
      Date.parse(cached.expiresAt) > Date.now() + 60000;
    const paused = Math.max(
      this.staffRetryAt,
      this.api.retryAt('/functions/v1/moula-registration-staff', { action: 'STATE' }),
    );
    if (
      valid &&
      (paused > Date.now() || (!confirmedChange && Date.now() - this.staffStateAt < 65000))
    )
      return cached;
    if (paused > Date.now()) throw new ApiError(429, 'WAIT', paused, 'staff:STATE');
    const promise = (async () => {
      try {
        const d = await this.api.staffState(p);
        if (epoch !== this.epoch) throw Error('Session changed');
        this.staffDocument = d;
        this.staffStateAt = Date.now();
        this.staffRetryAt = 0;
        return d;
      } catch (e) {
        if (
          epoch === this.epoch &&
          e instanceof ApiError &&
          e.status === 429 &&
          e.scope === 'staff:STATE'
        ) {
          this.staffRetryAt = e.retryAt;
          if (valid) return cached;
        } else if (epoch === this.epoch) {
          if (e instanceof ApiError && [401, 403].includes(e.status)) {
            this.staffDocument = null;
            this.staffStateAt = 0;
            this.accessAt = 0;
          } else this.staffRetryAt = Date.now() + 30000;
        }
        throw e;
      } finally {
        if (this.staffRead?.epoch === epoch) this.staffRead = null;
      }
    })();
    this.staffRead = { epoch, promise };
    return promise;
  }
  async changeSpec(player: Player, spec: string, targetClass = player.class) {
    if (targetClass === player.class && spec === player.spec) return;
    if (!specRule(targetClass, spec)) throw Error('Invalid class or specialization');
    if (!this.can('compositions.manage')) throw Error('Staff permission required');
    if (this.ops.some((o) => o.kind === 'spec' && o.body.intent.registrationId === player.id))
      throw Error('This player already has a change awaiting confirmation');
    const eventId = this.selected,
      epoch = this.epoch;
    const profile = await this.profile();
    const current = this.detail?.players.find((p) => p.id === player.id);
    if (
      this.selected !== eventId ||
      this.epoch !== epoch ||
      !current ||
      current.revision !== player.revision ||
      current.class !== player.class ||
      current.spec !== player.spec
    )
      throw Error('The event or player changed. Reopen the menu.');
    const body = await specCommand(player, spec, eventId, profile, targetClass);
    const op: Operation = {
      operationId: body.intent.operationId,
      path: 'moula-registration-staff',
      body,
      kind: 'spec',
      eventId: this.selected,
      createdAt: Date.now(),
      state: 'LOCAL_PENDING',
    };
    this.ops.push(op);
    this.persist();
    const rule = specRule(targetClass, spec)!;
    if (this.detail)
      this.detail = {
        ...this.detail,
        players: this.detail.players.map((p) =>
          p.id === player.id
            ? {
                ...p,
                originalSpec: p.originalSpec,
                originalClass: p.originalClass ?? p.class,
                class: targetClass,
                spec,
                role: rule.role,
                category:
                  rule.role === 'TANK'
                    ? 'TANK'
                    : rule.role === 'HEAL'
                      ? 'HEAL'
                      : rule.role === 'DPS_MELEE'
                        ? 'MELEE'
                        : 'CASTER',
              }
            : p,
        ),
      };
    this.readTicket++;
    this.emit();
    this.schedule();
  }
  async submitEvent(kind: string, doc: Json | null, event: RaidEvent | null) {
    if (this.ops.some((o) => o.kind === 'event' && (!event || o.eventId === event.id)))
      throw Error('An event action is already pending. Reconcile it before submitting again.');
    const p = await this.profile(),
      body = await eventCommand(kind, doc, event, p);
    this.ops.push({
      operationId: body.intent.operationId,
      path: 'moula-event-lifecycle',
      body,
      kind: 'event',
      eventId: event?.id || '',
      createdAt: Date.now(),
      state: 'LOCAL_PENDING',
    });
    this.persist();
    this.notice = 'Event request saved. Waiting for server confirmation.';
    this.emit();
    this.schedule();
  }
  async refreshArchiveStaff(confirmedChange = false) {
    const epoch = this.epoch;
    try {
      await this.staffContext(confirmedChange);
      if (epoch === this.epoch) this.archiveStaffError = '';
    } catch (e) {
      if (epoch !== this.epoch) return;
      // Only a known optional STATE cooldown belongs here. Archive reads,
      // authentication failures and unknown/global limits retain their guards.
      if (e instanceof ApiError && e.status === 429 && e.scope === 'staff:STATE')
        this.archiveStaffError = this.message(e);
      else throw e;
    } finally {
      if (epoch === this.epoch) this.emit();
    }
  }
  setArchivesActive(active: boolean) {
    this.archivesActive = active;
    if (!active) this.archiveNotesActive = false;
    if (active) void this.refreshArchives();
  }
  async refreshArchives(refreshStaff = false) {
    if (
      this.phase !== 'ready' ||
      this.archivesBusy ||
      Date.now() < this.api.pauseUntil ||
      !this.can('archives.read')
    )
      return;
    this.archivesBusy = true;
    this.archivesLoading = true;
    this.emit();
    const epoch = this.epoch,
      previous = this.api.archives.lastHead;
    try {
      const profile = await this.readProfile();
      if (!this.lifecycle?.catalogue) {
        const d = await this.api.lifecycle(profile);
        if (epoch !== this.epoch) return;
        this.lifecycle = d;
      }
      const raids = await this.api.archives.read();
      if (epoch !== this.epoch) return;
      this.archives = raids;
      // Frozen archives and linked logs have their own authenticated readers.
      // Fetch live staff metadata only for an explicit action or an open note.
      if (refreshStaff || this.archiveNotesActive)
        await this.refreshArchiveStaff(!!previous && previous !== this.api.archives.lastHead);
      if (epoch === this.epoch) this.archivesError = '';
    } catch (e) {
      if (epoch === this.epoch) {
        this.archivesError = this.message(e);
        if (e instanceof ApiError && [401, 403].includes(e.status)) {
          this.archives = [];
          this.staffDocument = null;
          this.accessAt = 0;
          void this.rights().catch(() => this.emit());
        }
      }
    } finally {
      if (epoch === this.epoch) {
        this.archivesBusy = false;
        this.archivesLoading = false;
        this.emit();
      }
    }
  }
  archiveAuthority(id: string): Json | null {
    const d = this.staffDocument;
    if (
      !d ||
      d.contract !== 'MPREG_STAFF_V7' ||
      d.staffAccess?.role !== 'STAFF' ||
      !d.staffAccess.permissions?.includes('archives.read') ||
      Date.parse(d.expiresAt) <= Date.now()
    )
      return null;
    return d.events?.find((e: Json) => e.eventId === id) || null;
  }
  saveNoteDraft(
    id: string,
    draft: { text: string; revision: string; archiveRevision: string; dirty: boolean },
  ) {
    if (!this.user) return;
    this.noteDrafts[id] = draft;
    localStorage.setItem('moula-web:notes:1:' + this.user.id, JSON.stringify(this.noteDrafts));
    this.emit();
  }
  loadNoteDrafts() {
    if (!this.user) return;
    try {
      const d = JSON.parse(localStorage.getItem('moula-web:notes:1:' + this.user.id) || '{}');
      if (
        d &&
        typeof d === 'object' &&
        !Array.isArray(d) &&
        Object.keys(d).length <= 128 &&
        Object.values(d).every(
          (n: any) =>
            n &&
            typeof n.text === 'string' &&
            n.text.length <= 4096 &&
            /^\d+$/.test(n.revision) &&
            /^\d+$/.test(n.archiveRevision) &&
            typeof n.dirty === 'boolean',
        )
      )
        this.noteDrafts = d;
    } catch {
      this.error = 'Saved Staff Note drafts could not be read. They have been preserved.';
    }
  }
  async archiveAction(
    id: string,
    kind: 'EDIT_ARCHIVE' | 'DELETE_ARCHIVE' | 'STAFF_NOTE',
    expectedRevision: string,
    fields: Json = {},
  ) {
    if (
      this.ops.some(
        (o) =>
          o.kind === 'archive' &&
          o.eventId === id &&
          !(kind === 'STAFF_NOTE' && o.body.intent.kind === 'STAFF_NOTE' && o.state === 'CONFLICT'),
      )
    )
      throw Error('An archive action is already awaiting confirmation. Your input is preserved.');
    const profile = await this.profile();
    await this.staffContext();
    const e = this.archiveAuthority(id),
      note = e?.staffNote;
    const allowed =
      kind === 'STAFF_NOTE'
        ? note?.canWrite === true && this.can('events.manage')
        : e?.archive?.[kind === 'EDIT_ARCHIVE' ? 'canEdit' : 'canDelete'] === true &&
          this.can(kind === 'EDIT_ARCHIVE' ? 'events.manage' : 'events.delete');
    if (!allowed)
      throw Error('Current staff archive permission is required. Your input is preserved.');
    if (
      String(kind === 'STAFF_NOTE' ? note.revision : e!.archive.revision) !== expectedRevision ||
      (kind === 'STAFF_NOTE' && String(note.archiveRevision) !== fields.archiveRevision)
    )
      throw Error(
        'The archive or note changed. Your input is preserved; review the current version.',
      );
    if (
      kind === 'STAFF_NOTE' &&
      (typeof fields.noteText !== 'string' ||
        new TextEncoder().encode(fields.noteText).length > 4096 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(fields.noteText))
    )
      throw Error('A note can contain up to 4096 UTF-8 bytes.');
    const intent = {
      contract: 'MPARCHIVE_OP_V1',
      kind,
      operationId: crypto.randomUUID(),
      guildId: GUILD,
      sourceId: profile.sourceId,
      actorGuid: profile.guid,
      realm: profile.realm,
      eventId: id,
      expectedRevision,
      clientRevision: revision(),
      ...fields,
    };
    const body = { action: 'COMMAND', profile, intent, intentHash: await digest(intent) };
    if (kind === 'STAFF_NOTE')
      this.ops = this.ops.filter(
        (o) =>
          !(
            o.kind === 'archive' &&
            o.eventId === id &&
            o.body.intent.kind === 'STAFF_NOTE' &&
            o.state === 'CONFLICT'
          ),
      );
    this.ops.push({
      operationId: intent.operationId,
      path: 'moula-registration-staff',
      body,
      kind: 'archive',
      eventId: id,
      createdAt: Date.now(),
      state: 'LOCAL_PENDING',
    });
    this.persist();
    this.notice = 'Archive request saved. Waiting for central confirmation.';
    this.emit();
    this.schedule();
  }
  async archive(event: RaidEvent, phaseId: string) {
    const p = await this.profile(),
      d = await this.staffContext();
    const e = d.events.find((x: Json) => x.eventId === event.id);
    if (!e?.archive?.canArchive) throw Error('This event cannot currently be archived');
    const intent = {
      contract: 'MPARCHIVE_OP_V1',
      kind: 'ARCHIVE',
      operationId: crypto.randomUUID(),
      guildId: GUILD,
      sourceId: p.sourceId,
      actorGuid: p.guid,
      realm: p.realm,
      eventId: event.id,
      expectedRevision: e.archive.revision,
      clientRevision: revision(),
      phaseId,
    };
    const body = { action: 'COMMAND', profile: p, intent, intentHash: await digest(intent) };
    this.ops.push({
      operationId: intent.operationId,
      path: 'moula-registration-staff',
      body,
      kind: 'archive',
      eventId: event.id,
      createdAt: Date.now(),
      state: 'LOCAL_PENDING',
    });
    this.persist();
    this.emit();
    this.schedule();
  }
  async reconcile(op: Operation) {
    const p = await this.profile();
    const d =
      op.kind === 'event'
        ? await this.api.lifecycle(p, [op.operationId])
        : await this.api.document(
            await this.api.edge(
              'moula-registration-staff',
              {
                action: 'RECEIPTS',
                profile: p,
                operationIds: [op.operationId],
                staffContract: 'MPREG_STAFF_V7',
                choiceContract: 'MPREG_CHOICE_V3',
              },
              true,
            ),
            'MPREG_STAFF_V7',
          );
    const r = d.receipts?.find((r: Json) => r.operationId === op.operationId);
    // Retire only pre-fix creates rejected by the old 9-digit guard, after
    // a signed STATE confirms no receipt. Never send the failed create again.
    if (
      !r &&
      d.canCreate === true &&
      op.legacyEventRetirePending &&
      this.isLegacyRejectedCreate(op)
    ) {
      this.ops = this.ops.filter((item) => item !== op);
      this.persist();
      this.notice = 'Previous failed event request discarded. You can create the event again.';
      return;
    }
    if (!r) {
      op.reads = (op.reads || 0) + 1;
      if (op.reads >= 8) {
        op.state = 'FAILED';
        op.reason =
          'No confirmed result yet. Check the connection to resume receipt verification; do not submit a duplicate.';
        this.persist();
      }
      return;
    }
    const i = op.body.intent;
    if (
      r.actor !== this.user?.id ||
      r.intentHash !== op.body.intentHash ||
      r.clientRevision !== i.clientRevision ||
      r.kind !== i.kind ||
      r.eventId !== i.eventId ||
      (op.kind === 'spec' &&
        (r.registrationId !== i.registrationId || r.targetStatus !== i.targetStatus))
    )
      throw new ApiError(502, 'INVALID_RECEIPT');
    if (await this.retireRejectedCreate(op, r)) return;
    if (r.status === 'ACK') {
      this.ops = this.ops.filter((o) => o !== op);
      this.persist();
      this.notice = 'Change confirmed by the server.';
      this.readTicket++;
      if (op.kind === 'event' || op.kind === 'archive') await this.refreshIndex();
      if (op.kind === 'archive' && this.archivesActive) await this.refreshArchives(true);
      if (this.selected === op.eventId) await this.refreshDetail();
    } else if (['CONFLICT', 'FAILED', 'REJECTED'].includes(r.status))
      this.conflict(op, String(r.reason || r.status));
  }
  async tick() {
    if (this.phase !== 'ready' || this.disposed) return;
    if (this.cooldown) {
      if (Date.now() >= this.cooldown) {
        this.cooldown = 0;
        this.retryCount = 0;
        this.schedule();
      }
      this.emit();
    }
    if (Date.now() < this.api.pauseUntil || document.hidden || this.busy) return;
    const second = Math.floor(Date.now() / 1000);
    if (!this.writeLease && second % 5 === 0 && this.user) {
      await this.claimLease(this.user.id, this.epoch);
      if (this.writeLease) {
        this.ops = readOutbox(this.user.id);
        this.loadDrafts();
        this.recheckLegacyBindingRejections();
        this.recheckLegacyRejectedCreates();
        this.schedule();
        this.emit();
      }
    }
    if (second % 60 === 0)
      void this.rights().catch((e) => {
        this.error = this.message(e);
        this.emit();
      });
    if (
      this.archivesActive &&
      !this.archivesBusy &&
      !this.staffRead &&
      ((this.staffRetryAt && Date.now() >= this.staffRetryAt) ||
        (this.archiveNotesActive &&
          Date.now() - this.staffStateAt >= 65000 &&
          Date.now() >= this.staffRetryAt))
    )
      void this.refreshArchives(true);
    else if (second % 30 === 0 && this.archivesActive) void this.refreshArchives();
    if (second % 30 === 0 && !this.readBusy) {
      this.readBusy = true;
      const epoch = this.epoch;
      try {
        const r = await this.api.rpc('event_delta_v1', {
          g: GUILD,
          after_: this.cursor,
          through_: null,
          n: 64,
        });
        if (epoch !== this.epoch) return;
        if (r.status === 'RESET_REQUIRED' || r.entries?.length) {
          this.readBusy = false;
          await this.refreshIndex();
          await this.refreshDetail();
        } else if (r.throughSequence) this.cursor = String(r.throughSequence);
      } catch (e) {
        if (epoch === this.epoch) {
          this.error = this.message(e);
          this.emit();
        }
      } finally {
        this.readBusy = false;
      }
    }
  }
  retry() {
    this.recheckRejectedCreateDocuments();
    for (const o of this.ops)
      if (o.state === 'FAILED') {
        o.state = 'PENDING';
        o.reads = 0;
      }
    this.retryCount = 0;
    this.error = this.pendingConflict();
    this.schedule();
    void this.refreshIndex();
    if (this.archivesActive) void this.refreshArchives(true);
  }
  exportPending() {
    return JSON.stringify(
      {
        schema: 1,
        owner: this.user?.id,
        operations: this.ops,
        drafts: this.drafts,
        notes: this.noteDrafts,
        rejectedEventCreates: this.rejectedCreates(),
      },
      null,
      2,
    );
  }
  discardDraft(eventId: string) {
    if (this.ops.some((o) => o.eventId === eventId && !['CONFLICT', 'FAILED'].includes(o.state)))
      throw Error('An in-flight operation must be reconciled first');
    this.ops = this.ops.filter((o) => o.eventId !== eventId);
    delete this.drafts[eventId];
    this.persist();
    void this.refreshDetail();
    this.emit();
  }
}
function compositionShape(c: Composition) {
  return compositionIntent(c);
}
export const planner = new Planner();
