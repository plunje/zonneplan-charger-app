/** Dutch date/time formatting for schedule moments and plan targets (spec 002, research §12) */

const DAY_LABELS: Record<string, string> = {
  Monday: 'maandag',
  Tuesday: 'dinsdag',
  Wednesday: 'woensdag',
  Thursday: 'donderdag',
  Friday: 'vrijdag',
  Saturday: 'zaterdag',
  Sunday: 'zondag'
};

const dateFormat = new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * "2026-10-23T09:00" (Dutch wall clock from the backend) → "vr 23 okt 09:00"; in another year than
 * `now` the year is added ("ma 1 mrt 2027 08:00", spec 003). Formatted as UTC on purpose: the value
 * already is the wall clock, so no zone conversion.
 */
export function formatLocalDateTime(localDateTime: string, now: Date = new Date()): string {
  const [date, time] = localDateTime.split('T');
  const [year, month, day] = date.split('-').map(Number);
  const yearPart = year === now.getFullYear() ? '' : ` ${year}`;
  return `${dateFormat.format(new Date(Date.UTC(year, month - 1, day)))}${yearPart} ${time.slice(0, 5)}`;
}

/** "Monday" → "maandag" */
export function dayLabel(day: string): string {
  return DAY_LABELS[day] ?? day;
}

const WEEKDAYS_BY_JS_DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "2026-11-03T07:30" → "Dinsdag": the weekday of the wall clock's date, no zone conversion (spec 007) */
export function dayName(localDateTime: string): string {
  const [year, month, day] = localDateTime.split('T')[0].split('-').map(Number);
  const label = dayLabel(WEEKDAYS_BY_JS_DAY[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Local date as "YYYY-MM-DD", from local parts (toISOString would give the UTC date, a day off around midnight) */
export function toLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local time as "HH:mm" */
export function toLocalTime(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** ISO instant → "09:05" in Dutch time, for "gecontroleerd om …" */
export function formatClockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
}

const euroNumber = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kwhNumber = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const shortDayFormat = new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });
const longDateFormat = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Cents → "€ 3,42" (non-breaking space); a negative amount gets a minus sign: "−€ 0,10" (spec 008) */
export function formatEuro(cents: number): string {
  return `${cents < 0 ? '−' : ''}€\u00a0${euroNumber.format(Math.abs(cents) / 100)}`;
}

/** Wh → "28,4 kWh" */
export function formatKwh(wh: number): string {
  return `${kwhNumber.format(wh / 1000)}\u00a0kWh`;
}

/** Cents per kWh → "€ 0,18/kWh" */
export function formatEuroPerKwh(cents: number): string {
  return `${formatEuro(cents)}/kWh`;
}

/** ISO instant → "ma 2 nov", the Dutch day it falls on */
export function formatShortDay(iso: string): string {
  return shortDayFormat.format(new Date(iso));
}

/** "2026-10-01" → "1 okt 2026" */
export function formatLongDate(localDate: string): string {
  const [year, month, day] = localDate.split('-').map(Number);
  return longDateFormat.format(new Date(Date.UTC(year, month - 1, day)));
}

/** Two ISO instants → "01:00 – 05:30" in Dutch time */
export function formatTimeRange(startIso: string, endIso: string): string {
  return `${formatClockTime(startIso)} – ${formatClockTime(endIso)}`;
}
