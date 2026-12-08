import {
  chargingPeriod,
  calculatedActualCost,
  directCost,
  finishMeter,
  mergePrices,
  pricesDue,
  recordReading,
  toLastSessionView
} from '../../../src/planning/savings';
import { MeterReading, PriceQuarter, SessionMeter, emptySessionMeta } from '../../../src/models/savings';

const QUARTER = 15 * 60 * 1000;

/** `count` consecutive quarters from `startIso`, priced by index */
function quarters(startIso: string, count: number, price: (i: number) => number): PriceQuarter[] {
  const t0 = new Date(startIso).getTime();
  return Array.from({ length: count }, (_, i) => ({
    start: new Date(t0 + i * QUARTER).toISOString(),
    end: new Date(t0 + (i + 1) * QUARTER).toISOString(),
    price: price(i)
  }));
}

const r = (at: string, wh: number, w = 0): MeterReading => ({ at: new Date(at).toISOString(), wh, w });

function meter(overrides: Partial<SessionMeter> = {}): SessionMeter {
  return {
    sessionStartedAt: '2026-11-01T17:00:00.000Z',
    pluggedInAt: '2026-11-01T17:00:00.000Z',
    readings: [],
    maxPowerW: 0,
    vehiclePowerW: null,
    prices: [],
    pricesFetchedAt: null,
    zonneplan: emptySessionMeta(),
    ...overrides
  };
}

describe('directCost: charging straight away at plug-in (research §5)', () => {
  it('charges 11.5 kWh at 3600 W from 18:00 over 12 full quarters and a partial one', () => {
    const prices = quarters('2026-11-02T17:00:00Z', 16, (i) => 1_000_000 * (i + 1));
    // 900 Wh per quarter: 0.9 kWh × (1+…+12)·10⁶ + 0.7 kWh × 13·10⁶
    expect(directCost({ startAt: '2026-11-02T17:00:00Z', energyWh: 11500, powerW: 3600, prices })).toBeCloseTo(79_300_000, 3);
  });

  it('uses only the remaining minutes of the plug-in quarter', () => {
    const prices = quarters('2026-11-02T17:00:00Z', 2, (i) => [2_000_000, 3_000_000][i]);
    // 8 minutes left at 18:07 → 480 Wh at the first price, 520 Wh at the next
    expect(directCost({ startAt: '2026-11-02T17:07:00Z', energyWh: 1000, powerW: 3600, prices })).toBeCloseTo(2_520_000, 3);
  });

  it('crosses Dutch midnight into the next day', () => {
    const prices = quarters('2026-11-02T22:45:00Z', 2, (i) => [1_000_000, 5_000_000][i]);
    expect(directCost({ startAt: '2026-11-02T22:45:00Z', energyWh: 1800, powerW: 3600, prices })).toBeCloseTo(5_400_000, 3);
  });

  it('prices both 02:00–03:00 hours of the daylight-saving night separately', () => {
    // 2026-10-25: local 02:00–03:00 happens at 00:00Z (CEST) and again at 01:00Z (CET)
    const prices = quarters('2026-10-25T00:00:00Z', 8, (i) => (i < 4 ? 1_000_000 : 2_000_000));
    expect(directCost({ startAt: '2026-10-25T00:00:00Z', energyWh: 7200, powerW: 3600, prices })).toBeCloseTo(3.6 * 1e6 + 3.6 * 2e6, 3);
  });

  it('lets negative prices lower the cost', () => {
    const prices = quarters('2026-11-02T12:00:00Z', 1, () => -1_000_000);
    expect(directCost({ startAt: '2026-11-02T12:00:00Z', energyWh: 900, powerW: 3600, prices })).toBeCloseTo(-900_000, 3);
  });

  it('is unknown with a missing quarter or without a power; zero energy costs nothing', () => {
    const gap = [...quarters('2026-11-02T17:00:00Z', 1, () => 1), ...quarters('2026-11-02T17:30:00Z', 4, () => 1)];
    expect(directCost({ startAt: '2026-11-02T17:00:00Z', energyWh: 3000, powerW: 3600, prices: gap })).toBeNull();
    expect(directCost({ startAt: '2026-11-02T17:00:00Z', energyWh: 900, powerW: 0.5, prices: gap })).toBeNull();
    expect(directCost({ startAt: '2026-11-02T17:00:00Z', energyWh: 900, powerW: null, prices: gap })).toBeNull();
    expect(directCost({ startAt: '2026-11-02T17:00:00Z', energyWh: 0, powerW: 3600, prices: [] })).toBe(0);
  });
});

