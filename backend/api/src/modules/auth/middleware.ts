import type { MiddlewareHandler } from 'hono';
import type { AppDeps, AppEnv, VerifiedToken } from '../../lib/context.js';
import { fail } from '../../lib/http.js';
import { findOrCreateUser } from '../users/service.js';

/**
 * Authorization: Bearer <ID 토큰>을 확인하고 그 uid의 사용자를 DB에서 찾거나 만든다.
 * 클라이언트가 보낸 사용자 id는 믿지 않고, 확인된 토큰의 uid만 쓴다.
 */
export function requireUser(deps: AppDeps): MiddlewareHandler<AppEnv> {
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
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user').roles.includes('admin')) {
    return fail(c, 403, 'auth.forbidden', '관리자만 쓸 수 있어요.');
  }
  await next();
};
