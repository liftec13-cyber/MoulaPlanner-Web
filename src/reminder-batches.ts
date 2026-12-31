import type { Api } from './api.ts';
import {
  prepareReminders,
  sendReminder,
  latestReminderSent,
  reminderError,
  type ReminderList,
  type DeliveryRecord,
  type ReminderReceipt,
} from './reminders.ts';
type Receipt = ReminderReceipt | DeliveryRecord;
type Ports = { prepare: typeof prepareReminders; send: typeof sendReminder };
export interface ReminderJob {
  owner: string;
  eventId: string;
  operationId: string;
  ids: string[];
  list: ReminderList;
  receipts: Record<string, Receipt>;
  running: boolean;
  outcome: 'RUNNING' | 'DONE' | 'STOPPED' | 'FAILED';
  status: string;
  retryAt: number;
  lastSentAt: string | null;
  done?: Promise<void>;
}
export function completedRecipient(job: ReminderJob, id: string) {
  const r = job.receipts[id];
  return (
    r?.operationId === job.operationId &&
    ['SENT', 'REFUSED', 'SKIPPED', 'UNKNOWN'].includes(r.state)
  );
}
export class ReminderBatches {
  private jobs = new Map<string, ReminderJob>();
  private listeners = new Set<() => void>();
  private version = 0;
  constructor(
    private ports: Ports = { prepare: prepareReminders, send: sendReminder },
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private now: () => number = Date.now,
  ) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.version;
  private emit() {
    this.version++;
    for (const listener of this.listeners) listener();
  }
  get(owner: string, eventId: string) {
    return this.jobs.get(owner + '|' + eventId);
  }
  observe(owner: string, eventId: string, list: ReminderList) {
    const job = this.get(owner, eventId);
    if (!job || job.running) return;
    if (job.outcome === 'DONE') this.jobs.delete(owner + '|' + eventId);
    else {
      job.list = list;
      for (const r of list.deliveries || [])
        if (r.operationId === job.operationId) job.receipts[r.recipientId] = r;
      job.lastSentAt = latestReminderSent(job.lastSentAt, list.lastSentAt);
    }
    this.emit();
  }
  start(options: {
    api: Api;
    owner: string;
    eventId: string;
    ids: string[];
    list: ReminderList;
    allowed: () => boolean;
    watch: (listener: () => void) => () => void;
  }): Promise<void> {
    const key = options.owner + '|' + options.eventId,
      previous = this.jobs.get(key);
    if (previous?.running) return previous.done || Promise.resolve();
    if (
      !options.allowed() ||
      !options.ids.length ||
      options.ids.length > 200 ||
      new Set(options.ids).size !== options.ids.length
    )
      return Promise.resolve();
    // Completed jobs may be forgotten after a verified read. Unfinished operations
    // retain their identity so a manual retry cannot duplicate an uncertain POST.
    if (!previous && this.jobs.size >= 32) {
      for (const [k, j] of this.jobs) if (j.outcome === 'DONE') this.jobs.delete(k);
      if (this.jobs.size >= 32) throw Error('REMINDERS_LOCAL_CAPACITY');
    }
    const resume = previous && previous.outcome !== 'DONE';
    const job: ReminderJob = {
      owner: options.owner,
      eventId: options.eventId,
      operationId: resume ? previous.operationId : crypto.randomUUID(),
      ids: [...options.ids],
      list: options.list,
      receipts: resume ? { ...previous.receipts } : {},
      running: true,
      outcome: 'RUNNING',
      status: 'Envoi des rappels…',
      retryAt: 0,
      lastSentAt: options.list.lastSentAt || null,
    };
    this.jobs.set(key, job);
    let stopped = false;
    const valid = () => !stopped && options.allowed();
    const stop = () => {
      stopped = true;
      job.outcome = 'STOPPED';
      job.status =
        'Lot interrompu : compte, droits ou événement modifiés. Les confirmations sont conservées.';
      this.emit();
    };
    const unwatch = options.watch(() => {
      if (!options.allowed() && !stopped) stop();
    });
    const pause = async (ms: number) => {
      const end = this.now() + ms;
      while (this.now() < end) {
        if (!valid()) return false;
        await this.sleep(Math.min(250, end - this.now()));
      }
      return valid();
    };
    const run = async () => {
      try {
        this.emit();
        if (!valid()) {
          stop();
          return;
        }
        const prepared = await this.ports.prepare(
          options.api,
          job.owner,
          job.eventId,
          job.operationId,
          job.ids,
        );
        const confirmed = Object.fromEntries(
          Object.entries(job.receipts).filter(([id]) => completedRecipient(job, id)),
        );
        job.receipts = {
          ...Object.fromEntries(prepared.deliveries.map((r) => [r.recipientId, r])),
          ...confirmed,
        };
        this.emit();
        let attempted = false;
        for (let i = 0; i < job.ids.length; i++) {
          const id = job.ids[i];
          if (!valid()) {
            stop();
            return;
          }
          if (completedRecipient(job, id)) continue;
          if (attempted && !(await pause(2100))) {
            stop();
            return;
          }
          if (!valid()) {
            stop();
            return;
          }
          let result: ReminderReceipt;
          for (let attempt = 0; ; attempt++) {
            if (!valid()) {
              stop();
              return;
            }
            try {
              result = await this.ports.send(
                options.api,
                job.owner,
                job.eventId,
                job.operationId,
                id,
              );
              break;
            } catch (e) {
              const err = e as { status?: number; retryAt?: number },
                wait = (err.retryAt || 0) - this.now();
              if (!valid()) {
                stop();
                return;
              }
              if (err.status !== 429 || attempt >= 2 || wait <= 0 || wait > 60000) throw e;
              job.retryAt = err.retryAt!;
              job.status = 'En pause · reprise du lot après le délai Discord';
              this.emit();
              if (!(await pause(wait))) {
                stop();
                return;
              }
              job.retryAt = 0;
            }
          }
          attempted = true;
          // Even when navigation occurred during this request, keep its verified
          // receipt under the original context; never dispatch the next player.
          job.receipts[id] = result;
          if (result.state === 'SENT')
            job.lastSentAt = latestReminderSent(job.lastSentAt, result.sentAt);
          if (!valid()) {
            stop();
            return;
          }
          job.status = `${i + 1} / ${job.ids.length} traité(s)`;
          this.emit();
        }
        job.outcome = 'DONE';
      } catch (e) {
        if (!valid()) stop();
        else {
          job.outcome = 'FAILED';
          job.status = 'Lot interrompu. ' + reminderError(e);
        }
      } finally {
        unwatch();
        job.running = false;
        job.retryAt = 0;
        this.emit();
      }
    };
    job.done = run();
    return job.done;
  }
}
export const reminderBatches = new ReminderBatches();
