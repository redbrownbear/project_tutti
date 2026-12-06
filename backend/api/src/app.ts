import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import { listExpertsForReview, reviewExpert } from './admin.js';
import { getCategory, listCategories } from './categories.js';
import type { Db } from './db/types.js';
import { ApiError } from './errors.js';
import {
  createProfile,
  decodeCursor,
  encodeCursor,
  getOwnProfile,
  getPublicExpert,
  listPublicExperts,
  submitProfile,
  updateProfile,
} from './experts.js';
import { ORDER_STATUSES } from './orderStates.js';
import type { OrderStatus } from './orderStates.js';
import { cancelOrder, createOrder, getOrderFor, listOrdersFor } from './orders.js';
import { createService, listOwnServices, listPublicServices, updateService } from './services.js';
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

const approveBody = z.object({ note: z.string().trim().max(500).optional() }).strict();
const rejectBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
// 가격 상한은 정책이 아니라 입력 오류를 막는 안전선(1억 원). 실제 가격 정책은 정해지면 따로 둔다
const MAX_PRICE_KRW = 100_000_000;
const priceKrw = z.number().int().min(0).max(MAX_PRICE_KRW);
const createServiceBody = z
  .object({
    categoryId: z.string().regex(UUID),
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(2000).optional(),
    mediaType: z.enum(['audio', 'video', 'image', 'document', 'other']),
    priceKrw,
  })
  .strict();
const updateServiceBody = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(2000).optional(),
    priceKrw: priceKrw.optional(),
    status: z.enum(['active', 'paused', 'deleted']).optional(),
  })
  .strict();

const createOrderBody = z.object({ serviceId: z.string().regex(UUID) }).strict();
const cancelOrderBody = z.object({ reason: z.string().trim().max(500).optional() }).strict();

const EXPERT_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'suspended'] as const;

function parseLimit(raw: string | undefined): number {
  const limit = raw === undefined ? 20 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new BadRequest('limit은 1~50이에요.');
  return limit;
}

function parseCursor(raw: string | undefined): { createdAt: string; id: string } | undefined {
  if (raw === undefined) return undefined;
  const cursor = decodeCursor(raw);
  if (!cursor || !UUID.test(cursor.id) || !PG_TIMESTAMP.test(cursor.createdAt)) {
    throw new BadRequest('cursor가 올바르지 않아요.');
  }
  return cursor;
}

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

/** requireUser 뒤에 붙인다. 관리자 역할은 DB(user_roles)로만 판단한다. */
const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user').roles.includes('admin')) {
    return fail(c, 403, 'auth.forbidden', '관리자만 쓸 수 있어요.');
  }
  await next();
};

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof BadRequest) return fail(c, 400, 'validation', err.message);
    if (err instanceof ApiError) return fail(c, err.status, err.code, err.message);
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

  app.get('/experts/profile/services', async (c) => {
    return c.json({ services: await listOwnServices(deps.db, c.get('user').id) });
  });

  // 전문가 서비스 등록 · 수정 — 본인 것만
  app.use('/expert-services', requireUser(deps));
  app.use('/expert-services/*', requireUser(deps));

  app.post('/expert-services', async (c) => {
    const input = await readBody(c, createServiceBody);
    return c.json({ service: await createService(deps.db, c.get('user').id, input) }, 201);
  });

  app.patch('/expert-services/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '서비스가 없어요.');
    const input = await readBody(c, updateServiceBody);
    return c.json({ service: await updateService(deps.db, c.get('user').id, id, input) });
  });

  // 승인된 전문가의 판매 중인 서비스 — 로그인 없이 볼 수 있다
  app.get('/experts/:id/services', async (c) => {
    const id = c.req.param('id');
    const services = UUID.test(id) ? await listPublicServices(deps.db, id) : null;
    if (!services) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json({ services });
  });

  // 공개 전문가 목록 · 상세 — 승인된 전문가만, 로그인 없이 볼 수 있다
  app.get('/experts', async (c) => {
    const categoryId = c.req.query('categoryId');
    if (categoryId !== undefined && !UUID.test(categoryId)) throw new BadRequest('categoryId가 올바르지 않아요.');
    const limit = parseLimit(c.req.query('limit'));
    const cursor = parseCursor(c.req.query('cursor'));
    return c.json(await listPublicExperts(deps.db, { categoryId, limit, cursor }));
  });

  app.get('/experts/:id', async (c) => {
    const id = c.req.param('id');
    const expert = UUID.test(id) ? await getPublicExpert(deps.db, id) : null;
    if (!expert) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json({ expert });
  });

  // 주문 — 구매자와 그 전문가만 본다 ------------------------------------
  app.use('/orders', requireUser(deps));
  app.use('/orders/*', requireUser(deps));

  app.post('/orders', async (c) => {
    const { serviceId } = await readBody(c, createOrderBody);
    return c.json({ order: await createOrder(deps.db, c.get('user').id, serviceId) }, 201);
  });

  app.get('/orders', async (c) => {
    const role = c.req.query('role') ?? 'buyer';
    if (role !== 'buyer' && role !== 'expert') throw new BadRequest('role은 buyer 또는 expert예요.');
    const status = c.req.query('status');
    if (status !== undefined && !(ORDER_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequest('status가 올바르지 않아요.');
    }
    const limit = parseLimit(c.req.query('limit'));
    const cursor = parseCursor(c.req.query('cursor'));
    const { orders, nextCursor } = await listOrdersFor(deps.db, c.get('user').id, {
      role,
      status: status as OrderStatus | undefined,
      limit,
      cursor,
    });
    return c.json({ orders, nextCursor: nextCursor ? encodeCursor(nextCursor) : null });
  });

  app.get('/orders/:id', async (c) => {
    const id = c.req.param('id');
    const order = UUID.test(id) ? await getOrderFor(deps.db, c.get('user').id, id) : null;
    if (!order) return fail(c, 404, 'not_found', '주문이 없어요.');
    return c.json({ order });
  });

  app.post('/orders/:id/cancel', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '주문이 없어요.');
    const { reason } = await readBody(c, cancelOrderBody);
    return c.json({ order: await cancelOrder(deps.db, c.get('user').id, id, reason) });
  });

  // 관리자 ---------------------------------------------------------------
  app.use('/admin/*', requireUser(deps), requireAdmin);

  app.get('/admin/experts', async (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!(EXPERT_STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    const experts = await listExpertsForReview(deps.db, status as (typeof EXPERT_STATUSES)[number], 100);
    return c.json({ experts });
  });

  app.post('/admin/experts/:id/approve', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '전문가 프로필이 없어요.');
    const { note } = await readBody(c, approveBody);
    return c.json(await reviewExpert(deps.db, c.get('user').id, id, { approve: true, note }));
  });

  app.post('/admin/experts/:id/reject', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '전문가 프로필이 없어요.');
    const { reason } = await readBody(c, rejectBody);
    return c.json(await reviewExpert(deps.db, c.get('user').id, id, { approve: false, reason }));
  });

  return app;
}
