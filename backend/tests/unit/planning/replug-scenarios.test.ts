import { SessionSim } from './session-sim';
import { Moment } from '../../../src/planning/planner';

/**
 * Spec 002 US6: plugging out and in again never surprises anyone. Adjustments stay in effect
 * until their moment has passed (FR-026) and the target depends only on schedule, adjustments
 * and time (FR-019). Calendar: Tue 2026-10-27, Wed 28, Thu 29, Fri 30 (winter time).
 */
const WED9_FRI17: Moment[] = [
  { day: 'Wednesday', time: '09:00' },
  { day: 'Friday', time: '17:00' }
];

describe('US6: re-plugging after adjustments', () => {
  it('1. a skip is remembered across unplug/replug', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    expect(sim.change('2026-10-27T20:00', (s) => s.skip('2026-10-28T09:00'))[0]).toBe('setPlan 2026-10-30T17:00');

    sim.unplug('2026-10-27T21:00');
    expect(sim.plugIn('2026-10-27T22:00')).toEqual(['setPlan 2026-10-30T17:00', 'notify plan_set 2026-10-30T17:00']);
  });

  it('2. a one-off that passed while driving is ignored after re-plugging', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T09:00');
    expect(sim.change('2026-10-27T10:00', (s) => s.oneOff('2026-10-27T18:00'))[0]).toBe('setPlan 2026-10-27T18:00');

    sim.unplug('2026-10-27T17:45');
    expect(sim.plugIn('2026-10-27T22:00')[0]).toBe('setPlan 2026-10-28T09:00');
  });

  it('3. a one-off still ahead stays the target after a short trip', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T09:00');
    sim.change('2026-10-27T10:00', (s) => s.oneOff('2026-10-27T18:00'));

    sim.unplug('2026-10-27T12:00');
    expect(sim.plugIn('2026-10-27T13:00')[0]).toBe('setPlan 2026-10-27T18:00');
  });

  it('4. a skip expires after its moment; next week the same moment counts again', () => {
    const sim = new SessionSim([{ day: 'Wednesday', time: '09:00' }]);
    sim.skip('2026-10-28T09:00');
    // Before it passes: skipped, and next week's is beyond the 7-day horizon (FR-012)
    expect(sim.targetAt('2026-10-27T20:00')).toBeNull();
    // After it passed: the skip no longer matters, next week's moment counts
    expect(sim.targetAt('2026-10-28T10:00')).toBe('2026-11-04T09:00');
    expect(sim.plugIn('2026-10-29T18:00')[0]).toBe('setPlan 2026-11-04T09:00');
  });

  it('5. a skip of a moment that is removed from the schedule has no effect', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.skip('2026-10-28T09:00');
    sim.moments = [{ day: 'Wednesday', time: '09:30' }, { day: 'Friday', time: '17:00' }];
    expect(sim.plugIn('2026-10-27T20:00')[0]).toBe('setPlan 2026-10-28T09:30');
  });

  it('6. simultaneous skip and earlier one-off from two members combine', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.change('2026-10-27T19:00', (s) => s.skip('2026-10-28T09:00'), 'Mama');
    expect(sim.change('2026-10-27T19:00', (s) => s.oneOff('2026-10-27T21:00'), 'Papa')).toEqual([
      'setPlan 2026-10-27T21:00',
      'notify plan_changed 2026-10-27T21:00 by Papa'
    ]);

    // After the one-off has passed (car taken and returned), the skip still holds
    sim.unplug('2026-10-27T21:10');
    expect(sim.plugIn('2026-10-27T23:30')[0]).toBe('setPlan 2026-10-30T17:00');
  });

  it('the target never depends on how often the car was plugged in (FR-019)', () => {
    const once = new SessionSim(WED9_FRI17);
    once.skip('2026-10-28T09:00');
    const many = new SessionSim(WED9_FRI17);
    many.skip('2026-10-28T09:00');
    for (const hour of ['10', '12', '14', '16']) {
      many.plugIn(`2026-10-27T${hour}:00`);
      many.unplug(`2026-10-27T${hour}:30`);
    }
    expect(many.plugIn('2026-10-27T22:00')).toEqual(once.plugIn('2026-10-27T22:00'));
  });
});

