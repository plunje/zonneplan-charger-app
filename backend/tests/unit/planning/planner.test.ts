import { computeTarget, listOccurrences, Moment, PlannerAdjustment } from '../../../src/planning/planner';
import { resolveLocal } from '../../../src/planning/local-time';

// Calendar used throughout: Mon 2026-10-26, Tue 27, Wed 28, Thu 29, Fri 30, Sat 31, Sun 2026-11-01.
// Winter time (UTC+1) from 2026-10-25 03:00.
const local = (ldt: string) => resolveLocal(ldt);
const ON = { autoPlanningEnabled: true, linked: true };

const MON7_WED9: Moment[] = [
  { day: 'Monday', time: '07:00' },
  { day: 'Wednesday', time: '09:00' }
];

describe('computeTarget', () => {
  it('picks the next moment (US3-1: plug-in Sunday 20:00 → Monday 07:00)', () => {
    const target = computeTarget(MON7_WED9, [], ON, local('2026-10-25T20:00'));
    expect(target).toMatchObject({ localDateTime: '2026-10-26T07:00', source: 'schedule' });
    expect(target?.at.toISOString()).toBe('2026-10-26T06:00:00.000Z');
  });

  it('passes over a moment less than 15 minutes away (US3-2: Monday 06:50 → Wednesday 09:00)', () => {
    expect(computeTarget(MON7_WED9, [], ON, local('2026-10-26T06:50'))?.localDateTime).toBe('2026-10-28T09:00');
  });

  it('still takes a moment exactly 15 minutes away', () => {
    expect(computeTarget(MON7_WED9, [], ON, local('2026-10-26T06:45'))?.localDateTime).toBe('2026-10-26T07:00');
  });

  it('takes the next moment after one that has passed (US3-3: Monday 08:00 → Wednesday 09:00)', () => {
    expect(computeTarget(MON7_WED9, [], ON, local('2026-10-26T08:00'))?.localDateTime).toBe('2026-10-28T09:00');
  });

  it('picks the earliest of several moments on one day', () => {
    const moments: Moment[] = [{ day: 'Monday', time: '17:30' }, ...MON7_WED9];
    expect(computeTarget(moments, [], ON, local('2026-10-26T08:00'))?.localDateTime).toBe('2026-10-26T17:30');
  });

  it('wraps the week (Sunday 23:00 → Monday 07:00)', () => {
    expect(computeTarget(MON7_WED9, [], ON, local('2026-11-01T23:00'))?.localDateTime).toBe('2026-11-02T07:00');
  });

  it('includes the same moment next week when it is exactly 7 days ahead', () => {
    const moments: Moment[] = [{ day: 'Monday', time: '07:00' }];
    expect(computeTarget(moments, [], ON, local('2026-10-26T07:00'))?.localDateTime).toBe('2026-11-02T07:00');
  });

  it('returns null for an empty schedule (US3-4)', () => {
    expect(computeTarget([], [], ON, local('2026-10-26T08:00'))).toBeNull();
  });

  it('returns null when automatic planning is off or the link is not active (US3-4, FR-002)', () => {
    const now = local('2026-10-25T20:00');
    expect(computeTarget(MON7_WED9, [], { autoPlanningEnabled: false, linked: true }, now)).toBeNull();
    expect(computeTarget(MON7_WED9, [], { autoPlanningEnabled: true, linked: false }, now)).toBeNull();
  });

  it('skips exactly the skipped occurrence (US5-1)', () => {
    const skip: PlannerAdjustment = { id: 'a1', kind: 'skip', localDateTime: '2026-10-28T09:00' };
    const now = local('2026-10-26T08:00');
    expect(computeTarget(MON7_WED9, [skip], ON, now)?.localDateTime).toBe('2026-11-02T07:00');
  });

  it('returns null when every occurrence in the next 7 days is skipped (US5-3)', () => {
    const now = local('2026-10-26T08:00');
    const skips: PlannerAdjustment[] = [
      { id: 'a1', kind: 'skip', localDateTime: '2026-10-28T09:00' },
      { id: 'a2', kind: 'skip', localDateTime: '2026-11-02T07:00' }
    ];
    expect(computeTarget(MON7_WED9, skips, ON, now)).toBeNull();
  });

  it('uses an earlier one-off moment as target (US5-2)', () => {
    const oneOff: PlannerAdjustment = { id: 'b1', kind: 'one-off', localDateTime: '2026-10-27T18:00' };
    const target = computeTarget(MON7_WED9, [oneOff], ON, local('2026-10-27T10:00'));
    expect(target).toMatchObject({ localDateTime: '2026-10-27T18:00', source: 'one-off' });
  });

  it('ignores adjustments whose moment has passed (FR-026 expiry)', () => {
    const now = local('2026-10-26T06:00');
    const pastSkip: PlannerAdjustment = { id: 'a1', kind: 'skip', localDateTime: '2026-10-19T07:00' };
    const pastOneOff: PlannerAdjustment = { id: 'b1', kind: 'one-off', localDateTime: '2026-10-25T18:00' };
    expect(computeTarget(MON7_WED9, [pastSkip, pastOneOff], ON, now)?.localDateTime).toBe('2026-10-26T07:00');
  });

  it('ignores a skip for a moment that is no longer in the schedule (US6-5)', () => {
    const skip: PlannerAdjustment = { id: 'a1', kind: 'skip', localDateTime: '2026-10-28T08:00' };
    expect(computeTarget(MON7_WED9, [skip], ON, local('2026-10-26T08:00'))?.localDateTime).toBe('2026-10-28T09:00');
  });

  it('resolves a moment in the spring-forward gap to 03:00 local', () => {
    const moments: Moment[] = [{ day: 'Sunday', time: '02:30' }];
    const target = computeTarget(moments, [], ON, local('2026-03-28T12:00'));
    expect(target?.localDateTime).toBe('2026-03-29T02:30');
    expect(target?.at.toISOString()).toBe('2026-03-29T01:00:00.000Z');
  });

  it('is deterministic: input order does not matter (FR-019)', () => {
    const now = local('2026-10-26T08:00');
    const moments: Moment[] = [...MON7_WED9, { day: 'Friday', time: '17:00' }];
    const adjustments: PlannerAdjustment[] = [
      { id: 'a1', kind: 'skip', localDateTime: '2026-10-28T09:00' },
      { id: 'b1', kind: 'one-off', localDateTime: '2026-10-29T12:00' }
    ];
    const a = computeTarget(moments, adjustments, ON, now);
    const b = computeTarget([...moments].reverse(), [...adjustments].reverse(), ON, now);
    expect(a).toEqual(b);
    expect(a?.localDateTime).toBe('2026-10-29T12:00');
  });
});

