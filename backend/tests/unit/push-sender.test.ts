jest.mock('web-push', () => ({ __esModule: true, default: { sendNotification: jest.fn() } }));

import webpush from 'web-push';
import { PushSender, planNotificationText } from '../../src/clients/push-sender';
import { DeviceToken } from '../../src/models/device-token';

const sendNotification = webpush.sendNotification as jest.Mock;

function device(deviceId: string): DeviceToken {
  return { deviceId, pushEndpoint: `https://push.example/${deviceId}`, pushP256dh: 'p256', pushAuth: 'auth' } as DeviceToken;
}

describe('PushSender', () => {
  beforeEach(() => {
    sendNotification.mockReset();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  it('sends the plan payload as JSON with a 1-hour TTL and high urgency', async () => {
    sendNotification.mockResolvedValue({ statusCode: 201 });
    const payload = PushSender.createPlanPayload('hh', 'no_target');
    const result = await new PushSender().sendToMultipleDevices([device('d1')], payload);

    expect(result).toEqual({ successCount: 1, failureCount: 0, gone: [] });
    expect(sendNotification).toHaveBeenCalledWith(
      { endpoint: 'https://push.example/d1', keys: { p256dh: 'p256', auth: 'auth' } },
      JSON.stringify(payload),
      { TTL: 3600, urgency: 'high' }
    );
  });

  it('reports 404 and 410 subscriptions as gone, other failures only as failed, and keeps sending', async () => {
    sendNotification.mockImplementation(async ({ endpoint }: { endpoint: string }) => {
      if (endpoint.endsWith('/gone410')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
      if (endpoint.endsWith('/gone404')) throw Object.assign(new Error('Not found'), { statusCode: 404 });
      if (endpoint.endsWith('/flaky')) throw Object.assign(new Error('Server error'), { statusCode: 500 });
      return { statusCode: 201 };
    });

    const result = await new PushSender().sendToMultipleDevices(
      [device('gone410'), device('ok1'), device('gone404'), device('flaky'), device('ok2')],
      PushSender.createPlanPayload('hh', 'plan_failed')
    );

    expect(result).toEqual({ successCount: 2, failureCount: 3, gone: ['gone410', 'gone404'] });
    expect(sendNotification).toHaveBeenCalledTimes(5);
  });
});

describe('planNotificationText: the amount to add (spec 009 FR-021)', () => {
  const when = '2026-11-02T08:00';
  beforeAll(() => jest.useFakeTimers({ now: new Date('2026-11-01T12:00:00Z') }));
  afterAll(() => jest.useRealTimers());

  it.each([
    ['plan_set', 6000, undefined, 'Auto laadt 6 kWh bij vóór ma 2 nov 08:00'],
    ['plan_set', 'full', 'Papa', 'Auto laadt tot vol vóór ma 2 nov 08:00 (door Papa)'],
    ['plan_changed', 4000, 'Mama', 'Nu 4 kWh bijladen vóór ma 2 nov 08:00 (door Mama)'],
    ['plan_changed', 'full', undefined, 'Nu tot vol bijladen vóór ma 2 nov 08:00'],
    ['plan_recovered', 2000, undefined, 'Auto laadt 2 kWh bij vóór ma 2 nov 08:00'],
    ['plan_adopted', 7317, undefined, '7,3 kWh bijladen vóór ma 2 nov 08:00 (ingesteld in de Zonneplan-app)'],
    ['plan_adopted', 'full', undefined, 'Tot vol bijladen vóór ma 2 nov 08:00 (ingesteld in de Zonneplan-app)']
  ] as const)('%s at %p (by %p)', (event, amount, changedByName, body) => {
    expect(planNotificationText(event, { targetLocalDateTime: when, amount, changedByName }).body).toBe(body);
  });

  it('falls back to full without an amount', () => {
    expect(planNotificationText('plan_set', { targetLocalDateTime: when }).body).toBe('Auto laadt tot vol vóór ma 2 nov 08:00');
  });
});
