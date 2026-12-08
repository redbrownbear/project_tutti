import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createPool } from './lib/db/pool.js';
import { createFirebaseVerifier } from './lib/firebase.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 환경 변수가 필요해요.`);
  return value;
}

const projectId = required('FIREBASE_PROJECT_ID');
const databaseUrl = required('DATABASE_URL');
const port = Number(process.env.PORT ?? 8080);

const app = createApp({
  verifyIdToken: createFirebaseVerifier(projectId),
  db: createPool(databaseUrl),
});

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`api listening on :${info.port}`);
});
