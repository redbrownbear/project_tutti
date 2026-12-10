import type { SqlExecutor } from './db/migrate.js';

/** 운영 설정(app_settings) 한 값. 없으면 null — 정하지 않은 정책은 코드에 기본값을 두지 않는다. */
export async function getSetting<T = unknown>(db: SqlExecutor, key: string): Promise<T | null> {
  const row = (await db.query<{ value: T }>('select value from app_settings where key = $1', [key])).rows[0];
  return row ? row.value : null;
}

/**
 * 운영 설정 여러 개를 한 번에 읽는다(쿼리 1번). 없는 키는 null — getSetting과 같은 규칙.
 * 한 요청에서 여러 정책값을 쓸 때 왕복을 줄이려고 쓴다.
 */
export async function getSettings<K extends string>(db: SqlExecutor, keys: readonly K[]): Promise<Record<K, unknown>> {
  const { rows } = await db.query<{ key: string; value: unknown }>('select key, value from app_settings where key = any($1)', [
    [...keys],
  ]);
  const found = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(keys.map((k) => [k, found.has(k) ? found.get(k) : null])) as Record<K, unknown>;
}
