import { ZonneplanClient, selectVehicle } from '../clients/zonneplan-client';
import { ZonneplanLinkService } from './zonneplan-link-service';
import { WeeklyScheduleService } from './weekly-schedule-service';
import { PlugSessionStore } from './plug-session-store';
import { PlugSession, PlanStatus, AmountOrigin } from '../models/plug-session';
import { computeTarget, listOccurrences, ManualOrigin, PlannerAdjustment, Target } from '../planning/planner';
import { step, ChangedBy, Effect, SessionEvent } from '../planning/plug-session';
import { detectAdoption, detectAmountAdoption } from '../planning/adoption';
import { ChargeAmount, PlanRequest, adoptedAmount, chosenAmount, percentageToWh, planRequest } from '../planning/charge-amount';
import { LocalDateTime, resolveLocal, resolvedWallClock, toZonneplanEndTime } from '../planning/local-time';

/** Events that start a replan; planApplied/planFailed/zonneplanPlanAdopted are produced internally */
export type ReplanEvent = Extract<SessionEvent, { type: 'observed' } | { type: 'householdChanged' } | { type: 'reapply' }>;

export type NotifyEffect = Extract<Effect, { type: 'notify' }>;

/** Context the notifier needs to word a message (e.g. why there is no target) */
export interface NotifyContext {
  autoPlanningEnabled: boolean;
}

export interface ChargePlanDeps {
  zonneplanClient: ZonneplanClient;
  zonneplanLinkService: ZonneplanLinkService;
  weeklyScheduleService: WeeklyScheduleService;
  plugSessionStore: PlugSessionStore;
  /** Adjustments in effect (skips, one-offs); US5 plugs in the adjustment service */
  loadAdjustments: (apiKeyHash: string, now: Date) => Promise<PlannerAdjustment[]>;
  /** Store a Zonneplan-app plan as the manual moment (spec 003 FR-018) */
  adoptFromZonneplan: (apiKeyHash: string, localDateTime: LocalDateTime, now: Date) => Promise<unknown>;
  notify: (apiKeyHash: string, effect: NotifyEffect, context: NotifyContext) => Promise<void>;
  log?: (message: string) => void;
  /** Pause after the last slider change before Zonneplan is updated; tests shorten or fake it */
  settleMs?: number;
}

/** Zonneplan gets a new amount this long after the slider stopped moving (spec 006 research §2) */
export const AMOUNT_SETTLE_MS = 2000;

/** An amount the app may not set right now; the code maps to 400 / 409 (contracts/backend-api.md) */
export class ChargeAmountError extends Error {
  constructor(
    public code: 'INVALID_REQUEST' | 'CONFLICT',
    message: string
  ) {
    super(message);
  }
}

export interface AmountChoice extends ChangedBy {
  amount: ChargeAmount;
  /** The session the home screen showed; a different one means the choice is stale (spec 003 FR-015) */
  sessionStartedAt: string;
}

/** The slider and the bar of a connected car with a known capacity (spec 009 contracts/backend-api.md) */
export interface ChargeView {
  capacityWh: number;
  addedWh: number;
  amount: ChargeAmount;
  origin: AmountOrigin;
}

export interface PlanView {
  /** `adjustmentId` is set for a manual moment (spec 003), so the home screen can remove it */
  target: { localDateTime: LocalDateTime; at: string; source: 'schedule' | 'one-off'; adjustmentId?: string; origin?: ManualOrigin } | null;
  appliedTarget: LocalDateTime | null;
  /** The session's amount and progress; null when the car is not connected or its capacity is unknown (spec 009) */
  charge: ChargeView | null;
  /** Start of the current plug-in session, sent back with an amount choice; null when not connected */
  sessionStartedAt: string | null;
  carConnected: boolean | null;
  planStatus: PlanStatus;
  zonneplanPlanEnd: LocalDateTime | null;
  changedInZonneplanApp: boolean;
  autoPlanningEnabled: boolean;
  linkStatus: 'not_linked' | 'linked' | 'expired';
  occurrences: {
    localDateTime: LocalDateTime;
    at: string;
    source: 'schedule' | 'one-off';
    skipped: boolean;
    /** Weekly occurrence before the manual target: does not count (spec 003 FR-009) */
    overridden: boolean;
    /** Manual moment only: entered in this app or adopted from the Zonneplan app */
    origin?: ManualOrigin;
    isTarget: boolean;
    adjustmentId?: string;
  }[];
  lastCheckedAt: string | null;
}

