import { openStore, EntityStore } from '../../src/clients/entity-store';

describe('EntityStore (SQLite, Table Storage semantics)', () => {
  let store: EntityStore;

  beforeEach(() => {
    store = openStore(':memory:');
  });

  afterEach(() => store.close());

  it('returns null for a missing row, and does not throw when deleting one', async () => {
    expect(await store.getEntity('HouseholdSchedules', 'hh', 'nope')).toBeNull();
    expect(await store.getEntityWithEtag('HouseholdSchedules', 'hh', 'nope')).toBeNull();
    await expect(store.deleteEntity('HouseholdSchedules', 'hh', 'nope')).resolves.toBeUndefined();
  });

  it('round-trips an entity with keys and an etag', async () => {
    await store.upsertEntity('HouseholdSchedules', { partitionKey: 'hh', rowKey: 'household', status: 'active', deviceCount: 2, ok: true });
    const row = await store.getEntity<any>('HouseholdSchedules', 'hh', 'household');
    expect(row).toMatchObject({ partitionKey: 'hh', rowKey: 'household', status: 'active', deviceCount: 2, ok: true });
    expect(typeof row.etag).toBe('string');
  });

  it('merges by default and replaces on request', async () => {
    await store.upsertEntity('DeviceTokens', { partitionKey: 'hh', rowKey: 'd1', a: 1, b: 2 });
    await store.upsertEntity('DeviceTokens', { partitionKey: 'hh', rowKey: 'd1', b: 3 });
    expect(await store.getEntity<any>('DeviceTokens', 'hh', 'd1')).toMatchObject({ a: 1, b: 3 });

    await store.upsertEntity('DeviceTokens', { partitionKey: 'hh', rowKey: 'd1', c: 4 }, 'Replace');
    const replaced = await store.getEntity<any>('DeviceTokens', 'hh', 'd1');
    expect(replaced.c).toBe(4);
    expect(replaced.a).toBeUndefined();
  });

  it('stores nested objects as JSON strings, like Table Storage did', async () => {
    await store.upsertEntity('DeviceTokens', { partitionKey: 'hh', rowKey: 'd1', metadata: { model: 'x' } });
    expect((await store.getEntity<any>('DeviceTokens', 'hh', 'd1')).metadata).toBe('{"model":"x"}');
  });

  it('lists a partition in row-key order, optionally by row-key prefix', async () => {
    for (const rowKey of ['weekly-schedule', 'adjustment:b', 'household', 'adjustment:a', 'zonneplan-link']) {
      await store.upsertEntity('HouseholdSchedules', { partitionKey: 'hh', rowKey });
    }
    await store.upsertEntity('HouseholdSchedules', { partitionKey: 'other', rowKey: 'adjustment:c' });

    const adjustments = await store.queryByPartitionKey('HouseholdSchedules', 'hh', { rowKeyPrefix: 'adjustment:' });
    expect(adjustments.map((r) => r.rowKey)).toEqual(['adjustment:a', 'adjustment:b']);
    expect((await store.queryByPartitionKey('HouseholdSchedules', 'hh')).length).toBe(5);
  });

  it('updates only when the etag still matches', async () => {
    await store.upsertEntity('HouseholdSchedules', { partitionKey: 'hh', rowKey: 'zonneplan-link', token: 'v1' });
    const first = await store.getEntityWithEtag<any>('HouseholdSchedules', 'hh', 'zonneplan-link');

    expect(await store.updateEntityIfMatch('HouseholdSchedules', { ...first!.entity, token: 'v2' }, first!.etag)).toBe(true);
    expect(await store.updateEntityIfMatch('HouseholdSchedules', { ...first!.entity, token: 'v3' }, first!.etag)).toBe(false);
    expect((await store.getEntity<any>('HouseholdSchedules', 'hh', 'zonneplan-link')).token).toBe('v2');
  });

  it('keeps tables apart', async () => {
    await store.upsertEntity('ChargerStatus', { partitionKey: 'hh', rowKey: 'x', v: 1 });
    await store.upsertEntity('DeviceTokens', { partitionKey: 'hh', rowKey: 'x', v: 2 });
    expect((await store.getEntity<any>('ChargerStatus', 'hh', 'x')).v).toBe(1);
    expect((await store.getEntity<any>('DeviceTokens', 'hh', 'x')).v).toBe(2);
  });
});
