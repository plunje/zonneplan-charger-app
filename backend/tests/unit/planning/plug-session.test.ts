import { SessionSim } from './session-sim';
import { step, SessionEvent } from '../../../src/planning/plug-session';
import { resolveLocal } from '../../../src/planning/local-time';
import { PlugSession, emptyPlugSession } from '../../../src/models/plug-session';
import { Moment, Target } from '../../../src/planning/planner';

// Mon 2026-10-26, Tue 27, Wed 28, Thu 29, Fri 30, Sat 31, Sun 2026-11-01 (winter time)
const MON7_WED9: Moment[] = [
  { day: 'Monday', time: '07:00' },
  { day: 'Wednesday', time: '09:00' }
];

describe('plug-in sets the plan once (US3)', () => {
  it('US3-1: plug-in Sunday 20:00 → 100% before Monday 07:00', () => {
    const sim = new SessionSim(MON7_WED9);
    expect(sim.plugIn('2026-10-25T20:00')).toEqual(['setPlan 2026-10-26T07:00', 'notify plan_set 2026-10-26T07:00']);
    expect(sim.session).toMatchObject({ connected: true, planStatus: 'applied', appliedTarget: '2026-10-26T07:00' });
    expect(sim.zonneplanPlan).toBe('2026-10-26T07:00');
  });

  it('US3-2: plug-in Monday 06:50 → Wednesday 09:00 (07:00 is less than 15 min away)', () => {
    expect(new SessionSim(MON7_WED9).plugIn('2026-10-26T06:50')).toEqual([
      'setPlan 2026-10-28T09:00',
      'notify plan_set 2026-10-28T09:00'
    ]);
  });

  it('US3-3: plug-in Monday 08:00 → Wednesday 09:00', () => {
    expect(new SessionSim(MON7_WED9).plugIn('2026-10-26T08:00')[0]).toBe('setPlan 2026-10-28T09:00');
  });

  it('US3-4: empty schedule → no plan, informational notification', () => {
    const sim = new SessionSim([]);
    expect(sim.plugIn('2026-10-26T08:00')).toEqual(['notify no_target']);
    expect(sim.session).toMatchObject({ connected: true, planStatus: 'none', appliedTarget: null });
  });

  it('US3-4: automatic planning off → no plan', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.options.autoPlanningEnabled = false;
    expect(sim.plugIn('2026-10-26T08:00')).toEqual(['notify no_target']);
    expect(sim.zonneplanPlan).toBeNull();
  });

  it('US3-5: later polls while connected do nothing (once per session, FR-015)', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-25T20:00');
    expect(sim.observe('2026-10-25T20:05', 'connected')).toEqual([]);
    expect(sim.observe('2026-10-26T06:55', 'connected')).toEqual([]);
  });

  it('car stays connected past the target: no new plan until the next plug-in', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-25T20:00');
    expect(sim.observe('2026-10-26T12:00', 'connected')).toEqual([]);
    expect(sim.session.appliedTarget).toBe('2026-10-26T07:00');
  });

  it('a new session after unplugging plans again', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-25T20:00');
    expect(sim.unplug('2026-10-26T07:30')).toEqual([]);
    expect(sim.session).toMatchObject({ connected: false, planStatus: 'none', appliedTarget: null });
    expect(sim.plugIn('2026-10-26T18:00')).toEqual(['setPlan 2026-10-28T09:00', 'notify plan_set 2026-10-28T09:00']);
  });

  it('unknown observations never open or close a session', () => {
    const sim = new SessionSim(MON7_WED9);
    expect(sim.observe('2026-10-25T20:00', 'unknown')).toEqual([]);
    expect(sim.session.connected).toBe(false);
    sim.plugIn('2026-10-25T20:05');
    expect(sim.observe('2026-10-25T20:10', 'unknown')).toEqual([]);
    expect(sim.session.connected).toBe(true);
  });

  it('a change made in the Zonneplan app is not overwritten but adopted (FR-016, spec 003 FR-018)', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-25T20:00');
    expect(sim.observe('2026-10-25T20:30', 'connected', '2026-10-26T12:00')).toEqual(['notify plan_adopted 2026-10-26T12:00']);
    expect(sim.session.zonneplanPlanEnd).toBe('2026-10-26T12:00');
    expect(sim.session.appliedTarget).toBe('2026-10-26T12:00');
    expect(sim.targetAt('2026-10-25T20:35')).toBe('2026-10-26T12:00');
  });
});

