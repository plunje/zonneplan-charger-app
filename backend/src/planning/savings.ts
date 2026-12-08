import { MeterReading, PriceQuarter, SessionMeter, SessionResult, SavingsTotal } from '../models/savings';
import { SessionMeta } from '../clients/zonneplan-client';
import { toLocalDate } from './local-time';

/**
 * What a charge session saved compared with charging straight away at plug-in (spec 008). Pure: no I/O,
 * `now` is a parameter. Money is in Zonneplan's €·10⁻⁷ until a session is finished, then in cents (research §9).
 */

const QUARTER_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const ROUND_MS = 5 * 60 * 1000;
const WH_PER_KWH = 1000;
/** €·10⁻⁷ in one euro cent */
const UNITS_PER_CENT = 100_000;
/** Below this, energy left over from floating-point steps counts as none */
const EPSILON_WH = 1e-6;

/** Prices are fetched again this long after the last fetch while plugged in (research §2) */
export const PRICE_REFRESH_MS = HOUR_MS;

/** Start of the quarter an instant falls in; Dutch quarters line up with UTC quarters (whole-hour offsets) */
function quarterStart(ms: number): number {
  return Math.floor(ms / QUARTER_MS) * QUARTER_MS;
}

/** Price per quarter start (ms) */
function priceIndex(prices: PriceQuarter[]): Map<number, number> {
  return new Map(prices.map((q) => [new Date(q.start).getTime(), q.price]));
}

export interface DirectChargeInput {
  startAt: string;
  energyWh: number;
  powerW: number | null;
  prices: PriceQuarter[];
}

/**
 * Cost (€·10⁻⁷) of the session's energy charged without a break from `startAt` at `powerW`, each part at its
 * quarter's price (FR-005). Null when the power or a needed price is missing.
 */
export function directCost({ startAt, energyWh, powerW, prices }: DirectChargeInput): number | null {
  if (energyWh <= 0) return 0;
  if (powerW === null || !(powerW >= 1)) return null;
  const index = priceIndex(prices);
  let t = new Date(startAt).getTime();
  let remaining = energyWh;
  let cost = 0;
  while (remaining > EPSILON_WH) {
    const start = quarterStart(t);
    const price = index.get(start);
    if (price === undefined) return null;
    const wh = Math.min((powerW * (start + QUARTER_MS - t)) / HOUR_MS, remaining);
    cost += (wh / WH_PER_KWH) * price;
    remaining -= wh;
    t = start + QUARTER_MS;
  }
  return cost;
}

/** Readings with a zero reading at `startAt` in front, when the first reading is later (energy before it counts too) */
function withStart(readings: MeterReading[], startAt: string): MeterReading[] {
  if (readings.length === 0 || new Date(startAt).getTime() >= new Date(readings[0].at).getTime()) return readings;
  return [{ at: startAt, wh: 0, w: 0 }, ...readings];
}

/**
 * Actual cost (€·10⁻⁷) from the readings: each rise is spread evenly between its two readings and priced per
 * quarter (research §6). Null when a quarter with energy has no price.
 */
export function calculatedActualCost(readings: MeterReading[], prices: PriceQuarter[], startAt: string): number | null {
  const index = priceIndex(prices);
  const points = withStart(readings, startAt);
  let cost = 0;
  for (let i = 1; i < points.length; i++) {
    const rise = points[i].wh - points[i - 1].wh;
    if (rise <= 0) continue;
    const t0 = new Date(points[i - 1].at).getTime();
    const t1 = new Date(points[i].at).getTime();
    if (t1 <= t0) {
      const price = index.get(quarterStart(t1));
      if (price === undefined) return null;
      cost += (rise / WH_PER_KWH) * price;
      continue;
    }
    for (let q = quarterStart(t0); q < t1; q += QUARTER_MS) {
      const overlap = Math.min(q + QUARTER_MS, t1) - Math.max(q, t0);
      if (overlap <= 0) continue;
      const price = index.get(q);
      if (price === undefined) return null;
      cost += ((rise * (overlap / (t1 - t0))) / WH_PER_KWH) * price;
    }
  }
  return cost;
}

/** Instant rounded to the nearest 5 minutes, as ISO */
function roundToFive(ms: number): string {
  return new Date(Math.round(ms / ROUND_MS) * ROUND_MS).toISOString();
}

