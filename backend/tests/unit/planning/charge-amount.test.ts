import { adoptedAmount, amountToWh, chosenAmount, percentageToWh, planRequest } from '../../../src/planning/charge-amount';

describe('chosenAmount: any amount between what was added and full (spec 009 FR-002, FR-009)', () => {
  it.each([
    ['any amount above what was added', 6300, 4000, 6300],
    ['rounded to a whole Wh', 6300.4, 4000, 6300],
    ['exactly what was added: nothing more is charged', 6287, 6287, 6287],
    ['below what was added becomes what was added, so a slightly stale screen can still stop the car', 6000, 6287, 6287],
    ['0 after charging started also means nothing more', 0, 6287, 6287],
    ['0 while nothing was added stays 0', 0, 0, 0],
    ['the capacity itself is full', 11500, 4000, 'full'],
    ['full stays full', 'full', 4000, 'full']
  ])('%s', (_label, amount, added, expected) => {
    expect(chosenAmount(amount as number | 'full', added as number, 11500)).toBe(expected);
  });

  it.each([-1, 11501, Number.NaN, Number.POSITIVE_INFINITY])('refuses %p: not on the scale', (amount) => {
    expect(chosenAmount(amount, 0, 11500)).toBeNull();
  });
});

describe('amountToWh and percentageToWh', () => {
  it('full stands for the capacity', () => {
    expect(amountToWh('full', 11500)).toBe(11500);
    expect(amountToWh(6000, 11500)).toBe(6000);
  });

  it('a reported share becomes energy', () => {
    expect(percentageToWh(25, 11500)).toBe(2875);
  });
});

describe('planRequest (research §2, §6)', () => {
  it.each([
    ['full with nothing added asks the whole battery', 'full', 0, 100, 11500],
    ['full after the live test asks only what is missing', 'full', 6217, 46, 5283],
    ['full after 8 kWh', 'full', 8000, 30.5, 3500],
    ['a part of the battery', 8000, 3000, 43.5, 5000],
    ['nothing added and an amount', 4000, 0, 34.8, 4000],
    ['exactly 1% is still sent', 1115, 1000, 1, 115]
  ])('%s', (_label, amount, added, percentage, sentWh) => {
    expect(planRequest(amount as number | 'full', added as number, 11500)).toEqual({ kind: 'send', percentage, sentWh });
  });

  it.each([
    ['the amount has been reached', 4000, 4000],
    ['the slider went back to what was added', 6287, 6287],
    ['more than the amount has been added', 4000, 4300],
    ['full, and the capacity has been reached', 'full', 11500],
    ['less than 1% remains', 4000, 3890]
  ])('nothing left when %s', (_label, amount, added) => {
    expect(planRequest(amount as number | 'full', added as number, 11500)).toEqual({ kind: 'nothingLeft' });
  });

  it('without a capacity there is nothing to subtract from', () => {
    expect(planRequest('full', 3000, null)).toEqual({ kind: 'send', percentage: 100, sentWh: null });
  });

  it('never asks more than 100%', () => {
    expect(planRequest(20000, 0, 11500)).toMatchObject({ percentage: 100 });
  });
});

describe('adoptedAmount (FR-018)', () => {
  it.each([
    ['counted on top of what was added', 5000, 3000, 8000],
    ['rounded to a whole Wh', 2875.4, 1000, 3875],
    ['up to the capacity is full', 8500, 3000, 'full'],
    ['past the capacity is full', 11500, 6000, 'full'],
    ['within 1% below the capacity is full', 8400, 3000, 'full'],
    ['just more than 1% below the capacity is not full', 8300, 3000, 11300]
  ])('%s', (_label, planWh, added, expected) => {
    expect(adoptedAmount(planWh as number, added as number, 11500)).toBe(expected);
  });
});
