import { CarState } from '../clients/zonneplan-client';
import { PlugSession, emptyPlugSession } from '../models/plug-session';
import { Target } from './planner';
import { resolvedWallClock } from './local-time';
import { ChargeAmount, adoptedAmount, percentageToWh } from './charge-amount';

/**
 * Plug-in session state machine (data-model.md "PlugSession"). Pure: no I/O, `now` is a parameter.
 * The caller executes the returned effects and feeds planApplied/planFailed back in.
 */

export type NotifyKind = 'plan_set' | 'plan_changed' | 'plan_removed' | 'no_target' | 'plan_failed' | 'plan_recovered' | 'plan_adopted';

/** Who caused a household change (for "aangepast door …" and to skip notifying that device) */
export interface ChangedBy {
  byDeviceId?: string;
  byDeviceName?: string;
}

export type SessionEvent =
  | {
      type: 'observed';
      carState: CarState;
      rawState: string | null;
      activePlanEnd: string | null;
      pluggedInAt?: string | null;
      /** Percentage the plan at Zonneplan adds (spec 006) */
      activePlanPercentage?: number | null;
      /** Zonneplan's session counter in Wh (spec 009) */
      energyDeliveredWh?: number;
      /** The car's battery capacity in Wh; null when unknown (spec 009) */
      capacityWh?: number | null;
    }
  | ({ type: 'householdChanged' } & ChangedBy)
  /** `amount` is the chosen amount of the plan, `sentWh` the energy asked of Zonneplan; both null for a removal */
  | ({ type: 'planApplied'; target: Target | null; amount: ChargeAmount | null; sentWh: number | null; kind: NotifyKind } & ChangedBy)
  | { type: 'planFailed'; target: Target | null; error: string }
  /**
   * A plan made in the Zonneplan app was adopted: its end time as the manual moment (spec 003 FR-018), its
   * amount as the session's (spec 009 FR-018), or both. It already is at Zonneplan.
   */
  | { type: 'zonneplanPlanAdopted'; target?: Target; amount?: ChargeAmount; planWh?: number | null }
  /** "Opnieuw instellen": set the current target again, even if unchanged (spec 003 FR-022) */
  | ({ type: 'reapply' } & ChangedBy)
  /** The slider was moved: remember the choice; the settle timer sends it with householdChanged (spec 006 research §2) */
  | ({ type: 'amountChosen'; amount: ChargeAmount } & ChangedBy)
  /** The chosen amount has been reached: no plan is needed, and a plan of ours has been removed (spec 009 FR-014) */
  | { type: 'nothingLeft' }
  /** A reading taken right before a plan is sent on a household action (spec 009 FR-013) */
  | { type: 'energyRead'; energyDeliveredWh: number; capacityWh: number | null };

export type Effect =
  /** What to ask for is worked out when it is sent, from the latest reading (spec 009 research §5) */
  | ({ type: 'setPlan'; target: Target; successKind: NotifyKind } & ChangedBy)
  | ({ type: 'removePlan'; successKind: NotifyKind } & ChangedBy)
  /** `amount`: the amount chosen, for the notification text; never the remainder (spec 009 FR-021) */
  | ({ type: 'notify'; kind: NotifyKind; target: Target | null; amount?: ChargeAmount } & ChangedBy);

export interface StepResult {
  session: PlugSession;
  effects: Effect[];
}

/** At 0 on the slider the session wants no plan at Zonneplan, whatever the planner's target */
function sessionTarget(session: PlugSession, target: Target | null): Target | null {
  return session.connected && session.chargeAmount === 0 ? null : target;
}

/** The energy of the plan Zonneplan reports; null without a plan or a capacity */
function planWh(percentage: number | null | undefined, capacityWh: number | null): number | null {
  return percentage === null || percentage === undefined || capacityWh === null ? null : percentageToWh(percentage, capacityWh);
}

