import { notifyHouseholdOfPlanEvent, PlanNotification } from '../../src/services/charger-notifier';
import { DeviceTokenService } from '../../src/services/device-token-service';
import { PushSender, PushNotificationPayload } from '../../src/clients/push-sender';
import { DeviceToken } from '../../src/models/device-token';
import { resolveLocal } from '../../src/planning/local-time';

function createDeps(deviceIds: string[], gone: string[] = []) {
  const devices = deviceIds.map((deviceId) => ({ deviceId }) as DeviceToken);
  const sendToMultipleDevices = jest.fn(async (d: DeviceToken[], _payload: PushNotificationPayload) => ({
    successCount: d.length - gone.length,
    failureCount: gone.length,
    gone
  }));
  const getPushTargetsForHousehold = jest.fn(async (_hh: string, _exclude?: string) => devices);
  const deleteDevice = jest.fn(async (_hh: string, _deviceId: string) => {});
  return {
    sendToMultipleDevices,
    getPushTargetsForHousehold,
    deleteDevice,
    deps: {
      deviceTokenService: { getPushTargetsForHousehold, deleteDevice } as unknown as DeviceTokenService,
      pushSender: { sendToMultipleDevices } as unknown as PushSender
    }
  };
}

const target = { localDateTime: '2026-10-23T09:00', at: resolveLocal('2026-10-23T09:00'), source: 'schedule' as const };

async function send(notification: PlanNotification, autoPlanningEnabled = true) {
  const { deps, sendToMultipleDevices, getPushTargetsForHousehold } = createDeps(['d1', 'd2']);
  const result = await notifyHouseholdOfPlanEvent('hash', notification, { autoPlanningEnabled }, deps);
  return { result, payload: sendToMultipleDevices.mock.calls[0]?.[1], getPushTargetsForHousehold };
}

describe('notifyHouseholdOfPlanEvent', () => {
  // Texts leave out the year only for dates in the current year: pin "now" to 2026 (spec 003 research §8)
  beforeAll(() => jest.useFakeTimers({ now: new Date('2026-10-23T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] }));
  afterAll(() => jest.useRealTimers());

  it('sends nothing when the household has no active devices', async () => {
    const { deps, sendToMultipleDevices } = createDeps([]);
    const result = await notifyHouseholdOfPlanEvent('hash', { kind: 'plan_set', target }, null, deps);
    expect(result).toEqual({ deviceCount: 0, successCount: 0, failureCount: 0 });
    expect(sendToMultipleDevices).not.toHaveBeenCalled();
  });

  it('plan_set: "Laadplan ingesteld" with Dutch date, deep link to the home screen', async () => {
    const { result, payload } = await send({ kind: 'plan_set', target });
    expect(result.deviceCount).toBe(2);
    expect(payload.notification).toEqual({ title: 'Laadplan ingesteld', body: 'Auto laadt tot vol vóór vr 23 okt 09:00' });
    expect(payload.data).toMatchObject({ event: 'plan_set', targetLocalDateTime: '2026-10-23T09:00', targetSource: 'schedule', deepLink: '/' });
  });

  it('every plan event opens the home screen', async () => {
    for (const kind of ['plan_changed', 'plan_failed', 'plan_recovered'] as const) {
      expect((await send({ kind, target })).payload.data.deepLink).toBe('/');
    }
    expect((await send({ kind: 'plan_removed' })).payload.data.deepLink).toBe('/');
    expect((await send({ kind: 'no_target', target: null })).payload.data.deepLink).toBe('/');
  });

  it('plan_changed: names who changed it and skips that device (US4-5)', async () => {
    const { payload, getPushTargetsForHousehold } = await send({ kind: 'plan_changed', target, byDeviceId: 'dev-mama', byDeviceName: 'Mama' });
    expect(payload.notification.body).toBe('Nu tot vol bijladen vóór vr 23 okt 09:00 (door Mama)');
    expect(payload.data.changedByName).toBe('Mama');
    expect(getPushTargetsForHousehold).toHaveBeenCalledWith('hash', 'dev-mama');
  });

  it('plan_removed and no_target explain why there is no plan', async () => {
    expect((await send({ kind: 'plan_removed' })).payload.notification.body).toContain('Geen moment meer in de komende 7 dagen');
    expect((await send({ kind: 'plan_removed' }, false)).payload.notification.body).toContain('Automatisch laadplan staat uit');
    expect((await send({ kind: 'no_target', target: null })).payload.notification.title).toBe('Geen laadplan');
    expect((await send({ kind: 'no_target', target: null }, false)).payload.notification.body).toContain('staat uit');
  });

  it('plan_removed at 0 says the slider asked for it', async () => {
    const { payload } = await send({ kind: 'plan_removed', amount: 0, byDeviceName: 'Papa' });
    expect(payload.notification).toEqual({ title: 'Laadplan verwijderd', body: 'Niets bijladen: geen laadplan voor deze laadsessie. Zonneplan beslist zelf. (door Papa)' });
  });

  it('plan_failed and plan_recovered', async () => {
    expect((await send({ kind: 'plan_failed', target })).payload.notification.title).toBe('Laadplan instellen mislukt');
    expect((await send({ kind: 'plan_recovered', target })).payload.notification.body).toBe('Auto laadt tot vol vóór vr 23 okt 09:00');
  });

  it('plan_adopted: names the Zonneplan app and opens the home screen (spec 003 FR-021)', async () => {
    const adopted = { localDateTime: '2027-03-01T08:00', at: resolveLocal('2027-03-01T08:00'), source: 'one-off' as const, origin: 'zonneplan' as const };
    const { payload } = await send({ kind: 'plan_adopted', target: adopted });
    expect(payload.notification).toEqual({ title: 'Laadplan uit Zonneplan-app', body: 'Tot vol bijladen vóór ma 1 mrt 2027 08:00 (ingesteld in de Zonneplan-app)' });
    expect(payload.data).toMatchObject({ event: 'plan_adopted', targetLocalDateTime: '2027-03-01T08:00', deepLink: '/' });
  });

  it('passes the chosen amount into the text (spec 009 FR-021)', async () => {
    const { payload } = await send({ kind: 'plan_changed', target, amount: 6000, byDeviceName: 'Papa' });
    expect(payload.notification.body).toBe('Nu 6 kWh bijladen vóór vr 23 okt 09:00 (door Papa)');
  });

  it('link_expired deep-links to the Zonneplan page', async () => {
    const { payload } = await send({ kind: 'link_expired' });
    expect(payload.notification.title).toBe('Zonneplan-koppeling verlopen');
    expect(payload.data.deepLink).toBe('/zonneplan');
  });

  it('removes devices whose subscription is gone (spec 004 FR-019)', async () => {
    const { deps, deleteDevice } = createDeps(['d1', 'd2'], ['d2']);
    const result = await notifyHouseholdOfPlanEvent('hash', { kind: 'plan_set', target }, null, deps);
    expect(result).toEqual({ deviceCount: 2, successCount: 1, failureCount: 1 });
    expect(deleteDevice).toHaveBeenCalledTimes(1);
    expect(deleteDevice).toHaveBeenCalledWith('hash', 'd2');
  });

  it('never puts undefined values in the push data', async () => {
    const { payload } = await send({ kind: 'no_target', target: null });
    expect(Object.values(payload.data).every((v) => typeof v === 'string')).toBe(true);
  });
});