describe('listOccurrences', () => {
  it('lists the next 7 days sorted by time, with skipped occurrences marked', () => {
    const now = local('2026-10-26T08:00');
    const adjustments: PlannerAdjustment[] = [
      { id: 'a1', kind: 'skip', localDateTime: '2026-10-28T09:00' },
      { id: 'b1', kind: 'one-off', localDateTime: '2026-10-27T18:00' }
    ];
    const occurrences = listOccurrences(MON7_WED9, adjustments, now);
    expect(occurrences.map((o) => [o.localDateTime, o.source, o.skipped, o.adjustmentId])).toEqual([
      ['2026-10-27T18:00', 'one-off', false, 'b1'],
      ['2026-10-28T09:00', 'schedule', true, 'a1'],
      ['2026-11-02T07:00', 'schedule', false, undefined]
    ]);
  });

  it('does not list a one-off twice when it coincides with a scheduled occurrence', () => {
    const now = local('2026-10-26T08:00');
    const oneOff: PlannerAdjustment = { id: 'b1', kind: 'one-off', localDateTime: '2026-10-28T09:00' };
    const occurrences = listOccurrences(MON7_WED9, [oneOff], now);
    expect(occurrences.filter((o) => o.localDateTime === '2026-10-28T09:00')).toHaveLength(1);
  });
});

