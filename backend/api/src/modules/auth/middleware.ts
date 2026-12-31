import type { MiddlewareHandler } from 'hono';
import { audit } from '../../lib/audit.js';
import type { AppDeps, AppEnv, VerifiedToken } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { fail } from '../../lib/http.js';
import { findOrCreateUser } from '../users/service.js';

/**
 * Authorization: Bearer <ID 토큰>을 확인하고 그 uid의 사용자를 DB에서 찾거나 만든다.
 * 클라이언트가 보낸 사용자 id는 믿지 않고, 확인된 토큰의 uid만 쓴다.
 * Google 로그인은 일반 회원도 쓴다(웹 v4 #22). 관리자 API는 requireAdmin이 회사 도메인 Google 계정인지 따로 확인한다.
 */
export function requireUser(deps: AppDeps, opts: { adminRoute?: boolean } = {}): MiddlewareHandler<AppEnv> {
  const scope = opts.adminRoute ? 'admin' : 'member';
  return async (c, next) => {
    // '/orders'와 '/orders/*'에 함께 걸린 주소처럼 한 요청이 여러 번 지나갈 때는 처음 한 번만 확인한다(같은 요청 · 같은 토큰).
    // 관리자용과 회원용은 조건이 달라 서로 대신하지 않는다
    if (c.get('authScope') === scope) return next();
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
    // 관리자 계정은 관리자 화면(/admin/*)에서만 쓴다 — 일반 사이트 · 앱에는 들어오지 못한다(사용자 요청 2026-12-23).
    // 회원 정보를 만들기 전에 막아서, 관리자 목록에만 있는 계정이 일반 회원으로 쌓이지 않게 한다
    if (!opts.adminRoute && adminListed(deps, verified)) {
      return fail(c, 403, ADMIN_ONLY, ADMIN_ONLY_MESSAGE);
    }
    // 이메일 · 비밀번호 로그인은 허용한 테스트 계정만(누구나 Firebase로 가입해 들어오지 못하게)
    if (deps.adminAccess && verified.signInProvider === 'password' && !opts.adminRoute) {
      const email = verified.email?.toLowerCase() ?? '';
      // 개발 환경은 허가 목록(devAccess.accounts)의 이메일도 테스트 로그인으로 받는다
      const allowed = [...(deps.testLoginEmails ?? []), ...(deps.devAccess?.accounts ?? [])];
      if (!allowed.some((e) => e.toLowerCase() === email)) {
        return fail(c, 403, 'auth.provider_not_allowed', '카카오 · 네이버 · 구글로 로그인해 주세요.');
      }
    }
    // 개발 환경은 허용한 사람만(계정을 만들기 전에 막아서 DEV DB에 모르는 사람이 쌓이지 않게)
    if (deps.devAccess && !devAccessAllowed(deps.devAccess, verified)) {
      return fail(c, 403, 'auth.dev_only', '개발 환경이에요. 허가된 계정만 들어올 수 있어요.');
    }
    const user = await findOrCreateUser(deps.db, verified);
    if (user.status !== 'active') {
      return fail(c, 403, 'auth.inactive', '이용이 제한된 계정이에요.');
    }
    if (!opts.adminRoute && user.roles.includes('admin')) {
      return fail(c, 403, ADMIN_ONLY, ADMIN_ONLY_MESSAGE);
    }
    c.set('user', user);
    c.set('token', verified);
    c.set('authScope', scope);
    await next();
  };
}

const ADMIN_ONLY = 'auth.admin_account';
const ADMIN_ONLY_MESSAGE = '관리자 계정은 관리자 화면에서만 쓸 수 있어요.';

/** 배포 설정에 관리자로 적어 둔 계정인지: 개발 환경 관리자 테스트 계정(이메일 · 비밀번호) 또는 첫 관리자(회사 Google 계정) */
function adminListed(deps: AppDeps, t: VerifiedToken): boolean {
  if (devAdminEmail(deps, t)) return true;
  const email = t.email?.toLowerCase() ?? '';
  if (!email || t.signInProvider !== 'google.com' || t.emailVerified !== true) return false;
  return (deps.adminAccess?.bootstrapEmails ?? []).some((e) => e.toLowerCase() === email);
}

function devAccessAllowed(access: NonNullable<AppDeps['devAccess']>, t: VerifiedToken): boolean {
  const email = t.email?.toLowerCase() ?? '';
  const accounts = [...access.accounts, ...(access.adminAccounts ?? [])].map((a) => a.toLowerCase());
  if (accounts.includes(t.uid.toLowerCase())) return true;
  if (email && accounts.includes(email)) return true;
  // 도메인으로 허용하는 건 이메일 소유가 확인된 Google 로그인만(아무 이메일로 가입해 들어오지 못하게)
  return (
    t.signInProvider === 'google.com' &&
    t.emailVerified === true &&
    access.emailDomains.some((d) => email.endsWith(`@${d.toLowerCase()}`))
  );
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
    // 개발 환경 전용 관리자 테스트 계정(이메일 · 비밀번호). LIVE에는 devAccess가 없어 이 길이 없다
    const devAdmin = devAdminEmail(deps, c.get('token'));
    if (devAdmin) {
      if (!user.roles.includes('admin')) {
        await grantBootstrapAdmin(deps.db, user.id, devAdmin);
        user.roles = [...user.roles, 'admin'];
      }
    } else if (access) {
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
      // 관리자 웹에서 미리 등록한 이메일(admin_invites)이면 처음 들어올 때 역할을 주고 등록을 지운다
      if (!user.roles.includes('admin') && (await acceptAdminInvite(deps.db, user.id, email))) {
        user.roles = [...user.roles, 'admin'];
      }
    }
    if (!user.roles.includes('admin')) {
      return fail(c, 403, 'auth.forbidden', '관리자만 쓸 수 있어요.');
    }
    await next();
  };
}

function devAdminEmail(deps: AppDeps, t: VerifiedToken): string | null {
  const list = deps.devAccess?.adminAccounts ?? [];
  const email = t.email?.toLowerCase() ?? '';
  if (!list.length || t.signInProvider !== 'password' || !email) return null;
  return list.some((a) => a.toLowerCase() === email) ? email : null;
}

async function acceptAdminInvite(db: SqlExecutor, userId: string, email: string): Promise<boolean> {
  const inv = await db.query<{ invited_by: string | null }>(`delete from admin_invites where email = $1 returning invited_by`, [email]);
  const row = inv.rows[0];
  if (!row) return false;
  await db.query(
    `insert into user_roles (user_id, role, granted_by) values ($1, 'admin', $2) on conflict do nothing`,
    [userId, row.invited_by],
  );
  await audit(db, { actorId: row.invited_by ?? userId, action: 'admin.invite_accept', targetType: 'user', targetId: userId, detail: { email } });
  return true;
}

async function grantBootstrapAdmin(db: SqlExecutor, userId: string, email: string) {
  const added = await db.query<{ user_id: string }>(
    `insert into user_roles (user_id, role) values ($1, 'admin') on conflict do nothing returning user_id`,
    [userId],
  );
  if (added.rows.length) {
    await audit(db, { actorId: userId, action: 'admin.bootstrap_grant', targetType: 'user', targetId: userId, detail: { email } });
  }
}
