import type { MiddlewareHandler } from 'hono';
import type { AppDeps, AppEnv, VerifiedToken } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { fail } from '../../lib/http.js';
import { findOrCreateUser } from '../users/service.js';

/**
 * Authorization: Bearer <ID 토큰>을 확인하고 그 uid의 사용자를 DB에서 찾거나 만든다.
 * 클라이언트가 보낸 사용자 id는 믿지 않고, 확인된 토큰의 uid만 쓴다.
 * 관리자 접속 제한(adminAccess)이 켜져 있으면 Google 로그인 토큰은 관리자 경로(adminRoute)에서만 받는다.
 */
export function requireUser(deps: AppDeps, opts: { adminRoute?: boolean } = {}): MiddlewareHandler<AppEnv> {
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
    // Google 로그인은 관리자 전용이다 — 일반 웹 · 앱 API(수강생 · 선생님)는 카카오 · 네이버로만 쓴다
    if (deps.adminAccess && verified.signInProvider === 'google.com' && !opts.adminRoute) {
      return fail(c, 403, 'auth.provider_not_allowed', '카카오나 네이버로 로그인해 주세요.');
    }
    // 이메일 · 비밀번호 로그인은 허용한 테스트 계정만(누구나 Firebase로 가입해 들어오지 못하게)
    if (deps.adminAccess && verified.signInProvider === 'password' && !opts.adminRoute) {
      const email = verified.email?.toLowerCase() ?? '';
      if (!(deps.testLoginEmails ?? []).some((e) => e.toLowerCase() === email)) {
        return fail(c, 403, 'auth.provider_not_allowed', '카카오나 네이버로 로그인해 주세요.');
      }
    }
    const user = await findOrCreateUser(deps.db, verified);
    if (user.status !== 'active') {
      return fail(c, 403, 'auth.inactive', '이용이 제한된 계정이에요.');
    }
    c.set('user', user);
    c.set('token', verified);
    await next();
  };
}

/**
 * requireUser 뒤에 붙인다. 관리자 역할은 DB(user_roles)로만 판단한다.
 * adminAccess가 있으면 그 도메인의 Google 계정(이메일 확인됨)으로 로그인했을 때만 통과한다 —
 * 역할이 있어도 카카오 · 네이버 · 이메일 비밀번호 로그인으로는 관리자 API를 쓸 수 없다.
 */
export function requireAdmin(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user');
    const access = deps.adminAccess;
    if (access) {
      const token = c.get('token');
      const email = token.email?.toLowerCase() ?? '';
      const domainOk = access.emailDomains.some((d) => email.endsWith(`@${d.toLowerCase()}`));
      if (token.signInProvider !== 'google.com' || token.emailVerified !== true || !domainOk) {
        return fail(c, 403, 'auth.admin_account_required', '회사 Google 계정으로 로그인해야 해요.');
      }
      if (!user.roles.includes('admin') && access.bootstrapEmails?.some((e) => e.toLowerCase() === email)) {
        await grantBootstrapAdmin(deps.db, user.id, email);
        user.roles = [...user.roles, 'admin'];
      }
    }
    if (!user.roles.includes('admin')) {
      return fail(c, 403, 'auth.forbidden', '관리자만 쓸 수 있어요.');
    }
    await next();
  };
}

async function grantBootstrapAdmin(db: SqlExecutor, userId: string, email: string) {
  const added = await db.query<{ user_id: string }>(
    `insert into user_roles (user_id, role) values ($1, 'admin') on conflict do nothing returning user_id`,
    [userId],
  );
  if (added.rows.length) {
    await db.query(
      `insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, 'admin.bootstrap_grant', 'user', $2, $3)`,
      [userId, userId, JSON.stringify({ email })],
    );
  }
}