// Spec 003: a manual moment (one-off) is the target until it has passed; weekly moments before it don't count (FR-009)
describe('manual moment (spec 003 FR-009)', () => {
  const WED9_FRI17: Moment[] = [
    { day: 'Wednesday', time: '09:00' },
    { day: 'Friday', time: '17:00' }
  ];
  const NOW = local('2026-10-27T12:00'); // Tuesday
  const manual = (localDateTime: string, id = 'm1'): PlannerAdjustment => ({ id, kind: 'one-off', localDateTime });
  const skip = (localDateTime: string): PlannerAdjustment => ({ id: `s-${localDateTime}`, kind: 'skip', localDateTime });

  it.each([
    ['earlier than the next weekly moment', '2026-10-27T18:00'],
    ['later than the next weekly moment (US2-2)', '2026-10-29T12:00'],
    ['months ahead, beyond the 7-day horizon (US2-3)', '2027-03-01T08:00'],
    ['equal to a weekly occurrence', '2026-10-28T09:00']
  ])('is the target when %s', (_label, ldt) => {
    expect(computeTarget(WED9_FRI17, [manual(ldt)], ON, NOW)).toMatchObject({ localDateTime: ldt, source: 'one-off', adjustmentId: 'm1' });
  });

  it('is passed over when less than 15 minutes away; the first weekly occurrence after it applies', () => {
    expect(computeTarget(WED9_FRI17, [manual('2026-10-27T12:10')], ON, NOW)).toMatchObject({
      localDateTime: '2026-10-28T09:00',
      source: 'schedule'
    });
  });

  it('with two manual moments (brief race), the earliest wins', () => {
    const target = computeTarget(WED9_FRI17, [manual('2026-10-30T08:00', 'late'), manual('2026-10-29T12:00', 'early')], ON, NOW);
    expect(target).toMatchObject({ localDateTime: '2026-10-29T12:00', adjustmentId: 'early' });
  });

  it('makes skips before it irrelevant; they count again once the manual moment is gone', () => {
    const skips = [skip('2026-10-28T09:00')];
    expect(computeTarget(WED9_FRI17, [...skips, manual('2026-10-31T10:00')], ON, NOW)?.localDateTime).toBe('2026-10-31T10:00');
    expect(computeTarget(WED9_FRI17, skips, ON, NOW)?.localDateTime).toBe('2026-10-30T17:00');
  });

  it('after it has passed, the weekly schedule applies again', () => {
    const later = local('2026-10-29T12:30');
    expect(computeTarget(WED9_FRI17, [manual('2026-10-29T12:00')], ON, later)).toMatchObject({
      localDateTime: '2026-10-30T17:00',
      source: 'schedule'
    });
  });

  it('marks weekly occurrences before it as overridden, not the ones after it', () => {
    const occurrences = listOccurrences(WED9_FRI17, [manual('2026-10-29T12:00')], NOW);
    expect(occurrences.map((o) => [o.localDateTime, o.source, o.overridden])).toEqual([
      ['2026-10-28T09:00', 'schedule', true],
      ['2026-10-29T12:00', 'one-off', false],
      ['2026-10-30T17:00', 'schedule', false]
    ]); // Wed 4 Nov 09:00 lies beyond Tue 3 Nov 12:00 (now + 7 days)
  });

  it('lists a manual moment beyond 7 days as the last row, with every weekly occurrence overridden', () => {
    const occurrences = listOccurrences(WED9_FRI17, [manual('2027-03-01T08:00')], NOW);
    expect(occurrences[occurrences.length - 1]).toMatchObject({ localDateTime: '2027-03-01T08:00', source: 'one-off', adjustmentId: 'm1' });
    expect(occurrences.filter((o) => o.source === 'schedule').every((o) => o.overridden)).toBe(true);
  });

  it('lists one row, the manual one, when it coincides with a weekly occurrence', () => {
    const occurrences = listOccurrences(WED9_FRI17, [manual('2026-10-28T09:00')], NOW);
    expect(occurrences.filter((o) => o.localDateTime === '2026-10-28T09:00')).toEqual([
      expect.objectContaining({ source: 'one-off', adjustmentId: 'm1' })
    ]);
  });

  it('overrides nothing while it is less than 15 minutes away', () => {
    const occurrences = listOccurrences(WED9_FRI17, [manual('2026-10-27T12:10')], NOW);
    expect(occurrences.some((o) => o.overridden)).toBe(false);
  });
});
