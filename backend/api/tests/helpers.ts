import { PGlite } from '@electric-sql/pglite';
import { applyMigrations, loadMigrations } from '../src/lib/db/migrate.js';

/**
 * 마이그레이션을 모두 적용한 PC 안 Postgres.
 * 주문 전에 고객정보를 확인하는 정책(0102, 기본 켬)은 끈다 — 주문을 만드는 테스트가 대부분이라서. 막힘은 customer-required.test.ts가 켜서 본다
 */
export async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  await applyMigrations(db, await loadMigrations());
  await db.query(`update app_settings set value = 'false' where key = 'customer_info_required'`);
  return db;
}