/**
 * First to last moment energy was delivered (research §8): each bounding rise is narrowed to the time it takes at
 * `powerW`, then rounded to 5 minutes. Null when the energy never rose.
 */
export function chargingPeriod(readings: MeterReading[], powerW: number | null, startAt: string): { start: string; end: string } | null {
  const points = withStart(readings, startAt);
  const rises: number[] = [];
  for (let i = 1; i < points.length; i++) if (points[i].wh > points[i - 1].wh) rises.push(i);
  if (rises.length === 0) return null;

  const durationMs = (wh: number) => (powerW !== null && powerW >= 1 ? (wh / powerW) * HOUR_MS : Infinity);
  const first = rises[0];
  const last = rises[rises.length - 1];
  const f0 = new Date(points[first - 1].at).getTime();
  const f1 = new Date(points[first].at).getTime();
  const l0 = new Date(points[last - 1].at).getTime();
  const l1 = new Date(points[last].at).getTime();
  const start = Math.max(f0, f1 - durationMs(points[first].wh - points[first - 1].wh));
  const end = Math.min(l1, l0 + durationMs(points[last].wh - points[last - 1].wh));
  return { start: roundToFive(start), end: roundToFive(end) };
}

export interface ReadingObservation {
  energyDeliveredWh: number;
  powerW: number;
  sessionMeta: SessionMeta;
}

/** Newer non-null figures win; an empty timeline is no news */
function mergeMeta(kept: SessionMeta, seen: SessionMeta): SessionMeta {
  return {
    costTotal: seen.costTotal ?? kept.costTotal,
    chargedEnergy: seen.chargedEnergy ?? kept.chargedEnergy,
    averageCostInCents: seen.averageCostInCents ?? kept.averageCostInCents,
    flexResult: seen.flexResult ?? kept.flexResult,
    timeline: seen.timeline && seen.timeline.length > 0 ? seen.timeline : kept.timeline
  };
}

/**
 * Add one poll to the meter (research §7). Every rise and every reading while (or just after) charging is kept.
 * Of an idle stretch only its first and last reading are kept, so a car standing plugged in for days adds
 * nothing, while the energy of the next rise is still spread from the moment it really started.
 */
export function recordReading(meter: SessionMeter, observation: ReadingObservation, now: Date): SessionMeter {
  const reading: MeterReading = { at: now.toISOString(), wh: observation.energyDeliveredWh, w: observation.powerW };
  const readings = meter.readings;
  const last = readings[readings.length - 1];
  // The counter only rises within a session; a lower value is stale and would make the next reading a false rise
  if (last && reading.wh < last.wh) return meter;
  const idle = !!last && reading.wh === last.wh && reading.w === 0 && last.w === 0;
  const beforeLast = readings[readings.length - 2];
  const extendsIdleStretch = idle && !!beforeLast && beforeLast.wh === last.wh && beforeLast.w === 0;
  return {
    ...meter,
    readings: extendsIdleStretch ? [...readings.slice(0, -1), reading] : [...readings, reading],
    maxPowerW: Math.max(meter.maxPowerW, observation.powerW),
    zonneplan: mergeMeta(meter.zonneplan, observation.sessionMeta)
  };
}

/** Fetched quarters merged into the kept ones: unique by start, sorted, nothing before the plug-in quarter */
export function mergePrices(existing: PriceQuarter[], fetched: PriceQuarter[], fromIso: string): PriceQuarter[] {
  const from = quarterStart(new Date(fromIso).getTime());
  const byStart = new Map<number, PriceQuarter>();
  for (const q of [...existing, ...fetched]) {
    const start = new Date(q.start).getTime();
    if (start >= from) byStart.set(start, q);
  }
  return [...byStart.entries()].sort(([a], [b]) => a - b).map(([, q]) => q);
}

/** Prices are due at the first poll of a session, and an hour after the last fetch */
export function pricesDue(meter: SessionMeter, now: Date): boolean {
  return !meter.pricesFetchedAt || now.getTime() - new Date(meter.pricesFetchedAt).getTime() >= PRICE_REFRESH_MS;
}

export interface FinishOptions {
  /** Use Zonneplan's session cost as the actual cost (only once its scale and tax basis are confirmed, research §1) */
  useZonneplanCost: boolean;
}