describe('re-plugging between two polls (plugged_in_at)', () => {
  const A = '2026-10-25T19:00:00.000000Z';
  const B = '2026-10-26T17:58:00.000000Z';

  it('a new plugged_in_at while connected opens a new session and plans again', () => {
    const sim = new SessionSim(MON7_WED9);
    expect(sim.observe('2026-10-25T20:00', 'connected', null, A)[0]).toBe('setPlan 2026-10-26T07:00');
    expect(sim.observe('2026-10-26T06:00', 'connected', '2026-10-26T07:00', A)).toEqual([]);
    // Car left at 07:00 and came back at 18:58; we never saw it unplugged
    expect(sim.observe('2026-10-26T19:00', 'connected', '2026-10-26T07:00', B)).toEqual([
      'setPlan 2026-10-28T09:00',
      'notify plan_set 2026-10-28T09:00'
    ]);
    expect(sim.session.pluggedInAt).toBe(B);
  });

  it('a session without a stored plugged_in_at (before this change) is not mistaken for a re-plug', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-25T20:00');
    expect(sim.observe('2026-10-25T20:05', 'connected', '2026-10-26T07:00', A)).toEqual([]);
    expect(sim.session.pluggedInAt).toBe(A);
  });

  it('unplugging clears plugged_in_at', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.observe('2026-10-25T20:00', 'connected', null, A);
    sim.observe('2026-10-25T21:00', 'disconnected', null, null);
    expect(sim.session.pluggedInAt).toBeNull();
  });
});

describe('failures are retried while connected (US3-6, FR-017, FR-021)', () => {
  it('notifies once, retries every poll, then reports recovery', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.zonneplanFails = true;
    expect(sim.plugIn('2026-10-25T20:00')).toEqual(['setPlan 2026-10-26T07:00', 'notify plan_failed 2026-10-26T07:00']);
    expect(sim.session).toMatchObject({ planStatus: 'failed', attemptCount: 1 });

    expect(sim.observe('2026-10-25T20:05', 'connected')).toEqual(['setPlan 2026-10-26T07:00']);
    expect(sim.session.attemptCount).toBe(2);

    sim.zonneplanFails = false;
    expect(sim.observe('2026-10-25T20:10', 'connected')).toEqual(['setPlan 2026-10-26T07:00', 'notify plan_recovered 2026-10-26T07:00']);
    expect(sim.session).toMatchObject({ planStatus: 'applied', failureNotified: false });
  });

  it('a retry uses the target of that moment, not the stale one', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.zonneplanFails = true;
    sim.plugIn('2026-10-26T06:00');
    sim.zonneplanFails = false;
    expect(sim.observe('2026-10-26T06:50', 'connected')[0]).toBe('setPlan 2026-10-28T09:00');
  });

  it('stops retrying after unplugging', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.zonneplanFails = true;
    sim.plugIn('2026-10-25T20:00');
    sim.unplug('2026-10-25T20:05');
    expect(sim.session).toMatchObject({ planStatus: 'none', failureNotified: false, attemptCount: 0 });
  });
});

describe('in-app changes while connected (FR-015, US5)', () => {
  it('a schedule edit that moves the target updates the plan and names who changed it', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-26T08:00'); // target Wed 09:00
    const effects = sim.change('2026-10-26T09:00', (s) => s.moments.push({ day: 'Tuesday', time: '07:30' }));
    expect(effects).toEqual(['setPlan 2026-10-27T07:30', 'notify plan_changed 2026-10-27T07:30 by Mama']);
    expect(sim.zonneplanPlan).toBe('2026-10-27T07:30');
  });

  it('an edit that keeps the target sends nothing', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-26T08:00');
    expect(sim.change('2026-10-26T09:00', (s) => s.moments.push({ day: 'Friday', time: '17:00' }))).toEqual([]);
  });

  it('when the target disappears, the plan we set is removed (FR-013)', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-26T08:00');
    expect(sim.change('2026-10-26T09:00', (s) => (s.moments = []))).toEqual(['removePlan', 'notify plan_removed by Mama']);
    expect(sim.zonneplanPlan).toBeNull();
    expect(sim.session).toMatchObject({ planStatus: 'none', appliedTarget: null, connected: true });
  });

  it('turning planning off while connected removes the plan; turning it on sets it again', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-26T08:00');
    expect(sim.change('2026-10-26T09:00', (s) => (s.options.autoPlanningEnabled = false))).toEqual(['removePlan', 'notify plan_removed by Mama']);
    expect(sim.change('2026-10-26T09:05', (s) => (s.options.autoPlanningEnabled = true))).toEqual([
      'setPlan 2026-10-28T09:00',
      'notify plan_set 2026-10-28T09:00 by Mama'
    ]);
  });

  it('linking Zonneplan while the car is already connected sets the plan (Edge Cases)', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.options.linked = false;
    expect(sim.plugIn('2026-10-26T08:00')).toEqual(['notify no_target']);
    expect(sim.change('2026-10-26T08:10', (s) => (s.options.linked = true))[0]).toBe('setPlan 2026-10-28T09:00');
  });

  it('changes while disconnected have no effect now and apply at the next plug-in (US5-7)', () => {
    const sim = new SessionSim(MON7_WED9);
    expect(sim.change('2026-10-26T08:00', (s) => s.skip('2026-10-28T09:00'))).toEqual([]);
    expect(sim.plugIn('2026-10-26T18:00')[0]).toBe('setPlan 2026-11-02T07:00');
  });

  it('a failed change notifies plan_failed and is retried by the next poll', () => {
    const sim = new SessionSim(MON7_WED9);
    sim.plugIn('2026-10-26T08:00');
    sim.zonneplanFails = true;
    expect(sim.change('2026-10-26T09:00', (s) => s.oneOff('2026-10-26T18:00'))).toEqual([
      'setPlan 2026-10-26T18:00',
      'notify plan_failed 2026-10-26T18:00'
    ]);
    sim.zonneplanFails = false;
    expect(sim.observe('2026-10-26T09:05', 'connected')).toEqual(['setPlan 2026-10-26T18:00', 'notify plan_recovered 2026-10-26T18:00']);
  });
});

