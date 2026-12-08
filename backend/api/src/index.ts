import { serve } from '@hono/node-server';
import { createApp } from './app.js';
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

const app = createApp({
  verifyIdToken: createFirebaseVerifier(projectId),
  db: createPool(databaseUrl),
  storage: bucket ? createGcsStorage(projectId, bucket) : undefined,
});

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`api listening on :${info.port}`);
});