/**
 * Spec 003 US2: a manual moment may lie after the next weekly moment, even months ahead. It is the
 * target until it has passed; then the weekly schedule applies again (FR-009, FR-011).
 */
describe('spec 003 US2: manual moment', () => {
  it('US2-2: a later manual moment overrides Wed 09:00; after it, Fri 17:00 applies', () => {
    const sim = new SessionSim(WED9_FRI17);
    expect(sim.plugIn('2026-10-27T18:30')[0]).toBe('setPlan 2026-10-28T09:00');
    expect(sim.change('2026-10-27T19:00', (s) => s.oneOff('2026-10-29T12:00'))[0]).toBe('setPlan 2026-10-29T12:00');

    sim.unplug('2026-10-29T11:30');
    expect(sim.plugIn('2026-10-29T13:00')[0]).toBe('setPlan 2026-10-30T17:00');
  });

  it('US2-3: a manual moment months ahead survives weeks of plugging in and out', () => {
    const sim = new SessionSim(WED9_FRI17);
    expect(sim.change('2026-10-27T12:00', (s) => s.oneOff('2027-03-01T08:00'))).toEqual([]); // not connected
    expect(sim.plugIn('2026-10-27T18:00')[0]).toBe('setPlan 2027-03-01T08:00');
    sim.unplug('2026-10-28T08:00');
    expect(sim.plugIn('2026-11-10T18:00')[0]).toBe('setPlan 2027-03-01T08:00');
    sim.unplug('2026-11-11T08:00');

    // 1 March 2027 is a Monday; afterwards the next weekly moment is Wednesday 3 March 09:00
    expect(sim.plugIn('2027-03-01T09:00')[0]).toBe('setPlan 2027-03-03T09:00');
  });

  it('removing the manual moment while connected goes back to the weekly target', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.change('2026-10-27T19:00', (s) => s.oneOff('2026-10-29T12:00'));
    expect(sim.change('2026-10-27T19:30', (s) => s.removeAdjustment('one-off-2026-10-29T12:00'))[0]).toBe('setPlan 2026-10-28T09:00');
  });

  it('US2-5: a new manual moment replaces the previous one', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T12:00');
    expect(sim.change('2026-10-27T12:05', (s) => s.oneOff('2026-10-27T18:00'))[0]).toBe('setPlan 2026-10-27T18:00');
    expect(sim.change('2026-10-27T12:10', (s) => s.oneOff('2026-10-27T16:00'))[0]).toBe('setPlan 2026-10-27T16:00');
    expect(sim.adjustments.filter((a) => a.kind === 'one-off')).toHaveLength(1);
  });
});

/**
 * Spec 003 US3: a plan made in the Zonneplan app is adopted as the manual moment and not overwritten;
 * the latest plan wins, whichever app made it (FR-018 to FR-022). Weekly: Wed 09:00, Fri 17:00.
 */