describe('calculatedActualCost: energy between readings, spread evenly (research §6)', () => {
  const prices = quarters('2026-11-01T23:45:00Z', 3, (i) => [1_000_000, 2_000_000, 4_000_000][i]);

  it('spreads a rise over the quarters it spans', () => {
    const readings = [r('2026-11-02T00:00Z', 0), r('2026-11-02T00:10Z', 600, 3600), r('2026-11-02T00:20Z', 1200, 3600)];
    // 600 + 300 Wh in the 00:00 quarter, 300 Wh in the 00:15 quarter
    expect(calculatedActualCost(readings, prices, '2026-11-02T00:00:00Z')).toBeCloseTo(0.9 * 2e6 + 0.3 * 4e6, 3);
  });

  it('counts energy before the first reading from the plug-in moment', () => {
    // 23:50–00:10: 10 minutes in the 23:45 quarter, 10 in the 00:00 quarter
    const readings = [r('2026-11-02T00:10Z', 600, 3600)];
    expect(calculatedActualCost(readings, prices, '2026-11-01T23:50:00Z')).toBeCloseTo(0.3 * 1e6 + 0.3 * 2e6, 3);
  });

  it('is 0 without a rise and unknown when a quarter with energy has no price', () => {
    expect(calculatedActualCost([r('2026-11-02T00:00Z', 0), r('2026-11-02T00:05Z', 0)], prices, '2026-11-02T00:00:00Z')).toBe(0);
    expect(calculatedActualCost([r('2026-11-02T00:40Z', 0), r('2026-11-02T00:50Z', 600)], prices, '2026-11-02T00:40:00Z')).toBeNull();
  });
});

describe('chargingPeriod (research §8)', () => {
  const readings = [
    r('2026-11-02T00:30Z', 0),
    r('2026-11-02T00:35Z', 300, 3600),
    r('2026-11-02T03:00Z', 9000, 3600),
    r('2026-11-02T03:05Z', 9060, 0)
  ];

  it('interpolates start and end at the power, rounded to 5 minutes', () => {
    // 300 Wh = 5 min at 3600 W before 00:35; 60 Wh = 1 min after 03:00
    expect(chargingPeriod(readings, 3600, '2026-11-02T00:00:00Z')).toEqual({ start: '2026-11-02T00:30:00.000Z', end: '2026-11-02T03:00:00.000Z' });
  });

  it('uses the bounding readings without a power, and is null without a rise', () => {
    expect(chargingPeriod(readings, null, '2026-11-02T00:00:00Z')).toEqual({ start: '2026-11-02T00:30:00.000Z', end: '2026-11-02T03:05:00.000Z' });
    expect(chargingPeriod([r('2026-11-02T00:30Z', 0)], 3600, '2026-11-02T00:00:00Z')).toBeNull();
  });
});

