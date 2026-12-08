import { AxiosInstance } from 'axios';
import { ZonneplanClient, ZonneplanError, classifyState, selectVehicle } from '../../src/clients/zonneplan-client';

type Reply = { status: number; data?: any; headers?: Record<string, any> };

/** Fake axios instance: replies in order, records every request */
function fakeHttp(...replies: Reply[]) {
  const request = jest.fn(async () => {
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected request');
    return { status: reply.status, data: reply.data, headers: reply.headers ?? {} };
  });
  return { http: { request } as unknown as AxiosInstance, request };
}

const ref = { connectionUuid: 'conn-1', chargePointUuid: 'cp-1' };

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(ZonneplanError);
  await promise.catch((e: ZonneplanError) => expect(e.code).toBe(code));
}

describe('login', () => {
  it('treats 403 otp_required as success and sends a S256 challenge with app headers', async () => {
    const { http, request } = fakeHttp({ status: 403, data: { otp_required: true, auth_session: 'sess-1' } });
    const result = await new ZonneplanClient(http).requestOtp('a@b.nl');

    expect(result.authSession).toBe('sess-1');
    expect(result.codeVerifier.length).toBeGreaterThanOrEqual(43);
    const call = request.mock.calls[0] as any[];
    expect(call[0].url).toBe('/oauth/authorize-challenge');
    expect(call[0].data).toMatchObject({ response_type: 'code', email: 'a@b.nl', code_challenge_method: 'S256' });
    expect(call[0].data.code_challenge).not.toBe(result.codeVerifier);
    expect(call[0].headers['x-app-version']).toBeDefined();
    expect(call[0].headers['x-app-environment']).toBe('production');
  });

  it('submits the code, then exchanges the authorization code with the verifier', async () => {
    const { http, request } = fakeHttp(
      { status: 200, data: { authorization_code: 'auth-code' } },
      { status: 200, data: { access_token: 'at', refresh_token: 'rt', expires_in: 600 } }
    );
    const tokens = await new ZonneplanClient(http).submitOtp('sess-1', '123456', 'verifier');

    expect(tokens).toMatchObject({ accessToken: 'at', refreshToken: 'rt' });
    expect(new Date(tokens.expiresAt).getTime()).toBeGreaterThan(Date.now() + 590 * 1000);
    expect((request.mock.calls[0] as any[])[0].data).toEqual({ auth_session: 'sess-1', otp: '123456' });
    expect((request.mock.calls[1] as any[])[0]).toMatchObject({
      url: '/oauth/token',
      data: { grant_type: 'authorization_code', code: 'auth-code', code_verifier: 'verifier' }
    });
  });

  it('maps a rejected code to INVALID_CODE', async () => {
    const { http } = fakeHttp({ status: 422, data: { message: 'invalid otp' } });
    await expectCode(new ZonneplanClient(http).submitOtp('sess-1', '000000', 'verifier'), 'INVALID_CODE');
  });

  it('refreshes with grant_type refresh_token; a rejected refresh is AUTH_EXPIRED', async () => {
    const ok = fakeHttp({ status: 200, data: { access_token: 'at2', refresh_token: 'rt2', expires_in: 600 } });
    await expect(new ZonneplanClient(ok.http).refresh('rt1')).resolves.toMatchObject({ refreshToken: 'rt2' });
    expect((ok.request.mock.calls[0] as any[])[0].data).toEqual({ grant_type: 'refresh_token', refresh_token: 'rt1' });

    const rejected = fakeHttp({ status: 400, data: { error: 'invalid_grant' } });
    await expectCode(new ZonneplanClient(rejected.http).refresh('rt1'), 'AUTH_EXPIRED');
  });
});

describe('listChargePoints', () => {
  it('returns only active charge_point_installation contracts', async () => {
    const { http, request } = fakeHttp({
      status: 200,
      data: {
        data: {
          address_groups: [
            {
              connections: [
                {
                  uuid: 'conn-1',
                  contracts: [
                    { uuid: 'el-1', type: 'electricity', label: 'Stroom' },
                    { uuid: 'cp-1', type: 'charge_point_installation', label: 'Laadpaal oprit', end_date: null },
                    { uuid: 'cp-old', type: 'charge_point_installation', label: 'Oud', end_date: '2020-01-01T00:00:00Z' }
                  ]
                }
              ]
            }
          ]
        }
      }
    });
    const result = await new ZonneplanClient(http).listChargePoints('at');

    expect(result).toEqual([{ connectionUuid: 'conn-1', chargePointUuid: 'cp-1', label: 'Laadpaal oprit' }]);
    expect((request.mock.calls[0] as any[])[0].headers.Authorization).toBe('Bearer at');
  });
});

