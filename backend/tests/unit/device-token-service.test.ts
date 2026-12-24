import { DeviceTokenService } from '../../src/services/device-token-service';
import { FakeTable } from './fake-table';

const HH = 'hash-abc';
const SUBSCRIPTION = { endpoint: 'https://push.example.com/send/abc', keys: { p256dh: 'BPub', auth: 'auth' } };

function setup() {
  const table = new FakeTable();
  return { table, service: new DeviceTokenService(table.asClient()) };
}

describe('DeviceTokenService.getPushTargetsForHousehold', () => {
  afterEach(() => jest.useRealTimers());

  it('keeps sending to a device long after it registered (nothing refreshes lastHeartbeat)', async () => {
    const { service } = setup();
    jest.useFakeTimers({ now: new Date('2026-11-04T15:04:20Z') });
    await service.registerDeviceToken(HH, 'phone', SUBSCRIPTION, 'Phone');

    jest.setSystemTime(new Date('2026-12-24T22:00:00Z'));
    const targets = await service.getPushTargetsForHousehold(HH);
    expect(targets.map((d) => d.deviceId)).toEqual(['phone']);
  });

  it('skips inactive devices and the device that caused the event', async () => {
    const { service } = setup();
    await service.registerDeviceToken(HH, 'a', SUBSCRIPTION, 'A');
    await service.registerDeviceToken(HH, 'b', SUBSCRIPTION, 'B');
    await service.registerDeviceToken(HH, 'c', SUBSCRIPTION, 'C');
    await service.deactivateDevice(HH, 'c');

    const targets = await service.getPushTargetsForHousehold(HH, 'a');
    expect(targets.map((d) => d.deviceId)).toEqual(['b']);
  });
});