/**
 * Spec 003 US3: plans made in the Zonneplan app (FR-018 to FR-022), at reducer level.
 * Adoption itself is detected outside the reducer (planning/adoption.ts); here the effects of it.
 */
describe('spec 003 US3: Zonneplan-app plans in the reducer', () => {
  const NOW = resolveLocal('2026-10-23T20:30');
  const target = (ldt: string, origin?: 'app' | 'zonneplan'): Target => ({
    localDateTime: ldt,
    at: resolveLocal(ldt),
    source: origin ? 'one-off' : 'schedule',
    ...(origin ? { origin, adjustmentId: `m-${ldt}` } : {})
  });
  const connected = (extra: Partial<PlugSession> = {}): PlugSession => ({
    ...emptyPlugSession(),
    connected: true,
    planStatus: 'applied',
    desiredTarget: '2026-10-24T13:00',
    appliedTarget: '2026-10-24T13:00',
    lastSentPlanEnd: '2026-10-24T13:00',
    zonneplanPlanEnd: '2026-10-24T13:00',
    ...extra
  });
  const observed = (activePlanEnd: string | null, carState: 'connected' | 'disconnected' = 'connected'): SessionEvent => ({
    type: 'observed',
    carState,
    rawState: carState,
    activePlanEnd
  });

  it('adoption while connected: the plan is already at Zonneplan, so nothing is sent; the household is told', () => {
    const adopted = target('2026-10-30T08:00', 'zonneplan');
    const { session, effects } = step(connected(), { type: 'zonneplanPlanAdopted', target: adopted }, adopted, NOW);
    expect(session).toMatchObject({
      planStatus: 'applied',
      desiredTarget: '2026-10-30T08:00',
      appliedTarget: '2026-10-30T08:00',
      lastSentPlanEnd: '2026-10-30T08:00'
    });
    expect(effects).toEqual([{ type: 'notify', kind: 'plan_adopted', target: adopted, amount: 'full' }]);
  });

  it('adoption while not connected only remembers the end time and notifies', () => {
    const adopted = target('2026-10-30T08:00', 'zonneplan');
    const { session, effects } = step(emptyPlugSession(), { type: 'zonneplanPlanAdopted', target: adopted }, adopted, NOW);
    expect(session).toMatchObject({ connected: false, planStatus: 'none', appliedTarget: null, lastSentPlanEnd: '2026-10-30T08:00' });
    expect(effects.map((e) => e.type)).toEqual(['notify']);
  });

  it('plug-in with an adopted target that Zonneplan already holds: applied, no setPlan (FR-019)', () => {
    const adopted = target('2026-10-30T08:00', 'zonneplan');
    const { session, effects } = step(emptyPlugSession(), observed('2026-10-30T08:00'), adopted, NOW);
    expect(effects).toEqual([]);
    expect(session).toMatchObject({ connected: true, planStatus: 'applied', appliedTarget: '2026-10-30T08:00' });
  });

  it('plug-in with an adopted target that Zonneplan no longer holds: set it as usual', () => {
    const adopted = target('2026-10-30T08:00', 'zonneplan');
    expect(step(emptyPlugSession(), observed(null), adopted, NOW).effects[0]).toMatchObject({ type: 'setPlan', target: adopted });
  });

  it('plug-in with our own target is always sent, even when Zonneplan reports the same end (restores 100%)', () => {
    const own = target('2026-10-24T13:00');
    expect(step(emptyPlugSession(), observed('2026-10-24T13:00'), own, NOW).effects[0]).toMatchObject({ type: 'setPlan' });
  });

  it('planApplied remembers what we sent; a remove forgets it; unplugging keeps it', () => {
    const own = target('2026-10-28T09:00');
    let session = step(connected({ planStatus: 'pending' }), { type: 'planApplied', target: own, amount: 'full', sentWh: 10000, kind: 'plan_changed' }, own, NOW).session;
    expect(session.lastSentPlanEnd).toBe('2026-10-28T09:00');

    session = step(session, observed(null, 'disconnected'), own, NOW).session;
    expect(session).toMatchObject({ connected: false, lastSentPlanEnd: '2026-10-28T09:00' });

    session = step(connected({ planStatus: 'pending' }), { type: 'planApplied', target: null, amount: null, sentWh: null, kind: 'plan_removed' }, null, NOW).session;
    expect(session.lastSentPlanEnd).toBeNull();
  });

  it('a plan that disappears from Zonneplan while connected becomes "cleared", without effects (FR-022)', () => {
    const own = target('2026-10-24T13:00');
    const { session, effects } = step(connected(), observed(null), own, NOW);
    expect(effects).toEqual([]);
    expect(session).toMatchObject({ planStatus: 'cleared', desiredTarget: '2026-10-24T13:00', zonneplanPlanEnd: null });
    // Later polls leave it alone: no new plan during this plug-in session
    expect(step(session, observed(null), own, NOW).effects).toEqual([]);
  });

  it('right after we set a plan (Zonneplan view still unknown), an empty report is not "cleared"', () => {
    const own = target('2026-10-24T13:00');
    const { session } = step(connected({ zonneplanPlanEnd: null }), observed(null), own, NOW);
    expect(session.planStatus).toBe('applied');
  });

  it('reapply sets the plan again, even when the target did not change', () => {
    const own = target('2026-10-24T13:00');
    const cleared = connected({ planStatus: 'cleared', zonneplanPlanEnd: null });
    const { session, effects } = step(cleared, { type: 'reapply', byDeviceName: 'Papa' }, own, NOW);
    expect(session).toMatchObject({ planStatus: 'pending', desiredTarget: '2026-10-24T13:00' });
    expect(effects).toEqual([{ type: 'setPlan', target: own, successKind: 'plan_changed', byDeviceName: 'Papa', byDeviceId: undefined }]);
  });

  it('reapply does nothing when not connected or without a target', () => {
    const own = target('2026-10-24T13:00');
    expect(step(emptyPlugSession(), { type: 'reapply' }, own, NOW).effects).toEqual([]);
    expect(step(connected(), { type: 'reapply' }, null, NOW).effects).toEqual([]);
  });
});


