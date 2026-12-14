// 마이 페이지 — 결제 내역.
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';
import type { OrderStatus } from '../orders/orderStates.js';
import type { PaymentStatus } from '../payments/service.js';

// ── 결제 내역 ────────────────────────────────────────────

export type MyPayment = {
  id: string;
  orderId: string;
  orderTitle: string;
  expertDisplayName: string | null;
  amountKrw: number;
  canceledKrw: number;
  status: PaymentStatus;
  orderStatus: OrderStatus;
  approvedAt: string | null;
  createdAt: string;
};

/** 내가 낸 결제(결제 전 · 실패는 빼고). 최신 먼저. */
export async function listMyPayments(db: SqlExecutor, userId: string, limit: number, cursor?: Cursor) {
  const params: unknown[] = [userId, limit + 1];
  let where = `o.buyer_id = $1 and p.status in ('done', 'canceled', 'partial_canceled')`;
  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    where += ` and (p.created_at, p.id) < ($3::timestamptz, $4::uuid)`;
  }
  const { rows } = await db.query<{
    id: string;
    order_id: string;
    title: string | null;
    expert: string | null;
    amount_krw: string | number;
    canceled_krw: string | number;
    status: PaymentStatus;
    order_status: OrderStatus;
    approved_at: string | null;
    created_at: string;
  }>(
    `select p.id, p.order_id, o.service_snapshot->>'title' as title, o.service_snapshot->>'expertDisplayName' as expert,
            p.amount_krw, p.canceled_krw, p.status, o.status as order_status, p.approved_at::text, p.created_at::text
       from payments p join orders o on o.id = p.order_id
      where ${where} order by p.created_at desc, p.id desc limit $2`,
    params,
  );
  const items: MyPayment[] = rows.slice(0, limit).map((r) => ({
    id: r.id,
    orderId: r.order_id,
    orderTitle: r.title ?? '',
    expertDisplayName: r.expert,
    amountKrw: Number(r.amount_krw),
    canceledKrw: Number(r.canceled_krw),
    status: r.status,
    orderStatus: r.order_status,
    approvedAt: r.approved_at,
    createdAt: r.created_at,
  }));
  const last = items[items.length - 1];
  return { payments: items, nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
}