describe('spec 003 US3: plans made in the Zonneplan app', () => {
  it('US3-1: adopted while unplugged, not overwritten at plug-in', () => {
    const sim = new SessionSim(WED9_FRI17);
    expect(sim.zonneplanApp('2026-10-27T12:00', '2026-10-30T08:00')).toEqual(['notify plan_adopted 2026-10-30T08:00']);
    expect(sim.targetAt('2026-10-27T12:05')).toBe('2026-10-30T08:00'); // Wed 09:00 no longer counts

    expect(sim.plugIn('2026-10-27T18:00')).toEqual([]); // already at Zonneplan: nothing sent
    expect(sim.zonneplanPlan).toBe('2026-10-30T08:00');
    expect(sim.session).toMatchObject({ connected: true, planStatus: 'applied', appliedTarget: '2026-10-30T08:00' });

    sim.unplug('2026-10-28T08:00');
    expect(sim.plugIn('2026-10-28T18:00')).toEqual([]);
    expect(sim.observe('2026-10-28T18:05', 'connected')).toEqual([]); // and not adopted again
  });

  it('US3-2: a later Zonneplan-app plan replaces a manual moment entered in our app', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.change('2026-10-27T10:00', (s) => s.oneOff('2026-10-29T12:00'));
    sim.zonneplanApp('2026-10-27T11:00', '2026-10-30T08:00');
    expect(sim.adjustments.filter((a) => a.kind === 'one-off').map((a) => a.localDateTime)).toEqual(['2026-10-30T08:00']);
  });

  it('US3-3: our app wins when it acts later; connected → Zonneplan follows', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T09:00');
    sim.zonneplanApp('2026-10-27T10:00', '2026-10-30T08:00');
    expect(sim.change('2026-10-27T11:00', (s) => s.oneOff('2026-10-29T18:00'))[0]).toBe('setPlan 2026-10-29T18:00');
    expect(sim.observe('2026-10-27T11:05', 'connected')).toEqual([]); // our own plan is not adopted
  });

  it('US3-3: our app wins while unplugged; the old Zonneplan plan is not adopted again', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.zonneplanApp('2026-10-27T10:00', '2026-10-30T08:00');
    expect(sim.change('2026-10-27T11:00', (s) => s.oneOff('2026-10-29T18:00'))).toEqual([]);
    expect(sim.observe('2026-10-27T11:05', 'disconnected')).toEqual([]); // Zonneplan still reports Fri 08:00
    expect(sim.plugIn('2026-10-27T18:00')[0]).toBe('setPlan 2026-10-29T18:00');
  });

  it('US3-4: removing the adopted moment goes back to the weekly schedule and does not re-adopt', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T09:00');
    sim.zonneplanApp('2026-10-27T10:00', '2026-10-30T08:00');
    expect(sim.change('2026-10-27T11:00', (s) => s.removeAdjustment('zonneplan-2026-10-30T08:00'))[0]).toBe('setPlan 2026-10-28T09:00');
    expect(sim.observe('2026-10-27T11:05', 'connected')).toEqual([]);
  });

  it('US3-5: the adopted moment expires; then the weekly schedule applies', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.zonneplanApp('2026-10-27T10:00', '2026-10-28T12:00');
    expect(sim.targetAt('2026-10-27T10:05')).toBe('2026-10-28T12:00');
    expect(sim.targetAt('2026-10-28T12:30')).toBe('2026-10-30T17:00');
  });

  it('US3-6: our own plan reported back, or a left-over past plan, is never adopted', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T09:00'); // we set Wed 09:00
    expect(sim.observe('2026-10-27T09:05', 'connected')).toEqual([]);
    sim.unplug('2026-10-27T12:00');
    expect(sim.observe('2026-10-27T12:05', 'disconnected')).toEqual([]); // Standby still reports Wed 09:00

    const later = new SessionSim(WED9_FRI17);
    expect(later.observe('2026-10-27T12:00', 'disconnected', '2026-10-27T07:30')).toEqual([]);
  });

  it('US3-7: a plan removed in the Zonneplan app is respected until "Opnieuw instellen" or the next plug-in', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T09:00');
    sim.observe('2026-10-27T09:05', 'connected'); // Zonneplan reports our Wed 09:00
    expect(sim.zonneplanApp('2026-10-27T20:00', null)).toEqual([]);
    expect(sim.session.planStatus).toBe('cleared');
    expect(sim.targetAt('2026-10-27T20:05')).toBe('2026-10-28T09:00'); // target unchanged, nothing skipped
    expect(sim.observe('2026-10-27T20:10', 'connected')).toEqual([]); // no plan by itself

    expect(sim.reapply('2026-10-27T20:15')[0]).toBe('setPlan 2026-10-28T09:00');
    expect(sim.zonneplanPlan).toBe('2026-10-28T09:00');

    // Or: unplug and plug in again → set as usual
    sim.zonneplanApp('2026-10-27T21:00', null);
    sim.unplug('2026-10-27T21:30');
    expect(sim.plugIn('2026-10-27T22:00')[0]).toBe('setPlan 2026-10-28T09:00');
  });
});

