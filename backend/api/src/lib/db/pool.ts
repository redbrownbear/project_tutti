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

export type PoolDb = Db & {
  /** 연결 하나를 빌려 끝까지 그 연결로만 실행한다(마이그레이션 · 잠금처럼 연결에 붙는 일) */
  session<T>(fn: (conn: SqlExecutor) => Promise<T>): Promise<T>;
  end(): Promise<void>;
};

/** 빈 연결이 이만큼 안 나오면 기다리지 않고 오류로 돌려준다. DB가 막혔을 때 요청이 끝없이 쌓이지 않게 */
const CONNECT_TIMEOUT_MS = 10_000;
/** 한 문장이 이보다 오래 걸리면 DB가 끊는다. 요청은 이미 포기했는데 조회만 남아 연결(5개)을 잡고 있지 않게 */
const STATEMENT_TIMEOUT_MS = 60_000;

/**
 * 조회를 기계어로 미리 바꾸는 기능(JIT)을 끈다. 예상 비용만 보고 켜지는데, 바꾸는 데만 0.3~0.5초가 들어
 * 몇십 ms면 끝날 우리 조회(관리자 통계 등)가 오히려 느려진다(2026-12-29 주문 10만 건으로 잼).
 */
const SESSION_OPTIONS = '-c jit=off';

/** 요청 처리용 연결 풀. 트랜잭션은 연결 하나를 빌려 그 안에서만 실행한다. */
export function createPool(connectionString: string): PoolDb {
  const pool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: CONNECT_TIMEOUT_MS, statement_timeout: STATEMENT_TIMEOUT_MS, options: SESSION_OPTIONS });
  // 쉬고 있던 연결이 끊기면(DB 점검 · 재시작) 여기로 온다. 받는 곳이 없으면 Node가 서버를 통째로 끈다. 풀은 알아서 새 연결을 만든다
  pool.on('error', (err) => console.error('idle db connection lost', err.message));

  async function session<T>(fn: (conn: SqlExecutor) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let broken: Error | undefined;
    // 빌려 쓰는 동안 끊기면 다시 풀에 넣지 않고 버린다
    const onError = (err: Error) => (broken = err);
    client.on('error', onError);
    try {
      return await fn(executor(client));
    } finally {
      client.off('error', onError);
      client.release(broken);
    }
  }

  return {
    ...executor(pool),
    session,
    transaction: (fn) =>
      session(async (tx) => {
        await tx.exec('begin');
        try {
          const result = await fn(tx);
          await tx.exec('commit');
          return result;
        } catch (err) {
          // 되돌리기까지 실패하는 건 연결이 끊겼을 때다(그러면 DB가 알아서 되돌린다). 원래 오류를 가리지 않는다
          await tx.exec('rollback').catch((e: Error) => console.error('rollback failed', e.message));
          throw err;
        }
      }),
    end: () => pool.end(),
  };
}
