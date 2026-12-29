// 관리자 계정 관리 — 관리자 목록, 이메일로 관리자 추가(미리 등록), 회원을 관리자로 지정 · 해제.
// 관리자 API는 회사 도메인 Google 로그인만 통과하므로(requireAdmin) 그 도메인 이메일만 받는다.
import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { idParam, readBody } from '../../lib/http.js';
import { audit } from '../experts/review.js';

export type AdminAccount = { id: string; email: string | null; displayName: string | null; grantedAt: string };
export type AdminInvite = { email: string; createdAt: string };

function domainAllowed(deps: AppDeps, email: string | null): boolean {
  const domains = deps.adminAccess?.emailDomains;
  if (!domains) return true; // 도메인 제한이 꺼진 환경(로컬 테스트)
  const e = (email ?? '').toLowerCase();
  return domains.some((d) => e.endsWith(`@${d.toLowerCase()}`));
}

function domainMessage(deps: AppDeps): string {
  const d = deps.adminAccess?.emailDomains ?? [];
  return `회사 Google 계정(${d.map((x) => `@${x}`).join(', ')})만 관리자로 지정할 수 있어요.`;
}

export async function listAdmins(db: SqlExecutor): Promise<{ admins: AdminAccount[]; invites: AdminInvite[] }> {
  const a = await db.query<{ id: string; email: string | null; display_name: string | null; granted_at: string }>(
    `select u.id, u.email, u.display_name, r.granted_at::text
       from user_roles r join users u on u.id = r.user_id
      where r.role = 'admin' and u.status <> 'deleted'
      order by r.granted_at, u.id`,
  );
  const i = await db.query<{ email: string; created_at: string }>(
    `select email, created_at::text from admin_invites order by created_at, email`,
  );
  return {
    admins: a.rows.map((r) => ({ id: r.id, email: r.email, displayName: r.display_name, grantedAt: r.granted_at })),
    invites: i.rows.map((r) => ({ email: r.email, createdAt: r.created_at })),
  };
}

async function grantAdmin(tx: SqlExecutor, actorId: string, userId: string, detail: Record<string, unknown>) {
  const added = await tx.query(
    `insert into user_roles (user_id, role, granted_by) values ($1, 'admin', $2) on conflict do nothing returning user_id`,
    [userId, actorId],
  );
  if (!added.rows.length) throw new ApiError(409, 'admin.already', '이미 관리자예요.');
  await audit(tx, { actorId, action: 'admin.grant', targetType: 'user', targetId: userId, detail });
}

/** 이메일로 관리자 추가. 이미 가입한 회원이면 바로 역할을 주고, 아니면 처음 들어올 때 받도록 등록해 둔다. */
export async function addAdminByEmail(
  db: Db,
  deps: AppDeps,
  actorId: string,
  rawEmail: string,
): Promise<{ result: 'granted' | 'invited'; userId: string | null }> {
  const email = rawEmail.trim().toLowerCase();
  if (!domainAllowed(deps, email)) throw new ApiError(400, 'admin.domain', domainMessage(deps));
  return db.transaction(async (tx) => {
    const users = await tx.query<{ id: string; status: string; is_admin: boolean }>(
      `select u.id, u.status, exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin') as is_admin
         from users u where lower(u.email) = $1 and u.status <> 'deleted'
        order by u.created_at limit 1`,
      [email],
    );
    const u = users.rows[0];
    if (u) {
      if (u.is_admin) throw new ApiError(409, 'admin.already', '이미 관리자예요.');
      if (u.status !== 'active') throw new ApiError(409, 'admin.inactive', '이용 정지된 회원이에요. 정지를 먼저 풀어 주세요.');
      await grantAdmin(tx, actorId, u.id, { email, via: 'email' });
      return { result: 'granted' as const, userId: u.id };
    }
    const ins = await tx.query(
      `insert into admin_invites (email, invited_by) values ($1, $2) on conflict do nothing returning email`,
      [email, actorId],
    );
    if (!ins.rows.length) throw new ApiError(409, 'admin.already_invited', '이미 등록해 둔 이메일이에요.');
    await audit(tx, { actorId, action: 'admin.invite', targetType: 'admin_invite', targetId: email, detail: { email } });
    return { result: 'invited' as const, userId: null };
  });
}

