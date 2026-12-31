// 관리자 회원 메뉴 — 검색 · 상세 · 이용 정지 / 해제.
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { BadRequest, fail, idParam, parseCursor, parseLimit, readBody, UUID } from '../../lib/http.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';
import type { ExpertStatus } from '../experts/service.js';
import type { OrderStatus } from '../orders/orderStates.js';
import type { Role } from '../users/service.js';
import { notify } from '../notifications/notify.js';
import { ageOn } from '../me/service.js';
import { critDraftSql } from '../orders/orderStates.js';

const ROLES = ['user', 'expert', 'admin'] as const;
const USER_STATUSES = ['active', 'suspended', 'deleted'] as const;
type UserStatus = (typeof USER_STATUSES)[number];

export type AdminUser = {
  id: string;
  email: string | null;
  displayName: string | null;
  /** 가입 방법: kakao · naver · firebase(Google · 이메일 로그인). Firebase uid 앞부분으로 판단 */
  provider: string;
  status: UserStatus;
  roles: Role[];
  expertStatus: ExpertStatus | null;
  buyerOrders: number;
  expertOrders: number;
  /** 실제 결제한 금액(환불 뺌, 테스트 결제 제외) */
  paidKrw: number;
  /** 만 14세 미만 보호자 동의: 동의한 때, 해당 없으면 null */
  guardianConsentAt: string | null;
  deletedAt: string | null;
  createdAt: string;
};

export type AdminUserDetail = AdminUser & {
  birthYear: number | null;
  ageConfirmedAt: string | null;
  marketing: { agreed: boolean; agreedAt: string | null };
  onboardedAt: string | null;
  /** 가입 질문 1번 고객정보(0093). 옛 회원은 칸이 모두 null. 목록에는 넣지 않고 상세에서만 */
  customer: { joinedBy: 'self' | 'guardian' | null; birthDate: string | null; age: number | null; guardianName: string | null; phone: string | null; email: string | null; guardianConsentAt: string | null };
  englishName: string | null;
  nickname: string | null;
  /** 운영자끼리만 보는 메모 */
  adminMemo: string | null;
  refunds: { orderId: string; amountKrw: number; at: string | null; status: string }[];
  inquiries: { id: string; title: string; status: string; createdAt: string }[];
  reports: { id: string; targetType: string; reason: string; status: string; createdAt: string }[];
  recentOrders: {
    id: string;
    as: 'buyer' | 'expert';
    title: string;
    amountKrw: number;
    status: OrderStatus;
    createdAt: string;
  }[];
  /** 이용 정지 · 해제 기록(최신 먼저) */
  statusLog: { action: string; reason: string | null; at: string }[];
};

type UserRow = {
  id: string;
  firebase_uid: string;
  email: string | null;
  display_name: string | null;
  status: UserStatus;
  roles: Role[];
  expert_status: ExpertStatus | null;
  buyer_orders: string | number;
  expert_orders: string | number;
  created_at: string;
  deleted_at: string | null;
  paid_krw: string | number;
  guardian_consent_at: string | null;
  birth_year: number | null;
  age_confirmed_at: string | null;
};

const SELECT = `
  select u.id, u.firebase_uid, u.email, u.display_name, u.status, u.created_at::text, u.deleted_at::text, u.birth_year, u.age_confirmed_at::text, u.guardian_consent_at::text,
         (select coalesce(sum(p.amount_krw - p.canceled_krw), 0) from payments p join orders o on o.id = p.order_id
           where o.buyer_id = u.id and p.provider <> 'test' and p.status in ('done', 'canceled', 'partial_canceled')) as paid_krw,
         coalesce((select array_agg(r.role order by r.role) from user_roles r where r.user_id = u.id), '{}') as roles,
         (select p.status from expert_profiles p where p.user_id = u.id) as expert_status,
         (select count(*) from orders o where o.buyer_id = u.id and not ${critDraftSql('o.')}) as buyer_orders,
         (select count(*) from orders o where o.expert_id = u.id and not ${critDraftSql('o.')}) as expert_orders
    from users u`;

