// 얼굴 모자이크 처리기(Cloud Run Job). API가 업로드 완료 때 깨우고, Cloud Scheduler가 주기적으로도 깨운다.
// 대기 작업이 없을 때까지 처리하고 끝난다.
import { randomUUID } from 'node:crypto';
import { rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { createPool } from '../lib/db/pool.js';
import { blurFaces, compressVideo } from './faceBlur.js';
import { drainJobs } from './jobs.js';
import { YuNet } from './yunet.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 환경 변수가 필요해요.`);
  return value;
}

const projectId = required('FIREBASE_PROJECT_ID');
const db = createPool(required('DATABASE_URL'));
const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
const bucket = getStorage(app).bucket(required('GCS_BUCKET'));
const detector = await YuNet.load();

const done = await drainJobs({
  db,
  async inputUrl(path) {
    const [url] = await bucket.file(path).getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 6 * 3600 * 1000 });
    return url;
  },
  async upload(local, path, contentType) {
    await bucket.upload(local, { destination: path, contentType, resumable: true });
    return (await stat(local)).size;
  },
  async delete(path) {
    await bucket.file(path).delete({ ignoreNotFound: true });
  },
  blur: (input, output, onProgress) => blurFaces(input, output, detector, { onProgress }),
  compress: (input, output, maxShort, onProgress) => compressVideo(input, output, maxShort, { onProgress }),
  tmpFile: () => join(process.env.WORK_DIR ?? tmpdir(), `${randomUUID()}.mp4`),
  removeTmp: (f) => rm(f, { force: true }),
});
console.log(`media jobs processed: ${done}`);
await db.end();
