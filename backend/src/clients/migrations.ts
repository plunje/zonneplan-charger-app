import { DatabaseSync } from 'node:sqlite';

/**
 * Schema migrations, applied in order on start (spec 004 FR-021, research §5). Append only:
 * never edit a released migration. Row-shape upgrades stay in the services (e.g. weekly schedule v1 → v2).
 */
export const MIGRATIONS: Array<(db: DatabaseSync) => void> = [
  // 1: generic entity table mirroring the Table Storage model
  (db) => {
    db.exec(`
      CREATE TABLE entities (
        table_name TEXT NOT NULL,
        partition_key TEXT NOT NULL,
        row_key TEXT NOT NULL,
        data TEXT NOT NULL,
        etag TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (table_name, partition_key, row_key)
      ) WITHOUT ROWID
    `);
  }
];

/** Current schema version; 0 for a new database */
export function schemaVersion(db: DatabaseSync): number {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT version FROM schema_version').get() as { version: number } | undefined;
  return row?.version ?? 0;
}

/** Apply every pending migration in one transaction; on failure nothing changes and the error names the migration */
export function runMigrations(db: DatabaseSync, migrations = MIGRATIONS): void {
  const from = schemaVersion(db);
  if (from >= migrations.length) return;

  db.exec('BEGIN IMMEDIATE');
  let current = from;
  try {
    for (; current < migrations.length; current++) {
      migrations[current](db);
    }
    db.exec('DELETE FROM schema_version');
    db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(migrations.length);
    db.exec('COMMIT');
  } catch (error: any) {
    db.exec('ROLLBACK');
    throw new Error(`Database migration ${current + 1} failed: ${error?.message ?? error}`);
  }
}
