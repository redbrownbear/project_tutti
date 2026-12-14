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
let expertId: string;

function call(method: string, path: string, uid?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (uid) headers.Authorization = `Bearer ok:${uid}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.request(path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}

async function json<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** 관리자 API로 승인까지 마친 전문가. */
async function approvedExpert(uid: string, slugs: string[]): Promise<string> {
  const res = await call('POST', '/experts/profile', uid, { displayName: uid, headline: '소개', categoryIds: slugs.map((s) => cat[s]), lessonGoals: ['hobby'], lessonModes: ['comment'] });
  const id = (await json<{ profile: { id: string } }>(res)).profile.id;
  await call('POST', '/experts/profile/submit', uid);
  expect((await call('POST', `/admin/experts/${id}/approve`, 'svc-admin', {})).status).toBe(200);
  return id;
}

const vocalService = () => ({
  categoryId: cat['music-voice'],
  title: '보컬 1곡 피드백',
  description: '구간별로 짚어 드려요',
  mediaType: 'audio',
  priceKrw: 30000,
});

beforeAll(async () => {
  db = await freshDb();
  app = createApp({ verifyIdToken: fakeVerify, db });
  for (const r of (await db.query<{ id: string; slug: string }>('select id, slug from categories')).rows) {
    cat[r.slug] = r.id;
  }
  const adminId = (await json<{ id: string }>(await call('GET', '/auth/me', 'svc-admin'))).id;
  await db.query(`insert into user_roles (user_id, role) values ($1, 'admin')`, [adminId]);
  expertId = await approvedExpert('svc-expert', ['music-voice', 'acting-camera']);
});

describe('registering services', () => {
  it('needs login', async () => {
    expect((await call('POST', '/expert-services', undefined, vocalService())).status).toBe(401);
  });

  it('an approved expert registers a service in their own category', async () => {
    const res = await call('POST', '/expert-services', 'svc-expert', vocalService());
    expect(res.status).toBe(201);
    const { service } = await json<{ service: Record<string, unknown> }>(res);
    expect(service).toMatchObject({
      expertId,
      category: { slug: 'music-voice', name: '성악' },
      title: '보컬 1곡 피드백',
      mediaType: 'audio',
      priceKrw: 30000,
      status: 'active',
    });
  });

  it('403 for someone who is not an approved expert', async () => {
    await call('POST', '/experts/profile', 'svc-draft', { headline: 'x', categoryIds: [cat['music-voice']] });
    for (const uid of ['svc-nobody', 'svc-draft']) {
      const res = await call('POST', '/expert-services', uid, vocalService());
      expect(res.status, uid).toBe(403);
      expect(await json(res)).toMatchObject({ error: { code: 'expert.not_approved' } });
    }
  });

  it('400 outside my categories or for a media type the category does not take', async () => {
    const other = await call('POST', '/expert-services', 'svc-expert', { ...vocalService(), categoryId: cat['sports-golf'] });
    expect(other.status).toBe(400);
    const wrongType = await call('POST', '/expert-services', 'svc-expert', {
      ...vocalService(),
      categoryId: cat['acting-camera'],
      mediaType: 'audio',
    });
    expect(wrongType.status).toBe(400);
  });

  it('400 for bad prices and fields', async () => {
    const bad = [
      { priceKrw: -1 },
      { priceKrw: 1000.5 },
      { priceKrw: '30000' },
      { priceKrw: 100_000_001 },
      { title: '' },
      { mediaType: 'gif' },
      { expertId: '00000000-0000-0000-0000-000000000000' },
    ];
    for (const patch of bad) {
      const res = await call('POST', '/expert-services', 'svc-expert', { ...vocalService(), ...patch });
      expect(res.status, JSON.stringify(patch)).toBe(400);
    }
  });
});

describe('updating and listing services', () => {
  let serviceId: string;

  beforeAll(async () => {
    const res = await call('POST', '/expert-services', 'svc-expert', { ...vocalService(), title: '수정용' });
    serviceId = (await json<{ service: { id: string } }>(res)).service.id;
  });

  it('the owner changes price and description', async () => {
    const res = await call('PATCH', `/expert-services/${serviceId}`, 'svc-expert', {
      priceKrw: 45000,
      description: '두 곡까지',
    });
    expect(res.status).toBe(200);
    expect((await json<{ service: unknown }>(res)).service).toMatchObject({
      title: '수정용',
      priceKrw: 45000,
      description: '두 곡까지',
    });
  });

  it("someone else's service looks like it does not exist", async () => {
    await approvedExpert('svc-other', ['music-voice']);
    for (const uid of ['svc-other', 'svc-nobody']) {
      expect((await call('PATCH', `/expert-services/${serviceId}`, uid, { priceKrw: 1 })).status, uid).toBe(404);
    }
  });

  it('category and media type cannot be changed', async () => {
    const res = await call('PATCH', `/expert-services/${serviceId}`, 'svc-expert', { mediaType: 'video' });
    expect(res.status).toBe(400);
  });

  it('public list shows only active services of an approved expert', async () => {
    const paused = (await json<{ service: { id: string } }>(
      await call('POST', '/expert-services', 'svc-expert', { ...vocalService(), title: '쉬는 중' }),
    )).service.id;
    await call('PATCH', `/expert-services/${paused}`, 'svc-expert', { status: 'paused' });

    const pub = await json<{ services: { id: string; title: string }[] }>(
      await call('GET', `/experts/${expertId}/services`),
    );
    expect(pub.services.map((s) => s.title)).not.toContain('쉬는 중');
    expect(pub.services.map((s) => s.id)).toContain(serviceId);

    const own = await json<{ services: { title: string; status: string }[] }>(
      await call('GET', '/experts/profile/services', 'svc-expert'),
    );
    expect(own.services.find((s) => s.title === '쉬는 중')?.status).toBe('paused');
  });

  it('a deleted service disappears and cannot be revived', async () => {
    const id = (await json<{ service: { id: string } }>(
      await call('POST', '/expert-services', 'svc-expert', { ...vocalService(), title: '지울 것' }),
    )).service.id;
    expect((await call('PATCH', `/expert-services/${id}`, 'svc-expert', { status: 'deleted' })).status).toBe(200);
    expect((await call('PATCH', `/expert-services/${id}`, 'svc-expert', { status: 'active' })).status).toBe(404);
    const own = await json<{ services: { id: string }[] }>(await call('GET', '/experts/profile/services', 'svc-expert'));
    expect(own.services.map((s) => s.id)).not.toContain(id);
  });

  it('404 for services of an expert who is not public', async () => {
    const draft = (await json<{ profile: { id: string } }>(
      await call('POST', '/experts/profile', 'svc-hidden', { headline: 'x' }),
    )).profile.id;
    expect((await call('GET', `/experts/${draft}/services`)).status).toBe(404);
    expect((await call('GET', '/experts/nope/services')).status).toBe(404);
  });
});

describe('open categories (오픈 예정 분야)', () => {
  it('lists closed fields with isOpen=false and refuses services there', async () => {
    const { categories } = await json<{ categories: { slug: string; isOpen: boolean }[] }>(await call('GET', '/categories'));
    expect(categories.find((c) => c.slug === 'music')?.isOpen).toBe(true);
    expect(categories.find((c) => c.slug === 'music-piano')?.isOpen).toBe(true);
    expect(categories.find((c) => c.slug === 'acting')?.isOpen).toBe(false);
    expect(categories.find((c) => c.slug === 'acting-free')?.isOpen).toBe(false);

    await approvedExpert('svc-dancer', ['acting-free']);
    const res = await call('POST', '/expert-services', 'svc-dancer', {
      categoryId: cat['acting-free'],
      title: '발레 바리에이션 피드백',
      mediaType: 'video',
      priceKrw: 50000,
    });
    expect(res.status).toBe(400);
  });
});

describe('QA H-2: 가격 검증', () => {
  it('0원 · 단위 밖 · 범위 밖 가격을 막는다', async () => {
    for (const priceKrw of [0, 12345, 100_000_000]) {
      const res = await call('POST', '/expert-services', 'svc-expert', { ...vocalService(), priceKrw });
      expect(res.status).toBe(400);
    }
    const ok = await call('POST', '/expert-services', 'svc-expert', { ...vocalService(), priceKrw: 30000 });
    expect(ok.status).toBe(201);
    const id = (await json<{ service: { id: string } }>(ok)).service.id;
    expect((await call('PATCH', `/expert-services/${id}`, 'svc-expert', { priceKrw: 0 })).status).toBe(400);
  });
});
