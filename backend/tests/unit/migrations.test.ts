import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, runMigrations, schemaVersion } from '../../src/clients/migrations';

describe('schema migrations', () => {
  it('brings a new database to the latest version, and a second run changes nothing', () => {
    const db = new DatabaseSync(':memory:');
    runMigrations(db);
    expect(schemaVersion(db)).toBe(MIGRATIONS.length);
    runMigrations(db);
    expect(schemaVersion(db)).toBe(MIGRATIONS.length);
    db.close();
  });

  it('rolls back a failing migration and leaves the previous version in place', () => {
    const db = new DatabaseSync(':memory:');
    runMigrations(db);

    const failing = [
      ...MIGRATIONS,
      (d: DatabaseSync) => d.exec('CREATE TABLE half_done (x INTEGER)'),
      () => {
        throw new Error('boom');
      }
    ];
    expect(() => runMigrations(db, failing)).toThrow(`Database migration ${MIGRATIONS.length + 2} failed: boom`);
    expect(schemaVersion(db)).toBe(MIGRATIONS.length);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'half_done'").get()).toBeUndefined();
    db.close();
  });
});