describe('getChargePoint', () => {
  const body = (state: any, vehicles: any[] = []) => ({ status: 200, data: { data: { contracts: [{ state }], vehicles } } });

  it('classifies known states and exposes the active plan and vehicles', async () => {
    const { http } = fakeHttp(
      body(
        {
          state: 'VehicleDetected',
          connectivity_state: true,
          can_schedule: true,
          dynamic_charging_user_constraints: { desired_end_time: '2026-10-28T08:00:00.000000Z' },
          charge_point_session: { start_time: '2026-10-26T19:00:00Z' }
        },
        [{ uuid: 'veh-1', label: 'Model 3' }]
      )
    );
    const obs = await new ZonneplanClient(http).getChargePoint('at', ref);

    expect(obs).toMatchObject({
      carState: 'connected',
      rawState: 'VehicleDetected',
      canSchedule: true,
      activePlanEnd: '2026-10-28T09:00',
      sessionStartTime: '2026-10-26T19:00:00Z',
      vehicles: [{ vehicleUuid: 'veh-1', label: 'Model 3' }]
    });
  });

  it.each([
    [904, 90.4],
    [500, 50],
    [null, null],
    [undefined, null]
  ])('reads desired_additional_battery_percentage %p as %p%%', async (value, percentage) => {
    const constraints = value === undefined ? {} : { desired_additional_battery_percentage: value };
    const { http } = fakeHttp(body({ state: 'VehicleDetected', connectivity_state: true, dynamic_charging_user_constraints: constraints }));
    expect((await new ZonneplanClient(http).getChargePoint('at', ref)).activePlanPercentage).toBe(percentage);
  });

  it('classifies Charging as connected and unknown strings or offline chargers as unknown', () => {
    expect(classifyState({ state: 'Charging', connectivity_state: true })).toBe('connected');
    expect(classifyState({ state: 'Standby', connectivity_state: true })).toBe('disconnected');
    expect(classifyState({ state: 'Standby', connectivity_state: true, plugged_in_at: null })).toBe('disconnected');
    expect(classifyState({ state: 'SomethingNew', connectivity_state: true })).toBe('unknown');
    expect(classifyState({ state: 'VehicleDetected', connectivity_state: false })).toBe('unknown');
    expect(classifyState(undefined)).toBe('unknown');
  });

  it('treats plugged_in_at as the primary plug-in signal (live probe 2026-10-22)', async () => {
    expect(classifyState({ state: 'SomethingNew', connectivity_state: true, plugged_in_at: '2026-10-22T13:24:53.000000Z' })).toBe('connected');
    expect(classifyState({ state: 'Standby', connectivity_state: false, plugged_in_at: '2026-10-22T13:24:53.000000Z' })).toBe('unknown');

    const { http } = fakeHttp(body({ state: 'Charging', connectivity_state: true, plugged_in_at: '2026-10-22T13:24:53.000000Z' }));
    expect((await new ZonneplanClient(http).getChargePoint('at', ref)).pluggedInAt).toBe('2026-10-22T13:24:53.000000Z');
  });

  it('maps 401 to AUTH_EXPIRED and 429 to RATE_LIMITED with Retry-After', async () => {
    await expectCode(new ZonneplanClient(fakeHttp({ status: 401 }).http).getChargePoint('at', ref), 'AUTH_EXPIRED');

    const limited = new ZonneplanClient(fakeHttp({ status: 429, headers: { 'retry-after': '120' } }).http);
    await limited.getChargePoint('at', ref).catch((e: ZonneplanError) => {
      expect(e.code).toBe('RATE_LIMITED');
      expect(e.retryAfterSeconds).toBe(120);
    });
  });

  it('maps network failures to ZONNEPLAN_UNAVAILABLE', async () => {
    const http = { request: jest.fn(async () => Promise.reject(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }))) };
    await expectCode(new ZonneplanClient(http as unknown as AxiosInstance).getChargePoint('at', ref), 'ZONNEPLAN_UNAVAILABLE');
  });
});

describe('charge plan actions', () => {
  it('sets the plan as 100% (value 1000) with end time and vehicle', async () => {
    const { http, request } = fakeHttp({ status: 200, data: {} });
    await new ZonneplanClient(http).setChargePlan('at', ref, '2026-10-28 09:00:00', 'veh-1', 100);

    const call = (request.mock.calls[0] as any[])[0];
    expect(call.url).toBe('/connections/conn-1/charge-points/cp-1/actions/start_dynamic_charging_session');
    expect(call.data).toEqual({
      user_constraints: { desired_end_time: '2026-10-28 09:00:00', unit: 'percentage', value: 1000 },
      vehicle: { vehicle_uuid: 'veh-1' }
    });
  });

  it('omits the vehicle when none is configured', async () => {
    const { http, request } = fakeHttp({ status: 204 });
    await new ZonneplanClient(http).setChargePlan('at', ref, '2026-10-28 09:00:00', null, 100);
    expect((request.mock.calls[0] as any[])[0].data.vehicle).toBeUndefined();
  });

  it.each([
    [50, 500],
    [12.5, 125],
    [100, 1000]
  ])('sends %p%% as value %p (tenths of a percent, spec 006 research §1)', async (percentage, value) => {
    const { http, request } = fakeHttp({ status: 200, data: {} });
    await new ZonneplanClient(http).setChargePlan('at', ref, '2026-10-28 09:00:00', null, percentage);
    expect((request.mock.calls[0] as any[])[0].data.user_constraints.value).toBe(value);
  });

  it('removes the plan: stop session (4xx tolerated) then reset_schedule', async () => {
    const { http, request } = fakeHttp({ status: 422 }, { status: 200, data: {} });
    await new ZonneplanClient(http).removeChargePlan('at', ref);

    expect(request.mock.calls.map((c: any[]) => c[0].url)).toEqual([
      '/connections/conn-1/charge-points/cp-1/actions/stop_dynamic_charging_session',
      '/connections/conn-1/charge-points/cp-1/actions/reset_schedule'
    ]);
  });

  it('does not swallow an expired login while removing', async () => {
    await expectCode(new ZonneplanClient(fakeHttp({ status: 401 }).http).removeChargePlan('at', ref), 'AUTH_EXPIRED');
  });
});

