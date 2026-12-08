import { EntityStore } from '../clients/entity-store';
import { ChargePointObservation, PriceQuarter, selectVehicle } from '../clients/zonneplan-client';
import { PlugSession } from '../models/plug-session';
import {
  LAST_SESSION_RESULT_ROW_KEY,
  SAVINGS_TOTAL_ROW_KEY,
  SESSION_METER_ROW_KEY,
  SavingsTotal,
  SavingsTotalRow,
  SessionMeter,
  SessionMeterRow,
  SessionResult,
  SessionResultRow,
  emptySessionMeta,
  fromSavingsTotalRow,
  fromSessionMeterRow,
  fromSessionResultRow,
  toSavingsTotalRow,
  toSessionMeterRow,
  toSessionResultRow
} from '../models/savings';
import { LastSessionView, addToTotal, calculatedActualCost, finishMeter, mergePrices, newTotal, pricesDue, recordReading, toLastSessionView } from '../planning/savings';
import { toLocalDate } from '../planning/local-time';

const TABLE = 'ChargerStatus';

/**
 * Zonneplan's `meta.session_charging_cost_total` is the actual cost (FR-004): the live check during a session
 * (spec 008 T002, 2026-11-04, research §1) showed it is in €·10⁻⁷ and includes taxes, on the same basis as the
 * quarter-hour prices. Without it, the actual cost is calculated from readings and prices.
 */
export const USE_ZONNEPLAN_SESSION_COST = true;

/** What the meter reads from a poll */
export type SavingsObservation = Pick<ChargePointObservation, 'carState' | 'energyDeliveredWh' | 'powerW' | 'sessionMeta' | 'pluggedInAt' | 'vehicles'>;

/** The parts of the Zonneplan link the meter needs */
export interface SavingsLink {
  connectionUuid: string;
  vehicleUuid: string | null;
}

export interface SavingsDeps {
  table: EntityStore;
  getQuarterHourPrices: (apiKeyHash: string, connectionUuid: string) => Promise<PriceQuarter[]>;
  log?: (message: string) => void;
  useZonneplanCost?: boolean;
}

/** GET /api/savings (contracts/savings-api.md) */
export interface SavingsView {
  total: { since: string; savedCents: number; energyWh: number; sessionCount: number };
  lastSession: LastSessionView | null;
}

/**
 * Records each plug-in session while it lasts (Zonneplan forgets it at unplug, research §1), turns it into the
 * last session's result when it ends, keeps the household's running total, and resets it (spec 008).
 * Follows the plug-in session of spec 002 instead of detecting plugs itself (research §3).
 */
export class SavingsService {
  /** Per household: the tail of the work running one at a time, so a reset and a finish never overwrite each other */
  private queues = new Map<string, Promise<unknown>>();

  constructor(private deps: SavingsDeps) {}

  /**
   * One poll, after replanning: finish the meter when its session ended, open or update the one of the current
   * session, fetch prices when due. Never throws: savings must not stop the poll or the plan (research §10).
   */
  async observe(apiKeyHash: string, observation: SavingsObservation, session: PlugSession, link: SavingsLink, now = new Date()): Promise<void> {
    try {
      await this.serialize(apiKeyHash, () => this.observeNow(apiKeyHash, observation, session, link, now));
    } catch (error: any) {
      this.deps.log?.(`[SAVINGS] error: ${error?.message ?? error}`);
    }
  }

  /** The household's total and last session; creates the total on first use (research §11) */
  view(apiKeyHash: string, now = new Date()): Promise<SavingsView> {
    return this.serialize(apiKeyHash, async () => {
      const [total, result] = await Promise.all([this.loadTotal(apiKeyHash, now), this.loadResult(apiKeyHash)]);
      return toView(total, result);
    });
  }

  /** Start the total again at zero from today, for the whole household (FR-022); the same day twice changes nothing */
  reset(apiKeyHash: string, by: string, now = new Date()): Promise<SavingsView> {
    return this.serialize(apiKeyHash, async () => {
      const [current, result] = await Promise.all([this.loadTotal(apiKeyHash, now), this.loadResult(apiKeyHash)]);
      const alreadyReset = current.since === toLocalDate(now) && current.savedCents === 0 && current.energyWh === 0 && current.sessionCount === 0;
      const total = alreadyReset ? current : newTotal(now, by);
      if (!alreadyReset) await this.saveTotal(apiKeyHash, total);
      this.deps.log?.(`[SAVINGS] reset by ${by}${alreadyReset ? ' (already reset today)' : ''}`);
      return toView(total, result);
    });
  }