export async function cancelAdminInvite(db: Db, actorId: string, rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  await db.transaction(async (tx) => {
    const del = await tx.query(`delete from admin_invites where email = $1 returning email`, [email]);
    if (!del.rows.length) throw new ApiError(404, 'not_found', '등록된 이메일이 없어요.');
    await audit(tx, { actorId, action: 'admin.invite_cancel', targetType: 'admin_invite', targetId: email, detail: { email } });
  });
}

/** 회원 상세에서 관리자로 지정 */
export async function grantAdminToUser(db: Db, deps: AppDeps, actorId: string, userId: string) {
  await db.transaction(async (tx) => {
    const u = (
      await tx.query<{ email: string | null; status: string }>(`select email, status from users where id = $1 for update`, [userId])
    ).rows[0];
    if (!u) throw new ApiError(404, 'not_found', '회원이 없어요.');
    if (u.status !== 'active') throw new ApiError(409, 'admin.inactive', '이용 중인 회원만 관리자로 지정할 수 있어요.');
    if (!domainAllowed(deps, u.email)) throw new ApiError(400, 'admin.domain', domainMessage(deps));
    await grantAdmin(tx, actorId, userId, { email: u.email, via: 'user' });
  });
}

/** 관리자 해제. 자기 자신과 마지막 관리자는 해제할 수 없다. */
export async function revokeAdmin(db: Db, actorId: string, userId: string, reason: string | undefined) {
  if (actorId === userId) throw new ApiError(409, 'admin.self', '자기 자신은 관리자에서 해제할 수 없어요.');
  await db.transaction(async (tx) => {
    // 동시에 두 명을 해제해 관리자가 0명이 되지 않게 관리자 줄을 잠근다
    const admins = await tx.query<{ user_id: string }>(`select user_id from user_roles where role = 'admin' for update`);
    if (!admins.rows.some((r) => r.user_id === userId)) throw new ApiError(404, 'not_found', '관리자가 아니에요.');
    if (admins.rows.length <= 1) throw new ApiError(409, 'admin.last', '마지막 관리자는 해제할 수 없어요.');
    await tx.query(`delete from user_roles where user_id = $1 and role = 'admin'`, [userId]);
    await audit(tx, { actorId, action: 'admin.revoke', targetType: 'user', targetId: userId, detail: { reason: reason ?? null } });
  });
}

const emailBody = z.object({ email: z.string().trim().email().max(200) }).strict();
const revokeBody = z.object({ reason: z.string().trim().max(500).optional() }).strict();

/** /admin/* 미들웨어(관리자 확인) 뒤에서 등록한다. */
export function registerAdminAccountRoutes(app: App, deps: AppDeps) {
  app.get('/admin/admins', async (c) => c.json(await listAdmins(deps.db)));

  app.post('/admin/admins', async (c) => {
    const { email } = await readBody(c, emailBody);
    return c.json(await addAdminByEmail(deps.db, deps, c.get('user').id, email));
  });

  app.delete('/admin/admins/invites/:email', async (c) => {
    await cancelAdminInvite(deps.db, c.get('user').id, decodeURIComponent(c.req.param('email')));
    return c.json({ ok: true });
  });

  app.post('/admin/users/:id/admin', async (c) => {
    const id = idParam(c, '회원이 없어요.');
    await grantAdminToUser(deps.db, deps, c.get('user').id, id);
    return c.json({ ok: true });
  });

  app.post('/admin/users/:id/admin/revoke', async (c) => {
    const id = idParam(c, '회원이 없어요.');
    const { reason } = await readBody(c, revokeBody);
    await revokeAdmin(deps.db, c.get('user').id, id, reason);
    return c.json({ ok: true });
  });
}