const CAPACITY = 10000;
const NOW_009 = resolveLocal('2026-11-01T20:00');
const OWN: Target = { localDateTime: '2026-11-02T08:00', at: resolveLocal('2026-11-02T08:00'), source: 'schedule' };
const LATER: Target = { localDateTime: '2026-11-04T09:00', at: resolveLocal('2026-11-04T09:00'), source: 'schedule' };

/** A connected session with our full plan at Zonneplan, as seen on a 10 kWh battery */
const applied = (extra: Partial<PlugSession> = {}): PlugSession => ({
  ...emptyPlugSession(),
  connected: true,
  planStatus: 'applied',
  desiredTarget: OWN.localDateTime,
  appliedTarget: OWN.localDateTime,
  appliedAmount: 'full',
  sentWh: CAPACITY,
  zonneplanPlanEnd: OWN.localDateTime,
  zonneplanPlanWh: CAPACITY,
  capacityWh: CAPACITY,
  ...extra
});

const pollAt = (activePlanEnd: string | null, activePlanPercentage: number | null = activePlanEnd ? 100 : null): Extract<SessionEvent, { type: 'observed' }> => ({
  type: 'observed',
  carState: 'connected',
  rawState: 'VehicleDetected',
  activePlanEnd,
  activePlanPercentage
});

