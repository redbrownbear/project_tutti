import type { SqlExecutor } from './db/migrate.js';

/** 운영 설정(app_settings) 한 값. 없으면 null — 정하지 않은 정책은 코드에 기본값을 두지 않는다. */
export async function getSetting<T = unknown>(db: SqlExecutor, key: string): Promise<T | null> {
  const row = (await db.query<{ value: T }>('select value from app_settings where key = $1', [key])).rows[0];
  return row ? row.value : null;
}
