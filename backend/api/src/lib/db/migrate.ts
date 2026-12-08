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

/**
 * 아직 적용하지 않은 마이그레이션을 차례로 적용한다. 파일마다 트랜잭션 하나라
 * 중간에 실패하면 그 파일은 통째로 되돌아가고 다음 실행 때 다시 시도한다.
 */
export async function applyMigrations(db: SqlExecutor, migrations: Migration[]): Promise<string[]> {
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