describe('spec 009: the charge amount per plug-in session', () => {
  it('choosing 5 kWh of 10 sends the plan at 50% once, by the device that chose it', () => {
    const sim = new SessionSim(WED9_FRI17);
    expect(sim.plugIn('2026-10-27T18:30')[0]).toBe('setPlan 2026-10-28T09:00');
    expect(sim.chooseAmount('2026-10-27T19:00', 5000, 'Papa')).toEqual([
      'setPlan 2026-10-28T09:00 @50%',
      'notify plan_changed 2026-10-28T09:00 by Papa'
    ]);
    expect(sim.zonneplanPercent).toBe(50);
    expect(sim.observe('2026-10-27T19:05', 'connected')).toEqual([]);
  });

  it('scenario 4: skipping the target keeps the amount', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.chooseAmount('2026-10-27T19:00', 5000);
    expect(sim.change('2026-10-27T20:00', (s) => s.skip('2026-10-28T09:00'))[0]).toBe('setPlan 2026-10-30T17:00 @50%');
  });

  it('scenario 5: unplugging and plugging in again starts on full', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.chooseAmount('2026-10-27T19:00', 5000);
    sim.unplug('2026-10-27T21:00');
    expect(sim.session.chargeAmount).toBe('full');
    expect(sim.plugIn('2026-10-27T22:00')[0]).toBe('setPlan 2026-10-28T09:00');
    expect(sim.zonneplanPercent).toBe(100);
  });

  it('scenario 5: re-plugged between two polls (new plugged_in_at) also starts on full', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.observe('2026-10-27T18:30', 'connected', null, 'plug-1');
    sim.chooseAmount('2026-10-27T19:00', 5000);
    expect(sim.observe('2026-10-27T22:00', 'connected', sim.zonneplanPlan, 'plug-2')[0]).toBe('setPlan 2026-10-28T09:00');
    expect(sim.session).toMatchObject({ chargeAmount: 'full', amountOrigin: 'default' });
  });

  it('scenario 6: sliding back to full sends 100% again when nothing was added', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.chooseAmount('2026-10-27T19:00', 5000);
    expect(sim.chooseAmount('2026-10-27T19:10', 'full')[0]).toBe('setPlan 2026-10-28T09:00');
    expect(sim.zonneplanPercent).toBe(100);
  });

  it('a choice made while not connected is ignored: the next session starts on full', () => {
    const sim = new SessionSim(WED9_FRI17);
    expect(sim.chooseAmount('2026-10-27T18:00', 5000)).toEqual([]);
    expect(sim.plugIn('2026-10-27T18:30')[0]).toBe('setPlan 2026-10-28T09:00');
  });
});

describe('spec 009: amount changed in the Zonneplan app', () => {
  it('is adopted, kept for the session, used by the next replan, and gone after unplugging', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.observe('2026-10-27T18:35', 'connected');
    expect(sim.zonneplanAppPercent('2026-10-27T19:00', 80)).toEqual(['notify plan_adopted 2026-10-28T09:00']);
    expect(sim.session).toMatchObject({ chargeAmount: 8000, amountOrigin: 'zonneplan' });
    expect(sim.observe('2026-10-27T19:05', 'connected')).toEqual([]);

    expect(sim.change('2026-10-27T20:00', (s) => s.skip('2026-10-28T09:00'))[0]).toBe('setPlan 2026-10-30T17:00 @80%');

    sim.unplug('2026-10-27T21:00');
    expect(sim.plugIn('2026-10-27T22:00')[0]).toBe('setPlan 2026-10-30T17:00'); // the skip stays, the amount is back at full
  });

  it('a choice in this app after adoption wins (latest wins)', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.observe('2026-10-27T18:35', 'connected');
    sim.zonneplanAppPercent('2026-10-27T19:00', 80);
    expect(sim.chooseAmount('2026-10-27T19:10', 7500)[0]).toBe('setPlan 2026-10-28T09:00 @75%');
    expect(sim.observe('2026-10-27T19:15', 'connected')).toEqual([]);
  });
});