/**
 * The only place where planning decisions turn into Zonneplan calls and notifications:
 * load state → planner → plug-session reducer → execute effects → save (research §7, §9).
 */
export class ChargePlanService {
  /** Per household: the tail of the work running one at a time, so no save overwrites a newer one (spec 006 research §3) */
  private queues = new Map<string, Promise<unknown>>();
  private settleTimers = new Map<string, NodeJS.Timeout>();

  constructor(private deps: ChargePlanDeps) {}

  /** Handle a poll observation or an in-app change; returns the saved session */
  replan(apiKeyHash: string, event: ReplanEvent, now = new Date()): Promise<PlugSession> {
    return this.serialize(apiKeyHash, () => this.replanNow(apiKeyHash, event, now));
  }

  /**
   * The slider moved (spec 009): store the choice at once and let Zonneplan follow after the settle pause,
   * so sliding through stops costs one plan update. Throws ChargeAmountError when it cannot apply.
   */
  setAmount(apiKeyHash: string, choice: AmountChoice, now = new Date()): Promise<PlugSession> {
    return this.serialize(apiKeyHash, async () => {
      const { zonneplanLinkService, weeklyScheduleService, plugSessionStore } = this.deps;
      const [link, schedule, session] = await Promise.all([
        zonneplanLinkService.getLink(apiKeyHash),
        weeklyScheduleService.get(apiKeyHash, now),
        plugSessionStore.get(apiKeyHash)
      ]);
      if (link?.status !== 'linked' || !link.connectionUuid || !link.chargePointUuid) {
        throw new ChargeAmountError('CONFLICT', 'Zonneplan is niet gekoppeld.');
      }
      if (!schedule.autoPlanningEnabled) throw new ChargeAmountError('CONFLICT', 'Automatisch laadplan staat uit.');
      if (!session.connected) throw new ChargeAmountError('CONFLICT', 'De auto is niet meer aangesloten.');
      if (session.sessionStartedAt !== choice.sessionStartedAt) {
        throw new ChargeAmountError('CONFLICT', 'Er is intussen een nieuwe laadsessie begonnen.');
      }
      if (session.capacityWh === null) throw new ChargeAmountError('CONFLICT', 'De accu van de auto is niet bekend bij Zonneplan.');
      // With the last known amount: one overtaken since then is caught when the plan is sent (research §5, §6)
      const amount = chosenAmount(choice.amount, session.addedWh, session.capacityWh);
      if (amount === null) throw new ChargeAmountError('INVALID_REQUEST', 'Kies een hoeveelheid op de schuif.');

      const by: ChangedBy = { byDeviceId: choice.byDeviceId, byDeviceName: choice.byDeviceName };
      const chosen = step(session, { type: 'amountChosen', amount, ...by }, null, now).session;
      await plugSessionStore.save(apiKeyHash, chosen);
      this.deps.log?.(`[PLAN] amount ${amount} by ${choice.byDeviceName ?? choice.byDeviceId ?? '-'}`);
      this.restartSettleTimer(apiKeyHash, by);
      return chosen;
    });
  }

  /** Resolves when the household's queued work is done; lets tests and shutdown wait for a settle replan */
  async idle(apiKeyHash: string): Promise<void> {
    await this.queues.get(apiKeyHash);
  }

