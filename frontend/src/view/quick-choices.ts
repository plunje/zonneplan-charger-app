import { toLocalDate, toLocalTime } from '../format';

/** One quick choice in the "Ander moment kiezen" sheet, as local date and time fields */
export interface QuickChoice {
  label: string;
  date: string;
  time: string;
  highlighted: boolean;
}

const MIN_AHEAD_MS = 15 * 60 * 1000;

/** `now` plus whole hours, rounded down to the hour */
function hoursAhead(now: Date, hours: number): Date {
  const at = new Date(now);
  at.setHours(at.getHours() + hours, 0, 0, 0);
  return at;
}

/** A clock time on `now`'s day plus `days`, in local time */
function dayAt(now: Date, days: number, hours: number, minutes: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hours, minutes);
}

/**
 * The sheet's quick choices (spec 007 FR-015, data-model.md): each dropped when less than 15 minutes from
 * `now`, built from local parts so "Morgen" is the next calendar day at any hour
 */
export function quickChoices(now: Date): QuickChoice[] {
  const candidates: [string, Date, boolean][] = [
    ['+2 uur', hoursAhead(now, 2), false],
    ['+4 uur', hoursAhead(now, 4), false],
    ['Vanavond 22:00', dayAt(now, 0, 22, 0), false],
    ['Morgen 07:00', dayAt(now, 1, 7, 0), false],
    ['Morgen 07:30', dayAt(now, 1, 7, 30), true]
  ];
  return candidates
    .filter(([, at]) => at.getTime() - now.getTime() >= MIN_AHEAD_MS)
    .map(([label, at, highlighted]) => ({ label, date: toLocalDate(at), time: toLocalTime(at), highlighted }));
}
