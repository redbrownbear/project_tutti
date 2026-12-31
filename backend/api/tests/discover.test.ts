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
  await db.query(`update app_settings set value = 'true' where key = 'trade_open'`); // 거래는 닫힌 채로 시작한다(0082)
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
  const res = await call('POST', '/experts/profile', uid, { displayName: uid, headline: `${uid} 소개`, categoryIds: slugs.map((s) => cat[s]), lessonModes: ['comment'] });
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
    expect(top.map((c) => c.name)).toEqual(['음악', '체육', '언어튜터', '연기', '입시컨설팅']);
    expect(top.find((c) => c.slug === 'consult')?.isOpen).toBe(false);
    const gugak = categories.filter((c) => c.genre === 'gugak').map((c) => c.name);
    expect(gugak).toEqual(['가야금', '거문고', '해금', '아쟁', '대금 · 소금', '피리', '단소', '판소리', '민요', '정가', '장구', '북', '국악 작곡']);
    expect(categories.find((c) => c.slug === 'music-piano')?.genre).toBe('classical');
    expect(categories.filter((c) => c.genre === 'classical')).toHaveLength(24);
    expect(categories.filter((c) => c.genre === 'popular')).toHaveLength(13);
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
    const own = await json(await call('GET', '/experts/profile', 'pf-1'));
    expect(own).not.toHaveProperty('hobbyPricePolicy');
    const { profile } = own;
    expect(profile).toMatchObject({ lessonGoals: ['major', 'hobby'], teachAges: ['teen', 'adult'], offlineRegion: { sido: '서울특별시', sigungu: '서초구' } });
    expect(profile).not.toHaveProperty('hobbyPriceKrw');
    const { expert } = await json(await call('GET', `/experts/${id}`));
    expect(expert.curriculum.steps).toHaveLength(1);
    expect(expert.hobbyCard.songs).toBe('쇼팽 녹턴');
    // 프로필 작은 줄("클래식 피아노")에 쓰는 장르 · 코멘트 상품 줄에 쓰는 보완 요청 기간(정책값 그대로)
    expect(expert.categories).toMatchObject([{ slug: 'music-piano', genre: 'classical' }]);
    expect(expert.policies).toHaveProperty('comment_fix_request_days');
    expect(expert).not.toHaveProperty('hobbyPriceKrw');
    // 비우기
    await call('PATCH', '/experts/profile', 'pf-1', { curriculum: null, offlineRegion: null });
    const after = (await json(await call('GET', '/experts/profile', 'pf-1'))).profile;
    expect(after.curriculum).toBeNull();
    expect(after.offlineRegion).toBeNull();
  });

  it('400 for empty ages, same hobby items, long message; old hobby price is ignored', async () => {
    await approvedExpert('pf-2', ['music-piano']);
    for (const body of [
      { teachAges: [] },
      { teachAges: ['baby'] },
      { lessonGoals: ['exam'] },
      { hobbyCard: { show: ['songs', 'songs'] } },
      { hobbyCard: { message: 'ㄱ'.repeat(41), show: ['songs', 'time'] } },
      { curriculum: { title: 'x', steps: Array.from({ length: 9 }, () => ({ period: '1주', content: 'a' })) } },
      { offlineRegion: { sigungu: '서초구' } },
    ]) {
      expect((await call('PATCH', '/experts/profile', 'pf-2', body)).status, JSON.stringify(body)).toBe(400);
    }
    // 취미 코멘트 별도 가격은 없앴다(2026-12-16): 예전 앱이 보내도 막지 않고 저장도 하지 않는다
    expect((await call('PATCH', '/experts/profile', 'pf-2', { hobbyPriceKrw: 30000 })).status).toBe(200);
    expect((await db.query(`select hobby_price_krw from expert_profiles p join users u on u.id = p.user_id where u.firebase_uid = 'pf-2'`)).rows[0]).toEqual({ hobby_price_krw: null });
  });

  it('school status only on alumni schools', async () => {
    await db.query(`update app_settings set value = 'false' where key = 'career_edit_review'`);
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

describe('선생님 찾기: 필터 · 정렬 · 큐레이션 줄 · 맞춤 추천', () => {
  let major: string, hobby: string, off: string, plain: string, buyer: string;
  const svc = (uid: string, body: Record<string, unknown>) => call('POST', '/expert-services', uid, { categoryId: cat['music-violin'], mediaType: 'video', ...body });
  async function delivered(expertId: string, hours: number) {
    const o = (
      await db.query<{ id: string }>(
        `insert into orders (buyer_id, expert_id, service_id, service_snapshot, amount_krw, status, delivered_at, submitted_at)
         select $1, $2, s.id, '{}', 1000, 'feedback_completed', now(), now() - make_interval(hours => $3) from expert_services s where s.expert_id = $2 and s.kind = 'crit' limit 1 returning id`,
        [buyer, expertId, hours],
      )
    ).rows[0]!.id;
    await db.query(`insert into order_status_history (order_id, to_status, created_at) values ($1, 'submitted', now() - make_interval(hours => $2))`, [o, hours]);
  }

  beforeAll(async () => {
    buyer = (await json(await call('GET', '/auth/me', 'f-buyer'))).id;
    major = await approvedExpert('f-major', ['music-violin'], { lessonGoals: ['major'], bio: '쇼팽 발라드 전곡을 지도해요' });
    hobby = await approvedExpert('f-hobby', ['music-violin'], { lessonGoals: ['hobby'], offlineRegion: { sido: '부산광역시', sigungu: '해운대구' } });
    off = await approvedExpert('f-off', ['music-violin'], { offlineRegion: { sido: '서울특별시', sigungu: '서초구' } });
    plain = await approvedExpert('f-plain', ['music-violin']);
    expect((await svc('f-major', { title: '코멘트', priceKrw: 50000 })).status).toBe(201);
    expect((await svc('f-hobby', { title: '코멘트', priceKrw: 30000 })).status).toBe(201);
    expect((await svc('f-plain', { title: '코멘트', priceKrw: 90000 })).status).toBe(201);
    expect(
      (await svc('f-off', { kind: 'lesson', title: '레슨', mediaType: 'other', priceKrw: 60000, lessonOptions: { durationMin: 60, weekdays: [1], offline: { priceKrw: 60000, location: '서초동' } } })).status,
    ).toBe(201);
    await delivered(major, 10);
    await delivered(hobby, 2);
  });
  const list = async (q: string, uid?: string) => {
    const res = await call('GET', `/experts?categoryId=${cat['music-violin']}&${q}`, uid);
    expect(res.status, q).toBe(200);
    return json<{ experts: any[]; nextCursor: string | null }>(res);
  };

  it('goal · segments', async () => {
    expect(ids(await list('goal=major'))).toEqual([major]);
    expect(ids(await list('segment=major'))).toEqual([major]);
    expect(ids(await list('segment=beginner'))).toEqual([hobby]);
    expect(ids(await list('segment=offline'))).toEqual([off]);
    // 후기 100개 기준 — 아무도 없음
    expect(ids(await list('segment=loved'))).toEqual([]);
    const fresh = await list('segment=new');
    expect(fresh.experts).toHaveLength(4);
    expect(fresh.experts.every((e) => e.isNew)).toBe(true);
    expect(fresh.nextCursor).toBeNull();
    await db.query(`update app_settings set value = '1' where key = 'curation_loved_min_reviews'`);
    await db.query(`insert into reviews (order_id, buyer_id, expert_id, stars, tags) select o.id, o.buyer_id, o.expert_id, 5, '{친절해요}' from orders o where o.expert_id = $1`, [major]);
    expect(ids(await list('segment=loved'))).toEqual([major]);
    expect((await call('GET', '/experts?segment=hot')).status).toBe(400);
  });

  it('stats on cards · sorts reply_fast · price_desc', async () => {
    const r = await list('sort=reply_fast');
    expect(ids(r).slice(0, 2)).toEqual([hobby, major]);
    expect(r.experts[0].stats).toMatchObject({ commentCount: 1, replyAvgHours: 2 });
    expect(ids(await list('sort=price_desc')).slice(0, 3)).toEqual([plain, major, hobby]);
    expect(r.experts.find((e) => e.id === off).modes).toEqual({ comment: false, online: false, offline: true });
  });

  it('region filter and region list', async () => {
    expect(ids(await list('sido=서울특별시'))).toEqual([off]);
    expect(ids(await list(`sido=${encodeURIComponent('부산광역시')}&sigungu=${encodeURIComponent('해운대구')}`))).toEqual([hobby]);
    const { regions } = await json(await call('GET', '/experts/regions'));
    expect(regions).toEqual(expect.arrayContaining([{ sido: '서울특별시', sigungu: '서초구', expertCount: 1 }]));
  });

  it('category counts list only categories with listed teachers', async () => {
    const { counts } = await json<{ counts: { categoryId: string; expertCount: number }[] }>(await call('GET', '/experts/category-counts'));
    expect(counts.length).toBeGreaterThan(0);
    // 분야별 수는 그 분야로 찾은 목록의 수와 같다(목록에 안 나오는 선생님은 세지 않는다)
    for (const c of counts) {
      expect(c.expertCount).toBeGreaterThanOrEqual(1);
      const found = await json<{ experts: unknown[] }>(await call('GET', `/experts?categoryId=${c.categoryId}&limit=50`));
      expect(found.experts.length).toBe(c.expertCount);
    }
    expect(counts.find((c) => c.categoryId === cat['music-violin'])?.expertCount).toBe(4);
    // 선생님이 없는 악기는 목록에 없다
    expect(counts.some((c) => c.categoryId === cat['music-cello'])).toBe(false);
  });

  it('favorites only needs login', async () => {
    expect((await call('GET', '/experts?favorites=1')).status).toBe(401);
    await call('PUT', `/me/favorites/${hobby}`, 'f-buyer');
    expect(ids(await list('favorites=1', 'f-buyer'))).toEqual([hobby]);
    // 웹 v15 프로필 숫자 칸: 찜한 사람 수
    const card = (await list('')).experts.find((e) => e.id === hobby);
    expect(card.stats.favoriteCount).toBe(1);
  });

  it('fit: level · piece · modes reorder, offline-only filters', async () => {
    expect(ids(await list('level=major&piece=' + encodeURIComponent('쇼팽 발라드 1번')))[0]).toBe(major);
    expect(ids(await list('level=hobby'))[0]).toBe(hobby);
    // 웹 v16 「배우는 목적 · 단계」: 취미 심화도 순서만 바꾼다(거르지 않는다). 최근 등록 줄에서도 맞는 선생님이 앞
    await db.query(`update expert_profiles set lesson_goals = '{hadv}' where user_id = $1`, [plain]);
    const adv = await list('level=hadv&sort=recent');
    expect(ids(adv)[0]).toBe(plain);
    expect(adv.experts).toHaveLength((await list('')).experts.length);
    await db.query(`update expert_profiles set lesson_goals = '{}' where user_id = $1`, [plain]);
    expect(ids(await list('modes=offline'))).toEqual([off]);
    const both = ids(await list('modes=comment,online'));
    expect(both[both.length - 1]).toBe(off);
    expect((await call('GET', '/experts?modes=fax')).status).toBe(400);
    expect((await call('GET', `/experts?piece=${'가'.repeat(31)}`)).status).toBe(400);
  });

  it('detail carries stats, hobby review words (no separate hobby price) and guide policies', async () => {
    await db.query(`insert into app_settings (key, value) values ('hobby_comment_price', '{"ratio":0.4,"minKrw":20000,"roundKrw":10000,"optionsKrw":[20000,30000,40000,50000]}') on conflict (key) do nothing`);
    await db.query(`insert into reviews (order_id, buyer_id, expert_id, stars, tags) select o.id, o.buyer_id, o.expert_id, 4, '{곡 해석,친절해요}' from orders o where o.expert_id = $1`, [hobby]);
    const { expert } = await json(await call('GET', `/experts/${hobby}`));
    // 정책값이 남아 있어도 취미 가격은 내보내지 않는다
    expect(expert.hobby).toEqual({ reviewWords: ['곡 해석', '친절해요'] });
    expect(expert.policies.order_feedback_deadline_hours).toBe(120);
    expect(expert.stats.reviewCount).toBe(1);
    expect((await json(await call('GET', `/experts/${plain}`))).expert.hobby).toBeNull();
  });
});

describe('취미 코멘트 주문', () => {
  it('has no separate hobby price: audience hobby is refused, plain order charges the service price', async () => {
    await db.query(`insert into app_settings (key, value) values ('hobby_comment_price', '{"ratio":0.4,"minKrw":20000,"roundKrw":10000,"optionsKrw":[20000,30000,40000,50000]}') on conflict (key) do nothing`);
    await approvedExpert('h-teacher', ['music-cello'], { lessonGoals: ['hobby'] });
    const s = (await json(await call('POST', '/expert-services', 'h-teacher', { categoryId: cat['music-cello'], title: '코멘트', mediaType: 'video', priceKrw: 80000 }))).service.id as string;
    const res = await call('POST', '/orders', 'h-buyer', { serviceId: s, audience: 'hobby' });
    expect(res.status).toBe(400);
    expect((await json(res)).error.code).toBe('order.hobby_unavailable');
    expect((await call('POST', '/orders', 'h-buyer', { serviceId: s, audience: 'kids' })).status).toBe(400);
    const { order } = await json(await call('POST', '/orders', 'h-buyer', { serviceId: s }));
    expect(order.amountKrw).toBe(80000);
    expect(order.service).not.toHaveProperty('audience');
  });
});

describe('선생님 악보 판매: 종류 · 저작권 확인 · 1천 원 단위', () => {
  it('stores kind with copyright basis, resets consent on kind change, checks unit', async () => {
    await approvedExpert('n-teacher', ['music-pop-vocal']);
    const base = { categoryId: cat['music-pop-vocal'], title: '내 노래', priceKrw: 9000 };
    expect((await call('POST', '/notes', 'n-teacher', { ...base, priceKrw: 9500 })).status).toBe(400);
    expect((await call('POST', '/notes', 'n-teacher', { ...base, kind: 'cover' })).status).toBe(400);
    const r = await call('POST', '/notes', 'n-teacher', { ...base, kind: 'composition', copyrightConfirmed: true });
    expect(r.status).toBe(201);
    const { note } = await json(r);
    expect(note).toMatchObject({ kind: 'composition', copyrightConfirmed: true, copyrightBasis: 'own_work' });
    const changed = (await json(await call('PATCH', `/notes/${note.id}`, 'n-teacher', { kind: 'arrangement' }))).note;
    expect(changed).toMatchObject({ kind: 'arrangement', copyrightConfirmed: false, copyrightBasis: null });
    const again = (await json(await call('PATCH', `/notes/${note.id}`, 'n-teacher', { copyrightConfirmed: true }))).note;
    expect(again.copyrightBasis).toBe('licensed_or_expired');
    expect((await call('GET', '/notes?kind=nope')).status).toBe(400);
    expect((await call('GET', '/notes?kind=arrangement')).status).toBe(200);
  });
});

describe('레슨 가격 1천 원 단위 · 레슨 설정 수정', () => {
  it('checks the unit on create and lets a lesson change its options', async () => {
    await approvedExpert('l-teacher', ['music-flute']);
    const base = { kind: 'lesson', categoryId: cat['music-flute'], title: '레슨', mediaType: 'other', priceKrw: 60000 };
    const opts = (online: number, offline?: number) => ({ durationMin: 60, weekdays: [1], online: { priceKrw: online }, ...(offline ? { offline: { priceKrw: offline, location: '연습실' } } : {}) });
    expect((await call('POST', '/expert-services', 'l-teacher', { ...base, lessonOptions: opts(60500) })).status).toBe(400);
    const r = await call('POST', '/expert-services', 'l-teacher', { ...base, lessonOptions: opts(60000) });
    expect(r.status).toBe(201);
    const id = (await json(r)).service.id;
    const up = await call('PATCH', `/expert-services/${id}`, 'l-teacher', { lessonOptions: opts(55000, 75000) });
    expect(up.status).toBe(200);
    expect((await json(up)).service).toMatchObject({ priceKrw: 55000, lessonOptions: { online: { priceKrw: 55000 }, offline: { priceKrw: 75000 } } });
    expect((await call('PATCH', `/expert-services/${id}`, 'l-teacher', { lessonOptions: opts(55500) })).status).toBe(400);
    expect((await call('PATCH', `/expert-services/${id}`, 'l-teacher', { lessonOptions: { durationMin: 60, weekdays: [] } })).status).toBe(400);
    const crit = (await json(await call('POST', '/expert-services', 'l-teacher', { categoryId: cat['music-flute'], title: '코멘트', mediaType: 'video', priceKrw: 50000 }))).service.id;
    expect((await call('PATCH', `/expert-services/${crit}`, 'l-teacher', { lessonOptions: opts(50000) })).status).toBe(400);
  });
});

describe('관리자: 분야 장르 · 선생님 프로필 항목', () => {
  it('shows genre on categories and profile fields on expert review', async () => {
    const adminId = (await json(await call('GET', '/auth/me', 'd-admin'))).id;
    await db.query(`insert into user_roles (user_id, role) values ($1, 'admin')`, [adminId]);
    const { categories } = await json(await call('GET', '/admin/categories', 'd-admin'));
    expect(categories.find((c: any) => c.slug === 'music-haegeum').genre).toBe('gugak');
    expect(categories.find((c: any) => c.slug === 'dance').isActive).toBe(false);
    const id = cat['music-haegeum'];
    expect((await call('PATCH', `/admin/categories/${id}`, 'd-admin', { genre: 'popular' })).status).toBe(200);
    expect((await call('PATCH', `/admin/categories/${id}`, 'd-admin', { genre: 'rock' })).status).toBe(400);
    await call('PATCH', `/admin/categories/${id}`, 'd-admin', { genre: 'gugak' });

    await call('POST', '/experts/profile', 'd-teacher', { displayName: 'd-teacher', headline: '해금', categoryIds: [id], lessonGoals: ['hobby'], teachAges: ['adult'], lessonModes: ['comment'] });
    await call('POST', '/experts/profile/submit', 'd-teacher');
    const { experts } = await json(await call('GET', '/admin/experts?status=pending', 'd-admin'));
    const me = experts.find((e: any) => e.headline === '해금');
    expect(me.profileFields).toMatchObject({ lessonGoals: ['hobby'], teachAges: ['adult'], schools: [] });
    expect(me.profileFields).not.toHaveProperty('hobbyPriceKrw');
  });

  it('policy keys for curation are editable, hobby price policy is gone', async () => {
    const { settings } = await json(await call('GET', '/admin/settings', 'd-admin'));
    const keys = settings.map((s: any) => s.key);
    for (const k of ['curation_loved_min_reviews', 'curation_new_expert', 'note_price_unit_krw', 'lesson_price_unit_krw']) expect(keys).toContain(k);
    expect(keys).not.toContain('hobby_comment_price');
    expect(settings.find((s: any) => s.key === 'curation_new_expert').value).toEqual({ maxDays: 90, maxComments: 40 });
    expect((await call('PUT', '/admin/settings/hobby_comment_price', 'd-admin', { value: { ratio: 0.5, minKrw: 20000, roundKrw: 10000, optionsKrw: [20000] }, reason: '테스트' })).status).toBe(404);
  });
});