/** Advance the session by one event, given the target the planner computes right now */
export function step(session: PlugSession, event: SessionEvent, target: Target | null, now: Date): StepResult {
  switch (event.type) {
    case 'observed':
      return observed(session, event, target, now);
    case 'householdChanged':
      return householdChanged(session, event, target);
    case 'planApplied':
      return planApplied(session, event, now);
    case 'planFailed':
      return planFailed(session, event, now);
    case 'zonneplanPlanAdopted':
      return zonneplanPlanAdopted(session, event, target);
    case 'reapply':
      return reapply(session, event, target);
    case 'amountChosen':
      return amountChosen(session, event);
    case 'nothingLeft':
      return nothingLeft(session);
    case 'energyRead':
      return {
        session: { ...session, addedWh: Math.max(session.addedWh, event.energyDeliveredWh), capacityWh: event.capacityWh ?? session.capacityWh },
        effects: []
      };
  }
}

/** A poll result: open/close sessions on real plug changes, retry failed plans, otherwise leave Zonneplan alone */
function observed(
  session: PlugSession,
  event: Extract<SessionEvent, { type: 'observed' }>,
  target: Target | null,
  now: Date
): StepResult {
  const capacityWh = event.capacityWh ?? session.capacityWh;
  const seen: PlugSession = {
    ...session,
    lastRawState: event.rawState,
    lastCheckedAt: now.toISOString(),
    zonneplanPlanEnd: event.activePlanEnd,
    zonneplanPlanWh: planWh(event.activePlanPercentage, capacityWh),
    capacityWh
  };
  if (event.carState === 'connected') {
    if (event.pluggedInAt !== undefined) seen.pluggedInAt = event.pluggedInAt;
    seen.addedWh = Math.max(session.addedWh, event.energyDeliveredWh ?? 0);
  }

  // Unknown states never open or close a session (research §4)
  if (event.carState === 'unknown') return { session: seen, effects: [] };

  if (event.carState === 'disconnected') {
    if (!session.connected) return { session: seen, effects: [] };
    return { session: closedSession(seen), effects: [] };
  }

  // Unplugged and plugged in again between two polls: Zonneplan reports a new plugged_in_at
  const replugged = session.connected && !!session.pluggedInAt && !!event.pluggedInAt && event.pluggedInAt !== session.pluggedInAt;

  if (!session.connected || replugged) {
    // Plug-in: open a session and set the plan once (FR-011, FR-015)
    const opened: PlugSession = {
      ...closedSession(seen),
      connected: true,
      sessionStartedAt: now.toISOString(),
      pluggedInAt: seen.pluggedInAt,
      // A new session starts from its own counter, not from what the previous one reached
      addedWh: event.energyDeliveredWh ?? 0,
      capacityWh
    };
    if (!target) {
      return { session: opened, effects: [{ type: 'notify', kind: 'no_target', target: null }] };
    }
    // A plan adopted from the Zonneplan app that Zonneplan still holds is kept as is, amount included (spec 003 FR-019).
    // Our own target is always re-sent: that also restores 100% when Zonneplan rescaled it.
    const sent = resolvedWallClock(target.localDateTime);
    if (target.origin === 'zonneplan' && event.activePlanEnd === sent) {
      const ldt = target.localDateTime;
      // The session starts at that plan's amount (spec 006 FR-012)
      const keptWh = planWh(event.activePlanPercentage, capacityWh);
      const kept = keptWh === null || capacityWh === null ? opened.chargeAmount : adoptedAmount(keptWh, opened.addedWh, capacityWh);
      const amount: Partial<PlugSession> =
        keptWh === null ? { appliedAmount: kept } : { chargeAmount: kept, appliedAmount: kept, sentWh: keptWh, amountOrigin: 'zonneplan' };
      return {
        session: { ...opened, ...amount, planStatus: 'applied', desiredTarget: ldt, appliedTarget: ldt, lastSentPlanEnd: sent },
        effects: []
      };
    }
    return {
      session: { ...opened, planStatus: 'pending', desiredTarget: target.localDateTime },
      effects: [{ type: 'setPlan', target, successKind: 'plan_set' }]
    };
  }

  // The plan disappeared from Zonneplan after we had seen it there (removed in the Zonneplan app, or cleared by
  // Zonneplan itself; the API can't tell which): show it, don't act on it (spec 003 FR-022)
  if (session.planStatus === 'applied' && session.zonneplanPlanEnd !== null && event.activePlanEnd === null) {
    return { session: { ...seen, planStatus: 'cleared' }, effects: [] };
  }

  // Still connected: only a failed (or interrupted) attempt is retried (FR-017); an applied plan is never re-sent (FR-016)
  const wanted = sessionTarget(session, target);
  if (session.planStatus === 'failed' || session.planStatus === 'pending') {
    if (wanted) {
      const successKind: NotifyKind = session.failureNotified ? 'plan_recovered' : session.appliedTarget ? 'plan_changed' : 'plan_set';
      return {
        session: { ...seen, planStatus: 'pending', desiredTarget: wanted.localDateTime },
        effects: [{ type: 'setPlan', target: wanted, successKind }]
      };
    }
    if (session.appliedTarget) {
      return {
        session: { ...seen, planStatus: 'pending', desiredTarget: null },
        effects: [{ type: 'removePlan', successKind: 'plan_removed' }]
      };
    }
    return { session: { ...seen, planStatus: 'none', desiredTarget: null }, effects: [] };
  }

  // An amount chosen here that never reached Zonneplan, e.g. after a restart inside the settle pause (spec 006 research §3).
  // Chosen against chosen: the percentage sent is the remainder, which differs from the choice on purpose (spec 009 research §3)
  if (session.planStatus === 'applied' && session.amountOrigin === 'app' && session.chargeAmount !== session.appliedAmount) {
    if (session.chargeAmount === 0) {
      return { session: { ...seen, planStatus: 'pending', desiredTarget: null }, effects: [{ type: 'removePlan', successKind: 'plan_removed' }] };
    }
    if (wanted && wanted.localDateTime === session.desiredTarget) {
      return {
        session: { ...seen, planStatus: 'pending' },
        effects: [{ type: 'setPlan', target: wanted, successKind: 'plan_changed' }]
      };
    }
  }

  return { session: seen, effects: [] };
}

