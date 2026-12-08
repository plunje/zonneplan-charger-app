import { LocalDateTime, resolveLocal, resolvedWallClock } from './local-time';

/**
 * Should a plan seen at Zonneplan be adopted as the household's manual moment? (spec 003 FR-018, FR-020,
 * research §10). Only when its end time is new or changed since the previous poll, lies in the future, and
 * is not the plan we sent ourselves. Comparing with the previous observation (not "is there a plan") means
 * an end time is adopted once, and is not re-adopted after the household replaced or removed it in this app
 * while Zonneplan keeps reporting it. Pure: `now` is a parameter.
 */
export function detectAdoption(
  previousEnd: LocalDateTime | null,
  observedEnd: LocalDateTime | null,
  lastSentEnd: LocalDateTime | null,
  now: Date
): LocalDateTime | null {
  if (!observedEnd) return null;
  if (observedEnd === previousEnd) return null;
  if (lastSentEnd && resolvedWallClock(observedEnd) === resolvedWallClock(lastSentEnd)) return null;
  if (resolveLocal(observedEnd).getTime() <= now.getTime()) return null;
  return observedEnd;
}

/**
 * The energy of a plan to adopt as the session's amount, or null (spec 009 FR-018, research §4). Same rule as the end
 * time: only when it changed since the previous poll and is not our own plan. Compared in Wh within 1% of the capacity,
 * because Zonneplan keeps a plan as energy: a changed capacity moves the percentage it reports, not the plan. Only
 * while connected: outside a plug-in session there is no amount to adopt into. Pure.
 */
export function detectAmountAdoption(
  previousWh: number | null,
  observedWh: number | null,
  sentWh: number | null,
  connected: boolean,
  capacityWh: number
): number | null {
  if (!connected || observedWh === null) return null;
  const same = (wh: number | null) => wh !== null && Math.abs(wh - observedWh) * 100 < capacityWh;
  return same(previousWh) || same(sentWh) ? null : observedWh;
}
