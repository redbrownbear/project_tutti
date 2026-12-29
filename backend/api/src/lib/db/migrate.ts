import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 마이그레이션을 실행할 DB 연결. 테스트는 PGlite, 운영은 pg 연결을 이 모양에 맞춰 넘긴다. */
export type SqlExecutor = {
  /** 여러 문장을 그대로 실행한다. */
  exec(sql: string): Promise<unknown>;
  /** 한 문장을 매개변수와 함께 실행하고 행을 돌려준다. */
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

export type Migration = { name: string; sql: string };

export const defaultMigrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../database/migrations',
);

/** `NNNN_이름.sql` 파일을 이름 순서대로 읽는다. */
export async function loadMigrations(dir = defaultMigrationsDir): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  return Promise.all(
    files.map(async (name) => ({ name, sql: await readFile(path.join(dir, name), 'utf8') })),
  );
}

/** 마이그레이션 잠금 번호(아무 수나 하나로 정해 쓴다) */
const MIGRATION_LOCK = 70_417_001;

/**
 * 아직 적용하지 않은 마이그레이션을 차례로 적용한다. 파일마다 트랜잭션 하나라
 * 중간에 실패하면 그 파일은 통째로 되돌아가고 다음 실행 때 다시 시도한다.
 * db는 연결 하나여야 한다(풀이면 begin과 commit이 다른 연결로 갈 수 있다 → createPool의 session으로 넘긴다).
 * 서버가 두 대 같이 켜져도 한 대씩 하도록 잠근다 — 나중 서버는 기다렸다가 이미 적용된 것을 보고 넘어간다.
 */
export async function applyMigrations(db: SqlExecutor, migrations: Migration[]): Promise<string[]> {
  await db.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
  try {
    return await applyPending(db, migrations);
  } finally {
    await db.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]);
  }
}

async function applyPending(db: SqlExecutor, migrations: Migration[]): Promise<string[]> {
  await db.exec(`
    create table if not exists schema_migrations (
      name        text primary key,
      applied_at  timestamptz not null default now()
    )
  `);
  const done = new Set(
    (await db.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name),
  );
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.name)) continue;
    await db.exec('begin');
    try {
      await db.exec('set local statement_timeout = 0'); // 큰 표를 고치는 파일은 오래 걸려도 끝까지
      await db.exec(m.sql);
      await db.query('insert into schema_migrations (name) values ($1)', [m.name]);
      await db.exec('commit');
    } catch (err) {
      await db.exec('rollback');
      throw new Error(`migration ${m.name} failed: ${(err as Error).message}`, { cause: err });
    }
    applied.push(m.name);
  }
  return applied;
}
