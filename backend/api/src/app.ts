import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';

/** 서버가 Firebase ID 토큰을 확인한 결과. 사용자 식별은 이 값만 쓴다. */
export type VerifiedToken = {
  uid: string;
  email: string | null;
};

/** 토큰을 확인하고, 유효하지 않으면 예외를 던진다. 테스트에서는 가짜로 바꿔 끼운다. */
export type VerifyIdToken = (idToken: string) => Promise<VerifiedToken>;

type AppEnv = {
  Variables: {
    auth: VerifiedToken;
  };
};

export type AppDeps = {
  verifyIdToken: VerifyIdToken;
};

function unauthorized(message: string) {
  return { error: { code: 'auth.unauthorized', message } };
}

/**
 * Authorization: Bearer <ID 토큰>을 확인한다.
 * 클라이언트가 보낸 사용자 id는 믿지 않고, 확인된 토큰의 uid만 컨텍스트에 둔다.
 */
function requireAuth(verifyIdToken: VerifyIdToken): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    const token = match?.[1]?.trim();
    if (!token) {
      return c.json(unauthorized('로그인이 필요해요.'), 401);
    }
    let verified: VerifiedToken;
    try {
      verified = await verifyIdToken(token);
    } catch {
      return c.json(unauthorized('로그인 정보가 올바르지 않거나 만료됐어요.'), 401);
    }
    c.set('auth', verified);
    await next();
  };
}

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();

  app.get('/healthz', (c) => c.json({ status: 'ok' }));

  app.use('/auth/*', requireAuth(deps.verifyIdToken));

  app.get('/auth/me', (c) => {
    const { uid, email } = c.get('auth');
    // TODO: PostgreSQL users · user_roles에서 사용자와 역할을 찾거나 만든다.
    return c.json({ uid, email });
  });

  return app;
}
