import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrations';

/** Logical tables; one SQLite table holds them all, keyed like Azure Table Storage was (data-model.md) */
export type TableName = 'HouseholdSchedules' | 'ChargerStatus' | 'DeviceTokens' | 'InstanceSettings';

/** A stored row: partition + row key, plus whatever properties the model adds */
export interface StoredEntity {
  partitionKey: string;
  rowKey: string;
  etag?: string;
  [key: string]: unknown;
}

/** Nested objects/arrays (e.g. metadata) are saved as JSON strings, exactly as Table Storage required, so row mappers read them back unchanged */
export function toStorableEntity<T extends StoredEntity>(entity: T): T {
  const storable: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entity)) {
    storable[key] = value !== null && typeof value === 'object' && !(value instanceof Date) ? JSON.stringify(value) : value;
  }
  return storable as T;
}

interface Row {
  partition_key: string;
  row_key: string;
  data: string;
  etag: string;
}

/** Properties that live in their own columns, not in the JSON data */
function dataOf(entity: StoredEntity): string {
  const { partitionKey: _pk, rowKey: _rk, etag: _etag, ...rest } = toStorableEntity(entity);
  return JSON.stringify(rest);
}

function fromRow<T>(row: Row): T {
  return { ...JSON.parse(row.data), partitionKey: row.partition_key, rowKey: row.row_key, etag: row.etag } as T;
}

/**
 * Entity storage on SQLite with the same operations and ETag semantics the services used on Table Storage
 * (spec 004, research §4). Synchronous under the hood; async signatures keep the services unchanged.
 */
export class EntityStore {
  constructor(private db: DatabaseSync) {}

  /** Get entity, or null when it does not exist */
  async getEntity<T extends StoredEntity>(tableName: TableName, partitionKey: string, rowKey: string): Promise<T | null> {
    const row = this.db
      .prepare('SELECT partition_key, row_key, data, etag FROM entities WHERE table_name = ? AND partition_key = ? AND row_key = ?')
      .get(tableName, partitionKey, rowKey) as Row | undefined;
    return row ? fromRow<T>(row) : null;
  }

  /** Get entity plus its ETag, for optimistic-concurrency updates (e.g. rotating Zonneplan refresh tokens) */
  async getEntityWithEtag<T extends StoredEntity>(
    tableName: TableName,
    partitionKey: string,
    rowKey: string
  ): Promise<{ entity: T; etag: string } | null> {
    const entity = await this.getEntity<T>(tableName, partitionKey, rowKey);
    return entity ? { entity, etag: entity.etag as string } : null;
  }

  /** Replace entity only if it still has the given ETag. Returns false when someone else changed it first */
  async updateEntityIfMatch<T extends StoredEntity>(tableName: TableName, entity: T, etag: string): Promise<boolean> {
    const result = this.db
      .prepare('UPDATE entities SET data = ?, etag = ?, updated_at = ? WHERE table_name = ? AND partition_key = ? AND row_key = ? AND etag = ?')
      .run(dataOf(entity), randomUUID(), new Date().toISOString(), tableName, entity.partitionKey, entity.rowKey, etag);
    return Number(result.changes) === 1;
  }

  /** Create or update entity; Merge keeps stored properties the new entity does not mention */
  async upsertEntity<T extends StoredEntity>(tableName: TableName, entity: T, mode: 'Merge' | 'Replace' = 'Merge'): Promise<void> {
    let data = dataOf(entity);
    if (mode === 'Merge') {
      const existing = this.db
        .prepare('SELECT data FROM entities WHERE table_name = ? AND partition_key = ? AND row_key = ?')
        .get(tableName, entity.partitionKey, entity.rowKey) as { data: string } | undefined;
      if (existing) data = JSON.stringify({ ...JSON.parse(existing.data), ...JSON.parse(data) });
    }
    this.db
      .prepare(
        `INSERT INTO entities (table_name, partition_key, row_key, data, etag, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (table_name, partition_key, row_key) DO UPDATE SET data = excluded.data, etag = excluded.etag, updated_at = excluded.updated_at`
      )
      .run(tableName, entity.partitionKey, entity.rowKey, data, randomUUID(), new Date().toISOString());
  }

  /** Delete entity; a missing one is not an error */
  async deleteEntity(tableName: TableName, partitionKey: string, rowKey: string): Promise<void> {
    this.db.prepare('DELETE FROM entities WHERE table_name = ? AND partition_key = ? AND row_key = ?').run(tableName, partitionKey, rowKey);
  }

  /** All entities of one partition in row-key order, optionally only row keys starting with a prefix */
  async queryByPartitionKey<T extends StoredEntity>(
    tableName: TableName,
    partitionKey: string,
    options: { rowKeyPrefix?: string } = {}
  ): Promise<T[]> {
    const prefix = options.rowKeyPrefix;
    const rows = (
      prefix
        ? this.db
            .prepare(
              'SELECT partition_key, row_key, data, etag FROM entities WHERE table_name = ? AND partition_key = ? AND row_key >= ? AND row_key < ? ORDER BY row_key'
            )
            .all(tableName, partitionKey, prefix, prefix + '\u{10FFFF}')
        : this.db
            .prepare('SELECT partition_key, row_key, data, etag FROM entities WHERE table_name = ? AND partition_key = ? ORDER BY row_key')
            .all(tableName, partitionKey)
    ) as unknown as Row[];
    return rows.map((row) => fromRow<T>(row));
  }

  /** Close the database file (on shutdown) */
  close(): void {
    this.db.close();
  }
}

/** Open (or create) the database file, bring its schema up to date and return the store. Throws when a migration fails */
export function openStore(filePath: string): EntityStore {
  const db = new DatabaseSync(filePath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  try {
    runMigrations(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return new EntityStore(db);
}
