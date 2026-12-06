import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { VerifyIdToken } from '../src/app.js';
import { freshDb } from './helpers.js';

/** `ok:<uid>` 또는 `ok:<uid>:<email>`만 통과시키는 가짜 확인기. */
const fakeVerify: VerifyIdToken = async (token) => {
  const m = /^ok:([^:]+)(?::(.+))?$/.exec(token);
  if (!m?.[1]) throw new Error('invalid token');
  return { uid: m[1], email: m[2] ?? null };
};

let db: PGlite;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await freshDb();
  app = createApp({ verifyIdToken: fakeVerify, db });
});

const me = (token?: string, extra: Record<string, string> = {}) =>
  app.request('/auth/me', { headers: token ? { Authorization: `Bearer ${token}`, ...extra } : extra });

describe('GET /healthz', () => {
  it('returns ok', async () => {
    const res = await app.request('/healthz');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});

describe('GET /auth/me', () => {
  it('401 without Authorization header', async () => {
    const res = await me();
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: 'auth.unauthorized' } });
  });

  it('401 with invalid token', async () => {
    expect((await me('bad-token')).status).toBe(401);
  });

  it('401 with non-Bearer scheme', async () => {
    const res = await app.request('/auth/me', { headers: { Authorization: 'Basic ok:u1' } });
    expect(res.status).toBe(401);
  });

  it('creates the user on first call with the user role', async () => {
    const res = await me('ok:new-1:new1@example.com');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; uid: string; email: string; roles: string[] };
    expect(body).toMatchObject({ uid: 'new-1', email: 'new1@example.com', roles: ['user'] });
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns the same user on later calls without duplicating rows', async () => {
    const first = (await (await me('ok:same-1')).json()) as { id: string };
    const second = (await (await me('ok:same-1')).json()) as { id: string };
    expect(second.id).toBe(first.id);
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from users where firebase_uid = 'same-1'`,
    );
    expect(rows[0]?.n).toBe(1);
  });

  it('concurrent first calls create one user', async () => {
    const results = await Promise.all([me('ok:race-1'), me('ok:race-1'), me('ok:race-1')]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from users where firebase_uid = 'race-1'`);
    expect(rows[0]?.n).toBe(1);
  });

  it('ignores a client-sent user id', async () => {
    const res = await app.request('/auth/me?uid=someone-else', {
      headers: { Authorization: 'Bearer ok:real-1', 'x-user-id': 'someone-else' },
    });
    expect(await res.json()).toMatchObject({ uid: 'real-1' });
  });

  it('returns every role the user holds', async () => {
    const { id } = (await (await me('ok:pro-1')).json()) as { id: string };
    await db.query(`insert into user_roles (user_id, role) values ($1, 'expert')`, [id]);
    expect(await (await me('ok:pro-1')).json()).toMatchObject({ roles: ['expert', 'user'] });
  });

  it('follows an email change on the token', async () => {
    await me('ok:mail-1:old@example.com');
    expect(await (await me('ok:mail-1:new@example.com')).json()).toMatchObject({ email: 'new@example.com' });
  });

  it('403 for a suspended user', async () => {
    await me('ok:bad-1');
    await db.query(`update users set status = 'suspended' where firebase_uid = 'bad-1'`);
    const res = await me('ok:bad-1');
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: 'auth.inactive' } });
  });
});

describe('categories', () => {
  let musicId: string;

  beforeAll(async () => {
    const music = await db.query<{ id: string }>(
      `insert into categories (slug, name, sort_order) values ('music', '음악', 1) returning id`,
    );
    musicId = music.rows[0]!.id;
    await db.query(
      `insert into categories (slug, name, sort_order, parent_id, media_types) values
         ('vocal', '보컬', 2, $1, '{audio,video}'),
         ('composition', '작곡', 1, $1, '{audio}'),
         ('hidden', '숨김', 3, $1, '{}')`,
      [musicId],
    );
    await db.query(`update categories set is_active = false where slug = 'hidden'`);
    await db.query(`insert into categories (slug, name, sort_order) values ('sports', '운동', 2)`);
  });

  it('GET /categories lists active categories without login, ordered', async () => {
    const res = await app.request('/categories');
    expect(res.status).toBe(200);
    const { categories } = (await res.json()) as { categories: { slug: string; parentId: string | null }[] };
    expect(categories.map((c) => c.slug)).toEqual(['music', 'composition', 'vocal', 'sports']);
    expect(categories.find((c) => c.slug === 'vocal')?.parentId).toBe(musicId);
  });

  it('GET /categories/:id returns the category with active children', async () => {
    const res = await app.request(`/categories/${musicId}`);
    expect(res.status).toBe(200);
    const { category } = (await res.json()) as {
      category: { slug: string; children: { slug: string; mediaTypes: string[] }[] };
    };
    expect(category.slug).toBe('music');
    expect(category.children.map((c) => c.slug)).toEqual(['composition', 'vocal']);
    expect(category.children[1]?.mediaTypes).toEqual(['audio', 'video']);
  });

  it('404 for an unknown, inactive or malformed id', async () => {
    const hidden = await db.query<{ id: string }>(`select id from categories where slug = 'hidden'`);
    for (const id of ['00000000-0000-0000-0000-000000000000', hidden.rows[0]!.id, 'not-a-uuid']) {
      const res = await app.request(`/categories/${id}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: 'not_found' } });
    }
  });
});