/** An in-app change (schedule, adjustment, link, planning switch): re-plan only when connected and the target moved */
function householdChanged(session: PlugSession, event: Extract<SessionEvent, { type: 'householdChanged' }>, planned: Target | null): StepResult {
  if (!session.connected) return { session, effects: [] }; // applies at the next plug-in (US5-7)

  const target = sessionTarget(session, planned);
  const by: ChangedBy = { byDeviceId: event.byDeviceId, byDeviceName: event.byDeviceName };
  const wanted = target?.localDateTime ?? null;
  // Only the amount changed: send it when our plan is (or was) at Zonneplan; pending and failed retry with it anyway (spec 006)
  const amountChanged = (session.planStatus === 'applied' || session.planStatus === 'cleared') && session.chargeAmount !== session.appliedAmount;
  if (wanted === session.desiredTarget && !amountChanged) return { session, effects: [] };

  if (target) {
    return {
      session: { ...session, planStatus: 'pending', desiredTarget: wanted },
      effects: [{ type: 'setPlan', target, successKind: session.appliedTarget ? 'plan_changed' : 'plan_set', ...by }]
    };
  }

  // Target gone, or 0 chosen: remove the plan we set (FR-013); nothing to remove if we never set one
  if (session.appliedTarget) {
    return {
      session: { ...session, planStatus: 'pending', desiredTarget: null },
      effects: [{ type: 'removePlan', successKind: 'plan_removed', ...by }]
    };
  }
  return { session: { ...session, planStatus: 'none', desiredTarget: null }, effects: [] };
}

/** Zonneplan accepted the set/remove: record it and tell the household */
function planApplied(session: PlugSession, event: Extract<SessionEvent, { type: 'planApplied' }>, now: Date): StepResult {
  const applied = event.target?.localDateTime ?? null;
  // A removal at 0 says so in the notification
  const amount = event.amount ?? (session.connected && session.chargeAmount === 0 ? 0 : null);
  return {
    session: {
      ...session,
      planStatus: applied ? 'applied' : 'none',
      desiredTarget: applied,
      appliedTarget: applied,
      appliedAmount: applied ? event.amount : null,
      sentWh: applied ? event.sentWh : null,
      lastAttemptAt: now.toISOString(),
      lastError: null,
      failureNotified: false,
      // Zonneplan's view is unknown until the next poll; don't compare against the pre-apply value
      zonneplanPlanEnd: null,
      zonneplanPlanWh: null,
      // What Zonneplan will report back for our plan, so it is never adopted as a Zonneplan-app plan (spec 003)
      lastSentPlanEnd: applied ? resolvedWallClock(applied) : null
    },
    effects: [
      {
        type: 'notify',
        kind: event.kind,
        target: event.target,
        ...(amount !== null ? { amount } : {}),
        byDeviceId: event.byDeviceId,
        byDeviceName: event.byDeviceName
      }
    ]
  };
}

