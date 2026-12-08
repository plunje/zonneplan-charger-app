import { WeeklyScheduleService } from '../../src/services/weekly-schedule-service';
import { FakeTable } from './fake-table';
import { resolveLocal } from '../../src/planning/local-time';

const HH = 'hash-abc';
const NOW = new Date('2026-10-26T12:00:00Z');
const TABLE = 'HouseholdSchedules';

const v1Row = (schedule: Record<string, string>) => ({
  partitionKey: HH,
  rowKey: 'schedule',
  scheduleJson: JSON.stringify(schedule),
  lastModifiedBy: 'device-1',
  lastModifiedAt: '2026-08-04T10:00:00.000Z'
});

describe('WeeklyScheduleService.get (migration, FR-009)', () => {
  it('converts the spec 001 schedule: one moment per day with a time, none for skip days', async () => {
    const table = new FakeTable();
    const old = v1Row({
      Monday: '07:15',
      Tuesday: 'skip',
      Wednesday: '09:00',
      Thursday: 'skip',
      Friday: 'skip',
      Saturday: '10:30',
      Sunday: 'skip'
    });
    table.set(TABLE, old);

    const result = await new WeeklyScheduleService(table.asClient()).get(HH, NOW);

    expect(result.moments).toEqual([
      { day: 'Monday', time: '07:15' },
      { day: 'Wednesday', time: '09:00' },
      { day: 'Saturday', time: '10:30' }
    ]);
    expect(result).toMatchObject({ autoPlanningEnabled: true, lastModifiedBy: 'migration' });
    expect(table.get(TABLE, HH, 'weekly-schedule')).not.toBeNull();
    expect(table.get(TABLE, HH, 'schedule')).toEqual(old); // old row untouched
  });

  it("uses spec 001's defaults when there is no schedule at all", async () => {
    const result = await new WeeklyScheduleService(new FakeTable().asClient()).get(HH, NOW);
    expect(result.moments).toEqual([
      { day: 'Monday', time: '07:00' },
      { day: 'Wednesday', time: '09:00' },
      { day: 'Friday', time: '17:00' }
    ]);
  });

  it('returns an existing weekly schedule as stored, without migrating again', async () => {
    const table = new FakeTable();
    const service = new WeeklyScheduleService(table.asClient());
    await service.update(HH, 'device-2', [{ day: 'Tuesday', time: '08:15' }], false, undefined, NOW);
    table.set(TABLE, v1Row({ Monday: '07:00' }));

    const result = await service.get(HH, NOW);
    expect(result).toMatchObject({ moments: [{ day: 'Tuesday', time: '08:15' }], autoPlanningEnabled: false, lastModifiedBy: 'device-2' });
  });
});

describe('WeeklyScheduleService.update', () => {
  it('removes duplicates and sorts by weekday then time', async () => {
    const service = new WeeklyScheduleService(new FakeTable().asClient());
    const result = await service.update(
      HH,
      'device-1',
      [
        { day: 'Monday', time: '17:30' },
        { day: 'Sunday', time: '10:00' },
        { day: 'Monday', time: '07:00' },
        { day: 'Monday', time: '17:30' }
      ],
      true,
      undefined,
      NOW
    );
    expect(result.moments).toEqual([
      { day: 'Monday', time: '07:00' },
      { day: 'Monday', time: '17:30' },
      { day: 'Sunday', time: '10:00' }
    ]);
  });

  it('accepts an empty schedule', async () => {
    const result = await new WeeklyScheduleService(new FakeTable().asClient()).update(HH, 'd', [], true, undefined, NOW);
    expect(result.moments).toEqual([]);
  });

  it.each([
    [[{ day: 'Funday', time: '07:00' }]],
    [[{ day: 'Monday', time: '24:00' }]],
    [[{ day: 'Monday', time: '7:00' }]],
    [Array.from({ length: 51 }, (_, i) => ({ day: 'Monday', time: `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}` }))],
    ['not-an-array']
  ])('rejects invalid input %#', async (moments) => {
    const service = new WeeklyScheduleService(new FakeTable().asClient());
    await expect(service.update(HH, 'd', moments, true, undefined, NOW)).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('reports a conflict with the current version when expectedLastModifiedAt is stale', async () => {
    const service = new WeeklyScheduleService(new FakeTable().asClient());
    await service.update(HH, 'device-1', [{ day: 'Monday', time: '07:00' }], true, undefined, NOW);

    await expect(
      service.update(HH, 'device-2', [], true, '2026-01-01T00:00:00.000Z', NOW)
    ).rejects.toMatchObject({ code: 'CONFLICT', current: { lastModifiedBy: 'device-1' } });
  });
});

describe('WeeklyScheduleService.nextMoment', () => {
  it('returns the first upcoming occurrence', () => {
    const next = WeeklyScheduleService.nextMoment(
      { moments: [{ day: 'Wednesday', time: '09:00' }], autoPlanningEnabled: true, lastModifiedBy: 'x', lastModifiedAt: 'x' },
      resolveLocal('2026-10-26T08:00')
    );
    expect(next).toEqual({ localDateTime: '2026-10-28T09:00', at: '2026-10-28T08:00:00.000Z' });
  });
});
