import { FakeTable } from './fake-table';
import { SavingsObservation, SavingsService } from '../../src/services/savings-service';
import { PlugSession, emptyPlugSession } from '../../src/models/plug-session';
import { PriceQuarter, emptySessionMeta, toSessionMeterRow, toSessionResultRow } from '../../src/models/savings';

const HH = 'household-hash';
const QUARTER = 15 * 60 * 1000;
const LINK = { connectionUuid: 'conn-1', vehicleUuid: 'veh-1' };

/** Evening quarters (before 00:00Z) at € 0,30, night quarters at € 0,18, 16:00Z on 1 Nov to 08:00Z on 2 Nov */
function eveningAndNight(): PriceQuarter[] {
  const t0 = new Date('2026-11-01T16:00:00Z').getTime();
  return Array.from({ length: 64 }, (_, i) => ({
    start: new Date(t0 + i * QUARTER).toISOString(),
    end: new Date(t0 + (i + 1) * QUARTER).toISOString(),
    price: t0 + i * QUARTER < new Date('2026-11-02T00:00:00Z').getTime() ? 3_000_000 : 1_800_000
  }));
}

function obs(wh: number, w: number, overrides: Partial<SavingsObservation> = {}): SavingsObservation {
  return {
    carState: 'connected',
    energyDeliveredWh: wh,
    powerW: w,
    sessionMeta: emptySessionMeta(),
    pluggedInAt: '2026-11-01T16:58:00.000Z',
    vehicles: [{ vehicleUuid: 'veh-1', label: 'Passat', chargeStandardPowerW: 3600 }],
    ...overrides
  };
}

const plugged = (sessionStartedAt = '2026-11-01T17:00:00.000Z'): PlugSession => ({ ...emptyPlugSession(), connected: true, sessionStartedAt });
const unplugged = (): PlugSession => emptyPlugSession();

function setup(prices: () => Promise<PriceQuarter[]> = async () => eveningAndNight()) {
  const table = new FakeTable();
  const log = jest.fn();
  const getQuarterHourPrices = jest.fn((_hh: string, _conn: string) => prices());
  const service = new SavingsService({ table: table.asClient(), getQuarterHourPrices, log });
  return { table, log, getQuarterHourPrices, service };
}

/** A night session: plugged in 17:00Z, 11.5 kWh from 00:00Z to 03:15Z, unplugged 06:00Z */
async function nightSession(service: SavingsService, start = '2026-11-01T17:00:00.000Z') {
  await service.observe(HH, obs(0, 0), plugged(start), LINK, new Date('2026-11-01T17:00Z'));
  await service.observe(HH, obs(0, 0), plugged(start), LINK, new Date('2026-11-02T00:00Z'));
  await service.observe(HH, obs(300, 3600), plugged(start), LINK, new Date('2026-11-02T00:05Z'));
  await service.observe(HH, obs(11500, 0), plugged(start), LINK, new Date('2026-11-02T03:15Z'));
  await service.observe(HH, obs(0, 0, { carState: 'disconnected', pluggedInAt: null }), unplugged(), LINK, new Date('2026-11-02T06:00Z'));
}

const meterRow = (table: FakeTable) => table.get('ChargerStatus', HH, 'session-meter');
const resultRow = (table: FakeTable) => table.get('ChargerStatus', HH, 'last-session-result');

