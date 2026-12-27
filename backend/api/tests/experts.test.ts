import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import { freshDb } from './helpers.js';

const fakeVerify: VerifyIdToken = async (token) => {
  const m = /^ok:(.+)$/.exec(token);
  if (!m?.[1]) throw new Error('invalid token');
  return { uid: m[1], email: null };
};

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
  return app.request(path, {
    method,
    headers,
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

async function json<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** 프로필을 만들고 관리자 승인까지 마친 전문가. 관리자 API 전이라 DB에서 직접 승인한다. */
async function approvedExpert(uid: string, slugs: string[], name = uid) {
  const res = await call('POST', '/experts/profile', uid, {
    displayName: name,
    headline: `${name} 소개`,
    categoryIds: slugs.map((s) => cat[s]),
  });
  const { profile } = await json<{ profile: { id: string } }>(res);
  await db.query(`update expert_profiles set status = 'approved', reviewed_at = now() where user_id = $1`, [
    profile.id,
  ]);
  return profile.id;
}

describe('my expert profile', () => {
  it('needs login', async () => {
    expect((await call('GET', '/experts/profile')).status).toBe(401);
    expect((await call('POST', '/experts/profile', undefined, {})).status).toBe(401);
  });

  it('404 before creating one', async () => {
    const none = await call('GET', '/experts/profile', 'none-1');
    expect(none.status).toBe(200);
    expect((await json<{ profile: unknown }>(none)).profile).toBeNull();
  });

  it('creates a draft profile with categories and display name', async () => {
    const res = await call('POST', '/experts/profile', 'e-create', {
      displayName: '김보컬',
      headline: '10년 차 보컬 트레이너',
      bio: '발성부터 봐 드려요',
      categoryIds: [cat['music-voice'], cat['acting-speech']],
    });
    expect(res.status).toBe(201);
    const { profile } = await json<{ profile: Record<string, unknown> }>(res);
    expect(profile).toMatchObject({
      displayName: '김보컬',
      headline: '10년 차 보컬 트레이너',
      status: 'draft',
      categories: [
        { slug: 'music-voice', name: '성악' },
        { slug: 'acting-speech', name: '발성 · 화술' },
      ],
    });
    const again = await call('GET', '/experts/profile', 'e-create');
    expect(await json(again)).toMatchObject({ profile });
  });

  it('409 when a profile already exists', async () => {
    await call('POST', '/experts/profile', 'e-dup', { headline: 'a' });
    const res = await call('POST', '/experts/profile', 'e-dup', { headline: 'b' });
    expect(res.status).toBe(409);
    expect(await json(res)).toMatchObject({ error: { code: 'expert.exists' } });
  });

  it('400 for bad input and leaves nothing behind', async () => {
    const cases: unknown[] = [
      { headline: 'x'.repeat(101) },
      { categoryIds: ['not-a-uuid'] },
      { categoryIds: ['00000000-0000-0000-0000-000000000000'] },
      { role: 'admin' },
      '{broken json',
    ];
    for (const body of cases) {
      const res = await call('POST', '/experts/profile', 'e-bad', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(await json(res)).toMatchObject({ error: { code: 'validation' } });
    }
    expect((await json<{ profile: unknown }>(await call('GET', '/experts/profile', 'e-bad'))).profile).toBeNull();
  });

  it('rejects an inactive category', async () => {
    await db.query(
      `insert into categories (slug, name, is_active) values ('off-cat', '꺼짐', false)`,
    );
    const off = (await db.query<{ id: string }>(`select id from categories where slug = 'off-cat'`)).rows[0]!.id;
    const res = await call('POST', '/experts/profile', 'e-off', { categoryIds: [off] });
    expect(res.status).toBe(400);
  });

  it('PATCH changes only the given fields and replaces categories', async () => {
    await call('POST', '/experts/profile', 'e-patch', {
      headline: '처음',
      bio: '소개 글',
      categoryIds: [cat['music-voice']],
    });
    const res = await call('PATCH', '/experts/profile', 'e-patch', {
      headline: '바뀐 소개',
      categoryIds: [cat['acting-free'], cat['acting-free']],
    });
    expect(res.status).toBe(200);
    expect((await json<{ profile: unknown }>(res)).profile).toMatchObject({
      headline: '바뀐 소개',
      bio: '소개 글',
      categories: [{ slug: 'acting-free' }],
    });
  });

  it('PATCH 404 without a profile', async () => {
    expect((await call('PATCH', '/experts/profile', 'e-nopatch', { headline: 'x' })).status).toBe(404);
  });

  describe('submit for review', () => {
    it('needs name, one-line intro (required since the 12.27 mock), category, lesson target and lesson mode', async () => {
      await call('POST', '/experts/profile', 'e-empty', {});
      const res = await call('POST', '/experts/profile/submit', 'e-empty');
      expect(res.status).toBe(400);
      expect(await json(res)).toMatchObject({ error: { code: 'expert.incomplete', message: expect.stringContaining('레슨 방식') } });
      await call('PATCH', '/experts/profile', 'e-empty', { displayName: '빈칸', categoryIds: [cat['acting-camera']], lessonGoals: ['hobby'] });
      expect((await json<{ error: { message: string } }>(await call('POST', '/experts/profile/submit', 'e-empty'))).error.message).toBe('한 줄 소개 · 레슨 방식 항목을 먼저 채워 주세요.');
      // 한 줄 소개는 24자까지(예전에 길게 적어 둔 것을 그대로 다시 보내는 것만 받는다)
      const long = await call('PATCH', '/experts/profile', 'e-empty', { headline: '가'.repeat(25) });
      expect([long.status, (await json<{ error: { code: string } }>(long)).error.code]).toEqual([400, 'expert.headline_too_long']);
      expect((await call('PATCH', '/experts/profile', 'e-empty', { headline: '가'.repeat(24) })).status).toBe(200);
      const r2 = await call('POST', '/experts/profile/submit', 'e-empty');
      expect(r2.status).toBe(400);
      expect((await json<{ error: { message: string } }>(r2)).error.message).toBe('레슨 방식 항목을 먼저 채워 주세요.');
      await call('PATCH', '/experts/profile', 'e-empty', { lessonModes: ['online'] });
      expect((await call('POST', '/experts/profile/submit', 'e-empty')).status).toBe(200);
    });

    it('moves draft to pending, then blocks edits and resubmits', async () => {
      await call('POST', '/experts/profile', 'e-sub', { displayName: '제출', headline: '소개', categoryIds: [cat['acting-camera']], lessonGoals: ['hobby'], lessonModes: ['comment'] });
      const res = await call('POST', '/experts/profile/submit', 'e-sub');
      expect(res.status).toBe(200);
      expect((await json<{ profile: { status: string } }>(res)).profile.status).toBe('pending');

      const edit = await call('PATCH', '/experts/profile', 'e-sub', { headline: '몰래 바꾸기' });
      expect(edit.status).toBe(409);
      expect(await json(edit)).toMatchObject({ error: { code: 'expert.under_review' } });
      expect((await call('POST', '/experts/profile/submit', 'e-sub')).status).toBe(409);
    });

    it('a rejected profile can be fixed and resubmitted', async () => {
      await call('POST', '/experts/profile', 'e-rej', { displayName: '반려', headline: '소개', categoryIds: [cat['acting-stage']], lessonGoals: ['hobby'], lessonModes: ['comment'] });
      await db.query(
        `update expert_profiles p set status = 'rejected', review_note = '경력 증빙 필요'
           from users u where u.id = p.user_id and u.firebase_uid = 'e-rej'`,
      );
      const mine = await json<{ profile: unknown }>(await call('GET', '/experts/profile', 'e-rej'));
      expect(mine.profile).toMatchObject({ status: 'rejected', reviewNote: '경력 증빙 필요' });
      expect((await call('PATCH', '/experts/profile', 'e-rej', { bio: '증빙 추가' })).status).toBe(200);
      expect((await call('POST', '/experts/profile/submit', 'e-rej')).status).toBe(200);
    });

    it('a suspended profile cannot be edited', async () => {
      await call('POST', '/experts/profile', 'e-susp', { headline: '소개' });
      await db.query(
        `update expert_profiles p set status = 'suspended' from users u where u.id = p.user_id and u.firebase_uid = 'e-susp'`,
      );
      expect((await call('PATCH', '/experts/profile', 'e-susp', { headline: 'x' })).status).toBe(403);
    });
  });
});

describe('public experts', () => {
  let golfA: string;
  let golfB: string;
  let yoga: string;
  let pendingId: string;

  beforeAll(async () => {
    golfA = await approvedExpert('p-golf-a', ['sports-golf'], '골프A');
    golfB = await approvedExpert('p-golf-b', ['sports-golf', 'broadcast-mc'], '골프B');
    yoga = await approvedExpert('p-yoga', ['sports-taekwondo'], '요가');
    const pending = await call('POST', '/experts/profile', 'p-pending', {
      displayName: '대기',
      headline: '대기',
      categoryIds: [cat['sports-golf']],
      lessonGoals: ['hobby'],
      lessonModes: ['comment'],
    });
    pendingId = (await json<{ profile: { id: string } }>(pending)).profile.id;
    await call('POST', '/experts/profile/submit', 'p-pending');
    // 승인됐지만 계정이 정지된 전문가는 보이지 않아야 한다
    const banned = await approvedExpert('p-banned', ['sports-golf'], '정지');
    await db.query(`update users set status = 'suspended' where id = $1`, [banned]);
  });

  it('GET /experts/:id shows an approved expert without login, hiding review fields', async () => {
    const res = await call('GET', `/experts/${golfB}`);
    expect(res.status).toBe(200);
    const { expert } = await json<{ expert: Record<string, unknown> }>(res);
    expect(expert).toMatchObject({ id: golfB, displayName: '골프B', headline: '골프B 소개' });
    expect(expert).not.toHaveProperty('status');
    expect(expert).not.toHaveProperty('reviewNote');
  });

  it('GET /experts/:id 404 for pending, unknown or malformed ids', async () => {
    for (const id of [pendingId, '00000000-0000-0000-0000-000000000000', 'nope']) {
      expect((await call('GET', `/experts/${id}`)).status).toBe(404);
    }
  });

  it('filters by a sub category or its parent, approved and active only', async () => {
    const bySub = await json<{ experts: { id: string }[] }>(
      await call('GET', `/experts?categoryId=${cat['sports-golf']}`),
    );
    expect(bySub.experts.map((e) => e.id).sort()).toEqual([golfA, golfB].sort());

    const byParent = await json<{ experts: { id: string }[] }>(
      await call('GET', `/experts?categoryId=${cat['sports']}`),
    );
    expect(byParent.experts.map((e) => e.id).sort()).toEqual([golfA, golfB, yoga].sort());
  });

  it('pages with a cursor without repeats', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const q: string = `/experts?categoryId=${cat['sports']}&limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const page: { experts: { id: string }[]; nextCursor: string | null } = await json(await call('GET', q));
      seen.push(...page.experts.map((e) => e.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor && pages < 5);
    expect(pages).toBe(2);
    expect(seen.sort()).toEqual([golfA, golfB, yoga].sort());
  });

  it('400 for a bad query', async () => {
    for (const q of ['categoryId=x', 'limit=0', 'limit=51', 'limit=abc', 'cursor=garbage']) {
      expect((await call('GET', `/experts?${q}`)).status, q).toBe(400);
    }
  });
});
