import { AdjustmentService, AdjustmentRequest } from '../../src/services/adjustment-service';
import { resolveLocal } from '../../src/planning/local-time';
import { Moment } from '../../src/planning/planner';
import { FakeTable } from './fake-table';

// Mon 2026-10-26, Tue 27, Wed 28, Thu 29, Fri 30, Sat 31, Sun 2026-11-01 (winter time)
const HH = 'hash-abc';
const NOW = resolveLocal('2026-10-26T08:00');
const SCHEDULE = { moments: [{ day: 'Wednesday', time: '09:00' }, { day: 'Friday', time: '17:00' }] as Moment[] };
const ON = { autoPlanningEnabled: true, linked: true };

function setup() {
  const table = new FakeTable();
  return { table, service: new AdjustmentService(table.asClient()) };
}

const req = (kind: 'skip' | 'one-off', localDateTime: string): AdjustmentRequest => ({ kind, localDateTime, deviceId: 'dev-1', deviceName: 'Papa' });

describe('AdjustmentService.create', () => {
  it('skips an upcoming scheduled occurrence', async () => {
    const { service } = setup();
    const skip = await service.create(HH, req('skip', '2026-10-28T09:00'), SCHEDULE, ON, NOW);
    expect(skip).toMatchObject({ kind: 'skip', localDateTime: '2026-10-28T09:00', createdByName: 'Papa' });
    expect(await service.listActive(HH, NOW)).toEqual([{ id: skip!.id, kind: 'skip', localDateTime: '2026-10-28T09:00' }]);
  });

  it('rejects a skip of a time that is not a scheduled occurrence', async () => {
    await expect(setup().service.create(HH, req('skip', '2026-10-28T10:00'), SCHEDULE, ON, NOW)).rejects.toMatchObject({
      code: 'NOT_AN_OCCURRENCE'
    });
  });

  it('rejects moments less than 15 minutes away', async () => {
    await expect(setup().service.create(HH, req('one-off', '2026-10-26T08:10'), SCHEDULE, ON, NOW)).rejects.toMatchObject({
      code: 'TOO_SOON'
    });
  });

  it('rejects a manual moment in the past', async () => {
    await expect(setup().service.create(HH, req('one-off', '2026-10-25T09:00'), SCHEDULE, ON, NOW)).rejects.toMatchObject({
      code: 'TOO_SOON'
    });
  });

  it('rejects skips more than 7 days away', async () => {
    await expect(setup().service.create(HH, req('skip', '2026-11-04T09:00'), SCHEDULE, ON, NOW)).rejects.toMatchObject({
      code: 'OUT_OF_RANGE'
    });
  });

  it.each([
    ['before the current target (spec 002 US5-2)', '2026-10-27T18:00'],
    ['later than the current target (spec 003 FR-008)', '2026-10-29T12:00'],
    ['8 days ahead', '2026-11-03T09:00'],
    ['4 months ahead (spec 003 US2-3)', '2027-03-01T08:00']
  ])('accepts a manual moment %s', async (_label, ldt) => {
    const oneOff = await setup().service.create(HH, req('one-off', ldt), SCHEDULE, ON, NOW);
    expect(oneOff).toMatchObject({ kind: 'one-off', localDateTime: ldt });
  });

  it('a duplicate request returns the existing adjustment instead of adding another', async () => {
    const { service } = setup();
    const first = await service.create(HH, req('skip', '2026-10-28T09:00'), SCHEDULE, ON, NOW);
    const second = await service.create(HH, req('skip', '2026-10-28T09:00'), SCHEDULE, ON, NOW);
    expect(second!.id).toBe(first!.id);
    expect(await service.list(HH)).toHaveLength(1);
  });

  it('stores a manual moment equal to a weekly occurrence (it still overrides earlier weekly moments)', async () => {
    const { service } = setup();
    expect(await service.create(HH, req('one-off', '2026-10-28T09:00'), SCHEDULE, ON, NOW)).toMatchObject({ kind: 'one-off' });
    expect(await service.list(HH)).toHaveLength(1);
  });

  it('entering the same manual moment again is a no-op returning the existing row', async () => {
    const { service } = setup();
    const first = await service.create(HH, req('one-off', '2026-10-29T12:00'), SCHEDULE, ON, NOW);
    const second = await service.create(HH, req('one-off', '2026-10-29T12:00'), SCHEDULE, ON, NOW);
    expect(second!.id).toBe(first!.id);
    expect(await service.list(HH)).toHaveLength(1);
  });

  it('a new manual moment replaces the older one (spec 003 FR-010), skips are kept', async () => {
    const { service } = setup();
    await service.create(HH, req('skip', '2026-10-28T09:00'), SCHEDULE, ON, NOW);
    await service.create(HH, req('one-off', '2026-10-27T18:00'), SCHEDULE, ON, NOW);
    const later = new Date(NOW.getTime() + 60_000);
    await service.create(HH, req('one-off', '2026-10-27T16:00'), SCHEDULE, ON, later);
    expect((await service.list(HH)).map((a) => `${a.kind} ${a.localDateTime}`).sort()).toEqual([
      'one-off 2026-10-27T16:00',
      'skip 2026-10-28T09:00'
    ]);
  });

  it('keeps a manual moment saved concurrently with a newer createdAt (last saved wins)', async () => {
    const { table, service } = setup();
    // Device B's row lands while device A's request (createdAt = NOW) is still running
    table.set('HouseholdSchedules', {
      partitionKey: HH,
      rowKey: 'adjustment:from-b',
      kind: 'one-off',
      localDateTime: '2026-10-29T12:00',
      createdByDevice: 'dev-b',
      createdAt: new Date(NOW.getTime() + 1000).toISOString()
    });
    await service.create(HH, req('one-off', '2026-10-27T18:00'), SCHEDULE, ON, NOW);
    expect((await service.list(HH)).map((a) => a.id).sort()).toContain('from-b');
  });

  it('rejects malformed input', async () => {
    await expect(setup().service.create(HH, req('skip', '28-10-2026 09:00'), SCHEDULE, ON, NOW)).rejects.toMatchObject({
      code: 'INVALID_REQUEST'
    });
  });
});

