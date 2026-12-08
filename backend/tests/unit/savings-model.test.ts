import { openStore } from '../../src/clients/entity-store';
import {
  SessionMeter,
  SessionMeterRow,
  SessionResult,
  SessionResultRow,
  SavingsTotal,
  SavingsTotalRow,
  emptySessionMeta,
  fromSavingsTotalRow,
  fromSessionMeterRow,
  fromSessionResultRow,
  toSavingsTotalRow,
  toSessionMeterRow,
  toSessionResultRow
} from '../../src/models/savings';

const meter: SessionMeter = {
  sessionStartedAt: '2026-11-01T17:00:00.000Z',
  pluggedInAt: '2026-11-01T16:58:12.000Z',
  readings: [{ at: '2026-11-01T17:00:00.000Z', wh: 0, w: 0 }, { at: '2026-11-02T00:05:00.000Z', wh: 300, w: 3600 }],
  maxPowerW: 3600,
  vehiclePowerW: 3600,
  prices: [{ start: '2026-11-01T16:45:00.000Z', end: '2026-11-01T17:00:00.000Z', price: 3977245 }],
  pricesFetchedAt: '2026-11-01T17:00:00.000Z',
  zonneplan: { ...emptySessionMeta(), costTotal: 123 }
};

const result: SessionResult = {
  sessionStartedAt: meter.sessionStartedAt,
  finishedAt: '2026-11-02T06:00:00.000Z',
  chargingStart: '2026-11-02T00:00:00.000Z',
  chargingEnd: '2026-11-02T03:10:00.000Z',
  energyWh: 11500,
  actualCents: 207,
  actualSource: 'calculated',
  directCents: 345,
  savedCents: 138,
  powerW: 3600,
  powerSource: 'observed',
  counted: true,
  stillChargingAtLastCheck: false
};

const total: SavingsTotal = { since: '2026-10-01', savedCents: 8460, energyWh: 712500, sessionCount: 31, resetAt: null, resetBy: null };

/** Through the real store, which stores rows as JSON like Table Storage did */
async function roundTrip<T extends { partitionKey: string; rowKey: string }>(row: T): Promise<T> {
  const store = openStore(':memory:');
  await store.upsertEntity('ChargerStatus', row as any, 'Replace');
  const back = await store.getEntity<any>('ChargerStatus', row.partitionKey, row.rowKey);
  store.close();
  return back;
}

describe('savings rows (spec 008 data-model.md)', () => {
  it('round-trips a session meter, readings and prices included', async () => {
    expect(fromSessionMeterRow(await roundTrip<SessionMeterRow>(toSessionMeterRow('hh', meter)))).toEqual(meter);
  });

  it('round-trips a meter without plug-in time, vehicle power or prices yet', async () => {
    const bare: SessionMeter = { ...meter, pluggedInAt: null, vehiclePowerW: null, prices: [], pricesFetchedAt: null, zonneplan: emptySessionMeta() };
    expect(fromSessionMeterRow(await roundTrip<SessionMeterRow>(toSessionMeterRow('hh', bare)))).toEqual(bare);
  });

  it('round-trips a session result and a total; missing rows are null', async () => {
    expect(fromSessionResultRow(await roundTrip<SessionResultRow>(toSessionResultRow('hh', result)))).toEqual(result);
    expect(fromSavingsTotalRow(await roundTrip<SavingsTotalRow>(toSavingsTotalRow('hh', total)))).toEqual(total);
    const reset = { ...total, savedCents: 0, resetAt: '2026-11-04T10:00:00.000Z', resetBy: 'Telefoon' };
    expect(fromSavingsTotalRow(await roundTrip<SavingsTotalRow>(toSavingsTotalRow('hh', reset)))).toEqual(reset);
    expect(fromSessionMeterRow(null)).toBeNull();
    expect(fromSessionResultRow(null)).toBeNull();
    expect(fromSavingsTotalRow(null)).toBeNull();
  });
});