describe('SavingsService.observe (spec 008 US1)', () => {
  it('opens a meter at plug-in with the plug-in time and vehicle power, and fetches prices once', async () => {
    const { table, service, getQuarterHourPrices } = setup();
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:00Z'));

    const meter = meterRow(table);
    expect(meter).toMatchObject({ sessionStartedAt: '2026-11-01T17:00:00.000Z', pluggedInAt: '2026-11-01T16:58:00.000Z', vehiclePowerW: 3600 });
    expect(getQuarterHourPrices).toHaveBeenCalledTimes(1);
    expect(getQuarterHourPrices).toHaveBeenCalledWith(HH, 'conn-1');
    // Kept from the plug-in quarter (16:45Z) onward
    expect(JSON.parse(meter.pricesJson)[0].start).toBe('2026-11-01T16:45:00.000Z');
  });

  it('adds readings each poll and fetches prices again only after an hour', async () => {
    const { table, service, getQuarterHourPrices } = setup();
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:00Z'));
    await service.observe(HH, obs(300, 3600), plugged(), LINK, new Date('2026-11-01T17:05Z'));
    await service.observe(HH, obs(600, 3600), plugged(), LINK, new Date('2026-11-01T17:55Z'));
    expect(getQuarterHourPrices).toHaveBeenCalledTimes(1);
    await service.observe(HH, obs(900, 3600), plugged(), LINK, new Date('2026-11-01T18:00Z'));
    expect(getQuarterHourPrices).toHaveBeenCalledTimes(2);
    expect(JSON.parse(meterRow(table).readingsJson).map((r: any) => r.wh)).toEqual([0, 300, 600, 900]);
  });

  it('finishes the session when the car is unplugged: result written, meter removed', async () => {
    const { table, service, log } = setup();
    await nightSession(service);

    expect(meterRow(table)).toBeNull();
    const view = await service.view(HH, new Date('2026-11-02T06:05Z'));
    expect(view.lastSession).toMatchObject({
      energyWh: 11500,
      actualCents: 207,
      directCents: 345,
      savedCents: 138,
      savedPercentage: 40,
      chargingStart: '2026-11-02T00:00:00.000Z'
    });
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^\[SAVINGS\] finished .*wh=11500 actual=207c\(calculated\) direct=345c power=3600W\(observed\) saved=138c/));
  });

  it("logs the calculated cost next to Zonneplan's cost and flex result, so the two can be compared", async () => {
    const { service, log } = setup();
    const sessionMeta = { ...emptySessionMeta(), costTotal: 20_000_000, chargedEnergy: 11_500, flexResult: 700_000 };
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:00Z'));
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-02T00:00Z'));
    await service.observe(HH, obs(11500, 0, { sessionMeta }), plugged(), LINK, new Date('2026-11-02T03:15Z'));
    await service.observe(HH, obs(0, 0, { carState: 'disconnected', pluggedInAt: null }), unplugged(), LINK, new Date('2026-11-02T06:00Z'));

    expect(log).toHaveBeenCalledWith(expect.stringMatching(/actual=200c\(zonneplan\) .*zonneplanCost=20000000 zonneplanEnergy=11500 calculatedCost=20700000 flex=700000$/));
  });

  it('finishes the old session and opens the new one when re-plugged between two polls', async () => {
    const { table, service } = setup();
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:00Z'));
    await service.observe(HH, obs(2000, 3600), plugged(), LINK, new Date('2026-11-01T17:35Z'));
    await service.observe(HH, obs(0, 0), plugged('2026-11-01T18:00:00.000Z'), LINK, new Date('2026-11-01T18:00Z'));

    expect(JSON.parse(resultRow(table).resultJson)).toMatchObject({ sessionStartedAt: '2026-11-01T17:00:00.000Z', energyWh: 2000 });
    expect(meterRow(table)).toMatchObject({ sessionStartedAt: '2026-11-01T18:00:00.000Z' });
  });

  it('continues an open meter after a restart', async () => {
    const first = setup();
    await first.service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:00Z'));
    const restarted = new SavingsService({ table: first.table.asClient(), getQuarterHourPrices: first.getQuarterHourPrices });
    await restarted.observe(HH, obs(300, 3600), plugged(), LINK, new Date('2026-11-01T17:05Z'));
    expect(JSON.parse(meterRow(first.table).readingsJson)).toHaveLength(2);
  });

  it('keeps the previous result after a session without energy (FR-007)', async () => {
    const { table, service } = setup();
    await nightSession(service);
    await service.observe(HH, obs(0, 0), plugged('2026-11-02T08:00:00.000Z'), LINK, new Date('2026-11-02T08:00Z'));
    await service.observe(HH, obs(0, 0, { carState: 'disconnected' }), unplugged(), LINK, new Date('2026-11-02T08:30Z'));
    expect(JSON.parse(resultRow(table).resultJson).sessionStartedAt).toBe('2026-11-01T17:00:00.000Z');
  });

  it('saves the meter when the price fetch fails, and a later fetch fills the gap', async () => {
    let fail = true;
    const { table, service, log } = setup(async () => {
      if (fail) throw Object.assign(new Error('down'), { code: 'ZONNEPLAN_UNAVAILABLE' });
      return eveningAndNight();
    });
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:00Z'));
    expect(meterRow(table)).not.toBeNull();
    expect(JSON.parse(meterRow(table).pricesJson)).toEqual([]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[SAVINGS] price fetch failed: ZONNEPLAN_UNAVAILABLE'));

    fail = false;
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:05Z'));
    expect(JSON.parse(meterRow(table).pricesJson)[0].start).toBe('2026-11-01T16:45:00.000Z');
  });

  it('does not record a reading while the charger state is unknown', async () => {
    const { table, service } = setup();
    await service.observe(HH, obs(5000, 3600), plugged(), LINK, new Date('2026-11-01T17:00Z'));
    await service.observe(HH, obs(0, 0, { carState: 'unknown' }), plugged(), LINK, new Date('2026-11-01T17:05Z'));
    expect(JSON.parse(meterRow(table).readingsJson)).toHaveLength(1);
  });

  it('finishes a session only once, also when its meter came back after a crash', async () => {
    const { table, service } = setup();
    await nightSession(service);
    const totalBefore = (await service.view(HH, new Date('2026-11-02T06:05Z'))).total;
    const meter = {
      sessionStartedAt: '2026-11-01T17:00:00.000Z',
      pluggedInAt: null,
      readings: [{ at: '2026-11-02T00:00:00.000Z', wh: 11500, w: 0 }],
      maxPowerW: 3600,
      vehiclePowerW: null,
      prices: eveningAndNight(),
      pricesFetchedAt: null,
      zonneplan: emptySessionMeta()
    };
    table.set('ChargerStatus', toSessionMeterRow(HH, meter));
    await service.observe(HH, obs(0, 0, { carState: 'disconnected' }), unplugged(), LINK, new Date('2026-11-02T06:10Z'));

    expect((await service.view(HH, new Date('2026-11-02T06:15Z'))).total).toEqual(totalBefore);
    expect(meterRow(table)).toBeNull();
  });

  it('never throws to the poll; the error is logged', async () => {
    const { table, service, log } = setup();
    jest.spyOn(table, 'getEntity').mockRejectedValue(new Error('disk full'));
    await expect(service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:00Z'))).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith('[SAVINGS] error: disk full');
  });
});

