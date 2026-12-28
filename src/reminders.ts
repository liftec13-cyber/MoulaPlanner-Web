import type { Api } from './api.ts';
export interface UnregisteredMember {
  id: string;
  name: string;
}
export interface ReminderList {
  schema: 1;
  actorId: string;
  eventId: string;
  members: UnregisteredMember[];
  canSend: boolean;
  message: string;
  checkedAt: string;
  lastSentAt?: string | null;
  deliveries?: DeliveryRecord[];
  batch?: DeliveryBatch | null;
  event: { id: string; title: string; startsAt: string; channelId: string; channelUrl: string };
}
export type DeliveryState = 'SENT' | 'REFUSED' | 'SKIPPED' | 'UNKNOWN';
export interface DeliveryRecord {
  recipientId: string;
  operationId: string;
  state: DeliveryState | 'PENDING' | 'IN_PROGRESS';
  reason?: string | null;
  updatedAt: string;
  messageId?: string;
  sentAt?: string | null;
}
export interface DeliveryBatch {
  operationId: string;
  total: number;
  sent: number;
  refused: number;
  unknown: number;
  skipped: number;
  pending: number;
  inProgress: number;
}
export function readDeliveryHistory(v: any): {
  deliveries: DeliveryRecord[];
  batch: DeliveryBatch | null;
} {
  const deliveries = v.deliveries ?? [],
    batch = v.batch ?? null;
  if (
    !Array.isArray(deliveries) ||
    deliveries.length > 20000 ||
    new Set(deliveries.map((r) => r?.recipientId)).size !== deliveries.length ||
    deliveries.some(
      (r) =>
        !snow(r?.recipientId) ||
        typeof r.operationId !== 'string' ||
        !uuid(r.operationId) ||
        !['SENT', 'REFUSED', 'SKIPPED', 'UNKNOWN', 'PENDING', 'IN_PROGRESS'].includes(r.state) ||
        typeof r.updatedAt !== 'string' ||
        !validReminderSentAt(r.updatedAt) ||
        (r.state === 'SENT' && (!snow(r.messageId) || !r.sentAt || !validReminderSentAt(r.sentAt))),
    )
  )
    throw Error('REMINDERS_RESPONSE_INVALID');
  const keys = ['sent', 'refused', 'unknown', 'skipped', 'pending', 'inProgress'];
  if (
    batch &&
    (!uuid(batch.operationId) ||
      !Number.isInteger(batch.total) ||
      batch.total < 1 ||
      batch.total > 20000 ||
      keys.some((k) => !Number.isInteger(batch[k]) || batch[k] < 0) ||
      keys.reduce((n, k) => n + batch[k], 0) !== batch.total)
  )
    throw Error('REMINDERS_RESPONSE_INVALID');
  return { deliveries, batch };
}
const uuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export function batchFor(
  operationId: string,
  ids: string[],
  receipts: Record<string, DeliveryRecord | ReminderReceipt>,
): DeliveryBatch {
  const batch: DeliveryBatch = {
    operationId,
    total: ids.length,
    sent: 0,
    refused: 0,
    unknown: 0,
    skipped: 0,
    pending: 0,
    inProgress: 0,
  };
  for (const id of ids) {
    const r = receipts[id];
    const state = r?.operationId === operationId ? r.state : 'PENDING';
    const key = (
      {
        SENT: 'sent',
        REFUSED: 'refused',
        UNKNOWN: 'unknown',
        SKIPPED: 'skipped',
        PENDING: 'pending',
        IN_PROGRESS: 'inProgress',
      } as const
    )[state];
    batch[key]++;
  }
  return batch;
}
export function batchLabel(batch: DeliveryBatch | null) {
  if (!batch) return '';
  return [
    `${batch.sent} / ${batch.total} envoyé(s)`,
    ...(batch.refused ? [`${batch.refused} refusé(s)`] : []),
    ...(batch.unknown ? [`${batch.unknown} non confirmé(s)`] : []),
    ...(batch.skipped ? [`${batch.skipped} ignoré(s)`] : []),
    ...(batch.pending ? [`${batch.pending} non traité(s)`] : []),
    ...(batch.inProgress ? [`${batch.inProgress} en cours`] : []),
  ].join(' · ');
}
export function deliveryHistoryLabel(r: DeliveryRecord | ReminderReceipt) {
  return r.state === 'PENDING'
    ? 'Non traité'
    : r.state === 'IN_PROGRESS'
      ? 'En cours'
      : r.state === 'SENT'
        ? 'Envoyé' + (r.sentAt ? ' · ' + reminderSendLabel(r.sentAt).replace('SEND AT : ', '') : '')
        : deliveryLabel(r.state, r.reason || undefined);
}
export async function prepareReminders(
  api: Api,
  owner: string,
  event: string,
  operationId: string,
  recipientIds: string[],
) {
  const v = await api.edge(
    'moula-reminders',
    { action: 'PREPARE', eventId: event, operationId, recipientIds },
    true,
  );
  if (
    v.schema !== 1 ||
    v.actorId !== owner ||
    v.eventId !== event ||
    v.operationId !== operationId ||
    v.prepared !== true
  )
    throw Error('REMINDERS_RESPONSE_INVALID');
  return readDeliveryHistory(v);
}