describe('spec 009: the session amount and its readings', () => {
  it('plug-in opens on full with the reading of that poll and sends the plan', () => {
    const event: SessionEvent = { ...pollAt(null), energyDeliveredWh: 120, capacityWh: CAPACITY };
    const { session, effects } = step(emptyPlugSession(), event, OWN, NOW_009);
    expect(session).toMatchObject({ chargeAmount: 'full', addedWh: 120, capacityWh: CAPACITY });
    expect(effects).toEqual([{ type: 'setPlan', target: OWN, successKind: 'plan_set' }]);
  });

  it('the added amount only rises while connected', () => {
    const first = step(applied({ addedWh: 3000 }), { ...pollAt(OWN.localDateTime), energyDeliveredWh: 3500 }, OWN, NOW_009).session;
    expect(first.addedWh).toBe(3500);
    expect(step(first, { ...pollAt(OWN.localDateTime), energyDeliveredWh: 200 }, OWN, NOW_009).session.addedWh).toBe(3500);
  });

  it('a poll without a capacity keeps the one known', () => {
    expect(step(applied(), { ...pollAt(OWN.localDateTime), capacityWh: null }, OWN, NOW_009).session.capacityWh).toBe(CAPACITY);
  });

  it('planApplied records the chosen amount and the energy asked, and forgets what Zonneplan showed before', () => {
    const pending = applied({ planStatus: 'pending', appliedAmount: null, sentWh: null });
    const { session } = step(pending, { type: 'planApplied', target: OWN, amount: 8000, sentWh: 5000, kind: 'plan_set' }, OWN, NOW_009);
    expect(session).toMatchObject({ appliedAmount: 8000, sentWh: 5000, zonneplanPlanWh: null });

    const removed = step(applied(), { type: 'planApplied', target: null, amount: null, sentWh: null, kind: 'plan_removed' }, null, NOW_009).session;
    expect(removed).toMatchObject({ appliedAmount: null, sentWh: null });
  });

  it('an observation stores the energy of the plan Zonneplan reports', () => {
    expect(step(applied(), pollAt(OWN.localDateTime, 40), OWN, NOW_009).session.zonneplanPlanWh).toBe(4000);
  });

  it('unplugging resets the amount and the readings, but keeps what Zonneplan showed', () => {
    const chosen = applied({ chargeAmount: 5000, amountOrigin: 'app', appliedAmount: 5000, addedWh: 2000 });
    const unplug: SessionEvent = { type: 'observed', carState: 'disconnected', rawState: 'Standby', activePlanEnd: OWN.localDateTime, activePlanPercentage: 50 };
    const { session } = step(chosen, unplug, OWN, NOW_009);
    expect(session).toMatchObject({ connected: false, chargeAmount: 'full', amountOrigin: 'default', appliedAmount: null, sentWh: null, addedWh: 0, capacityWh: null, zonneplanPlanWh: 5000 });
  });

  it('reapply and the retry path send the session amount', () => {
    const chosen = applied({ chargeAmount: 5000, amountOrigin: 'app' });
    expect(step({ ...chosen, planStatus: 'cleared' }, { type: 'reapply' }, OWN, NOW_009).effects[0]).toMatchObject({ type: 'setPlan', target: OWN });
    expect(step({ ...chosen, planStatus: 'failed' }, pollAt(null), OWN, NOW_009).effects[0]).toMatchObject({ type: 'setPlan', target: OWN });
  });
});