const toCents = (units: number) => Math.round(units / UNITS_PER_CENT);

/** Turn a finished meter into the session's result (FR-003); null when no energy was delivered (FR-007) */
export function finishMeter(meter: SessionMeter, now: Date, options: FinishOptions): SessionResult | null {
  const energyWh = Math.max(0, ...meter.readings.map((x) => x.wh));
  if (energyWh <= 0) return null;

  const startAt = meter.pluggedInAt ?? meter.sessionStartedAt;
  // Direct charging runs at full speed: the highest power seen, but never below the car's normal power, because a
  // session charged only on solar runs at a fixed lower power (1500 W, live check 2026-11-04, research §5)
  const vehicleW = meter.vehiclePowerW ?? 0;
  const [powerW, powerSource]: [number | null, SessionResult['powerSource']] =
    meter.maxPowerW >= 1 && meter.maxPowerW >= vehicleW ? [meter.maxPowerW, 'observed'] : vehicleW >= 1 ? [vehicleW, 'vehicle'] : [null, null];

  const fromZonneplan = options.useZonneplanCost && meter.zonneplan.costTotal !== null;
  const actualUnits = fromZonneplan ? meter.zonneplan.costTotal : calculatedActualCost(meter.readings, meter.prices, startAt);
  const directUnits = directCost({ startAt, energyWh, powerW, prices: meter.prices });

  const actualCents = actualUnits === null ? null : toCents(actualUnits);
  const directCents = directUnits === null ? null : toCents(directUnits);
  const savedCents = actualCents !== null && directCents !== null ? directCents - actualCents : null;
  const last = meter.readings[meter.readings.length - 1];
  const period = chargingPeriod(meter.readings, powerW, startAt) ?? { start: startAt, end: last.at };

  return {
    sessionStartedAt: meter.sessionStartedAt,
    finishedAt: now.toISOString(),
    chargingStart: period.start,
    chargingEnd: period.end,
    energyWh,
    actualCents,
    actualSource: fromZonneplan ? 'zonneplan' : 'calculated',
    directCents,
    savedCents,
    powerW,
    powerSource,
    counted: savedCents !== null,
    stillChargingAtLastCheck: last.w > 0
  };
}

/** The last session as the API shows it (contracts/savings-api.md) */
export interface LastSessionView {
  chargingStart: string;
  chargingEnd: string;
  energyWh: number;
  actualCents: number | null;
  actualAvgCentsPerKwh: number | null;
  directCents: number | null;
  directAvgCentsPerKwh: number | null;
  savedCents: number | null;
  savedPercentage: number | null;
}

/** Add the per-kWh averages and the whole-percent saving (research §9) */
export function toLastSessionView(result: SessionResult): LastSessionView {
  const kwh = result.energyWh / WH_PER_KWH;
  const perKwh = (cents: number | null) => (cents === null ? null : Math.round(cents / kwh));
  return {
    chargingStart: result.chargingStart,
    chargingEnd: result.chargingEnd,
    energyWh: result.energyWh,
    actualCents: result.actualCents,
    actualAvgCentsPerKwh: perKwh(result.actualCents),
    directCents: result.directCents,
    directAvgCentsPerKwh: perKwh(result.directCents),
    savedCents: result.savedCents,
    savedPercentage:
      result.savedCents !== null && result.directCents !== null && result.directCents > 0 ? Math.round((result.savedCents / result.directCents) * 100) : null
  };
}

/** A new total starting today (Dutch date): first use (FR-011) or a reset (FR-022) */
export function newTotal(now: Date, resetBy: string | null = null): SavingsTotal {
  return { since: toLocalDate(now), savedCents: 0, energyWh: 0, sessionCount: 0, resetAt: resetBy ? now.toISOString() : null, resetBy };
}

/** Add a finished session to the total; one with an unknown saving changes nothing (FR-010) */
export function addToTotal(total: SavingsTotal, result: SessionResult): SavingsTotal {
  if (!result.counted || result.savedCents === null) return total;
  return {
    ...total,
    savedCents: total.savedCents + result.savedCents,
    energyWh: total.energyWh + result.energyWh,
    sessionCount: total.sessionCount + 1
  };
}
