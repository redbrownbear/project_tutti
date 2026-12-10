// 관리자 주문 · 결제 메뉴 — 주문 검색 · 상세(상태 이력 · 결제 · 정산), 관리자 환불, 결제 내역.
import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { BadRequest, fail, idParam, parseCursor, parseLimit, readBody, UUID } from '../../lib/http.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';
import { readFeedback } from '../orders/feedback.js';
import type { OrderFeedback } from '../orders/feedback.js';
import { closeFixRequest, latestFixRequest, listFixRequestsForAdmin } from '../orders/fixRequests.js';
import type { FixRequest, FixStatus } from '../orders/fixRequests.js';
import { readLessonBooking } from '../orders/lessons.js';
import type { LessonBooking } from '../orders/lessons.js';
import { ORDER_STATUSES } from '../orders/orderStates.js';
import type { OrderStatus } from '../orders/orderStates.js';
import { getOrderRow } from '../orders/service.js';
import type { Order } from '../orders/service.js';
import { processRefund, refundOrder } from '../payments/service.js';
import type { PaymentStatus } from '../payments/service.js';
import { audit } from './service.js';

const KINDS = ['crit', 'lesson', 'note'] as const;
type Kind = (typeof KINDS)[number];
const PAYMENT_STATUSES = ['ready', 'done', 'canceled', 'partial_canceled', 'failed'] as const;

type Person = { id: string; displayName: string | null; email: string | null };

export type AdminOrder = {
  id: string;
  kind: Kind;
  title: string;
  amountKrw: number;
  status: OrderStatus;
  buyer: Person;
  expert: Person;
  paidAt: string | null;
  dueAt: string | null;
  issueReportedAt: string | null;
  /** 선생님이 마감을 미룬 때(없으면 null) */
  deadlineExtendedAt: string | null;
  createdAt: string;
};

export type AdminPayment = {
  id: string;
  orderId: string;
  orderTitle: string;
  orderStatus: OrderStatus;
  buyer: Person;
  provider: string;
  providerOrderId: string;
  amountKrw: number;
  canceledKrw: number;
  status: PaymentStatus;
  approvedAt: string | null;
  createdAt: string;
};

export type AdminOrderDetail = AdminOrder & {
  order: Order;
  lesson: LessonBooking | null;
  feedback: OrderFeedback | null;
  history: { from: OrderStatus | null; to: OrderStatus; at: string; by: string | null; reason: string | null }[];
  payments: AdminPayment[];
  settlement: { id: string; status: string; grossKrw: number; feeKrw: number; netKrw: number; payableAt: string } | null;
  /** 가장 최근 학생 보완 요청 */
  fixRequest: FixRequest | null;
};

const PEOPLE = `
  json_build_object('id', b.id, 'displayName', b.display_name, 'email', b.email) as buyer,
  json_build_object('id', e.id, 'displayName', e.display_name, 'email', e.email) as expert`;

type OrderRow = {
  id: string;
  kind: Kind | null;
  title: string | null;
  amount_krw: string | number;
  status: OrderStatus;
  buyer: Person;
  expert: Person;
  paid_at: string | null;
  due_at: string | null;
  issue_reported_at: string | null;
  deadline_extended_at: string | null;
  created_at: string;
};

const ORDER_SELECT = `
  select o.id, o.service_snapshot->>'kind' as kind, o.service_snapshot->>'title' as title, o.amount_krw, o.status,
         o.paid_at::text, o.due_at::text, o.issue_reported_at::text, o.deadline_extended_at::text, o.created_at::text, ${PEOPLE}
    from orders o join users b on b.id = o.buyer_id join users e on e.id = o.expert_id`;

function toOrder(r: OrderRow): AdminOrder {
  return {
    id: r.id,
    kind: r.kind ?? 'crit', // 유형이 없는 예전 주문은 크리틱
    title: r.title ?? '',
    amountKrw: Number(r.amount_krw),
    status: r.status,
    buyer: r.buyer,
    expert: r.expert,
    paidAt: r.paid_at,
    dueAt: r.due_at,
    issueReportedAt: r.issue_reported_at,
    deadlineExtendedAt: r.deadline_extended_at,
    createdAt: r.created_at,
  };
}

type PaymentRow = {
  id: string;
  order_id: string;
  order_title: string | null;
  order_status: OrderStatus;
  buyer: Person;
  provider: string;
  provider_order_id: string;
  amount_krw: string | number;
  canceled_krw: string | number;
  status: PaymentStatus;
  approved_at: string | null;
  created_at: string;
};

const PAYMENT_SELECT = `
  select p.id, p.order_id, o.service_snapshot->>'title' as order_title, o.status as order_status,
         json_build_object('id', b.id, 'displayName', b.display_name, 'email', b.email) as buyer,
         p.provider, p.provider_order_id, p.amount_krw, p.canceled_krw, p.status,
         p.approved_at::text, p.created_at::text
    from payments p join orders o on o.id = p.order_id join users b on b.id = o.buyer_id`;

