import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createFirebaseVerifier } from './firebase.js';

const projectId = process.env.FIREBASE_PROJECT_ID;
if (!projectId) {
  throw new Error('FIREBASE_PROJECT_ID 환경 변수가 필요해요.');
}

const port = Number(process.env.PORT ?? 8080);
const app = createApp({ verifyIdToken: createFirebaseVerifier(projectId) });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`tutti-api listening on :${info.port}`);
});
