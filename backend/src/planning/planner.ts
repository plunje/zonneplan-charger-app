import { ScheduleDay } from '../models/schedule';
import { LocalDateTime, resolveLocal, toLocalDate, addLocalDays, weekdayOf } from './local-time';

/** A repeating weekly moment: the car must be charged at this weekday + time (HH:mm) */
export interface Moment {
  day: ScheduleDay;
  time: string;
}

/** Household deviation from the weekly schedule, as the planner sees it ('one-off' = the manual moment) */
export interface PlannerAdjustment {
  id: string;
  kind: 'skip' | 'one-off';
  localDateTime: LocalDateTime;
  /** One-off only: entered in this app or adopted from the Zonneplan app (spec 003 US3); missing = 'app' */
  origin?: ManualOrigin;
}

export type ManualOrigin = 'app' | 'zonneplan';

/** A moment on a concrete date: a weekly occurrence within the horizon, or the manual moment */
export interface Occurrence {
  localDateTime: LocalDateTime;
  at: Date;
  source: 'schedule' | 'one-off';
  skipped: boolean;
  /** Weekly occurrence before the manual target: does not count (spec 003 FR-009) */
  overridden: boolean;
  adjustmentId?: string;
  /** Set for a manual moment */
  origin?: ManualOrigin;
}

/** The moment the Zonneplan plan should end at */
export interface Target {
  localDateTime: LocalDateTime;
  at: Date;
  source: 'schedule' | 'one-off';
  /** Set for a manual moment, so the app can remove it */
  adjustmentId?: string;
  /** Set for a manual moment; an adopted one is not re-sent at plug-in (spec 003 FR-019) */
  origin?: ManualOrigin;
}

export interface PlanningOptions {
  autoPlanningEnabled: boolean;
  linked: boolean;
}

/** Zonneplan refuses end times closer than this (research §5) */
export const MIN_LEAD_MINUTES = 15;
/** How far ahead weekly occurrences are considered; a manual moment has no limit (spec 003 FR-008) */
export const HORIZON_DAYS = 7;

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Every weekly occurrence between now and now + horizon, plus every upcoming manual moment (however far
 * ahead), sorted by instant. Skipped occurrences are included and marked, so the app can offer "undo";
 * weekly occurrences before the manual target are marked `overridden`.
 */
export function listOccurrences(
  moments: Moment[],
  adjustments: PlannerAdjustment[],
  now: Date,
  horizonDays: number = HORIZON_DAYS
): Occurrence[] {
  const end = now.getTime() + horizonDays * DAY_MS;

  const skips = new Map<LocalDateTime, string>();
  for (const adjustment of adjustments) {
    if (adjustment.kind === 'skip') skips.set(adjustment.localDateTime, adjustment.id);
  }

  const oneOffs: Occurrence[] = [];
  for (const adjustment of adjustments) {
    if (adjustment.kind !== 'one-off') continue;
    const at = resolveLocal(adjustment.localDateTime);
    if (at.getTime() < now.getTime()) continue;
    oneOffs.push({
      localDateTime: adjustment.localDateTime,
      at,
      source: 'one-off',
      skipped: false,
      overridden: false,
      adjustmentId: adjustment.id,
      origin: adjustment.origin ?? 'app'
    });
  }
  const oneOffTimes = new Set(oneOffs.map((o) => o.localDateTime));
  const manual = manualTarget(adjustments, now);

  const occurrences = new Map<LocalDateTime, Occurrence>();
  const today = toLocalDate(now);
  for (let offset = 0; offset <= horizonDays; offset++) {
    const date = addLocalDays(today, offset);
    const day = weekdayOf(date);
    for (const moment of moments) {
      if (moment.day !== day) continue;
      const localDateTime = `${date}T${moment.time}`;
      if (oneOffTimes.has(localDateTime)) continue; // listed once, as the manual moment it coincides with
      const at = resolveLocal(localDateTime);
      if (at.getTime() < now.getTime() || at.getTime() > end) continue;
      const skipId = skips.get(localDateTime);
      occurrences.set(localDateTime, {
        localDateTime,
        at,
        source: 'schedule',
        skipped: skipId !== undefined,
        overridden: !!manual && at.getTime() < manual.at.getTime(),
        ...(skipId !== undefined ? { adjustmentId: skipId } : {})
      });
    }
  }

  return [...occurrences.values(), ...oneOffs].sort(
    (a, b) => a.at.getTime() - b.at.getTime() || (a.source === b.source ? 0 : a.source === 'schedule' ? -1 : 1)
  );
}

/**
 * The plan's end moment (spec 003 FR-009, replacing spec 002 FR-012): the manual moment when it is at
 * least 15 minutes ahead, however far; otherwise the earliest non-skipped weekly occurrence between
 * 15 minutes and 7 days ahead. Null when there is none, planning is off or Zonneplan isn't linked
 * (FR-013). Depends only on its arguments (FR-019).
 */
export function computeTarget(
  moments: Moment[],
  adjustments: PlannerAdjustment[],
  options: PlanningOptions,
  now: Date
): Target | null {
  if (!options.autoPlanningEnabled || !options.linked) return null;

  const manual = manualTarget(adjustments, now);
  if (manual) {
    const { localDateTime, id, origin } = manual.adjustment;
    return { localDateTime, at: manual.at, source: 'one-off', adjustmentId: id, origin: origin ?? 'app' };
  }

  const earliest = now.getTime() + MIN_LEAD_MINUTES * MINUTE_MS;
  const next = listOccurrences(moments, adjustments, now).find((o) => o.source === 'schedule' && !o.skipped && o.at.getTime() >= earliest);
  return next ? { localDateTime: next.localDateTime, at: next.at, source: 'schedule' } : null;
}

/** The manual moment that counts: the earliest one-off at least 15 minutes ahead (several exist only during a brief race) */
function manualTarget(adjustments: PlannerAdjustment[], now: Date): { adjustment: PlannerAdjustment; at: Date } | null {
  const earliest = now.getTime() + MIN_LEAD_MINUTES * MINUTE_MS;
  let best: { adjustment: PlannerAdjustment; at: Date } | null = null;
  for (const adjustment of adjustments) {
    if (adjustment.kind !== 'one-off') continue;
    const at = resolveLocal(adjustment.localDateTime);
    if (at.getTime() < earliest) continue;
    if (!best || at.getTime() < best.at.getTime()) best = { adjustment, at };
  }
  return best;
}