  private async observeNow(apiKeyHash: string, observation: SavingsObservation, session: PlugSession, link: SavingsLink, now: Date) {
    const { table } = this.deps;
    let meter = fromSessionMeterRow(await table.getEntity<SessionMeterRow>(TABLE, apiKeyHash, SESSION_METER_ROW_KEY));
    // The total starts counting at the first poll (FR-011)
    await this.loadTotal(apiKeyHash, now);

    if (meter && (!session.connected || session.sessionStartedAt !== meter.sessionStartedAt)) {
      await this.finish(apiKeyHash, meter, now);
      meter = null;
    }
    if (!session.connected || !session.sessionStartedAt) return;

    const vehiclePowerW = vehiclePower(observation, link);
    if (!meter) {
      meter = {
        sessionStartedAt: session.sessionStartedAt,
        pluggedInAt: observation.pluggedInAt ?? null,
        readings: [],
        maxPowerW: 0,
        vehiclePowerW,
        prices: [],
        pricesFetchedAt: null,
        zonneplan: emptySessionMeta()
      };
      this.deps.log?.(`[SAVINGS] opened session=${meter.sessionStartedAt} pluggedInAt=${meter.pluggedInAt ?? '-'} vehiclePower=${vehiclePowerW ?? '-'}W`);
    }
    meter = { ...meter, pluggedInAt: meter.pluggedInAt ?? observation.pluggedInAt ?? null, vehiclePowerW: vehiclePowerW ?? meter.vehiclePowerW };
    // An unknown state (charger offline) carries no trustworthy counter
    if (observation.carState !== 'unknown') meter = recordReading(meter, observation, now);

    if (pricesDue(meter, now)) {
      try {
        const fetched = await this.deps.getQuarterHourPrices(apiKeyHash, link.connectionUuid);
        meter = { ...meter, prices: mergePrices(meter.prices, fetched, meter.pluggedInAt ?? meter.sessionStartedAt), pricesFetchedAt: now.toISOString() };
        const range = meter.prices.length ? `${meter.prices[0].start}..${meter.prices[meter.prices.length - 1].end}` : '-';
        this.deps.log?.(`[SAVINGS] prices n=${fetched.length} kept=${meter.prices.length} range=${range}`);
      } catch (error: any) {
        // Kept for the next poll: the window reaches 24 hours back, so a later fetch fills the gap (research §2).
        // Only the code: Zonneplan's error message holds the URL with the connection UUID
        this.deps.log?.(`[SAVINGS] price fetch failed: ${error?.code ?? 'ERROR'}`);
      }
    }
    await table.upsertEntity(TABLE, toSessionMeterRow(apiKeyHash, meter), 'Replace');
  }

  /** Turn the meter into the last session's result, add it to the total, and drop the meter */
  private async finish(apiKeyHash: string, meter: SessionMeter, now: Date) {
    const { table } = this.deps;
    const result = finishMeter(meter, now, { useZonneplanCost: this.deps.useZonneplanCost ?? USE_ZONNEPLAN_SESSION_COST });
    const previous = await this.loadResult(apiKeyHash);

    if (!result) {
      this.deps.log?.(`[SAVINGS] finished session=${meter.sessionStartedAt} without energy; previous result kept`);
    } else if (previous?.sessionStartedAt === result.sessionStartedAt) {
      this.deps.log?.(`[SAVINGS] session=${meter.sessionStartedAt} already finished`);
    } else {
      await table.upsertEntity(TABLE, toSessionResultRow(apiKeyHash, result), 'Replace');
      const total = await this.loadTotal(apiKeyHash, now);
      await this.saveTotal(apiKeyHash, addToTotal(total, result));
      // Logged next to Zonneplan's cost: the meter is dropped below, and the difference should match the flex result (research §15)
      const calculatedCost = calculatedActualCost(meter.readings, meter.prices, meter.pluggedInAt ?? meter.sessionStartedAt);
      this.deps.log?.(
        `[SAVINGS] finished session=${result.sessionStartedAt} wh=${result.energyWh} actual=${result.actualCents ?? '?'}c(${result.actualSource}) ` +
          `direct=${result.directCents ?? '?'}c power=${result.powerW ?? '?'}W(${result.powerSource ?? '-'}) saved=${result.savedCents ?? '?'}c ` +
          `counted=${result.counted} stillCharging=${result.stillChargingAtLastCheck} ` +
          `zonneplanCost=${meter.zonneplan.costTotal ?? '-'} zonneplanEnergy=${meter.zonneplan.chargedEnergy ?? '-'} ` +
          `calculatedCost=${calculatedCost === null ? '-' : Math.round(calculatedCost)} flex=${meter.zonneplan.flexResult ?? '-'}`
      );
    }
    await table.deleteEntity(TABLE, apiKeyHash, SESSION_METER_ROW_KEY);
  }

  private async loadResult(apiKeyHash: string): Promise<SessionResult | null> {
    return fromSessionResultRow(await this.deps.table.getEntity<SessionResultRow>(TABLE, apiKeyHash, LAST_SESSION_RESULT_ROW_KEY));
  }

  /** The stored total, or a new one from today, saved straight away so its start date stays put */
  private async loadTotal(apiKeyHash: string, now: Date): Promise<SavingsTotal> {
    const stored = fromSavingsTotalRow(await this.deps.table.getEntity<SavingsTotalRow>(TABLE, apiKeyHash, SAVINGS_TOTAL_ROW_KEY));
    if (stored) return stored;
    const total = newTotal(now);
    await this.saveTotal(apiKeyHash, total);
    return total;
  }

  private async saveTotal(apiKeyHash: string, total: SavingsTotal) {
    await this.deps.table.upsertEntity(TABLE, toSavingsTotalRow(apiKeyHash, total), 'Replace');
  }

  /** Run `work` after the household's earlier work, whether that succeeded or not */
  private serialize<T>(apiKeyHash: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(apiKeyHash) ?? Promise.resolve()).then(work);
    const tail = run.catch(() => undefined);
    this.queues.set(apiKeyHash, tail);
    tail.then(() => {
      if (this.queues.get(apiKeyHash) === tail) this.queues.delete(apiKeyHash);
    });
    return run;
  }
}

/** The chosen vehicle's charging power, or the only vehicle's when none is chosen */
function vehiclePower(observation: SavingsObservation, link: SavingsLink): number | null {
  return selectVehicle(observation.vehicles ?? [], link.vehicleUuid)?.chargeStandardPowerW ?? null;
}

/** API shape of the total and the last session */
function toView(total: SavingsTotal, result: SessionResult | null): SavingsView {
  return {
    total: { since: total.since, savedCents: total.savedCents, energyWh: total.energyWh, sessionCount: total.sessionCount },
    lastSession: result ? toLastSessionView(result) : null
  };
}
