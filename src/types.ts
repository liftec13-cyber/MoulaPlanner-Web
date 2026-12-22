export type Json = Record<string, any>;
export type Format = 10 | 20 | 40;
export type Signup =
  'REGISTERED' | 'TENTATIVE' | 'LATE' | 'BENCH' | 'ABSENT' | 'UNREGISTERED' | 'UNKNOWN';
export interface Player {
  id: string;
  person: string | null;
  name: string;
  class: string | null;
  spec: string | null;
  originalSpec: string | null;
  originalClass?: string | null;
  characterId: string | null;
  status: Signup;
  revision: string;
  role: string;
  category: string;
}
export interface Slot {
  group: number;
  slot: number;
  registrationId: string;
  characterId: string | null;
}
export interface Composition {
  id: string;
  eventId: string;
  name: string;
  format: Format;
  revision: string;
  origin: string;
  slots: Slot[];
  roleOverrides: Json[];
}
export interface RaidEvent {
  id: string;
  title: string;
  startsAt: string | null;
  description: string;
  revision: string;
  channelId: string | null;
  archived: boolean;
  raw: Json;
}
export interface EventDetail {
  bindingsVersion?: 1;
  eventId: string;
  players: Player[];
  compositions: Composition[];
  basis: Json;
  token: string;
}
export interface StaffAccess {
  role: 'STAFF';
  permissions: string[];
  policyRevision: string;
  configRevision: string | null;
  profile: Json | null;
  profileExpiresAt: string | null;
}
export interface LocalCopy {
  sourceEvent: string;
  format: Format;
  slots: { group: number; slot: number; person: string; name: string }[];
}
export interface Operation {
  operationId: string;
  path: string;
  body: Json;
  kind: 'comps' | 'spec' | 'event' | 'archive';
  eventId: string;
  compositionId?: string;
  createdAt: number;
  state: 'LOCAL_PENDING' | 'SENDING' | 'PENDING' | 'CONFLICT' | 'FAILED';
  reason?: string;
  reads?: number;
  recoveryOf?: string;
  recoveryBlocked?: boolean;
  rebasedFrom?: string;
  legacyRechecked?: boolean;
  legacyEventRetirePending?: boolean;
}
