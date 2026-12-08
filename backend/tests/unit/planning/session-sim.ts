import { computeTarget, Moment, PlannerAdjustment, PlanningOptions } from '../../../src/planning/planner';
import { step, Effect, SessionEvent } from '../../../src/planning/plug-session';
import { resolveLocal } from '../../../src/planning/local-time';
import { detectAdoption, detectAmountAdoption } from '../../../src/planning/adoption';
import { ChargeAmount, PlanRequest, adoptedAmount, percentageToWh, planRequest } from '../../../src/planning/charge-amount';
import { PlugSession, emptyPlugSession } from '../../../src/models/plug-session';

/**
 * Simulated household for scenario tests: planner + reducer + a fake Zonneplan that succeeds
 * or fails on demand, driven by a Dutch wall clock. Mirrors ChargePlanService.replan's loop.
 */
export class SessionSim {
  session: PlugSession = emptyPlugSession();
  /** Plan currently active at the fake Zonneplan (end wall clock) */
  zonneplanPlan: string | null = null;
  /** Percentage of that plan (spec 006) */
  zonneplanPercent: number | null = null;
  adjustments: PlannerAdjustment[] = [];
  options: PlanningOptions = { autoPlanningEnabled: true, linked: true };
  zonneplanFails = false;
  /** The car's battery as Zonneplan reports it; 10 kWh so that amounts read as round percentages */
  capacityWh: number | null = 10000;
  /** Zonneplan's session counter */
  counterWh = 0;

  moments: Moment[];

  constructor(moments: Moment[]) {
    this.moments = [...moments]; // tests mutate the schedule; never touch the shared fixture
  }

  plugIn(at: string): string[] {
    return this.observe(at, 'connected');
  }

  unplug(at: string): string[] {
    return this.observe(at, 'disconnected');
  }

  observe(
    at: string,
    carState: 'connected' | 'disconnected' | 'unknown',
    activePlanEnd: string | null = this.zonneplanPlan,
    pluggedInAt?: string | null,
    activePlanPercentage: number | null = this.zonneplanPercent
  ): string[] {
    return this.run(at, {
      type: 'observed',
      carState,
      rawState: carState,
      activePlanEnd,
      pluggedInAt,
      activePlanPercentage,
      energyDeliveredWh: this.counterWh,
      capacityWh: this.capacityWh
    });
  }

  /** The household moves the slider, and the settle timer then replans, as ChargePlanService does (spec 006 research §2) */
  chooseAmount(at: string, amount: ChargeAmount, byDeviceName = 'Mama'): string[] {
    return [
      ...this.run(at, { type: 'amountChosen', amount, byDeviceId: 'dev-mama', byDeviceName }),
      ...this.run(at, { type: 'householdChanged', byDeviceId: 'dev-mama', byDeviceName })
    ];
  }

  /** Household edits something in the app (schedule, adjustment, link, switch) */
  change(at: string, mutate: (sim: SessionSim) => void = () => undefined, byDeviceName = 'Mama'): string[] {
    mutate(this);
    return this.run(at, { type: 'householdChanged', byDeviceId: 'dev-mama', byDeviceName });
  }

  skip(localDateTime: string) {
    this.adjustments.push({ id: `skip-${localDateTime}`, kind: 'skip', localDateTime });
  }

  /** Set the manual moment; like AdjustmentService it replaces any earlier one (spec 003 FR-010) */
  oneOff(localDateTime: string) {
    this.adjustments = this.adjustments.filter((a) => a.kind !== 'one-off');
    this.adjustments.push({ id: `one-off-${localDateTime}`, kind: 'one-off', localDateTime });
  }

  /** Undo a skip or remove the manual moment */
  removeAdjustment(id: string) {
    this.adjustments = this.adjustments.filter((a) => a.id !== id);
  }

  /** Someone sets (or clears, with null) the plan in the Zonneplan app; the next poll sees it (spec 003 US3) */
  zonneplanApp(at: string, end: string | null): string[] {
    this.zonneplanPlan = end;
    return this.observe(at, this.session.connected ? 'connected' : 'disconnected');
  }

  /** Someone changes the percentage of the plan in the Zonneplan app; the next poll sees it (spec 006 US2) */
  zonneplanAppPercent(at: string, percentage: number): string[] {
    this.zonneplanPercent = percentage;
    return this.observe(at, this.session.connected ? 'connected' : 'disconnected');
  }