describe('SavingsService and a replaced plan (spec 009 FR-023)', () => {
  it('keeps counting energy through a replaced plan, because the counter goes on', async () => {
    const { table, service } = setup();
    const start = '2026-11-01T17:00:00.000Z';
    await service.observe(HH, obs(0, 0), plugged(start), LINK, new Date('2026-11-02T00:00Z'));
    await service.observe(HH, obs(1200, 3600), { ...plugged(start), sentWh: 5000 }, LINK, new Date('2026-11-02T00:20Z'));
    // A new plan for the remainder: the session and its counter simply go on
    await service.observe(HH, obs(4200, 3600), { ...plugged(start), sentWh: 2000 }, LINK, new Date('2026-11-02T01:10Z'));
    await service.observe(HH, obs(0, 0, { carState: 'disconnected', pluggedInAt: null }), unplugged(), LINK, new Date('2026-11-02T06:00Z'));

    expect(JSON.parse(resultRow(table).resultJson)).toMatchObject({ energyWh: 4200 });
  });
});

describe('SavingsService total (spec 008 US2)', () => {
  it('starts the total at the first poll, with the Dutch date, and keeps that start date', async () => {
    const { table, service } = setup();
    // 23:30Z on 31 Oct is already 1 Nov in Dutch winter time
    await service.observe(HH, obs(0, 0), unplugged(), LINK, new Date('2026-10-31T23:30Z'));
    expect(table.get('ChargerStatus', HH, 'savings-total')).toMatchObject({ since: '2026-11-01', savedCents: 0 });
    const later = await service.view(HH, new Date('2026-11-20T12:00Z'));
    expect(later.total).toEqual({ since: '2026-11-01', savedCents: 0, energyWh: 0, sessionCount: 0 });
  });

  it('creates the total from the first view too', async () => {
    const { service } = setup();
    expect((await service.view(HH, new Date('2026-11-04T10:00Z'))).total.since).toBe('2026-11-04');
  });

  it('adds each counted session to the total', async () => {
    const { service } = setup();
    await nightSession(service, '2026-11-01T17:00:00.000Z');
    await nightSession(service, '2026-11-01T17:00:00.001Z');
    expect((await service.view(HH, new Date('2026-11-02T07:00Z'))).total).toEqual({ since: '2026-11-01', savedCents: 276, energyWh: 23000, sessionCount: 2 });
  });

  it('leaves the total alone for a session whose saving is unknown', async () => {
    const { service } = setup(async () => []);
    await nightSession(service);
    const view = await service.view(HH, new Date('2026-11-02T07:00Z'));
    expect(view.lastSession).toMatchObject({ energyWh: 11500, savedCents: null });
    expect(view.total).toMatchObject({ savedCents: 0, sessionCount: 0 });
  });
});