describe('recordReading (research §7)', () => {
  const obs = (wh: number, w: number, meta = {}) => ({ energyDeliveredWh: wh, powerW: w, sessionMeta: { ...emptySessionMeta(), ...meta } });

  it('keeps rises and charging, and only the first and last reading of an idle stretch', () => {
    let m = recordReading(meter(), obs(0, 0), new Date('2026-11-01T17:00Z'));
    m = recordReading(m, obs(0, 0), new Date('2026-11-01T17:05Z'));
    m = recordReading(m, obs(0, 0), new Date('2026-11-01T23:55Z'));
    m = recordReading(m, obs(300, 3600), new Date('2026-11-02T00:00Z'));
    m = recordReading(m, obs(600, 0), new Date('2026-11-02T00:05Z'));
    m = recordReading(m, obs(600, 0), new Date('2026-11-02T00:10Z'));
    m = recordReading(m, obs(600, 0), new Date('2026-11-02T06:00Z'));
    expect(m.readings.map((x) => [x.at.slice(11, 16), x.wh, x.w])).toEqual([
      ['17:00', 0, 0],
      ['23:55', 0, 0],
      ['00:00', 300, 3600],
      ['00:05', 600, 0],
      ['06:00', 600, 0]
    ]);
    expect(m.maxPowerW).toBe(3600);
  });

  it('stores the moment charging stopped even when the energy did not change', () => {
    let m = recordReading(meter(), obs(300, 3600), new Date('2026-11-01T17:10Z'));
    m = recordReading(m, obs(300, 0), new Date('2026-11-01T17:15Z'));
    expect(m.readings.at(-1)).toEqual({ at: '2026-11-01T17:15:00.000Z', wh: 300, w: 0 });
  });

  it('drops a reading whose energy went down (stale counter), so the next one is no false rise', () => {
    let m = recordReading(meter(), obs(5000, 3600), new Date('2026-11-01T17:10Z'));
    m = recordReading(m, obs(0, 0), new Date('2026-11-01T17:15Z'));
    m = recordReading(m, obs(5100, 0), new Date('2026-11-01T17:20Z'));
    expect(m.readings.map((x) => x.wh)).toEqual([5000, 5100]);
  });

  it('keeps the last non-null figures Zonneplan reported', () => {
    let m = recordReading(meter(), obs(300, 3600, { costTotal: 100, timeline: [{ a: 1 }] }), new Date('2026-11-01T17:10Z'));
    m = recordReading(m, obs(300, 0, { costTotal: null, flexResult: 5, timeline: [] }), new Date('2026-11-01T17:15Z'));
    expect(m.zonneplan).toEqual({ ...emptySessionMeta(), costTotal: 100, flexResult: 5, timeline: [{ a: 1 }] });
  });
});

describe('mergePrices and pricesDue (research §2)', () => {
  it('merges by start, sorted, nothing before the plug-in quarter; fetched prices win', () => {
    const existing = quarters('2026-11-01T17:00:00Z', 2, () => 1);
    const fetched = quarters('2026-11-01T16:45:00Z', 4, () => 2);
    const merged = mergePrices(existing, fetched, '2026-11-01T17:07:00Z');
    expect(merged.map((q) => [q.start, q.price])).toEqual([
      ['2026-11-01T17:00:00.000Z', 2],
      ['2026-11-01T17:15:00.000Z', 2],
      ['2026-11-01T17:30:00.000Z', 2]
    ]);
  });

  it('is due without an earlier fetch, and an hour after the last one', () => {
    expect(pricesDue(meter(), new Date('2026-11-01T17:00Z'))).toBe(true);
    const fetched = meter({ pricesFetchedAt: '2026-11-01T17:00:00.000Z' });
    expect(pricesDue(fetched, new Date('2026-11-01T17:59Z'))).toBe(false);
    expect(pricesDue(fetched, new Date('2026-11-01T18:00Z'))).toBe(true);
  });
});

