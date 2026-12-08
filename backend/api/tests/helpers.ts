import { PGlite } from '@electric-sql/pglite';
import { applyMigrations, loadMigrations } from '../src/lib/db/migrate.js';

/** 마이그레이션을 모두 적용한 PC 안 Postgres. */
export async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  await applyMigrations(db, await loadMigrations());
  return db;
}
