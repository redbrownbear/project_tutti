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

describe('선생님 프로필 항목', () => {
  it('saves goals · ages · curriculum · hobby card · region and shows them publicly', async () => {
    const id = await approvedExpert('pf-1', ['music-piano'], {
      lessonGoals: ['major', 'hobby'],
      teachAges: ['teen', 'adult'],
      curriculum: { title: '콩쿠르 준비 8주 과정', description: '곡 분석부터', steps: [{ period: '1–2주', content: '곡 분석 · 해석 방향 잡기' }] },
      hobbyCard: { message: '편하게 오세요', show: ['songs', 'reviewWords'], songs: '쇼팽 녹턴' },
      offlineRegion: { sido: '서울특별시', sigungu: '서초구' },
    });
    const { profile } = await json(await call('GET', '/experts/profile', 'pf-1'));
    expect(profile).toMatchObject({ lessonGoals: ['major', 'hobby'], teachAges: ['teen', 'adult'], offlineRegion: { sido: '서울특별시', sigungu: '서초구' }, hobbyPriceKrw: null });
    const { expert } = await json(await call('GET', `/experts/${id}`));
    expect(expert.curriculum.steps).toHaveLength(1);
    expect(expert.hobbyCard.songs).toBe('쇼팽 녹턴');
    expect(expert).not.toHaveProperty('hobbyPriceKrw');
    // 비우기
    await call('PATCH', '/experts/profile', 'pf-1', { curriculum: null, offlineRegion: null });
    const after = (await json(await call('GET', '/experts/profile', 'pf-1'))).profile;
    expect(after.curriculum).toBeNull();
    expect(after.offlineRegion).toBeNull();
  });

  it('400 for empty ages, same hobby items, long message, off-list hobby price', async () => {
    await approvedExpert('pf-2', ['music-piano']);
    for (const body of [
      { teachAges: [] },
      { teachAges: ['baby'] },
      { lessonGoals: ['exam'] },
      { hobbyCard: { show: ['songs', 'songs'] } },
      { hobbyCard: { message: 'ㄱ'.repeat(41), show: ['songs', 'time'] } },
      { curriculum: { title: 'x', steps: Array.from({ length: 9 }, () => ({ period: '1주', content: 'a' })) } },
      { hobbyPriceKrw: 25000 },
      { offlineRegion: { sigungu: '서초구' } },
    ]) {
      expect((await call('PATCH', '/experts/profile', 'pf-2', body)).status, JSON.stringify(body)).toBe(400);
    }
    await db.query(`insert into app_settings (key, value) values ('hobby_comment_price', '{"ratio":0.4,"minKrw":20000,"roundKrw":10000,"optionsKrw":[20000,30000,40000,50000]}') on conflict (key) do nothing`);
    expect((await call('PATCH', '/experts/profile', 'pf-2', { hobbyPriceKrw: 25000 })).status).toBe(400);
    expect((await call('PATCH', '/experts/profile', 'pf-2', { hobbyPriceKrw: 30000 })).status).toBe(200);
  });

  it('school status only on alumni schools', async () => {
    await approvedExpert('pf-3', ['music-piano']);
    const school = (await db.query<{ id: string }>(`insert into schools (name) values ('테스트음대') returning id`)).rows[0]!.id;
    const r = await call('PUT', '/experts/profile/schools', 'pf-3', {
      schools: [{ schoolId: school, relation: 'alumni', status: 'enrolled' }, { schoolId: school, relation: 'teaching', status: 'graduated' }],
    });
    expect(r.status).toBe(200);
    const { schools } = await json(r);
    expect(schools.find((s: any) => s.relation === 'alumni').status).toBe('enrolled');
    expect(schools.find((s: any) => s.relation === 'teaching').status).toBeNull();
    expect((await call('PUT', '/experts/profile/schools', 'pf-3', { schools: [{ schoolId: school, relation: 'alumni', status: 'dropped' }] })).status).toBe(400);
  });
});