describe('finishMeter (research §4, §5, §9)', () => {
  // Plug in 18:00 local (17:00Z); evening quarters cost 0.30, night quarters (from 00:00Z) 0.18
  const prices = quarters('2026-11-01T17:00:00Z', 60, (i) => (i < 28 ? 3_000_000 : 1_800_000));
  const charged = [
    r('2026-11-01T17:00Z', 0),
    r('2026-11-02T00:00Z', 0),
    r('2026-11-02T00:05Z', 300, 3600),
    r('2026-11-02T03:10Z', 11400, 3600),
    r('2026-11-02T03:15Z', 11500, 0)
  ];
  const now = new Date('2026-11-02T06:00Z');

  it('compares the session with charging straight away, in cents', () => {
    const result = finishMeter(meter({ readings: charged, maxPowerW: 3600, prices }), now, { useZonneplanCost: false })!;
    expect(result).toMatchObject({
      sessionStartedAt: '2026-11-01T17:00:00.000Z',
      finishedAt: '2026-11-02T06:00:00.000Z',
      energyWh: 11500,
      actualCents: 207, // 11.5 kWh × 0.18
      actualSource: 'calculated',
      directCents: 345, // 11.5 kWh × 0.30, all before 00:00Z
      savedCents: 138,
      powerW: 3600,
      powerSource: 'observed',
      counted: true,
      stillChargingAtLastCheck: false
    });
    expect(result.chargingStart).toBe('2026-11-02T00:00:00.000Z');
  });

  it('has no result for a session without energy (FR-007)', () => {
    expect(finishMeter(meter({ readings: [r('2026-11-01T17:00Z', 0)], prices }), now, { useZonneplanCost: false })).toBeNull();
  });

  it('falls back to the vehicle power, and is unknown without any power', () => {
    const byVehicle = finishMeter(meter({ readings: charged.map((x) => ({ ...x, w: 0 })), vehiclePowerW: 3600, prices }), now, { useZonneplanCost: false })!;
    expect(byVehicle).toMatchObject({ powerW: 3600, powerSource: 'vehicle', directCents: 345 });

    const none = finishMeter(meter({ readings: charged.map((x) => ({ ...x, w: 0 })), prices }), now, { useZonneplanCost: false })!;
    expect(none).toMatchObject({ powerW: null, powerSource: null, directCents: null, savedCents: null, counted: false, actualCents: 207 });
  });

  it("compares at the car's normal power when the session only charged slower, e.g. on solar at 1500 W", () => {
    const solar = charged.map((x) => ({ ...x, w: x.w > 0 ? 1500 : 0 }));
    const result = finishMeter(meter({ readings: solar, maxPowerW: 1500, vehiclePowerW: 3600, prices }), now, { useZonneplanCost: false })!;
    expect(result).toMatchObject({ powerW: 3600, powerSource: 'vehicle', directCents: 345 });

    // Faster than the car's normal power (e.g. three-phase): the observed power wins
    const fast = finishMeter(meter({ readings: charged, maxPowerW: 11000, vehiclePowerW: 3600, prices }), now, { useZonneplanCost: false })!;
    expect(fast).toMatchObject({ powerW: 11000, powerSource: 'observed' });
  });

  it("uses Zonneplan's session cost when allowed and present", () => {
    const m = meter({ readings: charged, maxPowerW: 3600, prices, zonneplan: { ...emptySessionMeta(), costTotal: 21_000_000 } });
    expect(finishMeter(m, now, { useZonneplanCost: true })).toMatchObject({ actualCents: 210, actualSource: 'zonneplan', savedCents: 135 });
    expect(finishMeter(m, now, { useZonneplanCost: false })).toMatchObject({ actualCents: 207, actualSource: 'calculated' });
  });

  it('allows a negative saving and flags a session still charging at the last check', () => {
    const expensive = quarters('2026-11-01T17:00:00Z', 60, (i) => (i < 28 ? 1_000_000 : 3_000_000));
    const stillCharging = charged.slice(0, 4);
    const result = finishMeter(meter({ readings: stillCharging, maxPowerW: 3600, prices: expensive }), now, { useZonneplanCost: false })!;
    expect(result.savedCents).toBeLessThan(0);
    expect(result.counted).toBe(true);
    expect(result.stillChargingAtLastCheck).toBe(true);
  });

  it('keeps the actual cost unknown when its prices are missing', () => {
    const evening = prices.slice(0, 28);
    expect(finishMeter(meter({ readings: charged, maxPowerW: 3600, prices: evening }), now, { useZonneplanCost: false })).toMatchObject({
      actualCents: null,
      directCents: 345,
      savedCents: null,
      counted: false
    });
  });
});

describe('toLastSessionView', () => {
  const base = finishMeter(
    meter({
      readings: [r('2026-11-02T00:00Z', 0), r('2026-11-02T04:30Z', 28400, 0)],
      maxPowerW: 7400,
      prices: quarters('2026-11-01T17:00:00Z', 60, () => 1_800_000)
    }),
    new Date('2026-11-02T06:00Z'),
    { useZonneplanCost: false }
  )!;

  it('adds averages per kWh and the saving as a whole percentage', () => {
    const view = toLastSessionView({ ...base, actualCents: 511, directCents: 853, savedCents: 342 });
    expect(view).toMatchObject({ energyWh: 28400, actualCents: 511, actualAvgCentsPerKwh: 18, directAvgCentsPerKwh: 30, savedCents: 342, savedPercentage: 40 });
  });

  it('has no percentage when unknown or when direct charging cost nothing', () => {
    expect(toLastSessionView({ ...base, directCents: null, savedCents: null }).savedPercentage).toBeNull();
    expect(toLastSessionView({ ...base, actualCents: -10, directCents: 0, savedCents: 10 }).savedPercentage).toBeNull();
    expect(toLastSessionView({ ...base, directCents: null, savedCents: null }).directAvgCentsPerKwh).toBeNull();
  });
});