describe('AdjustmentService.create with expectedTarget (spec 003 FR-015)', () => {
  const skipShown = (localDateTime: string, expectedTarget: string): AdjustmentRequest => ({ ...req('skip', localDateTime), expectedTarget });

  it('skips when the shown target is still the target', async () => {
    const { service } = setup();
    const skip = await service.create(HH, skipShown('2026-10-28T09:00', '2026-10-28T09:00'), SCHEDULE, ON, NOW);
    expect(skip).toMatchObject({ kind: 'skip', localDateTime: '2026-10-28T09:00' });
  });

  it('rejects with TARGET_CHANGED when another device already moved the target, and stores nothing', async () => {
    const { service } = setup();
    await service.create(HH, req('skip', '2026-10-28T09:00'), SCHEDULE, ON, NOW); // device B skipped Wed already
    // Device A still shows Wed 09:00 and taps "Sla over" again: must not skip Fri 17:00 or anything else
    await expect(service.create(HH, skipShown('2026-10-28T09:00', '2026-10-28T09:00'), SCHEDULE, ON, NOW)).rejects.toMatchObject({
      code: 'TARGET_CHANGED'
    });
    expect(await service.list(HH)).toHaveLength(1);
  });

  it('rejects with TARGET_CHANGED when there is no target any more', async () => {
    await expect(
      setup().service.create(HH, skipShown('2026-10-28T09:00', '2026-10-28T09:00'), SCHEDULE, { ...ON, autoPlanningEnabled: false }, NOW)
    ).rejects.toMatchObject({ code: 'TARGET_CHANGED' });
  });

  it('a skip without expectedTarget (plan page) is not checked against the target', async () => {
    const skip = await setup().service.create(HH, req('skip', '2026-10-30T17:00'), SCHEDULE, ON, NOW);
    expect(skip).toMatchObject({ localDateTime: '2026-10-30T17:00' });
  });
});

