import pg from 'pg';
import type { SqlExecutor } from './migrate.js';
import type { Db } from './types.js';

function executor(client: pg.Pool | pg.PoolClient): SqlExecutor {
  return {
    exec: (sql) => client.query(sql),
    query: async <T>(sql: string, params?: unknown[]) => {
      const res = await client.query(sql, params);
      return { rows: res.rows as T[] };
    },
  };
}

/** 요청 처리용 연결 풀. 트랜잭션은 연결 하나를 빌려 그 안에서만 실행한다. */
export function createPool(connectionString: string): Db & { end(): Promise<void> } {
  const pool = new pg.Pool({ connectionString, max: 5 });
  return {
    ...executor(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await fn(executor(client));
        await client.query('commit');
        return result;
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
    },
    end: () => pool.end(),
  };
}
