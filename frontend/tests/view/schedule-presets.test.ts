import { describe, expect, it } from 'vitest';
import { applyPreset } from '../../src/view/schedule-presets';
import type { Moment } from '../../src/services/api-client';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

/** Moments as "Day HH:mm", sorted, for compact assertions */
function list(moments: Moment[]) {
  return moments.map((m) => `${m.day} ${m.time}`).sort();
}

describe('applyPreset (data-model.md, Preset)', () => {
  it('fills an empty schedule', () => {
    expect(list(applyPreset([], 'workdays_730'))).toEqual(list(WEEKDAYS.map((day) => ({ day, time: '07:30' }))));
    expect(applyPreset([], 'everyday_700')).toHaveLength(7);
    expect(list(applyPreset([], 'weekend_900'))).toEqual(['Saturday 09:00', 'Sunday 09:00']);
  });

  it('replaces every time of a covered day and keeps the other days', () => {
    const before = [
      { day: 'Monday', time: '06:00' },
      { day: 'Monday', time: '08:00' },
      { day: 'Saturday', time: '10:00' }
    ];
    expect(list(applyPreset(before, 'workdays_730'))).toEqual(
      list([...WEEKDAYS.map((day) => ({ day, time: '07:30' })), { day: 'Saturday', time: '10:00' }])
    );
    expect(list(applyPreset(before, 'weekend_900'))).toEqual(['Monday 06:00', 'Monday 08:00', 'Saturday 09:00', 'Sunday 09:00']);
    expect(list(applyPreset(before, 'everyday_700')).every((m) => m.endsWith('07:00'))).toBe(true);
  });

  it('does not change its input', () => {
    const before = [{ day: 'Monday', time: '06:00' }];
    applyPreset(before, 'everyday_700');
    expect(before).toEqual([{ day: 'Monday', time: '06:00' }]);
  });
});
