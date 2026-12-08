import { StoredEntity } from '../clients/entity-store';
import { LocalDateTime } from '../planning/local-time';
import { ChargeAmount } from '../planning/charge-amount';

export const PLUG_SESSION_ROW_KEY = 'plug-session';

/** 'cleared' = connected, and the plan disappeared from Zonneplan after we had seen it there (spec 003 FR-022) */
export type PlanStatus = 'none' | 'pending' | 'applied' | 'failed' | 'cleared';

/** Where the session's charge amount came from: the plug-in default, the slider, or the Zonneplan app (spec 009) */
export type AmountOrigin = 'default' | 'app' | 'zonneplan';

/** The system's memory of the current plug-in session; only changed through planning/plug-session.ts */
export interface PlugSession {
  connected: boolean;
  sessionStartedAt: string | null;
  planStatus: PlanStatus;
  /** What should be active at Zonneplan */
  desiredTarget: LocalDateTime | null;
  /** What Zonneplan last accepted from us */
  appliedTarget: LocalDateTime | null;
  attemptCount: number;
  lastAttemptAt: string | null;
  lastError: string | null;
  failureNotified: boolean;
  /** Plan end last seen at Zonneplan (Dutch wall clock); differs from appliedTarget when changed in the Zonneplan app */
  zonneplanPlanEnd: LocalDateTime | null;
  /** Wall clock of the last plan we set (or adopted) at Zonneplan; kept after unplugging, so our own plan is never adopted (spec 003) */
  lastSentPlanEnd: LocalDateTime | null;
  lastRawState: string | null;
  lastCheckedAt: string | null;
  /** Zonneplan's plugged_in_at of the current session; a different value while connected = re-plugged between polls */
  pluggedInAt: string | null;
  /** The amount to add in this session; 'full' at every plug-in (spec 009 FR-003) */
  chargeAmount: ChargeAmount;
  amountOrigin: AmountOrigin;
  /** The chosen amount of the plan last sent or adopted; compared with chargeAmount to know whether to send (research §3) */
  appliedAmount: ChargeAmount | null;
  /** Energy of the plan last sent or adopted, to tell it from a change in the Zonneplan app (research §4) */
  sentWh: number | null;
  /** Energy of the plan last seen at Zonneplan */
  zonneplanPlanWh: number | null;
  /** Energy added in this session: the highest counter value seen, so it only rises (FR-006) */
  addedWh: number;
  /** Last known battery capacity; a poll without one keeps it */
  capacityWh: number | null;
}

/** Table row for PlugSession (ChargerStatus, rowKey "plug-session") */
export interface PlugSessionRow extends StoredEntity {
  connected: boolean;
  sessionStartedAt?: string;
  planStatus: PlanStatus;
  desiredTarget?: string;
  appliedTarget?: string;
  attemptCount: number;
  lastAttemptAt?: string;
  lastError?: string;
  failureNotified: boolean;
  zonneplanPlanEnd?: string;
  lastSentPlanEnd?: string;
  lastRawState?: string;
  lastCheckedAt?: string;
  pluggedInAt?: string;
  chargeAmount?: ChargeAmount;
  amountOrigin?: AmountOrigin;
  appliedAmount?: ChargeAmount;
  sentWh?: number;
  zonneplanPlanWh?: number;
  addedWh?: number;
  capacityWh?: number;
  /** Only in rows from before spec 009 */
  chargePercentage?: number;
}

/** State before the first observation: no car, no plan */
export function emptyPlugSession(): PlugSession {
  return {
    connected: false,
    sessionStartedAt: null,
    planStatus: 'none',
    desiredTarget: null,
    appliedTarget: null,
    attemptCount: 0,
    lastAttemptAt: null,
    lastError: null,
    failureNotified: false,
    zonneplanPlanEnd: null,
    lastSentPlanEnd: null,
    lastRawState: null,
    lastCheckedAt: null,
    pluggedInAt: null,
    chargeAmount: 'full',
    amountOrigin: 'default',
    appliedAmount: null,
    sentWh: null,
    zonneplanPlanWh: null,
    addedWh: 0,
    capacityWh: null
  };
}

const OPTIONAL_STRING_FIELDS = [
  'sessionStartedAt',
  'desiredTarget',
  'appliedTarget',
  'lastAttemptAt',
  'lastError',
  'zonneplanPlanEnd',
  'lastSentPlanEnd',
  'lastRawState',
  'lastCheckedAt',
  'pluggedInAt'
] as const;

/** Domain object → table row (nulls omitted) */
export function toPlugSessionRow(apiKeyHash: string, session: PlugSession): PlugSessionRow {
  const row: PlugSessionRow = {
    partitionKey: apiKeyHash,
    rowKey: PLUG_SESSION_ROW_KEY,
    connected: session.connected,
    planStatus: session.planStatus,
    attemptCount: session.attemptCount,
    failureNotified: session.failureNotified,
    chargeAmount: session.chargeAmount,
    amountOrigin: session.amountOrigin,
    addedWh: session.addedWh
  };
  if (session.appliedAmount !== null) row.appliedAmount = session.appliedAmount;
  if (session.sentWh !== null) row.sentWh = session.sentWh;
  if (session.zonneplanPlanWh !== null) row.zonneplanPlanWh = session.zonneplanPlanWh;
  if (session.capacityWh !== null) row.capacityWh = session.capacityWh;
  for (const field of OPTIONAL_STRING_FIELDS) {
    const value = session[field];
    if (value !== null) row[field] = value;
  }
  return row;
}

/** Table row → domain object (missing fields become null) */
export function fromPlugSessionRow(row: PlugSessionRow | null): PlugSession {
  const session = emptyPlugSession();
  if (!row) return session;
  session.connected = row.connected === true;
  session.planStatus = row.planStatus ?? 'none';
  session.attemptCount = row.attemptCount ?? 0;
  session.failureNotified = row.failureNotified === true;
  for (const field of OPTIONAL_STRING_FIELDS) {
    session[field] = (row[field] as string | undefined) ?? null;
  }
  // A row from before spec 009 has no capacity to convert its percentage with; it counts as full (research §13)
  session.chargeAmount = row.chargeAmount ?? (row.chargePercentage === 0 ? 0 : 'full');
  session.amountOrigin = row.amountOrigin ?? 'default';
  session.appliedAmount = row.appliedAmount ?? (session.appliedTarget ? session.chargeAmount : null);
  session.sentWh = row.sentWh ?? null;
  session.zonneplanPlanWh = row.zonneplanPlanWh ?? null;
  session.addedWh = row.addedWh ?? 0;
  session.capacityWh = row.capacityWh ?? null;
  return session;
}
