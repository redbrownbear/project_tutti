import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { getCategory, listCategories } from './categories.js';
import type { SqlExecutor } from './db/migrate.js';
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
  db: SqlExecutor;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(c: Context, status: ContentfulStatusCode, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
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

  return app;
}