export interface ReminderReceipt {
  schema: 1;
  actorId: string;
  eventId: string;
  operationId: string;
  recipientId: string;
  state: DeliveryState;
  reason?: string;
  messageId?: string;
  sentAt?: string | null;
}
const snow = (s: unknown): s is string => typeof s === 'string' && /^[1-9][0-9]{14,19}$/.test(s);
const sentFormat = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
export function validReminderSentAt(value: unknown): value is string | null | undefined {
  return (
    value == null ||
    (typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,7})?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
      Number.isFinite(Date.parse(value)))
  );
}
export function latestReminderSent(current: string | null, next?: string | null) {
  return next && validReminderSentAt(next) && (!current || Date.parse(next) > Date.parse(current))
    ? next
    : current;
}
export function reminderSendLabel(value?: string | null) {
  if (!value || !validReminderSentAt(value)) return 'SEND AT : —';
  const parts = Object.fromEntries(
    sentFormat.formatToParts(new Date(value)).map((p) => [p.type, p.value]),
  );
  return `SEND AT : ${parts.hour}:${parts.minute} ${parts.day}/${parts.month}/${parts.year}`;
}
export function deliveryLabel(state: DeliveryState, reason?: string) {
  return state === 'SENT'
    ? 'Envoyé'
    : state === 'REFUSED'
      ? 'MP refusé'
      : state === 'UNKNOWN'
        ? 'Envoi non confirmé'
        : reason === 'ALREADY_RESPONDED'
          ? 'Déjà inscrit'
          : reason === 'RECENT_REMINDER'
            ? 'Rappel récent'
            : 'Ignoré';
}
export function reminderError(e: unknown) {
  const a = e as { status?: number; code?: string; retryAt?: number };
  if (a.status === 429)
    return `Rappels en pause${a.retryAt ? ' · réessaie dans ' + Math.max(1, Math.ceil((a.retryAt - Date.now()) / 1000)) + ' s' : ''}. Les compos restent disponibles.`;
  if (a.code === 'REMINDERS_PROVIDER_BLOCKED')
    return 'Lecture Raid-Helper indisponible. Réessaie avec Refresh.';
  if (a.status === 401) return 'Reconnecte-toi à Discord.';
  if (a.status === 403) return 'Droits insuffisants pour ces rappels.';
  if (a.code === 'REMINDERS_ROLES_UNAVAILABLE')
    return 'Les rôles Officiers/Goopeur ne sont pas vérifiables.';
  if (a.code === 'REMINDERS_GIF_UNAVAILABLE') return 'Le GIF doit être publié avant les rappels.';
  if (a.code === 'REMINDERS_EVENT_UNAVAILABLE')
    return 'Cet événement ou son salon est indisponible.';
  return 'Rappels indisponibles. Tes sélections sont conservées ; les compos restent disponibles.';
}
export async function readUnregistered(
  api: Api,
  owner: string,
  event: string,
  refresh = false,
): Promise<ReminderList> {
  const v = await api.edge(
    'moula-reminders',
    { action: 'LIST', eventId: event, ...(refresh ? { refresh: true } : {}) },
    true,
  );
  if (
    v.schema !== 1 ||
    v.actorId !== owner ||
    v.eventId !== event ||
    v.event?.id !== event ||
    !snow(v.event?.channelId) ||
    v.event?.channelUrl !==
      `https://discord.com/channels/1549887981014360166/${v.event.channelId}` ||
    typeof v.canSend !== 'boolean' ||
    typeof v.message !== 'string' ||
    !Number.isFinite(Date.parse(v.checkedAt)) ||
    !validReminderSentAt(v.lastSentAt) ||
    !Array.isArray(v.members) ||
    v.members.length > 20000 ||
    v.members.some(
      (m: UnregisteredMember) => !snow(m.id) || typeof m.name !== 'string' || m.name.length > 64,
    ) ||
    new Set(v.members.map((m: UnregisteredMember) => m.id)).size !== v.members.length
  )
    throw Error('REMINDERS_RESPONSE_INVALID');
  return { ...v, ...readDeliveryHistory(v) } as ReminderList;
}
export async function sendReminder(
  api: Api,
  owner: string,
  event: string,
  operation: string,
  recipient: string,
): Promise<ReminderReceipt> {
  const v = await api.edge('moula-reminders', {
    action: 'SEND',
    eventId: event,
    operationId: operation,
    recipientId: recipient,
  });
  if (
    v.schema !== 1 ||
    v.actorId !== owner ||
    v.eventId !== event ||
    v.operationId !== operation ||
    v.recipientId !== recipient ||
    !['SENT', 'REFUSED', 'SKIPPED', 'UNKNOWN'].includes(v.state) ||
    (v.state === 'SENT' && (!snow(v.messageId) || !validReminderSentAt(v.sentAt)))
  )
    throw Error('REMINDERS_RECEIPT_INVALID');
  return v as ReminderReceipt;
}
