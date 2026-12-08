import { detectAdoption, detectAmountAdoption } from '../../../src/planning/adoption';
import { resolveLocal } from '../../../src/planning/local-time';

/**
 * Spec 003 US3 (FR-018, FR-020): adopt a plan made in the Zonneplan app only when its end time is
 * new or changed since the last poll, in the future, and not the plan we sent ourselves (research §10).
 */
const NOW = resolveLocal('2026-10-23T20:30');
const FRI8 = '2026-10-30T08:00';
const SAT13 = '2026-10-24T13:00';

describe('detectAdoption', () => {
  it.each([
    ['a new plan appears (nothing seen before)', null, FRI8, null, FRI8],
    ['a new plan appears while we had sent another one earlier', null, FRI8, SAT13, FRI8],
    ['the end time changed in the Zonneplan app', SAT13, FRI8, SAT13, FRI8],
    ['the plan is unchanged since the last poll (already adopted / seen)', FRI8, FRI8, null, null],
    ['Zonneplan reports the plan we sent ourselves', null, SAT13, SAT13, null],
    ['our own plan, seen again after a poll gap', SAT13, SAT13, SAT13, null],
    ['the end time lies in the past (left-over plan)', null, '2026-10-23T07:30', null, null],
    ['the plan disappeared (cleared)', SAT13, null, SAT13, null],
    ['no plan at all', null, null, null, null],
    // 2026-10-23: battery capacity changed in the Zonneplan app → percentage 1000 → 904, end time unchanged
    ['only the percentage changed', SAT13, SAT13, SAT13, null],
    // Unplugged: household replaced the adopted Fri 08:00 in our app; Zonneplan still reports Fri 08:00
    ['replaced in our app while Zonneplan still reports the old plan', FRI8, FRI8, FRI8, null]
  ])('%s', (_label, previousEnd, observedEnd, lastSentEnd, expected) => {
    expect(detectAdoption(previousEnd, observedEnd, lastSentEnd, NOW)).toBe(expected);
  });
});

/** Spec 009 FR-018 (research §4): an amount changed in the Zonneplan app, while connected, not our own plan; in Wh of a 10 kWh battery */
describe('detectAmountAdoption', () => {
  it.each([
    ['not connected: the amount only exists within a session', 10000, 8000, 10000, false, null],
    ['no plan or no percentage reported', 10000, null, 10000, true, null],
    ['unchanged since the last poll', 8000, 8000, 10000, true, null],
    ['our own plan, right after planApplied (nothing seen yet)', null, 5000, 5000, true, null],
    ['our own plan, rounded by Zonneplan', null, 4990, 5000, true, null],
    ['changed to 8 kWh in the Zonneplan app', 10000, 8000, 10000, true, 8000],
    ['just over 1% away from our own plan', null, 5101, 5000, true, 5101],
    ['seen before we had seen anything, and not ours', null, 7000, 10000, true, 7000],
    ['no re-adoption: the same 8 kWh on the next poll', 8000, 8000, 8000, true, null]
  ])('%s', (_label, previous, observed, sent, connected, expected) => {
    expect(detectAmountAdoption(previous, observed, sent, connected, 10000)).toBe(expected);
  });

  it('a capacity change moves the reported percentage but not the energy, so it adopts nothing', () => {
    // 50% of 10 kWh was sent; Zonneplan keeps 5 kWh and reports 25% of the new 20 kWh
    const observedWh = (25 / 100) * 20000;
    expect(detectAmountAdoption(5000, observedWh, 5000, true, 20000)).toBeNull();
  });
});