describe('spec 009: choosing an amount in the app', () => {
  const poll = pollAt(OWN.localDateTime);

  it('amountChosen while connected stores the choice and sends nothing yet', () => {
    const { session, effects } = step(applied(), { type: 'amountChosen', amount: 5000, byDeviceName: 'Papa' }, OWN, NOW_009);
    expect(session).toMatchObject({ chargeAmount: 5000, amountOrigin: 'app', appliedAmount: 'full' });
    expect(effects).toEqual([]);
  });

  it('amountChosen while not connected changes nothing', () => {
    const { session, effects } = step(emptyPlugSession(), { type: 'amountChosen', amount: 5000 }, OWN, NOW_009);
    expect(session).toEqual(emptyPlugSession());
    expect(effects).toEqual([]);
  });

  it('householdChanged with only the amount changed sends the plan', () => {
    const chosen = applied({ chargeAmount: 5000, amountOrigin: 'app' });
    const { session, effects } = step(chosen, { type: 'householdChanged', byDeviceId: 'dev-papa', byDeviceName: 'Papa' }, OWN, NOW_009);
    expect(session.planStatus).toBe('pending');
    expect(effects).toEqual([{ type: 'setPlan', target: OWN, successKind: 'plan_changed', byDeviceId: 'dev-papa', byDeviceName: 'Papa' }]);
  });

  it('householdChanged sends the new amount also after the plan disappeared from Zonneplan ("cleared", FR-015)', () => {
    const chosen = applied({ planStatus: 'cleared', zonneplanPlanEnd: null, chargeAmount: 5000, amountOrigin: 'app' });
    expect(step(chosen, { type: 'householdChanged' }, OWN, NOW_009).effects[0]).toMatchObject({ type: 'setPlan', target: OWN });
  });

  it('"cleared" with an unchanged amount stays alone (spec 003 FR-022)', () => {
    const cleared = applied({ planStatus: 'cleared', zonneplanPlanEnd: null });
    expect(step(cleared, { type: 'householdChanged' }, OWN, NOW_009).effects).toEqual([]);
  });

  it('householdChanged with the same amount and target sends nothing', () => {
    const same = applied({ chargeAmount: 5000, amountOrigin: 'app', appliedAmount: 5000, sentWh: 2000 });
    expect(step(same, { type: 'householdChanged' }, OWN, NOW_009).effects).toEqual([]);
  });

  it('a target change keeps the chosen amount', () => {
    const chosen = applied({ chargeAmount: 5000, amountOrigin: 'app', appliedAmount: 5000 });
    expect(step(chosen, { type: 'householdChanged' }, LATER, NOW_009).effects[0]).toMatchObject({ type: 'setPlan', target: LATER });
  });

  it('the poll sends a chosen amount that never reached Zonneplan (restart inside the pause)', () => {
    const chosen = applied({ chargeAmount: 5000, amountOrigin: 'app' });
    const { session, effects } = step(chosen, poll, OWN, NOW_009);
    expect(session.planStatus).toBe('pending');
    expect(effects).toEqual([{ type: 'setPlan', target: OWN, successKind: 'plan_changed' }]);
  });

  it('the poll catch-up only concerns a choice made in this app', () => {
    expect(step(applied({ chargeAmount: 8000, amountOrigin: 'zonneplan' }), poll, OWN, NOW_009).effects).toEqual([]);
    expect(step(applied({ appliedAmount: 5000 }), poll, OWN, NOW_009).effects).toEqual([]);
    expect(step(applied({ chargeAmount: 5000, amountOrigin: 'app', appliedAmount: 5000 }), poll, OWN, NOW_009).effects).toEqual([]);
    expect(step(applied({ chargeAmount: 5000, amountOrigin: 'app' }), poll, null, NOW_009).effects).toEqual([]);
  });

  it('a plan for a remainder is not sent again: chosen is compared with chosen, not with what was sent (research §3)', () => {
    const remainder = applied({ chargeAmount: 8000, amountOrigin: 'app', appliedAmount: 8000, sentWh: 5000, addedWh: 3000 });
    expect(step(remainder, pollAt(OWN.localDateTime, 50), OWN, NOW_009).effects).toEqual([]);
  });
});

describe('spec 009: nothing left', () => {
  it('leaves the session without a plan, quietly', () => {
    const { session, effects } = step(applied({ chargeAmount: 5000, addedWh: 5000 }), { type: 'nothingLeft' }, OWN, NOW_009);
    expect(effects).toEqual([]);
    expect(session).toMatchObject({ planStatus: 'none', desiredTarget: null, appliedTarget: null, appliedAmount: null, sentWh: null, chargeAmount: 5000 });
  });

  it('a later poll leaves it alone, and a raised amount sets a new plan', () => {
    const { session } = step(applied({ chargeAmount: 5000, addedWh: 5000 }), { type: 'nothingLeft' }, OWN, NOW_009);
    expect(step(session, pollAt(null), OWN, NOW_009).effects).toEqual([]);

    const raised = step(session, { type: 'amountChosen', amount: 6000 }, OWN, NOW_009).session;
    expect(step(raised, { type: 'householdChanged' }, OWN, NOW_009).effects).toEqual([{ type: 'setPlan', target: OWN, successKind: 'plan_set' }]);
  });
});

