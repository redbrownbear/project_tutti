import type { SqlExecutor } from './migrate.js';

/** 요청 처리에 쓰는 DB. 여러 문장을 한꺼번에 반영해야 할 때는 transaction 안에서 tx로 실행한다. */
export type Db = SqlExecutor & {
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
};
