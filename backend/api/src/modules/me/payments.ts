// 마이 페이지 — 결제 내역.
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';
import type { OrderStatus } from '../orders/orderStates.js';
import { installmentMonths, paymentInstallmentSql, paymentMethodSql, paymentReceiptSql } from '../payments/method.js';
import type { PaymentStatus } from '../payments/service.js';

// ── 결제 내역 ────────────────────────────────────────────

export type MyPayment = {
  id: string;
  orderId: string;
  orderTitle: string;
  /** crit(악보 코멘트) · note(악보마켓) · lesson */
  kind: string;
  noteId: string | null;
  /** 곡 이름(학생이 낸 것 중 가장 최근). 없으면 null */
  pieceTitle: string | null;
  expertDisplayName: string | null;
  amountKrw: number;
  canceledKrw: number;
  status: PaymentStatus;
  orderStatus: OrderStatus;
  approvedAt: string | null;
  createdAt: string;
  /** 결제 수단 이름(결제사가 돌려준 값, 카드 번호는 뒷자리 4개만). 없으면 null */
  method: string | null;
  /** 할부 개월(0 = 일시불). 결제사가 안 주면 null */
  installmentMonths: number | null;
  /** 결제사가 준 영수증(매출전표) 주소. 없으면 null */
  receiptUrl: string | null;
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
    kind: string | null;
    note_id: string | null;
    piece: string | null;
    expert: string | null;
    amount_krw: string | number;
    canceled_krw: string | number;
    status: PaymentStatus;
    order_status: OrderStatus;
    approved_at: string | null;
    created_at: string;
    method: string | null;
    installment: string | null;
    receipt: string | null;
  }>(
    `select p.id, p.order_id, o.service_snapshot->>'title' as title, o.service_snapshot->>'expertDisplayName' as expert,
            o.service_snapshot->>'kind' as kind, o.note_id,
            (select nullif(concat_ws(' ', s.composer, s.piece_title, s.movement), '') from submissions s where s.order_id = o.id order by s.seq desc limit 1) as piece,
            p.amount_krw, p.canceled_krw, p.status, o.status as order_status, p.approved_at::text, p.created_at::text,
            ${paymentMethodSql('p')} as method, ${paymentInstallmentSql('p')} as installment, ${paymentReceiptSql('p')} as receipt
       from payments p join orders o on o.id = p.order_id
      where ${where} order by p.created_at desc, p.id desc limit $2`,
    params,
  );
  const items: MyPayment[] = rows.slice(0, limit).map((r) => ({
    id: r.id,
    orderId: r.order_id,
    orderTitle: r.title ?? '',
    kind: r.kind ?? (r.note_id ? 'note' : 'crit'),
    noteId: r.note_id,
    pieceTitle: r.piece,
    expertDisplayName: r.expert,
    amountKrw: Number(r.amount_krw),
    canceledKrw: Number(r.canceled_krw),
    status: r.status,
    orderStatus: r.order_status,
    approvedAt: r.approved_at,
    createdAt: r.created_at,
    method: r.method,
    installmentMonths: installmentMonths(r.installment),
    receiptUrl: r.receipt?.startsWith('https://') ? r.receipt : null,
  }));
  const last = items[items.length - 1];
  return { payments: items, nextCursor: rows.length > limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null };
}
