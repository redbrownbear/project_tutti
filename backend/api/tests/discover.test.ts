// 웹 v4 홈 · 검색 · 선생님 프로필(큰 분류 · 장르 · 목표 · 큐레이션 · 맞춤 추천 · 프로필 항목 · 취미 가격)
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { fakeVerify } from './fixtures.js';
import { freshDb } from './helpers.js';

let db: PGlite;
let app: ReturnType<typeof createApp>;
const cat: Record<string, string> = {};

beforeAll(async () => {
  db = await freshDb();
  app = createApp({ verifyIdToken: fakeVerify, db });
  const { rows } = await db.query<{ id: string; slug: string }>('select id, slug from categories');
  for (const r of rows) cat[r.slug] = r.id;
});

function call(method: string, path: string, uid?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (uid) headers.Authorization = `Bearer ok:${uid}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.request(path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
async function json<T = Record<string, any>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}
async function approvedExpert(uid: string, slugs: string[], extra: Record<string, unknown> = {}) {
  const res = await call('POST', '/experts/profile', uid, { displayName: uid, headline: `${uid} 소개`, categoryIds: slugs.map((s) => cat[s]) });
  const { profile } = await json<{ profile: { id: string } }>(res);
  if (Object.keys(extra).length) {
    const r = await call('PATCH', '/experts/profile', uid, extra);
    if (r.status !== 200) throw new Error(`patch ${r.status} ${await r.text()}`);
  }
  await db.query(`update expert_profiles set status = 'approved', reviewed_at = now() where user_id = $1`, [profile.id]);
  return profile.id;
}
const ids = (r: { experts: { id: string }[] }) => r.experts.map((e) => e.id);

describe('큰 분류 · 장르', () => {
  it('five top categories in order, dance · ceo off, consult soon', async () => {
    const { categories } = await json<{ categories: { slug: string; parentId: string | null; isOpen: boolean; genre: string | null; name: string }[] }>(await call('GET', '/categories'));
    const top = categories.filter((c) => !c.parentId);
    expect(top.map((c) => c.name)).toEqual(['음악', '체육', '아나운서', '연기', '입시컨설팅']);
    expect(top.find((c) => c.slug === 'consult')?.isOpen).toBe(false);
    const gugak = categories.filter((c) => c.genre === 'gugak').map((c) => c.name);
    expect(gugak).toEqual(['가야금', '거문고', '해금', '아쟁', '대금', '피리', '단소', '판소리', '민요', '정가', '장구', '북']);
    expect(categories.find((c) => c.slug === 'music-piano')?.genre).toBe('classical');
    expect(categories.filter((c) => c.genre === 'classical')).toHaveLength(23);
    expect(categories.filter((c) => c.genre === 'popular')).toHaveLength(14);
  });

  it('filters experts by genre', async () => {
    const gk = await approvedExpert('g-gugak', ['music-gayageum']);
    const cl = await approvedExpert('g-classic', ['music-piano']);
    const r = await json<{ experts: { id: string }[] }>(await call('GET', '/experts?genre=gugak'));
    expect(ids(r)).toContain(gk);
    expect(ids(r)).not.toContain(cl);
    expect((await call('GET', '/experts?genre=rock')).status).toBe(400);
  });
});