describe('SavingsService.reset (spec 008 US3)', () => {
  it('starts the total again from today and keeps the last session', async () => {
    const { table, service, log } = setup();
    await nightSession(service);
    const view = await service.reset(HH, 'Telefoon', new Date('2026-11-04T10:00Z'));

    expect(view.total).toEqual({ since: '2026-11-04', savedCents: 0, energyWh: 0, sessionCount: 0 });
    expect(view.lastSession).toMatchObject({ savedCents: 138 });
    expect(table.get('ChargerStatus', HH, 'savings-total')).toMatchObject({ resetBy: 'Telefoon', resetAt: '2026-11-04T10:00:00.000Z' });
    expect(log).toHaveBeenCalledWith('[SAVINGS] reset by Telefoon');
  });

  it('changes nothing visible when reset twice on the same day', async () => {
    const { service } = setup();
    await nightSession(service);
    const first = await service.reset(HH, 'A', new Date('2026-11-04T10:00Z'));
    const second = await service.reset(HH, 'B', new Date('2026-11-04T10:00:01Z'));
    expect(second).toEqual(first);
  });

  it('counts a session that was plugged in before the reset and finished after it', async () => {
    const { service } = setup();
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-01T17:00Z'));
    await service.reset(HH, 'Telefoon', new Date('2026-11-01T20:00Z'));
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-02T00:00Z'));
    await service.observe(HH, obs(300, 3600), plugged(), LINK, new Date('2026-11-02T00:05Z'));
    await service.observe(HH, obs(11500, 0), plugged(), LINK, new Date('2026-11-02T03:15Z'));
    await service.observe(HH, obs(0, 0, { carState: 'disconnected' }), unplugged(), LINK, new Date('2026-11-02T06:00Z'));
    expect((await service.view(HH, new Date('2026-11-02T06:05Z'))).total).toEqual({ since: '2026-11-01', savedCents: 138, energyWh: 11500, sessionCount: 1 });
  });

  it('never loses a reset or a finish queued together', async () => {
    const { table, service } = setup();
    table.set('ChargerStatus', toSessionResultRow(HH, {
      sessionStartedAt: 'old', finishedAt: 'x', chargingStart: 'x', chargingEnd: 'x', energyWh: 1, actualCents: 1, actualSource: 'calculated',
      directCents: 2, savedCents: 1, powerW: 1, powerSource: 'observed', counted: true, stillChargingAtLastCheck: false
    }));
    await service.observe(HH, obs(0, 0), plugged(), LINK, new Date('2026-11-02T00:00Z'));
    await service.observe(HH, obs(11500, 0), plugged(), LINK, new Date('2026-11-02T03:15Z'));
    await Promise.all([
      service.reset(HH, 'A', new Date('2026-11-02T06:00Z')),
      service.observe(HH, obs(0, 0, { carState: 'disconnected' }), unplugged(), LINK, new Date('2026-11-02T06:00Z'))
    ]);
    const view = await service.view(HH, new Date('2026-11-02T06:05Z'));
    expect(view.total.since).toBe('2026-11-02');
    expect(view.total.sessionCount).toBe(1);
    expect(view.lastSession?.energyWh).toBe(11500);
  });
});