describe('AdjustmentService.delete and expiry', () => {
  it('undoes a skip', async () => {
    const { service } = setup();
    const skip = await service.create(HH, req('skip', '2026-10-28T09:00'), SCHEDULE, ON, NOW);
    await service.delete(HH, skip!.id, NOW);
    expect(await service.list(HH)).toHaveLength(0);
  });

  it('reports NOT_FOUND for an unknown id', async () => {
    await expect(setup().service.delete(HH, 'nope', NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('cleanupExpired deletes only adjustments whose moment has passed', async () => {
    const { service } = setup();
    await service.create(HH, req('skip', '2026-10-28T09:00'), SCHEDULE, ON, NOW);
    await service.create(HH, req('skip', '2026-10-30T17:00'), SCHEDULE, ON, NOW);

    const later = resolveLocal('2026-10-29T00:00');
    expect(await service.listActive(HH, later)).toHaveLength(1);
    expect(await service.cleanupExpired(HH, later)).toBe(1);
    expect((await service.list(HH)).map((a) => a.localDateTime)).toEqual(['2026-10-30T17:00']);
  });

  it('deleteOrphanSkips removes skips of moments that left the schedule, keeps the rest (US6-5)', async () => {
    const { service } = setup();
    await service.create(HH, req('skip', '2026-10-28T09:00'), SCHEDULE, ON, NOW);
    await service.create(HH, req('skip', '2026-10-30T17:00'), SCHEDULE, ON, NOW);
    await service.create(HH, req('one-off', '2026-10-27T18:00'), SCHEDULE, ON, NOW);

    const removed = await service.deleteOrphanSkips(HH, [{ day: 'Friday', time: '17:00' }], NOW);
    expect(removed).toBe(1);
    expect((await service.list(HH)).map((a) => `${a.kind} ${a.localDateTime}`).sort()).toEqual([
      'one-off 2026-10-27T18:00',
      'skip 2026-10-30T17:00'
    ]);
  });
});

describe('AdjustmentService.adoptFromZonneplan (spec 003 US3)', () => {
  it('stores the Zonneplan-app end time as the manual moment, replacing an older one', async () => {
    const { service } = setup();
    await service.create(HH, req('one-off', '2026-10-29T12:00'), SCHEDULE, ON, NOW);
    const adopted = await service.adoptFromZonneplan(HH, '2026-10-30T08:00', new Date(NOW.getTime() + 60_000));

    expect(adopted).toMatchObject({ kind: 'one-off', localDateTime: '2026-10-30T08:00', origin: 'zonneplan', createdByDevice: 'zonneplan', createdByName: 'Zonneplan-app' });
    expect((await service.list(HH)).map((a) => `${a.localDateTime} ${a.origin}`)).toEqual(['2026-10-30T08:00 zonneplan']);
    expect(await service.listActive(HH, NOW)).toEqual([{ id: adopted.id, kind: 'one-off', localDateTime: '2026-10-30T08:00', origin: 'zonneplan' }]);
  });

  it('has no 15-minute check: a near end time is stored, the planner passes over it', async () => {
    const adopted = await setup().service.adoptFromZonneplan(HH, '2026-10-26T08:05', NOW);
    expect(adopted.localDateTime).toBe('2026-10-26T08:05');
  });

  it('a manual moment entered in this app reads as origin "app"', async () => {
    const { service } = setup();
    await service.create(HH, req('one-off', '2026-10-29T12:00'), SCHEDULE, ON, NOW);
    expect((await service.list(HH))[0].origin).toBe('app');
  });
});
