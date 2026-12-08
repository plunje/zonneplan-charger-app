import { StoredEntity } from '../clients/entity-store';
import { PriceQuarter, SessionMeta } from '../clients/zonneplan-client';
import { LocalDate } from '../planning/local-time';

export type { PriceQuarter, SessionMeta } from '../clients/zonneplan-client';

/** Rows in the household's ChargerStatus partition (spec 008 data-model.md) */
export const SESSION_METER_ROW_KEY = 'session-meter';
export const LAST_SESSION_RESULT_ROW_KEY = 'last-session-result';
export const SAVINGS_TOTAL_ROW_KEY = 'savings-total';

/** One poll's reading of the session: energy so far (Wh) and power (W) */
export interface MeterReading {
  at: string;
  wh: number;
  w: number;
}

/** What the system gathers during one plug-in session, because Zonneplan forgets it at unplug (research §1) */
export interface SessionMeter {
  /** PlugSession.sessionStartedAt this meter belongs to */
  sessionStartedAt: string;
  /** Zonneplan's plugged_in_at: where direct charging starts */
  pluggedInAt: string | null;
  readings: MeterReading[];
  maxPowerW: number;
  vehiclePowerW: number | null;
  /** Quarters from the plug-in quarter onward, sorted, unique by start */
  prices: PriceQuarter[];
  pricesFetchedAt: string | null;
  /** Last non-null session figures Zonneplan reported */
  zonneplan: SessionMeta;
}

/** The last finished session with delivered energy; money in cents */
export interface SessionResult {
  sessionStartedAt: string;
  finishedAt: string;
  chargingStart: string;
  chargingEnd: string;
  energyWh: number;
  /** null when the prices it needs are missing */
  actualCents: number | null;
  actualSource: 'zonneplan' | 'calculated';
  /** null = saving unknown (FR-010) */
  directCents: number | null;
  /** directCents − actualCents; negative = extra cost (FR-009) */
  savedCents: number | null;
  powerW: number | null;
  powerSource: 'observed' | 'vehicle' | null;
  counted: boolean;
  stillChargingAtLastCheck: boolean;
}

/** One running total per household (FR-008) */
export interface SavingsTotal {
  since: LocalDate;
  savedCents: number;
  energyWh: number;
  sessionCount: number;
  resetAt: string | null;
  resetBy: string | null;
}

export interface SessionMeterRow extends StoredEntity {
  sessionStartedAt: string;
  pluggedInAt?: string;
  readingsJson: string;
  maxPowerW: number;
  vehiclePowerW?: number;
  pricesJson: string;
  pricesFetchedAt?: string;
  zonneplanJson: string;
}

export interface SessionResultRow extends StoredEntity {
  resultJson: string;
}

export interface SavingsTotalRow extends StoredEntity {
  since: string;
  savedCents: number;
  energyWh: number;
  sessionCount: number;
  resetAt?: string;
  resetBy?: string;
}

/** Session figures before Zonneplan reported any */
export function emptySessionMeta(): SessionMeta {
  return { costTotal: null, chargedEnergy: null, averageCostInCents: null, flexResult: null, timeline: null };
}

export function toSessionMeterRow(apiKeyHash: string, meter: SessionMeter): SessionMeterRow {
  const row: SessionMeterRow = {
    partitionKey: apiKeyHash,
    rowKey: SESSION_METER_ROW_KEY,
    sessionStartedAt: meter.sessionStartedAt,
    readingsJson: JSON.stringify(meter.readings),
    maxPowerW: meter.maxPowerW,
    pricesJson: JSON.stringify(meter.prices),
    zonneplanJson: JSON.stringify(meter.zonneplan)
  };
  if (meter.pluggedInAt) row.pluggedInAt = meter.pluggedInAt;
  if (meter.vehiclePowerW !== null) row.vehiclePowerW = meter.vehiclePowerW;
  if (meter.pricesFetchedAt) row.pricesFetchedAt = meter.pricesFetchedAt;
  return row;
}

export function fromSessionMeterRow(row: SessionMeterRow | null): SessionMeter | null {
  if (!row) return null;
  return {
    sessionStartedAt: row.sessionStartedAt,
    pluggedInAt: row.pluggedInAt ?? null,
    readings: row.readingsJson ? JSON.parse(row.readingsJson) : [],
    maxPowerW: row.maxPowerW ?? 0,
    vehiclePowerW: row.vehiclePowerW ?? null,
    prices: row.pricesJson ? JSON.parse(row.pricesJson) : [],
    pricesFetchedAt: row.pricesFetchedAt ?? null,
    zonneplan: row.zonneplanJson ? { ...emptySessionMeta(), ...JSON.parse(row.zonneplanJson) } : emptySessionMeta()
  };
}

export function toSessionResultRow(apiKeyHash: string, result: SessionResult): SessionResultRow {
  return { partitionKey: apiKeyHash, rowKey: LAST_SESSION_RESULT_ROW_KEY, resultJson: JSON.stringify(result) };
}

export function fromSessionResultRow(row: SessionResultRow | null): SessionResult | null {
  return row?.resultJson ? (JSON.parse(row.resultJson) as SessionResult) : null;
}

export function toSavingsTotalRow(apiKeyHash: string, total: SavingsTotal): SavingsTotalRow {
  const row: SavingsTotalRow = {
    partitionKey: apiKeyHash,
    rowKey: SAVINGS_TOTAL_ROW_KEY,
    since: total.since,
    savedCents: total.savedCents,
    energyWh: total.energyWh,
    sessionCount: total.sessionCount
  };
  if (total.resetAt) row.resetAt = total.resetAt;
  if (total.resetBy) row.resetBy = total.resetBy;
  return row;
}

export function fromSavingsTotalRow(row: SavingsTotalRow | null): SavingsTotal | null {
  if (!row) return null;
  return {
    since: row.since,
    savedCents: row.savedCents ?? 0,
    energyWh: row.energyWh ?? 0,
    sessionCount: row.sessionCount ?? 0,
    resetAt: row.resetAt ?? null,
    resetBy: row.resetBy ?? null
  };
}