describe('0 on the slider: no plan for this plug-in session', () => {
  // After our removal: connected, no plan, the slider at 0
  const removed = (extra: Partial<PlugSession> = {}): PlugSession => ({
    ...emptyPlugSession(),
    connected: true,
    chargeAmount: 0,
    amountOrigin: 'app',
    capacityWh: CAPACITY,
    ...extra
  });

  it('householdChanged at 0 removes the plan we set', () => {
    const { session, effects } = step(applied({ chargeAmount: 0, amountOrigin: 'app' }), { type: 'householdChanged', byDeviceId: 'dev-papa', byDeviceName: 'Papa' }, OWN, NOW_009);
    expect(session).toMatchObject({ planStatus: 'pending', desiredTarget: null });
    expect(effects).toEqual([{ type: 'removePlan', successKind: 'plan_removed', byDeviceId: 'dev-papa', byDeviceName: 'Papa' }]);
  });

  it('the removal is notified with 0', () => {
    const pending = applied({ planStatus: 'pending', desiredTarget: null, chargeAmount: 0, amountOrigin: 'app' });
    const { session, effects } = step(pending, { type: 'planApplied', target: null, amount: null, sentWh: null, kind: 'plan_removed', byDeviceName: 'Papa' }, OWN, NOW_009);
    expect(session).toMatchObject({ planStatus: 'none', appliedTarget: null, chargeAmount: 0 });
    expect(effects).toEqual([expect.objectContaining({ type: 'notify', kind: 'plan_removed', amount: 0, byDeviceName: 'Papa' })]);
  });

  it('at 0 without a plan, a household change and a poll send nothing', () => {
    expect(step(removed(), { type: 'householdChanged' }, OWN, NOW_009).effects).toEqual([]);
    expect(step(removed(), pollAt(null), OWN, NOW_009).effects).toEqual([]);
  });

  it('back above 0 sets the plan again', () => {
    const { session, effects } = step(removed({ chargeAmount: 5000 }), { type: 'householdChanged' }, OWN, NOW_009);
    expect(session).toMatchObject({ planStatus: 'pending', desiredTarget: OWN.localDateTime });
    expect(effects).toEqual([{ type: 'setPlan', target: OWN, successKind: 'plan_set' }]);
  });

  it('the poll removes the plan when 0 never reached Zonneplan (restart inside the pause)', () => {
    const { session, effects } = step(applied({ chargeAmount: 0, amountOrigin: 'app' }), pollAt(OWN.localDateTime), OWN, NOW_009);
    expect(session).toMatchObject({ planStatus: 'pending', desiredTarget: null });
    expect(effects).toEqual([{ type: 'removePlan', successKind: 'plan_removed' }]);
  });

  it('a failed removal is retried on the poll', () => {
    const failed = applied({ planStatus: 'failed', desiredTarget: null, chargeAmount: 0, amountOrigin: 'app', failureNotified: true });
    expect(step(failed, pollAt(OWN.localDateTime), OWN, NOW_009).effects).toEqual([{ type: 'removePlan', successKind: 'plan_removed' }]);
  });

  it('"Opnieuw instellen" at 0 sends nothing', () => {
    expect(step(removed(), { type: 'reapply' }, OWN, NOW_009).effects).toEqual([]);
  });

  it('the next plug-in starts on full again', () => {
    const unplugged = step(removed(), { type: 'observed', carState: 'disconnected', rawState: 'Available', activePlanEnd: null }, OWN, NOW_009).session;
    const { session, effects } = step(unplugged, pollAt(null), OWN, NOW_009);
    expect(session.chargeAmount).toBe('full');
    expect(effects).toEqual([{ type: 'setPlan', target: OWN, successKind: 'plan_set' }]);
  });
});

