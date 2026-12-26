// 웹 v17 선생님 찾기: 여러 개 고르는 필터 · 단계로 거르기 · 검색 범위 · 인기 순 · 관리자가 정한 기본 순서
import { beforeAll, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
const cat: Record<string, string> = {};
const id: Record<string, string> = {};

async function expert(uid: string, slugs: string[], extra: Record<string, unknown>) {
  const r = await w.call('POST', '/experts/profile', uid, { displayName: uid, headline: `${uid} 소개`, categoryIds: slugs.map((s) => cat[s]), lessonModes: ['comment'] });
  id[uid] = (await w.json(r)).profile.id;
  const p = await w.call('PATCH', '/experts/profile', uid, extra);
  if (p.status !== 200) throw new Error(await p.text());
  await w.db.query(`update expert_profiles set status = 'approved', reviewed_at = now() where user_id = $1`, [id[uid]]);
}
const find = async (q: Record<string, string>) => {
  const r = await w.call('GET', `/experts?${new URLSearchParams({ categoryId: cat['music-organ']!, ...q })}`);
  expect(r.status).toBe(200);
  return w.json(r) as Promise<{ experts: { id: string; displayName: string }[]; total?: number; nextOffset: number | null; nextCursor: string | null }>;
};
const names = async (q: Record<string, string>) => (await find(q)).experts.map((e) => e.displayName);

beforeAll(async () => {
  w = await makeWorld();
  for (const r of (await w.db.query<{ id: string; slug: string }>('select id, slug from categories')).rows) cat[r.slug] = r.id;
  // 등록 순서: aa → bb → cc
  await expert('aa', ['music-organ'], {
    gender: 'female', birthYear: new Date().getFullYear() - 58, lessonGoals: ['major'], lessonLevels: { major: ['음대 입시'] }, teachAges: ['teen'], specialties: ['입시', '콩쿠르'],
    career: { degree: 'dr', education: [{ level: 'ms', school: '줄리아드 음악원' }, { level: 'dr', school: '쾰른 음대' }], teaching: [{ school: '한양대학교', role: 'full' }, { school: '계원예술고등학교', role: 'arts_school' }], management: '아르떼 매니지먼트' },
  });
  await expert('bb', ['music-organ', 'music-piano'], {
    gender: 'male', birthYear: new Date().getFullYear() - 34, lessonGoals: ['hobby', 'hadv'], lessonLevels: { hobby: ['완전 처음'], hadv: ['발표회 · 연주회'] }, teachAges: ['adult'], specialties: ['취미 · 성인'],
    career: { degree: 'ms', performing: ['재즈 트리오 활동'] },
  });
  await expert('cc', ['music-organ'], { lessonGoals: ['major', 'hobby'], lessonLevels: { major: ['콩쿠르 · 유학'], hobby: ['기초는 있음'] }, specialties: ['기초'], career: { degree: 'un' } });
});

describe('필터', () => {
  it('여러 개 고르면 하나라도 맞는 선생님이 나온다', async () => {
    expect(await names({ specialties: '입시,기초' })).toEqual(['cc', 'aa']);
    expect(await names({ degrees: 'ms' })).toEqual(['bb']);
    expect(await names({ degrees: 'un,dr' })).toEqual(['cc', 'aa']);
    expect(await names({ careerAny: 'professor,performer' })).toEqual(['bb', 'aa']);
    expect(await names({ ageBands: '50' })).toEqual(['aa']);
    expect(await names({ ageBands: '30,50' })).toEqual(['bb', 'aa']);
    expect(await names({ gender: 'male' })).toEqual(['bb']);
  });
  it('목적 · 단계로 실제로 거른다', async () => {
    expect(await names({ goal: 'major' })).toEqual(['cc', 'aa']);
    expect(await names({ goal: 'major', stages: '음대 입시' })).toEqual(['aa']);
    // 다른 대상의 단계와 섞이지 않는다
    expect(await names({ goal: 'hobby', stages: '음대 입시' })).toEqual([]);
    expect(await names({ stages: '발표회 · 연주회,음대 입시' })).toEqual(['bb', 'aa']);
  });
  it('배우는 나이는 안 적은 선생님을 빼지 않는다', async () => {
    expect(await names({ learnerAges: 'teen' })).toEqual(['cc', 'aa']);
  });
  it('배우고 싶은 음악은 순서만 바꾼다', async () => {
    expect(await names({ styles: '재즈' })).toEqual(['bb', 'cc', 'aa']);
    expect(await names({ styles: '없는 음악' })).toEqual(['cc', 'bb', 'aa']);
  });
  it('잘못된 값은 400', async () => {
    for (const q of ['specialties=골프', 'degrees=hs', 'ageBands=33', 'offset=-1', 'learnerAges=x']) expect((await w.call('GET', `/experts?${q}`)).status).toBe(400);
  });
});

describe('검색', () => {
  it('대학원 · 박사 · 추가 출강 학교 · 소속사 · 띄어쓰기 무시', async () => {
    for (const q of ['줄리아드', '쾰른음대', '계원예술고등학교', '아르떼매니지먼트', '한양대학교 정교수', '박사', 'AA']) expect(await names({ q }), q).toEqual(['aa']);
    // 악기를 두 개 고른 선생님은 두 악기에서 다 나온다
    expect(await names({ q: '피아노' })).toEqual(['bb']);
    // 저장 형식(영어 값)은 검색에 걸리지 않는다
    expect(await names({ q: 'arts_school' })).toEqual([]);
    expect(await names({ q: '%' })).toEqual([]);
  });
});

describe('순서', () => {
  it('명수 · 이어 받기', async () => {
    const a = await find({ sort: 'default', limit: '2', count: '1' });
    expect(a.total).toBe(3);
    expect(a.nextOffset).toBe(2);
    const b = await find({ sort: 'default', limit: '2', offset: '2' });
    expect(b.experts.map((e) => e.displayName)).toEqual(['aa']);
    expect(b.nextOffset).toBeNull();
    expect(b).not.toHaveProperty('total');
    expect((await find({ goal: 'major', level: 'major', styles: '재즈', count: '1' })).total).toBe(2);
  });
  it('인기 = 최근 30일 신청 수', async () => {
    const svc = (await w.db.query<{ id: string }>(`insert into expert_services (expert_id, category_id, title, media_type, price_krw) values ($1, $2, 's', 'audio', 1000) returning id`, [id.aa, cat['music-organ']])).rows[0]!.id;
    const buyer = await w.userId('find-buyer');
    const order = (days: number) =>
      w.db.query(`insert into orders (buyer_id, expert_id, service_id, service_snapshot, amount_krw, status, paid_at) values ($1, $2, $3, '{}', 1000, 'paid', now() - make_interval(days => $4))`, [buyer, id.aa, svc, days]);
    await order(40);
    expect(await names({ sort: 'popular' })).toEqual(['cc', 'bb', 'aa']);
    await order(3);
    expect(await names({ sort: 'popular' })).toEqual(['aa', 'cc', 'bb']);
  });
  it('관리자가 정한 순서: 악기마다 · 기본 정렬에만 · 기록이 남는다', async () => {
    const url = `/admin/expert-order?category=${cat['music-organ']}`;
    expect((await w.call('GET', url)).status).toBe(401);
    expect((await w.call('GET', url, 'aa')).status).toBe(403);
    expect((await w.call('PUT', url, 'aa', { expertIds: [id.bb] })).status).toBe(403);
    const before = await w.json(await w.call('GET', url, 'w-admin'));
    expect(before.experts.map((e: { displayName: string }) => e.displayName)).toEqual(['cc', 'bb', 'aa']);
    expect(before).toMatchObject({ updatedAt: null, category: { name: '오르간' } });
    const saved = await w.json(await w.call('PUT', url, 'w-admin', { expertIds: [id.bb, id.aa] }));
    expect(saved.experts.map((e: { displayName: string; position: number | null }) => [e.displayName, e.position])).toEqual([['bb', 1], ['aa', 2], ['cc', null]]);
    expect(saved.updatedAt).toBeTruthy();
    expect(await names({ sort: 'default' })).toEqual(['bb', 'aa', 'cc']);
    expect(await names({ sort: 'recent' })).toEqual(['cc', 'bb', 'aa']);
    expect(await names({})).toEqual(['cc', 'bb', 'aa']);
    // 다른 악기에는 영향이 없다
    expect(await names({ sort: 'default', categoryId: cat['music-piano']! })).toContain('bb');
    const log = await w.db.query<{ detail: { after: string[] } }>(`select detail from audit_logs where action = 'expert_order.update'`);
    expect(log.rows).toHaveLength(1);
    expect(log.rows[0]!.detail.after).toEqual([id.bb, id.aa]);
    // 잘못된 저장은 막고, 순서는 그대로
    expect((await w.call('PUT', url, 'w-admin', { expertIds: [id.bb, id.bb] })).status).toBe(400);
    expect((await w.call('PUT', `/admin/expert-order?category=${cat['music-viola']}`, 'w-admin', { expertIds: [id.aa] })).status).toBe(400);
    expect((await w.call('GET', '/admin/expert-order', 'w-admin')).status).toBe(400);
    expect(await names({ sort: 'default' })).toEqual(['bb', 'aa', 'cc']);
    // 빈 목록이면 처음(최신 등록 순)으로
    await w.call('PUT', url, 'w-admin', { expertIds: [] });
    expect(await names({ sort: 'default' })).toEqual(['cc', 'bb', 'aa']);
  });
});