describe('session readings and prices (spec 008)', () => {
  const body = (contract: any, vehicles: any[] = []) => ({ status: 200, data: { data: { contracts: [contract], vehicles } } });

  it('reads energy, power, session meta and the vehicle charging power', async () => {
    const { http } = fakeHttp(
      body(
        {
          state: { state: 'Charging', connectivity_state: true, energy_delivered_session: 5400, power_actual: 3580 },
          meta: {
            session_charging_cost_total: 12345678,
            session_charged_energy: 5400,
            session_average_cost_in_cents: 23,
            session_flex_result: 4567,
            charge_timeline: [{ start: 'x' }]
          }
        },
        [{ uuid: 'veh-1', label: 'Passat', charge_standard_power_in_w: 3600, battery_capacity_useable_wh: 11500 }]
      )
    );
    const obs = await new ZonneplanClient(http).getChargePoint('at', ref);

    expect(obs.energyDeliveredWh).toBe(5400);
    expect(obs.powerW).toBe(3580);
    expect(obs.sessionMeta).toEqual({
      costTotal: 12345678,
      chargedEnergy: 5400,
      averageCostInCents: 23,
      flexResult: 4567,
      timeline: [{ start: 'x' }]
    });
    expect(obs.vehicles).toEqual([{ vehicleUuid: 'veh-1', label: 'Passat', chargeStandardPowerW: 3600, batteryCapacityWh: 11500 }]);
  });

  it('defaults missing readings to 0 and missing meta to null (Standby, live probe 2026-11-04)', async () => {
    const { http } = fakeHttp(body({ state: { state: 'Standby', connectivity_state: true } }, [{ uuid: 'veh-1' }]));
    const obs = await new ZonneplanClient(http).getChargePoint('at', ref);

    expect(obs.energyDeliveredWh).toBe(0);
    expect(obs.powerW).toBe(0);
    expect(obs.sessionMeta).toEqual({ costTotal: null, chargedEnergy: null, averageCostInCents: null, flexResult: null, timeline: null });
    expect(obs.vehicles[0].chargeStandardPowerW).toBeNull();
    expect(obs.vehicles[0].batteryCapacityWh).toBeNull();
  });

  it('reads quarter-hour prices incl. tax from the /api chart, as ISO UTC', async () => {
    const { http, request } = fakeHttp({
      status: 200,
      data: {
        data: {
          chart: {
            series: {
              prices: [
                {
                  start_date: '2026-11-03T12:00:00+01:00',
                  end_date: '2026-11-03T12:15:00+01:00',
                  price_tax_included: { amount: 3977245 },
                  price_tax_excluded: { amount: 2868764 }
                },
                { start_date: '2026-11-03T11:15:00+00:00', end_date: '2026-11-03T11:30:00+00:00', price_tax_included: {} }
              ]
            }
          }
        }
      }
    });
    const prices = await new ZonneplanClient(http).getQuarterHourPrices('at', 'conn-1');

    expect((request.mock.calls[0] as any[])[0].url).toBe('/api/connections/conn-1/consumer-prices/charts/electricity-quarter-hourly');
    expect(prices).toEqual([{ start: '2026-11-03T11:00:00.000Z', end: '2026-11-03T11:15:00.000Z', price: 3977245 }]);
  });

  it('maps 401 and 429 on the price chart like other data calls', async () => {
    await expectCode(new ZonneplanClient(fakeHttp({ status: 401 }).http).getQuarterHourPrices('at', 'conn-1'), 'AUTH_EXPIRED');
    await expectCode(new ZonneplanClient(fakeHttp({ status: 429 }).http).getQuarterHourPrices('at', 'conn-1'), 'RATE_LIMITED');
  });
});

describe('selectVehicle (spec 009)', () => {
  const a = { vehicleUuid: 'a', label: 'A' };
  const b = { vehicleUuid: 'b', label: 'B' };

  it('takes the linked vehicle', () => {
    expect(selectVehicle([a, b], 'b')).toBe(b);
    expect(selectVehicle([a, b], 'gone')).toBeUndefined();
  });

  it('takes the only vehicle when none is linked, and cannot choose between several', () => {
    expect(selectVehicle([a], null)).toBe(a);
    expect(selectVehicle([a, b], null)).toBeUndefined();
    expect(selectVehicle([], null)).toBeUndefined();
  });
});