describe('spec 009: only what is missing is asked of Zonneplan', () => {
  it('a finished plan followed by a higher amount asks only for the difference', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.chooseAmount('2026-10-27T18:40', 4000);
    expect(sim.zonneplanPercent).toBe(40);

    sim.counterWh = 4000;
    sim.observe('2026-10-27T20:00', 'connected', '2026-10-28T09:00', undefined, 40);
    sim.observe('2026-10-28T09:05', 'connected', null, undefined, null); // Zonneplan removed the finished plan
    expect(sim.session.planStatus).toBe('cleared');

    expect(sim.chooseAmount('2026-10-28T09:10', 6000)[0]).toBe('setPlan 2026-10-30T17:00 @20%');
  });

  it('full after part of the battery asks for the rest, not for the whole battery', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.chooseAmount('2026-10-27T18:40', 8000);
    sim.counterWh = 8000;
    sim.observe('2026-10-27T20:00', 'connected');
    expect(sim.chooseAmount('2026-10-27T20:10', 'full')[0]).toBe('setPlan 2026-10-28T09:00 @20%');
  });

  it('our own plan for the remainder is neither adopted nor sent again by the polls', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.counterWh = 3000;
    sim.observe('2026-10-27T18:35', 'connected');
    sim.chooseAmount('2026-10-27T18:40', 8000);
    expect(sim.zonneplanPercent).toBe(50);
    expect(sim.observe('2026-10-27T18:45', 'connected')).toEqual([]);
    expect(sim.observe('2026-10-27T18:50', 'connected')).toEqual([]);
    expect(sim.session).toMatchObject({ chargeAmount: 8000, amountOrigin: 'app' });
  });

  it('a target change asks for the remainder of that moment', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.chooseAmount('2026-10-27T18:40', 8000);
    sim.counterWh = 3000;
    sim.observe('2026-10-27T19:00', 'connected');
    expect(sim.change('2026-10-27T20:00', (s) => s.skip('2026-10-28T09:00'))[0]).toBe('setPlan 2026-10-30T17:00 @50%');
  });

  it('a chosen amount that has been reached removes the plan quietly; a higher one sets a new plan', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.chooseAmount('2026-10-27T18:40', 4000);
    sim.counterWh = 4000;
    sim.observe('2026-10-27T20:00', 'connected');

    expect(sim.change('2026-10-27T20:10', (s) => s.skip('2026-10-28T09:00'))).toEqual(['nothingLeft']);
    expect(sim.zonneplanPlan).toBeNull();
    expect(sim.session).toMatchObject({ planStatus: 'none', appliedTarget: null, chargeAmount: 4000 });
    expect(sim.observe('2026-10-27T20:15', 'connected')).toEqual([]);

    expect(sim.chooseAmount('2026-10-27T20:20', 6000)[0]).toBe('setPlan 2026-10-30T17:00 @20%');
  });

  it('a capacity change in the Zonneplan app keeps the amount and adopts nothing', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.plugIn('2026-10-27T18:30');
    sim.chooseAmount('2026-10-27T18:40', 5000);
    sim.observe('2026-10-27T18:45', 'connected');

    sim.capacityWh = 20000;
    expect(sim.zonneplanAppPercent('2026-10-27T19:00', 25)).toEqual([]); // the same 5 kWh, reported against the new battery
    expect(sim.session).toMatchObject({ chargeAmount: 5000, amountOrigin: 'app', capacityWh: 20000 });
  });

  it('the added amount only rises, and a new session starts from its own counter', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.observe('2026-10-27T18:30', 'connected', null, 'plug-1');
    sim.counterWh = 3000;
    sim.observe('2026-10-27T18:35', 'connected', sim.zonneplanPlan, 'plug-1');
    expect(sim.session.addedWh).toBe(3000);

    sim.counterWh = 100;
    sim.observe('2026-10-27T18:40', 'connected', sim.zonneplanPlan, 'plug-1');
    expect(sim.session.addedWh).toBe(3000);

    sim.counterWh = 200;
    sim.observe('2026-10-27T22:00', 'connected', sim.zonneplanPlan, 'plug-2');
    expect(sim.session.addedWh).toBe(200);
  });

  it('without a capacity the plan asks for 100%', () => {
    const sim = new SessionSim(WED9_FRI17);
    sim.capacityWh = null;
    sim.counterWh = 3000;
    expect(sim.plugIn('2026-10-27T18:30')[0]).toBe('setPlan 2026-10-28T09:00');
    expect(sim.zonneplanPercent).toBe(100);
  });
});
