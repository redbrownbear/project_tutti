// 로컬에서 로그인한 웹 · 관리자 화면을 띄워 보는 도구(클라우드 세션은 운영 주소에 못 닿는다).
// PGlite DB + 가짜 토큰(ok:<uid>) + 가짜 토스로 서버를 띄우고, apps/web · apps/admin을 같은 포트에서 준다.
// 실행: cd backend/api && npx tsx tests/local-web/server.mts [port]
// 브라우저는 tests/local-web/browser.mjs 의 routeFakes()로 Firebase · 토스 SDK를 가짜로 바꿔야 한다.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fakeToss, makeWorld } from '../fixtures.js';

const PORT = Number(process.argv[2] ?? 5173);
const ROOT = resolve(import.meta.dirname, '../../../../apps');
const t = fakeToss();
const w = await makeWorld({
  payments: { toss: t.toss, clientKey: 'test_ck_local' },
  jobsToken: 'local-jobs',
  liveKit: { url: 'ws://127.0.0.1:7880', apiKey: 'devkey', apiSecret: 'secret-secret-secret-secret-secret' },
});

// 보기 좋은 기본 데이터: 레슨 상품, 가능 시간, 다른 학생 주문 몇 개
const E = 'w-expert';
const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
const lesson = await w.call('POST', '/expert-services', E, {
  categoryId: vocal,
  kind: 'lesson',
  title: '보컬 레슨 60분',
  mediaType: 'other',
  priceKrw: 60000,
  lessonOptions: { offline: { priceKrw: 80000, location: '서초 연습실' }, online: { priceKrw: 60000 }, durationMin: 60, weekdays: [] },
});
if (lesson.status !== 201) console.warn('lesson service', lesson.status, await lesson.text());
await w.call('PATCH', '/experts/profile', E, { bio: '보컬 12년 차, 호흡과 발성을 기초부터 봐 드려요.' });
for (const uid of ['w-buyer', 'w-buyer2']) await w.call('GET', '/auth/me', uid);
await w.orderReady('w-buyer2', 'audio');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

const CONFIG = (adminWeb: boolean) => `window.APP_CONFIG = {
  firebase: { apiKey: "local", authDomain: "local", projectId: "local", appId: "local" },
  ${adminWeb ? 'firebaseAppName: "admin",' : ''}
  apiBaseUrl: "${`http://127.0.0.1:${PORT}/__api`}",
  business: { name: "로컬 테스트", ceo: "", bizNo: "", mailOrderNo: "", address: "", phone: "", email: "", privacyOfficer: "", hosting: "" },
};`;

async function file(path: string): Promise<Buffer | null> {
  try {
    if (!(await stat(path)).isFile()) return null;
    return await readFile(path);
  } catch {
    return null;
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  try {
    if (url.pathname.startsWith('/__api/')) {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const r = await w.app.request(url.pathname.slice('/__api'.length) + url.search, {
        method: req.method ?? 'GET',
        headers,
        ...(chunks.length ? { body: new Uint8Array(Buffer.concat(chunks)) } : {}),
      });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    // 개발용: 잡(자동 확정 · 정산 등)을 손으로 돌린다
    if (url.pathname === '/__jobs') {
      const r = await w.app.request('/jobs/orders', { method: 'POST', headers: { 'X-Jobs-Token': 'local-jobs' } });
      res.writeHead(r.status, { 'content-type': 'application/json' });
      res.end(await r.text());
      return;
    }
    const admin = url.pathname === '/admin' || url.pathname.startsWith('/admin/');
    const base = admin ? join(ROOT, 'admin') : join(ROOT, 'web');
    const rel = admin ? url.pathname.slice('/admin'.length) || '/' : url.pathname;
    if (rel === '/js/config.js') {
      res.writeHead(200, { 'content-type': MIME['.js']! });
      res.end(CONFIG(admin));
      return;
    }
    const p = normalize(join(base, rel));
    if (!p.startsWith(base)) throw new Error('bad path');
    const body = (await file(p)) ?? (extname(p) ? null : await file(join(base, 'index.html')));
    if (!body) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(p) || '.html'] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch (err) {
    console.error(err);
    res.writeHead(500).end(String(err));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`local web on http://127.0.0.1:${PORT} (users: w-buyer, w-buyer2, w-expert, w-admin)`));
