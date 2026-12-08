import { EntityStore } from '../../src/clients/entity-store';

/**
 * In-memory stand-in for EntityStore with real ETag semantics, so services can be tested
 * without a database file. Supports the rowKeyPrefix option used for adjustment rows.
 */
export class FakeTable {
  private rows = new Map<string, { entity: any; etag: string }>();
  private etagCounter = 0;

  private key(table: string, pk: string, rk: string) {
    return `${table}|${pk}|${rk}`;
  }

  private nextEtag() {
    return `W/"${++this.etagCounter}"`;
  }

  /** Direct access for arranging/asserting test state */
  get(table: string, pk: string, rk: string): any {
    return this.rows.get(this.key(table, pk, rk))?.entity ?? null;
  }

  set(table: string, entity: any): void {
    this.rows.set(this.key(table, entity.partitionKey, entity.rowKey), { entity: { ...entity }, etag: this.nextEtag() });
  }

  asClient(): EntityStore {
    return this as unknown as EntityStore;
  }

  async getEntity(table: string, pk: string, rk: string) {
    const row = this.rows.get(this.key(table, pk, rk));
    return row ? { ...row.entity, etag: row.etag } : null;
  }

  async getEntityWithEtag(table: string, pk: string, rk: string) {
    const row = this.rows.get(this.key(table, pk, rk));
    return row ? { entity: { ...row.entity }, etag: row.etag } : null;
  }

  async updateEntityIfMatch(table: string, entity: any, etag: string) {
    const key = this.key(table, entity.partitionKey, entity.rowKey);
    const row = this.rows.get(key);
    if (!row || row.etag !== etag) return false;
    this.rows.set(key, { entity: { ...entity }, etag: this.nextEtag() });
    return true;
  }

  async upsertEntity(table: string, entity: any, mode: 'Merge' | 'Replace' = 'Merge') {
    const key = this.key(table, entity.partitionKey, entity.rowKey);
    const existing = this.rows.get(key)?.entity;
    const next = mode === 'Merge' && existing ? { ...existing, ...entity } : { ...entity };
    this.rows.set(key, { entity: next, etag: this.nextEtag() });
  }

  async deleteEntity(table: string, pk: string, rk: string) {
    this.rows.delete(this.key(table, pk, rk));
  }

  async queryByPartitionKey(table: string, pk: string, options: { rowKeyPrefix?: string } = {}) {
    return [...this.rows.entries()]
      .filter(([key]) => key.startsWith(`${table}|${pk}|`))
      .map(([, row]) => ({ ...row.entity, etag: row.etag }))
      .filter((e) => !options.rowKeyPrefix || e.rowKey.startsWith(options.rowKeyPrefix))
      .sort((a, b) => (a.rowKey < b.rowKey ? -1 : a.rowKey > b.rowKey ? 1 : 0));
  }
}
