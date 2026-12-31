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
    const music = await db.query<{ id: string }>(`select id from categories where slug = 'music'`);
    musicId = music.rows[0]!.id;
    await db.query(
      `insert into categories (slug, name, sort_order, parent_id, is_active) values ('music-hidden', '숨김', 99, $1, false)`,
      [musicId],
    );
  });

  it('GET /categories lists the seeded active categories without login, ordered', async () => {
    const res = await app.request('/categories');
    expect(res.status).toBe(200);
    const { categories } = (await res.json()) as { categories: { slug: string; parentId: string | null }[] };
    const top = categories.filter((c) => c.parentId === null).map((c) => c.slug);
    expect(top).toEqual(['music', 'sports', 'broadcast', 'acting', 'consult']);
    expect(categories).toHaveLength(75); // 0091: 7개 더하고 안 쓰는 6개를 끔
    expect(categories.map((c) => c.slug)).not.toContain('music-hidden');
    expect(categories.find((c) => c.slug === 'music-voice')?.parentId).toBe(musicId);
  });

  it('GET /categories/:id returns the category with active children in order', async () => {
    const res = await app.request(`/categories/${musicId}`);
    expect(res.status).toBe(200);
    const { category } = (await res.json()) as {
      category: { slug: string; children: { slug: string; mediaTypes: string[] }[] };
    };
    expect(category.slug).toBe('music');
    expect(category.children.map((c) => c.slug).slice(0, 4)).toEqual(['music-piano', 'music-voice', 'music-violin', 'music-cello']);
    expect(category.children).toHaveLength(50);
    expect(category.children[0]?.mediaTypes).toEqual(['audio', 'video', 'image', 'document']);
  });

  it('404 for an unknown, inactive or malformed id', async () => {
    const hidden = await db.query<{ id: string }>(`select id from categories where slug = 'music-hidden'`);
    for (const id of ['00000000-0000-0000-0000-000000000000', hidden.rows[0]!.id, 'not-a-uuid']) {
      const res = await app.request(`/categories/${id}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: 'not_found' } });
    }
  });
});

describe('CORS', () => {
  it('allows the hosting site and localhost, not others', async () => {
    const { createApp } = await import('../src/app.js');
    const app = createApp({ verifyIdToken: async () => { throw new Error('no'); }, db: {} as never });
    const pre = (origin: string) =>
      app.request('/categories', {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
      });
    for (const ok of ['https://project-masters-dev.web.app', 'https://project-masters-dev-admin.web.app', 'http://localhost:5000', 'https://lesson-link.co', 'https://www.lesson-link.co', 'https://admin.lesson-link.co']) {
      const res = await pre(ok);
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe(ok);
    }
    for (const no of ['https://evil.example.com', 'https://lesson-link.co.evil.example', 'http://lesson-link.co', 'https://x.lesson-link.co']) {
      expect((await pre(no)).headers.get('access-control-allow-origin')).toBeNull();
    }
  });
});

describe('baseCorsOrigins', () => {
  it('only the given project hosting and localhost', async () => {
    const { baseCorsOrigins } = await import('../src/app.js');
    const o = baseCorsOrigins('project-masters-live');
    const ok = (u: string) => o.some((r) => r.test(u));
    expect(ok('https://project-masters-live.web.app')).toBe(true);
    expect(ok('https://project-masters-live.firebaseapp.com')).toBe(true);
    expect(ok('http://localhost:5000')).toBe(true);
    expect(ok('https://project-masters-dev.web.app')).toBe(false);
    expect(ok('https://lesson-link.co')).toBe(false);
    expect(ok('https://project-masters-live.web.app.evil.example')).toBe(false);
  });
});
