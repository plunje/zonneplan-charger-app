import { describe, expect, it } from 'vitest';
import { amountLabel, amountWh, barPositions, kwhLabel, snapAmount } from '../../src/view/charge-view';

const NOTHING_ADDED = { capacityWh: 11500, addedWh: 0 };
const PART_ADDED = { capacityWh: 11500, addedWh: 6287 };

describe('kwhLabel and amountLabel', () => {
  it('shows whole amounts without a decimal, and others to one decimal', () => {
    expect(kwhLabel(6000)).toBe('6 kWh');
    expect(kwhLabel(7317)).toBe('7,3 kWh');
  });

  it('names full with its capacity', () => {
    expect(amountLabel('full', 11500)).toBe('Vol (11,5 kWh)');
    expect(amountLabel(6000, 11500)).toBe('6 kWh');
    expect(amountLabel(0, 11500)).toBe('0 kWh');
  });
});

describe('amountWh', () => {
  it('places full at the capacity', () => {
    expect(amountWh('full', 11500)).toBe(11500);
    expect(amountWh(4000, 11500)).toBe(4000);
  });
});

describe('snapAmount (spec 009 FR-002, FR-009)', () => {
  it.each([
    ['rounds to a tenth of a kWh', 7340, NOTHING_ADDED, 7300],
    ['rounds up as well', 7360, NOTHING_ADDED, 7400],
    ['at the start of an empty session is 0', 40, NOTHING_ADDED, 0],
    ['the end of the scale is full', 11500, NOTHING_ADDED, 'full'],
    ['just below the end rounds to full', 11480, NOTHING_ADDED, 'full'],
    ['a tenth below the end is still an amount', 11400, NOTHING_ADDED, 11400],
    ['never below what was added', 0, PART_ADDED, 6287],
    ['just below what was added is what was added', 6240, PART_ADDED, 6287],
    ['just above what was added rounds as usual', 6400, PART_ADDED, 6400]
  ])('%s', (_label, wh, charge, expected) => {
    expect(snapAmount(wh as number, charge)).toBe(expected);
  });
});

describe('barPositions', () => {
  it('gives fractions of the scale', () => {
    expect(barPositions({ capacityWh: 10000, addedWh: 3000 }, 8000)).toEqual({ added: 0.3, target: 0.8 });
  });

  it('stops the fill at the end of the scale', () => {
    expect(barPositions({ capacityWh: 10000, addedWh: 12000 }, 10000).added).toBe(1);
  });
});
