import { DateTime } from 'luxon';
import { ScheduleDay } from '../models/schedule';

/** All schedule moments are Dutch wall-clock times */
export const ZONE = 'Europe/Amsterdam';

/** Nominal wall clock "YYYY-MM-DDTHH:mm" in Europe/Amsterdam, before DST resolution */
export type LocalDateTime = string;

/** Local calendar date "YYYY-MM-DD" in Europe/Amsterdam */
export type LocalDate = string;

const LOCAL_DATE_TIME = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):([0-5]\d)$/;

const WEEKDAYS: ScheduleDay[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** True when the string has the LocalDateTime shape (and plausible field ranges) */
export function isLocalDateTime(value: unknown): value is LocalDateTime {
  return typeof value === 'string' && LOCAL_DATE_TIME.test(value);
}

/** Split a LocalDateTime into Luxon date fields; throws on malformed input */
function parseFields(ldt: LocalDateTime) {
  const match = LOCAL_DATE_TIME.exec(ldt);
  if (!match) throw new Error(`Invalid local date-time: ${ldt}`);
  const [, year, month, day, hour, minute] = match;
  return { year: +year, month: +month, day: +day, hour: +hour, minute: +minute };
}

/**
 * Resolve a nominal wall clock to a Luxon DateTime with our two explicit DST rules
 * (spec Edge Cases): inside the spring-forward gap → first valid time after the gap (03:00);
 * inside the fall-back overlap → the first (summer-time) instance.
 */
function resolveDateTime(ldt: LocalDateTime): DateTime {
  let dt = DateTime.fromObject(parseFields(ldt), { zone: ZONE });

  if (dt.toFormat("yyyy-MM-dd'T'HH:mm") !== ldt) {
    // Gap: Luxon shifts forward by the gap length (02:30 → 03:30). Walk back to the
    // earliest instant whose wall clock is still at or after the requested time.
    for (let i = 0; i < 180; i++) {
      const previous = dt.minus({ minutes: 1 });
      if (previous.toFormat("yyyy-MM-dd'T'HH:mm") < ldt) break;
      dt = previous;
    }
    return dt;
  }

  // Overlap: if the same wall clock also existed an hour earlier, prefer that instance.
  const hourEarlier = dt.minus({ hours: 1 });
  if (hourEarlier.toFormat("yyyy-MM-dd'T'HH:mm") === ldt) return hourEarlier;
  return dt;
}

/** Instant (UTC) at which a nominal local date-time happens, DST rules applied */
export function resolveLocal(ldt: LocalDateTime): Date {
  return resolveDateTime(ldt).toJSDate();
}

/** Wall clock that is actually shown at the resolved instant (differs from the input only in the DST gap) */
export function resolvedWallClock(ldt: LocalDateTime): LocalDateTime {
  return resolveDateTime(ldt).toFormat("yyyy-MM-dd'T'HH:mm");
}

/** Local wall clock of an instant */
export function toLocalDateTime(instant: Date): LocalDateTime {
  return DateTime.fromJSDate(instant, { zone: ZONE }).toFormat("yyyy-MM-dd'T'HH:mm");
}

/** Local calendar date of an instant */
export function toLocalDate(instant: Date): LocalDate {
  return DateTime.fromJSDate(instant, { zone: ZONE }).toFormat('yyyy-MM-dd');
}

/** Schedule day name (Monday…Sunday) of a local calendar date */
export function weekdayOf(localDate: LocalDate): ScheduleDay {
  return WEEKDAYS[DateTime.fromISO(localDate, { zone: ZONE }).weekday - 1];
}

/** Calendar-day arithmetic on local dates (DST-safe: works on dates, not instants) */
export function addLocalDays(localDate: LocalDate, days: number): LocalDate {
  return DateTime.fromISO(localDate, { zone: 'UTC' }).plus({ days }).toFormat('yyyy-MM-dd');
}

/** End time in the format Zonneplan expects: "YYYY-MM-DD HH:mm:00", Europe/Amsterdam wall clock */
export function toZonneplanEndTime(ldt: LocalDateTime): string {
  return resolveDateTime(ldt).toFormat('yyyy-MM-dd HH:mm:00');
}

/**
 * Zonneplan time → Dutch wall clock. Zonneplan returns ISO UTC ("2026-10-23T05:30:00.000000Z")
 * but accepts "YYYY-MM-DD HH:mm:00" local when setting a plan; both are handled. Null if unparseable.
 */
export function fromZonneplanTime(value: string | null | undefined): LocalDateTime | null {
  if (!value) return null;
  const dt = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value)
    ? DateTime.fromISO(value).setZone(ZONE)
    : DateTime.fromSQL(value, { zone: ZONE });
  return dt.isValid ? dt.toFormat("yyyy-MM-dd'T'HH:mm") : null;
}

/**
 * Dutch display of a moment, e.g. "vr 23 okt 09:00" (resolved wall clock, so a DST-gap moment shows 03:00).
 * Adds the year when it differs from `now`'s, e.g. "ma 1 mrt 2027 08:00" (spec 003 research §8).
 */
export function formatDutch(ldt: LocalDateTime, now: Date): string {
  const dt = resolveDateTime(ldt).setLocale('nl');
  const sameYear = dt.year === DateTime.fromJSDate(now, { zone: ZONE }).year;
  return dt.toFormat(sameYear ? 'ccc d LLL HH:mm' : 'ccc d LLL yyyy HH:mm');
}
