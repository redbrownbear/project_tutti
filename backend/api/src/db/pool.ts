import pg from 'pg';
import type { SqlExecutor } from './migrate.js';

/**
 * 요청 처리용 연결 풀. 한 문장씩만 실행한다 — 여러 문장을 묶는 트랜잭션은
 * 풀에서 연결 하나를 빌려 써야 해서 여기서 다루지 않는다.
 */
export function createPool(connectionString: string): SqlExecutor & { end(): Promise<void> } {
  const pool = new pg.Pool({ connectionString, max: 5 });
  return {
    exec: (sql) => pool.query(sql),
    query: async <T>(sql: string, params?: unknown[]) => {
      const res = await pool.query(sql, params);
      return { rows: res.rows as T[] };
    },
    end: () => pool.end(),
  };
}
