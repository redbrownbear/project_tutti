// 로컬에서 로그인한 웹 · 관리자 화면을 띄워 보는 도구(클라우드 세션은 운영 주소에 못 닿는다).
// PGlite DB + 가짜 토큰(ok:<uid>) + 가짜 토스로 서버를 띄우고, apps/web · apps/admin을 같은 포트에서 준다.
// 실행: cd backend/api && npx tsx tests/local-web/server.mts [port]
//   WEB_DIST=1 이면 원본 대신 배포할 묶음(dist/hosting)을 준다 — 먼저 node scripts/build-hosting.mjs
//   REQUIRE_LOGIN=1 이면 개발 사이트처럼 로그인부터
// 브라우저는 tests/local-web/browser.mjs 의 routeFakes()로 Firebase · 토스 SDK를 가짜로 바꿔야 한다.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fakeToss, makeWorld } from '../fixtures.js';
import { createTestIdentityClient } from '../../src/modules/payouts/identity.js';
import type { IdentityClient } from '../../src/modules/payouts/identity.js';
import { createInicisIdentityClient } from '../../src/modules/payouts/inicis.js';
import { createTestTextClient } from '../../src/modules/texts/solapi.js';
import { seedCbcEncrypt } from '../../src/lib/seed.js';
import { seedRich } from './seed.mjs';

const PORT = Number(process.argv[2] ?? 5173);
const DIST = process.env.WEB_DIST === '1';
const ROOT = resolve(import.meta.dirname, DIST ? '../../../../dist' : '../../../../apps');
const t = fakeToss();
// LOCAL_INICIS=1 이면 본인인증을 이니시스 창 방식으로(창은 브라우저 도구가 sa.inicis.com을 가로채 흉내 낸다. 늘 '김선생'으로 인증됨)
const seedKey = Buffer.from('0123456789abcdef');
const seedIv = 'local-seed-iv-16';
const lock = (v: string) => seedCbcEncrypt(seedKey, Buffer.from(seedIv), Buffer.from(v)).toString('base64');
let lastTx = '';
const inicis = createInicisIdentityClient(
  { mid: 'LOCALMID00', apiKey: 'local', seedIv, returnUrl: `http://127.0.0.1:${PORT}/__api/settlements/identity/return` },
  (async () => new Response(JSON.stringify({ resultCode: '0000', txId: 'LOCALTX', mTxId: lastTx, userName: lock('김선생'), userBirthday: lock('19850302') }))) as unknown as typeof fetch,
);
const identity: IdentityClient =
  process.env.LOCAL_INICIS === '1' ? { ...inicis, start: (uid, id) => ((lastTx = id), inicis.start(uid, id)) } : createTestIdentityClient();
