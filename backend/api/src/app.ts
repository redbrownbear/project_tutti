import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import { getCategory, listCategories } from './categories.js';
import type { Db } from './db/types.js';
import {
  ExpertError,
  createProfile,
  decodeCursor,
  getOwnProfile,
  getPublicExpert,
  listPublicExperts,
  submitProfile,
  updateProfile,
} from './experts.js';
import { findOrCreateUser } from './users.js';
import type { CurrentUser } from './users.js';

/** 서버가 Firebase ID 토큰을 확인한 결과. 사용자 식별은 이 값만 쓴다. */
export type VerifiedToken = {
  uid: string;
  email: string | null;
};

/** 토큰을 확인하고, 유효하지 않으면 예외를 던진다. 테스트에서는 가짜로 바꿔 끼운다. */
export type VerifyIdToken = (idToken: string) => Promise<VerifiedToken>;

type AppEnv = {
  Variables: {
    user: CurrentUser;
  };
};

export type AppDeps = {
  verifyIdToken: VerifyIdToken;
  db: Db;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PG_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}(:?\d{2})?|Z)?$/;

const profileBody = z
  .object({
    displayName: z.string().trim().min(1).max(30).optional(),
    headline: z.string().trim().max(100).optional(),
    bio: z.string().trim().max(2000).optional(),
    categoryIds: z.array(z.string().regex(UUID)).max(10).optional(),
  })
  .strict();

function fail(c: Context, status: ContentfulStatusCode, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

class BadRequest extends Error {}

/** JSON 본문을 읽고 스키마로 확인한다. 틀리면 400. */
async function readBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new BadRequest('JSON 본문이 필요해요.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new BadRequest(`입력값을 확인해 주세요${issue ? `: ${issue.path.join('.') || '본문'}` : ''}.`);
  }
  return parsed.data;
}

/**
 * Authorization: Bearer <ID 토큰>을 확인하고 그 uid의 사용자를 DB에서 찾거나 만든다.
 * 클라이언트가 보낸 사용자 id는 믿지 않고, 확인된 토큰의 uid만 쓴다.
 */
function requireUser(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const match = /^Bearer\s+(.+)$/i.exec(c.req.header('authorization') ?? '');
    const token = match?.[1]?.trim();
    if (!token) {
      return fail(c, 401, 'auth.unauthorized', '로그인이 필요해요.');
    }
    let verified: VerifiedToken;
    try {
      verified = await deps.verifyIdToken(token);
    } catch {
      return fail(c, 401, 'auth.unauthorized', '로그인 정보가 올바르지 않거나 만료됐어요.');
    }
    const user = await findOrCreateUser(deps.db, verified);
    if (user.status !== 'active') {
      return fail(c, 403, 'auth.inactive', '이용이 제한된 계정이에요.');
    }
    c.set('user', user);
    await next();
  };
}

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof BadRequest) return fail(c, 400, 'validation', err.message);
    if (err instanceof ExpertError) return fail(c, err.status, err.code, err.message);
    console.error(err);
    return fail(c, 500, 'internal', '잠시 후 다시 시도해 주세요.');
  });
  app.notFound((c) => fail(c, 404, 'not_found', '찾을 수 없어요.'));

  app.get('/healthz', (c) => c.json({ status: 'ok' }));

  app.use('/auth/*', requireUser(deps));

  app.get('/auth/me', (c) => {
    const { id, uid, email, displayName, roles } = c.get('user');
    return c.json({ id, uid, email, displayName, roles });
  });

  // 카테고리는 로그인 전에도 둘러볼 수 있다
  app.get('/categories', async (c) => c.json({ categories: await listCategories(deps.db) }));

  app.get('/categories/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    const category = await getCategory(deps.db, id);
    if (!category) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json({ category });
  });

  // 내 전문가 프로필 — 상태와 관계없이 본인만 본다
  app.use('/experts/profile', requireUser(deps));
  app.use('/experts/profile/*', requireUser(deps));

  app.get('/experts/profile', async (c) => {
    const profile = await getOwnProfile(deps.db, c.get('user').id);
    if (!profile) return fail(c, 404, 'not_found', '전문가 프로필이 없어요.');
    return c.json({ profile });
  });

  app.post('/experts/profile', async (c) => {
    const input = await readBody(c, profileBody);
    return c.json({ profile: await createProfile(deps.db, c.get('user').id, input) }, 201);
  });

  app.patch('/experts/profile', async (c) => {
    const input = await readBody(c, profileBody);
    return c.json({ profile: await updateProfile(deps.db, c.get('user').id, input) });
  });

  app.post('/experts/profile/submit', async (c) => {
    return c.json({ profile: await submitProfile(deps.db, c.get('user').id) });
  });

  // 공개 전문가 목록 · 상세 — 승인된 전문가만, 로그인 없이 볼 수 있다
  app.get('/experts', async (c) => {
    const categoryId = c.req.query('categoryId');
    if (categoryId !== undefined && !UUID.test(categoryId)) throw new BadRequest('categoryId가 올바르지 않아요.');
    const limitRaw = c.req.query('limit');
    const limit = limitRaw === undefined ? 20 : Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new BadRequest('limit은 1~50이에요.');
    const cursorRaw = c.req.query('cursor');
    const cursor = cursorRaw === undefined ? undefined : decodeCursor(cursorRaw);
    if (cursor === null || (cursor && (!UUID.test(cursor.id) || !PG_TIMESTAMP.test(cursor.createdAt)))) {
      throw new BadRequest('cursor가 올바르지 않아요.');
    }
    return c.json(await listPublicExperts(deps.db, { categoryId, limit, cursor }));
  });

  app.get('/experts/:id', async (c) => {
    const id = c.req.param('id');
    const expert = UUID.test(id) ? await getPublicExpert(deps.db, id) : null;
    if (!expert) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json({ expert });
  });

  return app;
}
