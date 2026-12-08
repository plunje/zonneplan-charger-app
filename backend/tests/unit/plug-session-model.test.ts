import { emptyPlugSession, fromPlugSessionRow, toPlugSessionRow, PlugSessionRow, PLUG_SESSION_ROW_KEY } from '../../src/models/plug-session';

describe('plug-session row mapping: charge amount (spec 009 data-model.md)', () => {
  it('keeps the amount fields through a round trip', () => {
    const session = {
      ...emptyPlugSession(),
      connected: true,
      appliedTarget: '2026-11-02T08:00',
      chargeAmount: 6000,
      amountOrigin: 'app' as const,
      appliedAmount: 6000,
      sentWh: 2000,
      zonneplanPlanWh: 1990,
      addedWh: 4000,
      capacityWh: 11500
    };
    expect(fromPlugSessionRow(toPlugSessionRow('hh', session))).toEqual(session);
  });

  it('keeps full through a round trip', () => {
    const session = { ...emptyPlugSession(), connected: true, appliedTarget: '2026-11-02T08:00', chargeAmount: 'full' as const, appliedAmount: 'full' as const };
    expect(fromPlugSessionRow(toPlugSessionRow('hh', session))).toEqual(session);
  });

  it('omits null amounts from the row', () => {
    const row = toPlugSessionRow('hh', emptyPlugSession());
    expect(row).not.toHaveProperty('appliedAmount');
    expect(row).not.toHaveProperty('sentWh');
    expect(row).not.toHaveProperty('zonneplanPlanWh');
    expect(row).not.toHaveProperty('capacityWh');
    expect(row).toMatchObject({ chargeAmount: 'full', amountOrigin: 'default', addedWh: 0 });
  });

  const oldRow = (extra: Partial<PlugSessionRow> = {}): PlugSessionRow => ({
    partitionKey: 'hh',
    rowKey: PLUG_SESSION_ROW_KEY,
    connected: true,
    planStatus: 'applied',
    attemptCount: 0,
    failureNotified: false,
    ...extra
  });

  it('a row from before spec 006 reads as full from the default', () => {
    expect(fromPlugSessionRow(oldRow())).toMatchObject({
      chargeAmount: 'full',
      amountOrigin: 'default',
      appliedAmount: null,
      zonneplanPlanWh: null,
      sentWh: null,
      addedWh: 0,
      capacityWh: null
    });
  });

  it('a row from before spec 009 with an applied plan keeps it as applied, so nothing is re-sent (research §13)', () => {
    expect(fromPlugSessionRow(oldRow({ appliedTarget: '2026-11-02T08:00', chargePercentage: 50 }))).toMatchObject({ chargeAmount: 'full', appliedAmount: 'full' });
  });

  it('a row from before spec 009 at 0% stays without a plan', () => {
    expect(fromPlugSessionRow(oldRow({ chargePercentage: 0 }))).toMatchObject({ chargeAmount: 0, appliedAmount: null });
  });
});