function toPayment(r: PaymentRow): AdminPayment {
  return {
    id: r.id,
    orderId: r.order_id,
    orderTitle: r.order_title ?? '',
    orderStatus: r.order_status,
    buyer: r.buyer,
    provider: r.provider,
    providerOrderId: r.provider_order_id,
    amountKrw: Number(r.amount_krw),
    canceledKrw: Number(r.canceled_krw),
    status: r.status,
    approvedAt: r.approved_at,
    createdAt: r.created_at,
  };
}

function likeParam(q: string) {
  return `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

function page<T extends { createdAt: string; id: string }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
}

/** 주문 검색. q는 주문 id(정확히) 또는 상품명 · 수강생 · 선생님 이름 · 이메일(부분). 최신 먼저. */
export async function listOrdersForAdmin(
  db: SqlExecutor,
  opts: {
    q?: string | undefined;
    status?: OrderStatus | undefined;
    kind?: Kind | undefined;
    /** 코멘트 마감이 지난 주문(접수 · 검토 중이고 due_at 지남). 대시보드 '마감 지난 코멘트'와 같은 기준. */
    overdue?: boolean | undefined;
    limit: number;
    cursor?: Cursor | undefined;
  },
) {
  const params: unknown[] = [opts.limit + 1];
  const where: string[] = [];
  if (opts.q) {
    if (UUID.test(opts.q)) {
      params.push(opts.q);
      where.push(`o.id = $${params.length}::uuid`);
    } else {
      params.push(likeParam(opts.q));
      const p = `$${params.length}`;
      where.push(
        `(o.service_snapshot->>'title' ilike ${p} or b.display_name ilike ${p} or b.email ilike ${p}
          or e.display_name ilike ${p} or e.email ilike ${p})`,
      );
    }
  }
  if (opts.status) {
    params.push(opts.status);
    where.push(`o.status = $${params.length}`);
  }
  if (opts.overdue) where.push(`o.status in ('submitted', 'in_review') and o.due_at < now()`);
  if (opts.kind) {
    params.push(opts.kind);
    where.push(`coalesce(o.service_snapshot->>'kind', 'crit') = $${params.length}`);
  }
  if (opts.cursor) {
    params.push(opts.cursor.createdAt, opts.cursor.id);
    where.push(`(o.created_at, o.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  const { rows } = await db.query<OrderRow>(
    `${ORDER_SELECT} ${where.length ? `where ${where.join(' and ')}` : ''}
      order by o.created_at desc, o.id desc limit $1`,
    params,
  );
  const { items, nextCursor } = page(rows.map(toOrder), opts.limit);
  return { orders: items, nextCursor };
}

/** 관리자 주문 상세. 읽기는 서로 기대지 않아 한꺼번에 보낸다 — 그래서 트랜잭션(tx)이 아닌 db로만 부른다. */
export async function getOrderForAdmin(db: Db, id: string): Promise<AdminOrderDetail | null> {
  const [rowRes, order, history, payments, stRes, lesson, feedback, fixRequest] = await Promise.all([
    db.query<OrderRow>(`${ORDER_SELECT} where o.id = $1`, [id]),
    getOrderRow(db, id),
    db.query<{
      from_status: OrderStatus | null;
      to_status: OrderStatus;
      created_at: string;
      actor: string | null;
      reason: string | null;
    }>(
      `select h.from_status, h.to_status, h.created_at::text, h.reason,
              coalesce(u.display_name, u.email, u.id::text) as actor
         from order_status_history h left join users u on u.id = h.actor_id
        where h.order_id = $1 order by h.id`,
      [id],
    ),
    db.query<PaymentRow>(`${PAYMENT_SELECT} where p.order_id = $1 order by p.created_at desc`, [id]),
    db.query<{
      id: string;
      status: string;
      gross_krw: string | number;
      fee_krw: string | number;
      net_krw: string | number;
      payable_at: string;
    }>(
      `select id, status, gross_krw, fee_krw, net_krw, payable_at::text from settlements
        where order_id = $1 order by created_at desc limit 1`,
      [id],
    ),
    readLessonBooking(db, id),
    readFeedback(db, id),
    latestFixRequest(db, id),
  ]);
  const row = rowRes.rows[0];
  if (!row || !order) return null;
  const st = stRes.rows[0];
  return {
    ...toOrder(row),
    order,
    lesson,
    feedback,
    history: history.rows.map((h) => ({
      from: h.from_status,
      to: h.to_status,
      at: h.created_at,
      by: h.actor,
      reason: h.reason,
    })),
    payments: payments.rows.map(toPayment),
    settlement: st
      ? {
          id: st.id,
          status: st.status,
          grossKrw: Number(st.gross_krw),
          feeKrw: Number(st.fee_krw),
          netKrw: Number(st.net_krw),
          payableAt: st.payable_at,
        }
      : null,
    fixRequest,
  };
}

/** 결제 내역. 최신 먼저. */
export async function listPaymentsForAdmin(
  db: SqlExecutor,
  opts: { status?: PaymentStatus | undefined; limit: number; cursor?: Cursor | undefined },
) {
  const params: unknown[] = [opts.limit + 1];
  const where: string[] = [];
  if (opts.status) {
    params.push(opts.status);
    where.push(`p.status = $${params.length}`);
  }
  if (opts.cursor) {
    params.push(opts.cursor.createdAt, opts.cursor.id);
    where.push(`(p.created_at, p.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  const { rows } = await db.query<PaymentRow>(
    `${PAYMENT_SELECT} ${where.length ? `where ${where.join(' and ')}` : ''}
      order by p.created_at desc, p.id desc limit $1`,
    params,
  );
  const { items, nextCursor } = page(rows.map(toPayment), opts.limit);
  return { payments: items, nextCursor };
}

const refundBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const closeFixBody = z.object({ note: z.string().trim().min(1).max(1000) }).strict();
const FIX_STATUSES = ['waiting', 'resent', 'replied', 'escalated', 'closed'] as const;

/** /admin/* 미들웨어(관리자 확인) 뒤에서 등록한다. */
export function registerAdminOrderRoutes(app: App, deps: AppDeps) {
  app.get('/admin/orders', async (c) => {
    const status = c.req.query('status');
    const kind = c.req.query('kind');
    if (status !== undefined && !(ORDER_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequest('status가 올바르지 않아요.');
    }
    if (kind !== undefined && !(KINDS as readonly string[]).includes(kind)) throw new BadRequest('kind가 올바르지 않아요.');
    const q = c.req.query('q')?.trim().slice(0, 100);
    return c.json(
      await listOrdersForAdmin(deps.db, {
        q: q || undefined,
        status: status as OrderStatus | undefined,
        kind: kind as Kind | undefined,
        overdue: c.req.query('overdue') === '1',
        limit: parseLimit(c.req.query('limit')),
        cursor: parseCursor(c.req.query('cursor')),
      }),
    );
  });

  app.get('/admin/orders/:id', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const order = await getOrderForAdmin(deps.db, id);
    if (!order) return fail(c, 404, 'not_found', '주문이 없어요.');
    return c.json({ order });
  });

  // 관리자 환불: 상태 전이표가 허용하는 상태에서만(결제 뒤 ~ 확정 뒤). 결제사 취소가 실패하면 환불 대기로 남는다.
  app.post('/admin/orders/:id/refund', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const { reason } = await readBody(c, refundBody);
    const adminId = c.get('user').id;
    const status = await refundOrder(deps.db, deps.payments?.toss, id, { actor: 'admin', userId: adminId, reason }, (tx) =>
      audit(tx, { actorId: adminId, action: 'order.refund', targetType: 'order', targetId: id, detail: { reason } }),
    );
    return c.json({ status, order: await getOrderForAdmin(deps.db, id) });
  });

  // 환불 대기(결제사 취소 실패 등)를 지금 다시 시도한다
  app.post('/admin/orders/:id/retry-refund', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const order = await getOrderRow(deps.db, id);
    if (!order) return fail(c, 404, 'not_found', '주문이 없어요.');
    if (order.status !== 'refund_requested') return fail(c, 409, 'order.not_refund_requested', '환불 대기 주문이 아니에요.');
    const status = await processRefund(deps.db, deps.payments?.toss, id, '관리자 환불 재시도');
    return c.json({ status, order: await getOrderForAdmin(deps.db, id) });
  });

  // 학생 → 선생님 코멘트 보완 요청: 목록(상태별) · 처리 마치기(운영팀 확인 뒤)
  app.get('/admin/fix-requests', async (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !(FIX_STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ fixRequests: await listFixRequestsForAdmin(deps.db, status as FixStatus | undefined) });
  });
  app.post('/admin/fix-requests/:id/close', async (c) => {
    const id = idParam(c, '보완 요청이 없어요.');
    const { note } = await readBody(c, closeFixBody);
    await closeFixRequest(deps.db, c.get('user').id, id, note);
    return c.json({ ok: true });
  });

  app.get('/admin/payments', async (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !(PAYMENT_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequest('status가 올바르지 않아요.');
    }
    return c.json(
      await listPaymentsForAdmin(deps.db, {
        status: status as PaymentStatus | undefined,
        limit: parseLimit(c.req.query('limit')),
        cursor: parseCursor(c.req.query('cursor')),
      }),
    );
  });
}