function providerOf(uid: string): string {
  const m = /^(kakao|naver):/.exec(uid);
  return m?.[1] ?? 'firebase';
}

function toUser(r: UserRow): AdminUser {
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    provider: providerOf(r.firebase_uid),
    status: r.status,
    roles: r.roles,
    expertStatus: r.expert_status,
    buyerOrders: Number(r.buyer_orders),
    expertOrders: Number(r.expert_orders),
    paidKrw: Number(r.paid_krw),
    guardianConsentAt: r.guardian_consent_at,
    deletedAt: r.deleted_at,
    createdAt: r.created_at,
  };
}

export async function listUsersForAdmin(
  db: SqlExecutor,
  opts: {
    q?: string | undefined;
    role?: Role | undefined;
    provider?: string | undefined;
    status?: UserStatus | undefined;
    /** 관리자 계정을 뺀다(회원 목록의 「학생」 탭 — 운영자는 운영자 화면에서 본다) */
    noAdmin?: boolean | undefined;
    limit: number;
    cursor?: Cursor | undefined;
  },
): Promise<{ users: AdminUser[]; nextCursor: string | null }> {
  const params: unknown[] = [opts.limit + 1];
  const where: string[] = [];
  if (opts.q) {
    if (UUID.test(opts.q)) {
      params.push(opts.q);
      where.push(`u.id = $${params.length}::uuid`);
    } else {
      params.push(`%${opts.q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
      where.push(`(u.email ilike $${params.length} or u.display_name ilike $${params.length})`);
    }
  }
  if (opts.role) {
    params.push(opts.role);
    where.push(`exists (select 1 from user_roles r where r.user_id = u.id and r.role = $${params.length})`);
  }
  if (opts.noAdmin) where.push(`not exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin')`);
  if (opts.status) {
    params.push(opts.status);
    where.push(`u.status = $${params.length}`);
  }
  if (opts.provider === 'kakao' || opts.provider === 'naver') {
    params.push(`${opts.provider}:%`);
    where.push(`u.firebase_uid like $${params.length}`);
  } else if (opts.provider === 'firebase') {
    // 카카오 · 네이버가 아닌 가입(Google · 이메일 로그인). 로그인 방법은 따로 저장하지 않아 uid 앞부분으로만 나눈다
    where.push(`u.firebase_uid not like 'kakao:%' and u.firebase_uid not like 'naver:%'`);
  }
  if (opts.cursor) {
    params.push(opts.cursor.createdAt, opts.cursor.id);
    where.push(`(u.created_at, u.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  const { rows } = await db.query<UserRow>(
    `${SELECT} ${where.length ? `where ${where.join(' and ')}` : ''} order by u.created_at desc, u.id desc limit $1`,
    params,
  );
  const page = rows.slice(0, opts.limit).map(toUser);
  const last = page[page.length - 1];
  return {
    users: page,
    nextCursor: rows.length > opts.limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function getUserForAdmin(db: SqlExecutor, id: string): Promise<AdminUserDetail | null> {
  const row = (await db.query<UserRow>(`${SELECT} where u.id = $1`, [id])).rows[0];
  if (!row) return null;
  const orders = await db.query<{
    id: string;
    buyer_id: string;
    title: string | null;
    amount_krw: string | number;
    status: OrderStatus;
    created_at: string;
  }>(
    `select id, buyer_id, service_snapshot->>'title' as title, amount_krw, status, created_at::text
       from orders where (buyer_id = $1 or expert_id = $1) and not ${critDraftSql()}
      order by created_at desc, id desc limit 20`,
    [id],
  );
  const log = await db.query<{ action: string; reason: string | null; created_at: string }>(
    `select action, detail->>'reason' as reason, created_at::text
       from audit_logs where target_type = 'user' and target_id = $1
      order by id desc limit 20`,
    [id],
  );
  const extra = (
    await db.query<{
      marketing: boolean | null; marketing_agreed_at: string | null; onboarded_at: string | null;
      joined_by: 'self' | 'guardian' | null; birth_date: string | null; guardian_name: string | null; phone: string | null; contact_email: string | null; english_name: string | null; nickname: string | null; admin_memo: string | null;
    }>(
      `select (select n.marketing from notification_settings n where n.user_id = $1) as marketing,
              (select n.marketing_agreed_at::text from notification_settings n where n.user_id = $1) as marketing_agreed_at,
              (select s.onboarded_at::text from student_profiles s where s.user_id = $1) as onboarded_at,
              u.joined_by, u.birth_date::text, u.guardian_name, u.phone, u.contact_email, u.english_name, u.nickname, u.admin_memo
         from users u where u.id = $1`,
      [id],
    )
  ).rows[0];
  const refunds = await db.query<{ id: string; amount: string; at: string | null; status: string }>(
    `select id, amount_krw::text as amount, refunded_at::text as at, status from orders
      where buyer_id = $1 and status in ('refund_requested', 'refunded') order by updated_at desc limit 20`,
    [id],
  );
  const inquiries = await db.query<{ id: string; title: string; status: string; at: string }>(
    'select id, title, status, created_at::text as at from inquiries where user_id = $1 order by created_at desc limit 20',
    [id],
  );
  const reports = await db.query<{ id: string; target_type: string; reason: string; status: string; at: string }>(
    'select id, target_type, reason, status, created_at::text as at from reports where reporter_id = $1 order by created_at desc limit 20',
    [id],
  );
  return {
    ...toUser(row),
    birthYear: row.birth_year,
    ageConfirmedAt: row.age_confirmed_at,
    marketing: { agreed: extra?.marketing ?? false, agreedAt: extra?.marketing_agreed_at ?? null },
    onboardedAt: extra?.onboarded_at ?? null,
    customer: {
      joinedBy: extra?.joined_by ?? null,
      birthDate: extra?.birth_date ?? null,
      age: extra?.birth_date ? ageOn(extra.birth_date) : null,
      guardianName: extra?.guardian_name ?? null,
      phone: extra?.phone ?? null,
      email: extra?.contact_email ?? row.email,
      guardianConsentAt: row.guardian_consent_at,
    },
    englishName: extra?.english_name ?? null,
    nickname: extra?.nickname ?? null,
    adminMemo: extra?.admin_memo ?? null,
    refunds: refunds.rows.map((r) => ({ orderId: r.id, amountKrw: Number(r.amount), at: r.at, status: r.status })),
    inquiries: inquiries.rows.map((r) => ({ id: r.id, title: r.title, status: r.status, createdAt: r.at })),
    reports: reports.rows.map((r) => ({ id: r.id, targetType: r.target_type, reason: r.reason, status: r.status, createdAt: r.at })),
    recentOrders: orders.rows.map((o) => ({
      id: o.id,
      as: o.buyer_id === id ? 'buyer' : 'expert',
      title: o.title ?? '',
      amountKrw: Number(o.amount_krw),
      status: o.status,
      createdAt: o.created_at,
    })),
    statusLog: log.rows.map((l) => ({ action: l.action, reason: l.reason, at: l.created_at })),
  };
}

/**
 * 이용 정지 · 해제. 정지된 회원은 다음 요청부터 로그인 확인에서 막힌다(auth 미들웨어).
 * 관리자 계정과 탈퇴한 회원은 바꾸지 않는다(관리자는 DB에서 역할을 먼저 거둔다).
 */
export async function setUserStatus(
  db: Db,
  adminId: string,
  userId: string,
  next: 'active' | 'suspended',
  reason: string | undefined,
): Promise<AdminUserDetail> {
  await db.transaction(async (tx) => {
    const cur = (
      await tx.query<{ status: UserStatus; is_admin: boolean }>(
        `select status, exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin') as is_admin
           from users u where id = $1 for update`,
        [userId],
      )
    ).rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '회원이 없어요.');
    if (cur.status === 'deleted') throw new ApiError(409, 'user.deleted', '탈퇴한 회원이에요.');
    if (cur.is_admin) throw new ApiError(409, 'user.is_admin', '관리자 계정은 정지할 수 없어요.');
    if (cur.status === next) {
      throw new ApiError(409, 'user.same_status', next === 'suspended' ? '이미 정지된 회원이에요.' : '정지된 회원이 아니에요.');
    }
    await tx.query('update users set status = $2 where id = $1', [userId, next]);
    await audit(tx, {
      actorId: adminId,
      action: next === 'suspended' ? 'user.suspend' : 'user.activate',
      targetType: 'user',
      targetId: userId,
      detail: { from: cur.status, to: next, reason: reason ?? null },
    });
    // 활동 중인 선생님이면 본인에게 알린다(받은 주문이 있을 수 있다)
    const teacher = await tx.query(`select 1 from expert_profiles where user_id = $1 and status = 'approved'`, [userId]);
    if (teacher.rows.length) {
      await notify(tx, userId, {
        kind: 'notice',
        title: next === 'suspended' ? '계정 이용이 정지됐어요' : '계정 이용 정지가 풀렸어요',
        body: next === 'suspended' ? `${reason} · 궁금한 점은 고객센터로 알려 주세요.` : '다시 신청을 받을 수 있어요.',
        link: '#/help',
      });
    }
  });
  return (await getUserForAdmin(db, userId))!;
}

const memoBody = z.object({ memo: z.string().trim().max(1000) }).strict();
const suspendBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const activateBody = z.object({ reason: z.string().trim().max(500).optional() }).strict();

/** /admin/* 미들웨어(관리자 확인) 뒤에서 등록한다. */
export function registerAdminUserRoutes(app: App, deps: AppDeps) {
  app.get('/admin/users', async (c) => {
    const role = c.req.query('role');
    const status = c.req.query('status');
    if (role !== undefined && !(ROLES as readonly string[]).includes(role)) throw new BadRequest('role이 올바르지 않아요.');
    if (status !== undefined && !(USER_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequest('status가 올바르지 않아요.');
    }
    const q = c.req.query('q')?.trim().slice(0, 100);
    return c.json(
      await listUsersForAdmin(deps.db, {
        q: q || undefined,
        role: role as Role | undefined,
        status: status as UserStatus | undefined,
        provider: c.req.query('provider'),
        noAdmin: c.req.query('noAdmin') === '1',
        limit: parseLimit(c.req.query('limit')),
        cursor: parseCursor(c.req.query('cursor')),
      }),
    );
  });

  app.get('/admin/users/:id', async (c) => {
    const id = idParam(c, '회원이 없어요.');
    const user = await getUserForAdmin(deps.db, id);
    if (!user) return fail(c, 404, 'not_found', '회원이 없어요.');
    return c.json({ user });
  });

  // 운영자끼리만 보는 메모(비우면 지움). 작업 기록은 지울 수 없어 메모 글은 남기지 않는다
  app.put('/admin/users/:id/memo', async (c) => {
    const id = idParam(c, '회원이 없어요.');
    const { memo } = await readBody(c, memoBody);
    await deps.db.transaction(async (tx) => {
      const r = await tx.query(`update users set admin_memo = $2 where id = $1 and status <> 'deleted' returning id`, [id, memo || null]);
      if (!r.rows.length) throw new ApiError(404, 'not_found', '회원이 없어요.');
      await audit(tx, { actorId: c.get('user').id, action: 'user.memo', targetType: 'user', targetId: id });
    });
    return c.json({ memo: memo || null });
  });

  app.post('/admin/users/:id/suspend', async (c) => {
    const id = idParam(c, '회원이 없어요.');
    const { reason } = await readBody(c, suspendBody);
    return c.json({ user: await setUserStatus(deps.db, c.get('user').id, id, 'suspended', reason) });
  });

  app.post('/admin/users/:id/activate', async (c) => {
    const id = idParam(c, '회원이 없어요.');
    const { reason } = await readBody(c, activateBody);
    return c.json({ user: await setUserStatus(deps.db, c.get('user').id, id, 'active', reason) });
  });
}