const w = await makeWorld({
  payments: { toss: t.toss, clientKey: 'test_ck_local' },
  // 가짜 은행: 접수만 하고, 조회하면 성공
  bankPayout: { accountKey: Buffer.alloc(32, 7), identity, webBaseUrl: `http://127.0.0.1:${PORT}`, transfer: { name: 'local', send: async () => ({ state: 'pending' as const }), lookup: async () => ({ state: 'success' as const, bankRef: 'LOCAL' }) } },
  jobsToken: 'local-jobs',
  texts: { client: createTestTextClient(), webBaseUrl: `http://127.0.0.1:${PORT}`, testNumbersOnly: true },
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
// 악보마켓: 판매 중 악보 하나(맛보기 1쪽) + 확인된 대표 경력 한 줄
{
  const note = (await w.json(await w.call('POST', '/notes', E, { categoryId: vocal, title: '헨델 울게 하소서', composer: 'G. F. Handel', priceKrw: 12000, previewPages: [1], copyrightConfirmed: true }))).note.id;
  for (const pg of [1, 2]) await w.call('PUT', `/notes/${note}/pages/${pg}`, E, { fileId: await w.upload(E, { purpose: 'note_page', fileName: 'p.jpg', mimeType: 'image/jpeg' }) });
  await w.call('POST', `/notes/${note}/submit`, E);
  await w.call('POST', `/admin/notes/${note}/approve`, 'w-admin', {});
  await w.call('PUT', `/notes/${note}/market`, E, { tagline: '숨 쉬는 자리까지 표시했어요', includes: ['호흡', '프레이징'] });
  await w.call('PATCH', '/experts/profile', E, { careerLine: '서울시향 객원 수석' });
  await w.call('POST', `/admin/experts/${w.expertId}/career-line`, 'w-admin', { action: 'verify', careerLine: '서울시향 객원 수석' });
}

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
  requireLogin: ${process.env.REQUIRE_LOGIN === '1'},
  apiBaseUrl: "${`http://127.0.0.1:${PORT}/__api`}",
  business: { name: "로컬 테스트", ceo: "", bizNo: "", mailOrderNo: "", address: "", phone: "", email: "", privacyOfficer: "", hosting: "" },
};`;

const stored = new Map<string, { body: Buffer; type: string }>();
// 선생님 여럿 · 상태별 주문(seed.mts). 화면 확인용이라 실패해도 서버는 뜬다
await seedRich(w, stored).catch((err) => console.warn('[seed] 멈춤', err));

// 자체 정산 지급 화면용: 지급 대상 정산 두 건(w-expert)
for (const [i, net] of [20000, 34000].entries()) {
  const { order } = await w.json(await w.call('POST', '/orders', `w-payout${i}`, { serviceId: w.services.audio }));
  if (order)
    await w.db.query(
      `insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw, status, payable_at) select id, expert_id, $2, 10000, $3, 'payable', now() from orders where id = $1`,
      [order.id, net + 10000, net],
    );
}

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
      headers.delete('accept-encoding'); // 아래에서 답을 글자로 고치므로 압축하지 않은 답을 받는다
      const r = await w.app.request(url.pathname.slice('/__api'.length) + url.search, {
        method: req.method ?? 'GET',
        headers,
        ...(chunks.length ? { body: new Uint8Array(Buffer.concat(chunks)) } : {}),
      });
      // 메모리 저장소 주소(memory://)를 이 서버 주소로 바꿔 브라우저에서 실제로 올리고 볼 수 있게 한다
      const mem = (v: string) => v.replaceAll(/memory:\/\/(?:upload|download)\//g, `http://127.0.0.1:${PORT}/__storage/`);
      const out = Buffer.from(await r.arrayBuffer());
      const isJson = (r.headers.get('content-type') ?? '').includes('json');
      res.writeHead(r.status, Object.fromEntries([...r.headers].filter(([k]) => k !== 'content-length').map(([k, v]) => [k, k === 'location' ? mem(v) : v])));
      res.end(isJson ? mem(out.toString('utf8')) : out);
      return;
    }
    if (url.pathname.startsWith('/__storage/')) {
      const path = decodeURIComponent(url.pathname.slice('/__storage/'.length));
      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const body = Buffer.concat(chunks);
        const type = String(req.headers['content-type'] ?? 'application/octet-stream');
        w.storage.put(path, body.length, type, body);
        stored.set(path, { body, type });
        res.writeHead(200).end();
        return;
      }
      // 서버가 직접 만든 파일(악보 맛보기 이미지 · 묶은 PDF)은 메모리 저장소에서 읽는다
      const made = stored.has(path) ? null : await w.storage.read(path).then((body) => ({ body, type: path.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg' }), () => null);
      const f = stored.get(path) ?? made;
      if (!f) {
        res.writeHead(404).end('not found');
        return;
      }
      // 실제 저장소의 내려받기 주소처럼 PDF는 파일로 저장하게 한다
      res.writeHead(200, { 'content-type': f.type, ...(f.type === 'application/pdf' ? { 'content-disposition': 'attachment; filename="score.pdf"' } : {}) });
      res.end(f.body);
      return;
    }
    // 개발용: 얼굴 모자이크 처리기가 끝낸 것처럼 둔다(로컬에는 처리기가 없다). 올린 원본이 그대로 「가린 영상」이 된다
    if (url.pathname === '/__blur-done') {
      const r = await w.db.query(`update media_files set status = 'uploaded', uploaded_at = now() where face_blur and status = 'processing' returning id`);
      await w.db.query(`delete from media_jobs where kind = 'face_blur'`);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ done: r.rows.length }));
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
    const base = DIST ? join(ROOT, admin ? 'hosting/admin' : 'hosting') : join(ROOT, admin ? 'admin' : 'web');
    const rel = admin ? url.pathname.slice('/admin'.length) || '/' : url.pathname;
    if (rel === '/js/config.js') {
      res.writeHead(200, { 'content-type': MIME['.js']! });
      res.end(CONFIG(admin));
      return;
    }
    const p = normalize(join(base, rel));
    if (!p.startsWith(base)) throw new Error('bad path');
    let body = (await file(p)) ?? (extname(p) ? null : await file(join(base, 'index.html')));
    // 묶음은 설정이 index.html 안에 있어, 그 바로 뒤에서 로컬 값으로 덮는다
    if (DIST && body && (!extname(p) || p.endsWith('.html')))
      body = Buffer.from(body.toString('utf8').replace(/(<script data-config>[\s\S]*?<\/script>)/, (m) => `${m}<script>${CONFIG(admin)}</script>`));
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
