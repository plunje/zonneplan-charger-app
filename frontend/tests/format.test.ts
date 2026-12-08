import { describe, expect, it } from 'vitest';
import {
  dayLabel,
  dayName,
  formatClockTime,
  formatLocalDateTime,
  formatEuro,
  formatEuroPerKwh,
  formatKwh,
  formatLongDate,
  formatShortDay,
  formatTimeRange,
  toLocalDate,
  toLocalTime
} from '../src/format';

const NOW = new Date('2026-10-23T12:00:00Z');

describe('formatLocalDateTime', () => {
  it('formats a Dutch wall clock as "vr 23 okt 09:00"', () => {
    expect(formatLocalDateTime('2026-10-23T09:00', NOW)).toBe('vr 23 okt 09:00');
  });

  it('keeps the wall clock as is, also on DST days', () => {
    expect(formatLocalDateTime('2026-10-25T02:30', NOW)).toBe('zo 25 okt 02:30');
    expect(formatLocalDateTime('2026-03-29T02:30', NOW)).toBe('zo 29 mrt 02:30');
  });

  it('adds the year when it is not the current year (spec 003 research §8)', () => {
    expect(formatLocalDateTime('2027-03-01T08:00', NOW)).toBe('ma 1 mrt 2027 08:00');
    expect(formatLocalDateTime('2026-10-28T09:00', NOW)).not.toContain('2026');
  });
});

describe('dayLabel', () => {
  it('translates schedule day names', () => {
    expect(dayLabel('Monday')).toBe('maandag');
    expect(dayLabel('Sunday')).toBe('zondag');
  });
});

describe('formatClockTime', () => {
  it('shows the instant in Dutch time', () => {
    expect(formatClockTime('2026-10-26T08:05:00Z')).toBe('09:05');
  });
});

describe('local date helpers (spec 007)', () => {
  it('names the weekday of a wall clock, capitalised', () => {
    expect(dayName('2026-11-03T07:30')).toBe('Dinsdag');
    expect(dayName('2026-11-08T09:00')).toBe('Zondag');
    expect(dayName('2027-03-01T08:00')).toBe('Maandag');
  });

  it('builds YYYY-MM-DD and HH:mm from local parts, also just after midnight', () => {
    const justAfterMidnight = new Date(2026, 0, 1, 0, 30);
    expect(toLocalDate(justAfterMidnight)).toBe('2026-01-01');
    expect(toLocalTime(justAfterMidnight)).toBe('00:30');
    expect(toLocalDate(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
    expect(toLocalTime(new Date(2026, 4, 9, 7, 5))).toBe('07:05');
  });
});

describe('savings formatting (spec 008)', () => {
  const nb = (text: string) => text.replace(/ /g, ' ');

  it('formats cents as euros with a comma, thousands dot and minus sign', () => {
    expect(formatEuro(342)).toBe(nb('€ 3,42'));
    expect(formatEuro(0)).toBe(nb('€ 0,00'));
    expect(formatEuro(-10)).toBe(nb('−€ 0,10'));
    expect(formatEuro(123456)).toBe(nb('€ 1.234,56'));
    expect(formatEuroPerKwh(18)).toBe(nb('€ 0,18') + '/kWh');
  });

  it('formats Wh as kWh with one decimal', () => {
    expect(formatKwh(28400)).toBe(nb('28,4 kWh'));
    expect(formatKwh(712500)).toBe(nb('712,5 kWh'));
    expect(formatKwh(0)).toBe(nb('0,0 kWh'));
  });

  it('formats days and dates the Dutch way, in Dutch time', () => {
    expect(formatShortDay('2026-11-02T00:00:00.000Z')).toBe('ma 2 nov');
    // 23:30Z on Sunday 1 Nov is already Monday in Dutch time
    expect(formatShortDay('2026-11-01T23:30:00.000Z')).toBe('ma 2 nov');
    expect(formatLongDate('2026-10-01')).toBe('1 okt 2026');
  });

  it('formats a time range in Dutch time, also across the DST night', () => {
    expect(formatTimeRange('2026-11-02T00:00:00.000Z', '2026-11-02T04:30:00.000Z')).toBe('01:00 – 05:30');
    expect(formatTimeRange('2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z')).toBe('02:30 – 02:30');
  });
});