  /** "Opnieuw instellen" on the home screen (spec 003 FR-022) */
  reapply(at: string, byDeviceName = 'Mama'): string[] {
    return this.run(at, { type: 'reapply', byDeviceId: 'dev-mama', byDeviceName });
  }

  targetAt(at: string): string | null {
    return computeTarget(this.moments, this.adjustments, this.options, resolveLocal(at))?.localDateTime ?? null;
  }

  /** One replan: adopt, step, execute set/remove against the fake Zonneplan, feed results back. Returns readable effects. */
  private run(at: string, event: SessionEvent): string[] {
    const now = resolveLocal(at);
    const log: string[] = [];
    const queue: Effect[] = [];

    // Adoption of a Zonneplan-app plan, as ChargePlanService.replan does it (spec 003 research §10)
    const adopted =
      event.type === 'observed' ? detectAdoption(this.session.zonneplanPlanEnd, event.activePlanEnd, this.session.lastSentPlanEnd, now) : null;
    if (adopted) {
      const id = `zonneplan-${adopted}`;
      this.adjustments = this.adjustments.filter((a) => a.kind !== 'one-off');
      this.adjustments.push({ id, kind: 'one-off', localDateTime: adopted, origin: 'zonneplan' });
    }

    const capacity = (event.type === 'observed' ? event.capacityWh : null) ?? this.session.capacityWh;
    const planWh =
      event.type === 'observed' && event.carState === 'connected' && capacity !== null
        ? detectAmountAdoption(
            this.session.zonneplanPlanWh,
            typeof event.activePlanPercentage === 'number' ? percentageToWh(event.activePlanPercentage, capacity) : null,
            this.session.sentWh,
            this.session.connected,
            capacity
          )
        : null;
    const amount = planWh !== null && capacity !== null ? adoptedAmount(planWh, Math.max(this.session.addedWh, this.counterWh), capacity) : null;

    const target = computeTarget(this.moments, this.adjustments, this.options, now);
    if (adopted || amount !== null) {
      const adoptedTarget = adopted
        ? { localDateTime: adopted, at: resolveLocal(adopted), source: 'one-off' as const, origin: 'zonneplan' as const }
        : undefined;
      const adoption: SessionEvent = { type: 'zonneplanPlanAdopted', target: adoptedTarget, ...(amount !== null ? { amount, planWh } : {}) };
      const first = step(this.session, adoption, target, now);
      this.session = first.session;
      queue.push(...first.effects);
    }

    let result = step(this.session, event, target, now);
    queue.push(...result.effects);
    this.session = result.session;

    while (queue.length > 0) {
      const effect = queue.shift()!;
      if (effect.type === 'notify') {
        log.push(describe(effect, null));
        continue;
      }
      const request = effect.type === 'setPlan' ? planRequest(this.session.chargeAmount, this.session.addedWh, this.session.capacityWh) : null;
      log.push(describe(effect, request));

      if (this.zonneplanFails) {
        result = step(this.session, { type: 'planFailed', target: effect.type === 'setPlan' ? effect.target : null, error: 'down' }, target, now);
      } else if (request?.kind === 'nothingLeft') {
        this.zonneplanPlan = null;
        this.zonneplanPercent = null;
        result = step(this.session, { type: 'nothingLeft' }, target, now);
      } else {
        this.zonneplanPlan = effect.type === 'setPlan' ? effect.target.localDateTime : null;
        this.zonneplanPercent = request?.percentage ?? null;
        result = step(
          this.session,
          {
            type: 'planApplied',
            target: effect.type === 'setPlan' ? effect.target : null,
            amount: request ? this.session.chargeAmount : null,
            sentWh: request?.sentWh ?? null,
            kind: effect.successKind,
            byDeviceId: effect.byDeviceId,
            byDeviceName: effect.byDeviceName
          },
          target,
          now
        );
      }
      this.session = result.session;
      queue.push(...result.effects);
    }
    return log;
  }
}

function describe(effect: Effect, request: PlanRequest | null): string {
  if (request?.kind === 'nothingLeft') return 'nothingLeft';
  if (effect.type === 'setPlan') return `setPlan ${effect.target.localDateTime}${request?.percentage === 100 ? '' : ` @${request?.percentage}%`}`;
  if (effect.type === 'removePlan') return 'removePlan';
  const by = effect.byDeviceName ? ` by ${effect.byDeviceName}` : '';
  return `notify ${effect.kind}${effect.target ? ` ${effect.target.localDateTime}` : ''}${by}`;
}