  /** Replan once the slider has been still for the settle pause, on behalf of whoever moved it last */
  private restartSettleTimer(apiKeyHash: string, by: ChangedBy) {
    clearTimeout(this.settleTimers.get(apiKeyHash));
    const timer = setTimeout(() => {
      this.settleTimers.delete(apiKeyHash);
      this.replan(apiKeyHash, { type: 'householdChanged', ...by }).catch((error: any) =>
        this.deps.log?.(`[PLAN] replan after amount change failed: ${error?.message ?? error}`)
      );
    }, this.deps.settleMs ?? AMOUNT_SETTLE_MS);
    timer.unref?.();
    this.settleTimers.set(apiKeyHash, timer);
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

  private async replanNow(apiKeyHash: string, event: ReplanEvent, now: Date): Promise<PlugSession> {
    const { zonneplanLinkService, weeklyScheduleService, plugSessionStore, loadAdjustments } = this.deps;
    const [link, schedule, loaded, initial] = await Promise.all([
      zonneplanLinkService.getLink(apiKeyHash),
      weeklyScheduleService.get(apiKeyHash, now),
      loadAdjustments(apiKeyHash, now),
      plugSessionStore.get(apiKeyHash)
    ]);

    const linked = link?.status === 'linked' && !!link.connectionUuid && !!link.chargePointUuid;
    if (!linked && event.type !== 'observed') {
      // Without a working link we can't reach Zonneplan; the change applies once the link is back
      this.deps.log?.(`[PLAN] event=${describeEvent(event)} skipped: Zonneplan ${link?.status ?? 'not linked'}`);
      return initial;
    }

    // A plan made in the Zonneplan app becomes the manual moment before planning (spec 003 research §10)
    let adjustments = loaded;
    const adoptedEnd =
      event.type === 'observed' && linked && schedule.autoPlanningEnabled
        ? detectAdoption(initial.zonneplanPlanEnd, event.activePlanEnd, initial.lastSentPlanEnd, now)
        : null;
    if (adoptedEnd) {
      await this.deps.adoptFromZonneplan(apiKeyHash, adoptedEnd, now);
      adjustments = await loadAdjustments(apiKeyHash, now);
      this.deps.log?.(`[PLAN] adopted Zonneplan-app plan ${adoptedEnd}`);
    }
    // An amount changed in the Zonneplan app becomes the session's, within this plug-in session (spec 009 FR-018)
    const capacityWh = (event.type === 'observed' ? event.capacityWh : null) ?? initial.capacityWh;
    const adoptedPlanWh =
      event.type === 'observed' && event.carState === 'connected' && linked && schedule.autoPlanningEnabled && capacityWh !== null
        ? detectAmountAdoption(
            initial.zonneplanPlanWh,
            typeof event.activePlanPercentage === 'number' ? percentageToWh(event.activePlanPercentage, capacityWh) : null,
            initial.sentWh,
            initial.connected,
            capacityWh
          )
        : null;
    const adoptedTotal =
      adoptedPlanWh !== null && capacityWh !== null && event.type === 'observed'
        ? adoptedAmount(adoptedPlanWh, Math.max(initial.addedWh, event.energyDeliveredWh ?? 0), capacityWh)
        : null;
    if (adoptedTotal !== null) this.deps.log?.(`[PLAN] adopted Zonneplan-app amount ${adoptedTotal}`);

    const target = computeTarget(schedule.moments, adjustments, { autoPlanningEnabled: schedule.autoPlanningEnabled, linked }, now);
    const context: NotifyContext = { autoPlanningEnabled: schedule.autoPlanningEnabled };

    let session = initial;
    const queue: Effect[] = [];
    if (adoptedEnd || adoptedTotal !== null) {
      // First, so the observation below sees the adopted plan as applied and never re-sends it (FR-019)
      const adopted: Target | undefined = adoptedEnd
        ? { localDateTime: adoptedEnd, at: resolveLocal(adoptedEnd), source: 'one-off', origin: 'zonneplan' }
        : undefined;
      const adoption: SessionEvent = {
        type: 'zonneplanPlanAdopted',
        target: adopted,
        ...(adoptedTotal !== null ? { amount: adoptedTotal, planWh: adoptedPlanWh } : {})
      };
      const first = step(session, adoption, target, now);
      session = first.session;
      queue.push(...first.effects);
    }
    let result = step(session, event, target, now);
    session = result.session;
    queue.push(...result.effects);
    const executed: string[] = [];
    // A poll has just read the charger; anything else may be up to 5 minutes behind (research §5)
    let readingIsFresh = event.type === 'observed';

    while (queue.length > 0) {
      const effect = queue.shift()!;
      if (effect.type === 'notify') {
        executed.push(`notify:${effect.kind}`);
        await this.notifySafely(apiKeyHash, effect, context);
        continue;
      }

      if (effect.type === 'setPlan' && !readingIsFresh && link) {
        readingIsFresh = true;
        session = await this.withFreshReading(apiKeyHash, link, session, target, now);
      }
      const effectTarget: Target | null = effect.type === 'setPlan' ? effect.target : null;
      // Asked here and not in the reducer: only the latest reading says what is still missing (research §5)
      const request: PlanRequest | null = effect.type === 'setPlan' ? planRequest(session.chargeAmount, session.addedWh, session.capacityWh) : null;
      executed.push(describeRequest(effectTarget, request));
      try {
        if (!link || !link.connectionUuid || !link.chargePointUuid) throw new Error('Zonneplan not linked');
        const ref = { connectionUuid: link.connectionUuid, chargePointUuid: link.chargePointUuid };
        const remove = () => zonneplanLinkService.withAccessToken(apiKeyHash, (token) => this.deps.zonneplanClient.removeChargePlan(token, ref));
        if (request?.kind === 'nothingLeft') {
          // Quiet: the car got what was asked, and a notification about a removed plan would read as a problem (research §6)
          if (session.appliedTarget) await remove();
          result = step(session, { type: 'nothingLeft' }, target, now);
        } else {
          if (request && effectTarget) {
            await zonneplanLinkService.withAccessToken(apiKeyHash, (token) =>
              this.deps.zonneplanClient.setChargePlan(token, ref, toZonneplanEndTime(effectTarget.localDateTime), link.vehicleUuid, request.percentage)
            );
          } else {
            await remove();
          }
          result = step(
            session,
            {
              type: 'planApplied',
              target: effectTarget,
              amount: request ? session.chargeAmount : null,
              sentWh: request?.sentWh ?? null,
              kind: effect.successKind,
              byDeviceId: effect.byDeviceId,
              byDeviceName: effect.byDeviceName
            },
            target,
            now
          );
        }
      } catch (error: any) {
        result = step(session, { type: 'planFailed', target: effectTarget, error: `${error?.code ?? 'ERROR'}: ${error?.message ?? error}` }, target, now);
      }
      session = result.session;
      queue.push(...result.effects);
    }

    await plugSessionStore.save(apiKeyHash, session);
    this.deps.log?.(
      `[PLAN] event=${describeEvent(event)} target=${target?.localDateTime ?? 'none'}(${target?.source ?? '-'}) ` +
        `amount=${session.chargeAmount}(${session.amountOrigin}) added=${session.addedWh} effects=${executed.join(',') || 'none'} status=${session.planStatus}${session.lastError ? ` error=${session.lastError}` : ''}`
    );
    return session;
  }

  /** The session with the charger's latest reading; if that cannot be read, the last known amount is used (spec 009 FR-013) */
  private async withFreshReading(
    apiKeyHash: string,
    link: NonNullable<Awaited<ReturnType<ZonneplanLinkService['getLink']>>>,
    session: PlugSession,
    target: Target | null,
    now: Date
  ): Promise<PlugSession> {
    if (!link.connectionUuid || !link.chargePointUuid) return session;
    const ref = { connectionUuid: link.connectionUuid, chargePointUuid: link.chargePointUuid };
    try {
      const reading = await this.deps.zonneplanLinkService.withAccessToken(apiKeyHash, (token) => this.deps.zonneplanClient.getChargePoint(token, ref));
      const capacityWh = selectVehicle(reading.vehicles, link.vehicleUuid)?.batteryCapacityWh ?? null;
      return step(session, { type: 'energyRead', energyDeliveredWh: reading.energyDeliveredWh, capacityWh }, target, now).session;
    } catch (error: any) {
      this.deps.log?.(`[PLAN] reading before sending failed, using the last known amount: ${error?.message ?? error}`);
      return session;
    }
  }

  /** Everything the plan page and home screen show (contracts/backend-api.md PlanView) */
  async planView(apiKeyHash: string, now = new Date()): Promise<PlanView> {
    const { zonneplanLinkService, weeklyScheduleService, plugSessionStore, loadAdjustments } = this.deps;
    const [link, schedule, adjustments, session] = await Promise.all([
      zonneplanLinkService.getLink(apiKeyHash),
      weeklyScheduleService.get(apiKeyHash, now),
      loadAdjustments(apiKeyHash, now),
      plugSessionStore.get(apiKeyHash)
    ]);

    const linked = link?.status === 'linked' && !!link.connectionUuid && !!link.chargePointUuid;
    const target = computeTarget(schedule.moments, adjustments, { autoPlanningEnabled: schedule.autoPlanningEnabled, linked }, now);
    const occurrences = listOccurrences(schedule.moments, adjustments, now).map((o) => ({
      localDateTime: o.localDateTime,
      at: o.at.toISOString(),
      source: o.source,
      skipped: o.skipped,
      overridden: o.overridden,
      isTarget: !!target && !o.skipped && o.localDateTime === target.localDateTime && o.source === target.source,
      ...(o.adjustmentId ? { adjustmentId: o.adjustmentId } : {}),
      ...(o.origin ? { origin: o.origin } : {})
    }));

    return {
      target: target
        ? {
            localDateTime: target.localDateTime,
            at: target.at.toISOString(),
            source: target.source,
            ...(target.adjustmentId ? { adjustmentId: target.adjustmentId } : {}),
            ...(target.origin ? { origin: target.origin } : {})
          }
        : null,
      appliedTarget: session.appliedTarget,
      charge:
        session.connected && session.capacityWh !== null
          ? {
              capacityWh: session.capacityWh,
              addedWh: session.addedWh,
              amount: session.chargeAmount,
              origin: session.amountOrigin
            }
          : null,
      sessionStartedAt: session.connected ? session.sessionStartedAt : null,
      carConnected: link && session.lastCheckedAt ? session.connected : null,
      planStatus: session.planStatus,
      zonneplanPlanEnd: session.zonneplanPlanEnd,
      changedInZonneplanApp: changedInZonneplanApp(session),
      autoPlanningEnabled: schedule.autoPlanningEnabled,
      linkStatus: link ? link.status : 'not_linked',
      occurrences,
      lastCheckedAt: session.lastCheckedAt
    };
  }

  /** A failing push must never undo or block a plan that Zonneplan already accepted */
  private async notifySafely(apiKeyHash: string, effect: NotifyEffect, context: NotifyContext) {
    try {
      await this.deps.notify(apiKeyHash, effect, context);
    } catch (error: any) {
      this.deps.log?.(`[PLAN] notify ${effect.kind} failed: ${error?.message ?? error}`);
    }
  }
}

/** Zonneplan shows a different end time than the one we applied (FR-016) */
function changedInZonneplanApp(session: PlugSession): boolean {
  if (session.planStatus !== 'applied' || !session.appliedTarget || !session.zonneplanPlanEnd) return false;
  return session.zonneplanPlanEnd !== resolvedWallClock(session.appliedTarget);
}

/** The log's view of a plan call: what was asked of Zonneplan, or why nothing was (spec 009 FR-022) */
function describeRequest(target: Target | null, request: PlanRequest | null): string {
  if (!request) return 'removePlan';
  return request.kind === 'nothingLeft' ? 'nothingLeft' : `setPlan:${target?.localDateTime}@${request.percentage}%`;
}

function describeEvent(event: ReplanEvent): string {
  return event.type === 'observed' ? `observed(${event.carState}/${event.rawState ?? '-'})` : `${event.type}(${event.byDeviceName ?? '-'})`;
}
