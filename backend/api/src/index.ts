import { serve } from '@hono/node-server';
import { createApp, defaultCorsOrigins } from './app.js';
import { applyMigrations, loadMigrations } from './lib/db/migrate.js';
import { createPool } from './lib/db/pool.js';
import { createFirebaseVerifier } from './lib/firebase.js';
import { createGcsStorage } from './lib/storage.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 환경 변수가 필요해요.`);
  return value;
}

const projectId = required('FIREBASE_PROJECT_ID');
const databaseUrl = required('DATABASE_URL');
// 버킷을 만들기 전에는 비워 둔다 — 파일 API만 503, 나머지는 그대로 돈다
const bucket = process.env.GCS_BUCKET;
const port = Number(process.env.PORT ?? 8080);

const db = createPool(databaseUrl);

// 개발 환경은 시작할 때 아직 적용하지 않은 마이그레이션을 적용한다(파일마다 트랜잭션 하나).
if (process.env.MIGRATE_ON_START === '1') {
  const applied = await applyMigrations(db, await loadMigrations());
  console.log(applied.length ? `migrations applied: ${applied.join(', ')}` : 'migrations up to date');
}

const app = createApp({
  verifyIdToken: createFirebaseVerifier(projectId),
  db,
  storage: bucket ? createGcsStorage(projectId, bucket) : undefined,
  corsOrigins: [
    ...defaultCorsOrigins,
    ...(process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean),
  ],
});

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`api listening on :${info.port}`);
});
