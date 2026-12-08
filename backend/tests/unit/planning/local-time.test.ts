import {
  resolveLocal,
  resolvedWallClock,
  toLocalDateTime,
  toLocalDate,
  weekdayOf,
  addLocalDays,
  toZonneplanEndTime,
  isLocalDateTime,
  fromZonneplanTime,
  formatDutch
} from '../../../src/planning/local-time';

describe('resolveLocal', () => {
  it('converts an ordinary summer-time wall clock to UTC', () => {
    expect(resolveLocal('2026-10-23T09:00').toISOString()).toBe('2026-10-23T07:00:00.000Z');
  });

  it('converts an ordinary winter-time wall clock to UTC', () => {
    expect(resolveLocal('2026-11-02T07:00').toISOString()).toBe('2026-11-02T06:00:00.000Z');
  });

  it('resolves a time inside the spring-forward gap to 03:00 (first valid time), not 03:30', () => {
    expect(resolveLocal('2026-03-29T02:30').toISOString()).toBe('2026-03-29T01:00:00.000Z');
    expect(resolvedWallClock('2026-03-29T02:30')).toBe('2026-03-29T03:00');
  });

  it('resolves the start of the gap (02:00) to 03:00 as well', () => {
    expect(resolveLocal('2027-03-28T02:00').toISOString()).toBe('2027-03-28T01:00:00.000Z');
  });

  it('resolves a time in the fall-back overlap to the first (summer-time) instance', () => {
    expect(resolveLocal('2026-10-25T02:30').toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('leaves times just outside the transitions untouched', () => {
    expect(resolvedWallClock('2026-03-29T01:59')).toBe('2026-03-29T01:59');
    expect(resolvedWallClock('2026-03-29T03:00')).toBe('2026-03-29T03:00');
    expect(resolveLocal('2026-10-25T03:00').toISOString()).toBe('2026-10-25T02:00:00.000Z');
  });
});

describe('toLocalDateTime / toLocalDate', () => {
  it('round-trips with resolveLocal', () => {
    expect(toLocalDateTime(resolveLocal('2026-10-23T09:00'))).toBe('2026-10-23T09:00');
  });

  it('formats the second overlap instance as the same wall clock', () => {
    expect(toLocalDateTime(new Date('2026-10-25T01:30:00Z'))).toBe('2026-10-25T02:30');
  });

  it('gives the local date, which differs from the UTC date around midnight', () => {
    expect(toLocalDate(new Date('2026-10-22T22:30:00Z'))).toBe('2026-10-23');
  });
});

describe('calendar helpers', () => {
  it('weekdayOf returns the English schedule day name', () => {
    expect(weekdayOf('2026-10-25')).toBe('Sunday');
    expect(weekdayOf('2026-10-26')).toBe('Monday');
  });

  it('addLocalDays crosses month and DST boundaries by calendar day', () => {
    expect(addLocalDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addLocalDays('2026-10-24', 1)).toBe('2026-10-25');
    expect(addLocalDays('2026-10-25', 1)).toBe('2026-10-26');
  });

  it('toZonneplanEndTime uses the resolved wall clock with seconds', () => {
    expect(toZonneplanEndTime('2026-10-23T09:00')).toBe('2026-10-23 09:00:00');
    expect(toZonneplanEndTime('2026-03-29T02:30')).toBe('2026-03-29 03:00:00');
  });

  it('isLocalDateTime validates the nominal format', () => {
    expect(isLocalDateTime('2026-10-23T09:00')).toBe(true);
    expect(isLocalDateTime('2026-10-23T9:00')).toBe(false);
    expect(isLocalDateTime('2026-13-23T09:00')).toBe(false);
    expect(isLocalDateTime('2026-10-23T24:00')).toBe(false);
  });
});

describe('fromZonneplanTime', () => {
  it('converts the ISO UTC that Zonneplan returns to Dutch wall clock', () => {
    expect(fromZonneplanTime('2026-10-23T05:30:00.000000Z')).toBe('2026-10-23T07:30');
    expect(fromZonneplanTime('2026-11-02T06:00:00.000000Z')).toBe('2026-11-02T07:00');
  });

  it('accepts the local "YYYY-MM-DD HH:mm:ss" format used when setting a plan', () => {
    expect(fromZonneplanTime('2026-10-23 09:00:00')).toBe('2026-10-23T09:00');
  });

  it('returns null for missing or garbage input', () => {
    expect(fromZonneplanTime(null)).toBeNull();
    expect(fromZonneplanTime('soon')).toBeNull();
  });
});

describe('formatDutch (spec 003 research §8)', () => {
  const now = new Date('2026-10-23T12:00:00Z');

  it('formats without a year within the current year', () => {
    expect(formatDutch('2026-10-28T09:00', now)).toBe('wo 28 okt 09:00');
  });

  it('adds the year for a moment in another year', () => {
    expect(formatDutch('2027-03-01T08:00', now)).toBe('ma 1 mrt 2027 08:00');
  });
});