/** Zonneplan refused or was unreachable: retry on the next poll, notify only once per episode (FR-021) */
function planFailed(session: PlugSession, event: Extract<SessionEvent, { type: 'planFailed' }>, now: Date): StepResult {
  const failed: PlugSession = {
    ...session,
    planStatus: 'failed',
    attemptCount: session.attemptCount + 1,
    lastAttemptAt: now.toISOString(),
    lastError: event.error,
    failureNotified: true
  };
  const effects: Effect[] = session.failureNotified ? [] : [{ type: 'notify', kind: 'plan_failed', target: event.target }];
  return { session: failed, effects };
}

/**
 * A plan made in the Zonneplan app was adopted (spec 003 FR-018, FR-019; spec 006 FR-011). It already is at
 * Zonneplan, so nothing is sent; when connected the session treats it as applied. Tells the household once,
 * also when end time and percentage changed together.
 */
function zonneplanPlanAdopted(
  session: PlugSession,
  event: Extract<SessionEvent, { type: 'zonneplanPlanAdopted' }>,
  target: Target | null
): StepResult {
  let next = session;
  if (event.target) {
    const ldt = event.target.localDateTime;
    next = { ...next, lastSentPlanEnd: resolvedWallClock(ldt) };
    if (session.connected) {
      next = { ...next, planStatus: 'applied', desiredTarget: ldt, appliedTarget: ldt, lastError: null, failureNotified: false };
    }
  }
  // The amount belongs to the plug-in session, so it is only adopted while connected
  if (event.amount !== undefined && session.connected) {
    next = { ...next, chargeAmount: event.amount, appliedAmount: event.amount, sentWh: event.planWh ?? null, amountOrigin: 'zonneplan' };
  }
  return { session: next, effects: [{ type: 'notify', kind: 'plan_adopted', target: event.target ?? target, amount: next.chargeAmount }] };
}

/** "Opnieuw instellen": send the current target again, also when it equals what we think is set (spec 003 FR-022) */
function reapply(session: PlugSession, event: Extract<SessionEvent, { type: 'reapply' }>, planned: Target | null): StepResult {
  const target = sessionTarget(session, planned);
  if (!session.connected || !target) return { session, effects: [] };
  return {
    session: { ...session, planStatus: 'pending', desiredTarget: target.localDateTime },
    effects: [
      {
        type: 'setPlan',
        target,
        successKind: session.appliedTarget ? 'plan_changed' : 'plan_set',
        byDeviceId: event.byDeviceId,
        byDeviceName: event.byDeviceName
      }
    ]
  };
}

/** The slider moved: only a connected session has an amount to change; nothing is sent yet (spec 006 research §2) */
function amountChosen(session: PlugSession, event: Extract<SessionEvent, { type: 'amountChosen' }>): StepResult {
  if (!session.connected) return { session, effects: [] };
  return { session: { ...session, chargeAmount: event.amount, amountOrigin: 'app' }, effects: [] };
}

/** The chosen amount has been reached: the same state as sliding to 0, so raising the slider sets a new plan; quiet (spec 009 research §6) */
function nothingLeft(session: PlugSession): StepResult {
  return {
    session: {
      ...session,
      planStatus: 'none',
      desiredTarget: null,
      appliedTarget: null,
      appliedAmount: null,
      sentWh: null,
      lastError: null,
      failureNotified: false,
      zonneplanPlanEnd: null,
      zonneplanPlanWh: null,
      lastSentPlanEnd: null
    },
    effects: []
  };
}

/** Session state after unplugging (keeps the observation fields and what we sent, spec 003 research §12); the amount is back at full */
function closedSession(seen: PlugSession): PlugSession {
  return {
    ...emptyPlugSession(),
    lastRawState: seen.lastRawState,
    lastCheckedAt: seen.lastCheckedAt,
    zonneplanPlanEnd: seen.zonneplanPlanEnd,
    zonneplanPlanWh: seen.zonneplanPlanWh,
    lastSentPlanEnd: seen.lastSentPlanEnd
  };
}