describe('spec 009: an amount changed in the Zonneplan app', () => {
  const FROM_APP: Target = {
    localDateTime: '2026-11-03T07:00',
    at: resolveLocal('2026-11-03T07:00'),
    source: 'one-off',
    origin: 'zonneplan',
    adjustmentId: 'zp'
  };

  it('adopting an amount while connected stores it as applied, sends nothing, and notifies once', () => {
    const { session, effects } = step(applied(), { type: 'zonneplanPlanAdopted', amount: 8000, planWh: 5000 }, OWN, NOW_009);
    expect(session).toMatchObject({ chargeAmount: 8000, appliedAmount: 8000, sentWh: 5000, amountOrigin: 'zonneplan', planStatus: 'applied' });
    expect(effects).toEqual([{ type: 'notify', kind: 'plan_adopted', target: OWN, amount: 8000 }]);
  });

  it('adopting end time and amount together still notifies once', () => {
    const { session, effects } = step(applied(), { type: 'zonneplanPlanAdopted', target: FROM_APP, amount: 8000, planWh: 8000 }, FROM_APP, NOW_009);
    expect(session).toMatchObject({ appliedTarget: FROM_APP.localDateTime, chargeAmount: 8000, amountOrigin: 'zonneplan' });
    expect(effects).toEqual([{ type: 'notify', kind: 'plan_adopted', target: FROM_APP, amount: 8000 }]);
  });

  it('adopting only an end time keeps the session amount (spec 003 behaviour)', () => {
    const chosen = applied({ chargeAmount: 5000, amountOrigin: 'app', appliedAmount: 5000 });
    const { session } = step(chosen, { type: 'zonneplanPlanAdopted', target: FROM_APP }, FROM_APP, NOW_009);
    expect(session).toMatchObject({ appliedTarget: FROM_APP.localDateTime, chargeAmount: 5000, amountOrigin: 'app' });
  });

  it('an amount is not adopted while not connected', () => {
    const { session } = step(emptyPlugSession(), { type: 'zonneplanPlanAdopted', amount: 8000, planWh: 8000 }, OWN, NOW_009);
    expect(session).toMatchObject({ chargeAmount: 'full', amountOrigin: 'default' });
  });

  it('plug-in with a kept Zonneplan-app plan starts at the amount of that plan (FR-012)', () => {
    const { session, effects } = step(emptyPlugSession(), { ...pollAt(FROM_APP.localDateTime, 80), capacityWh: CAPACITY }, FROM_APP, NOW_009);
    expect(effects).toEqual([]);
    expect(session).toMatchObject({ chargeAmount: 8000, appliedAmount: 8000, sentWh: 8000, amountOrigin: 'zonneplan' });

    const withoutPercentage = step(emptyPlugSession(), { ...pollAt(FROM_APP.localDateTime, null), capacityWh: CAPACITY }, FROM_APP, NOW_009).session;
    expect(withoutPercentage).toMatchObject({ chargeAmount: 'full', amountOrigin: 'default' });

    const withoutCapacity = step(emptyPlugSession(), pollAt(FROM_APP.localDateTime, 80), FROM_APP, NOW_009).session;
    expect(withoutCapacity).toMatchObject({ chargeAmount: 'full', amountOrigin: 'default' });
  });

  it('after adoption neither the poll nor a household change sends the plan again', () => {
    const adopted = step(applied(), { type: 'zonneplanPlanAdopted', amount: 8000, planWh: 8000 }, OWN, NOW_009).session;
    expect(step(adopted, pollAt(OWN.localDateTime, 80), OWN, NOW_009).effects).toEqual([]);
    expect(step(adopted, { type: 'householdChanged' }, OWN, NOW_009).effects).toEqual([]);
  });
});

describe('spec 009: notifications carry the chosen amount', () => {
  const pendingSession = (extra: Partial<PlugSession> = {}) => applied({ planStatus: 'pending', ...extra });

  it('the notification after planApplied names the chosen amount and not the energy asked (FR-021)', () => {
    const { effects } = step(pendingSession(), { type: 'planApplied', target: OWN, amount: 8000, sentWh: 5000, kind: 'plan_changed', byDeviceName: 'Papa' }, OWN, NOW_009);
    expect(effects).toEqual([expect.objectContaining({ type: 'notify', kind: 'plan_changed', amount: 8000, byDeviceName: 'Papa' })]);
  });

  it('the plan_adopted notification names the adopted amount, or the session amount for an end time only', () => {
    const chosen = applied({ chargeAmount: 5000, amountOrigin: 'app' });
    expect(step(chosen, { type: 'zonneplanPlanAdopted', amount: 8000, planWh: 8000 }, OWN, NOW_009).effects[0]).toMatchObject({ amount: 8000 });

    const fromApp: Target = { ...OWN, source: 'one-off', origin: 'zonneplan' };
    expect(step(chosen, { type: 'zonneplanPlanAdopted', target: fromApp }, fromApp, NOW_009).effects[0]).toMatchObject({ amount: 5000 });
  });
});

describe('spec 009: a fresh reading before sending', () => {
  it('updates the added amount and the capacity, without effects', () => {
    const { session, effects } = step(applied({ addedWh: 1000 }), { type: 'energyRead', energyDeliveredWh: 3000, capacityWh: 12000 }, OWN, NOW_009);
    expect(effects).toEqual([]);
    expect(session).toMatchObject({ addedWh: 3000, capacityWh: 12000 });
  });

  it('never lowers the added amount, and keeps a known capacity', () => {
    const { session } = step(applied({ addedWh: 3000 }), { type: 'energyRead', energyDeliveredWh: 100, capacityWh: null }, OWN, NOW_009);
    expect(session).toMatchObject({ addedWh: 3000, capacityWh: CAPACITY });
  });
});
