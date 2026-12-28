import { describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';

/**
 * 모든 경로 훑기: 로그인 없이 · 일반 회원으로 관리자 경로 · 남의 주문/제출물/파일에 접근하면 막히는지.
 * 새 경로를 붙이고 공개로 둘 거면 PUBLIC에 넣는다.
 */
const PUBLIC = new Set([
  'GET /auth/providers',
  'GET /categories',
  'GET /experts',
  'GET /experts/regions',
  'GET /experts/category-counts',
  'GET /faqs',
  'GET /health',
  // 페이플 결제창이 인증 결과를 바로 POST한다(로그인 없음 — 승인은 페이플 API 응답으로만 반영)
  'POST /payments/payple/result',
  'GET /healthz',
  'GET /market/notes',
  'GET /notes',
  'GET /policies/refund',
  'GET /policies/notes',
  'GET /policies/upload', // 얼굴 자동 모자이크 켬 · 끔 · 받는 파일 형식
  'GET /trade/status', // 거래 열림 여부(켬 · 끔 값 하나)
  'GET /schedules',
  'GET /schools',
]);
// 내 것만 지우는 경로(남의 id를 줘도 아무것도 지우지 않고 200)
const SELF_SCOPED = new Set(['DELETE /me/favorites/:expertId', 'DELETE /me/schedules/:id']);
const DUMMY = '00000000-0000-4000-8000-000000000001';

describe('경로 접근 권한', () => {
  it('로그인 없이는 공개 경로만, 관리자 경로는 일반 회원에게 403, 남의 주문 · 제출물 · 파일은 2xx 없음', async () => {
    const w = await makeWorld({ jobsToken: 'j' });
    const orderId = await w.orderReady('w-buyer');
    const mediaId = await w.upload('w-buyer');
    const sub = await w.call('POST', `/orders/${orderId}/submissions`, 'w-buyer', { mediaId });
    expect(sub.status).toBe(201);
    const subId = (await w.json(sub)).submission.id as string;
    await w.userId('intruder');

    const routes = (w.app as unknown as { routes: { method: string; path: string }[] }).routes;
    const seen = new Set<string>();
    const anonOpen: string[] = [];
    const adminOpen: string[] = [];
    const strangerOpen: string[] = [];
    for (const r of routes) {
      if (r.method === 'ALL' || r.method === 'OPTIONS') continue;
      const key = `${r.method} ${r.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const hasBody = !['GET', 'DELETE'].includes(r.method);
      const dummyPath = r.path.replace(/:[a-zA-Z]+(\{[^}]*\})?/g, DUMMY).replace('*', 'x');

      const anon = await w.call(r.method, dummyPath, undefined, hasBody ? {} : undefined);
      if (anon.status !== 401 && !PUBLIC.has(key) && !r.path.includes(':') && !r.path.endsWith('/webhook') && !r.path.startsWith('/auth/')) {
        anonOpen.push(`${anon.status} ${key}`);
      }
      if (r.path.includes(':') && anon.status < 300 && anon.status !== 401) anonOpen.push(`${anon.status} ${key}`);

      if (r.path.startsWith('/admin')) {
        const res = await w.call(r.method, dummyPath, 'w-buyer2', hasBody ? {} : undefined);
        if (res.status !== 403) adminOpen.push(`${res.status} ${key}`);
        continue;
      }
      if (r.path.startsWith('/jobs') || !r.path.includes(':')) continue;
      let p = r.path;
      if (p.startsWith('/orders/')) p = p.replace(':id', orderId);
      else if (p.startsWith('/submissions/')) p = p.replace(':id', subId);
      else if (p.startsWith('/media/') || p.startsWith('/uploads/')) p = p.replace(':id', mediaId);
      p = p.replace(/:[a-zA-Z]+(\{[^}]*\})?/g, DUMMY).replace('*', 'x');
      const res = await w.call(r.method, p, 'intruder', hasBody ? {} : undefined);
      if (res.status < 300 && !SELF_SCOPED.has(key)) strangerOpen.push(`${res.status} ${key}`);
    }
    expect(seen.size).toBeGreaterThan(150);
    expect(anonOpen).toEqual([]);
    expect(adminOpen).toEqual([]);
    expect(strangerOpen).toEqual([]);
  }, 120_000);
});
