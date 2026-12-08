import { describe, expect, it } from 'vitest';
import { quickChoices } from '../../src/view/quick-choices';

/** Labels with their date and time, for compact assertions */
function summary(now: Date) {
  return quickChoices(now).map((c) => `${c.label} ${c.date} ${c.time}`);
}

describe('quickChoices (data-model.md, QuickChoice)', () => {
  it('offers all five during the day', () => {
    expect(summary(new Date(2026, 10, 2, 10, 20))).toEqual([
      '+2 uur 2026-11-02 12:00',
      '+4 uur 2026-11-02 14:00',
      'Vanavond 22:00 2026-11-02 22:00',
      'Morgen 07:00 2026-11-03 07:00',
      'Morgen 07:30 2026-11-03 07:30'
    ]);
  });

  it('highlights only "Morgen 07:30"', () => {
    expect(quickChoices(new Date(2026, 10, 2, 10, 20)).filter((c) => c.highlighted).map((c) => c.label)).toEqual(['Morgen 07:30']);
  });

  it('drops "Vanavond 22:00" once it is less than 15 minutes away', () => {
    expect(summary(new Date(2026, 10, 2, 21, 40))).toContain('Vanavond 22:00 2026-11-02 22:00');
    expect(summary(new Date(2026, 10, 2, 21, 50)).some((s) => s.startsWith('Vanavond'))).toBe(false);
  });

  it('rolls "+2 uur" into the next day late in the evening', () => {
    expect(summary(new Date(2026, 10, 2, 23, 30))[0]).toBe('+2 uur 2026-11-03 01:00');
  });

  it('takes "Morgen" as the next calendar day, also just after midnight', () => {
    expect(summary(new Date(2026, 10, 3, 0, 30))).toContain('Morgen 07:30 2026-11-04 07:30');
  });

  it('rolls over month and year', () => {
    expect(summary(new Date(2026, 11, 31, 12, 0))).toContain('Morgen 07:00 2027-01-01 07:00');
  });
});
