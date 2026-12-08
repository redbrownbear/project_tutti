import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';

export const ORDER_STATUSES = [
  'pending_payment',
  'paid',
  'waiting_submission',
  'submitted',
  'in_review',
  'feedback_completed',
  'completed',
  'cancelled',
  'refund_requested',
  'refunded',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** 상태를 바꾸는 쪽. system은 결제 확인 · 예약 작업처럼 사람이 아닌 서버 처리. */
export type Actor = 'buyer' | 'expert' | 'admin' | 'system';

/**
 * 주문 상태 전이표 — 상태 변경은 모두 이 표를 거친다. 표에 없는 전이는 거부한다.
 * 정책이 미정인 전이(자동 완료 시점, 결제 후 취소 · 환불 조건, 환불 거절 뒤 돌아갈 상태 등)는
 * 아직 넣지 않았다. 정해지면 이 표에 줄을 더한다.
 */
export const TRANSITIONS: Partial<Record<OrderStatus, Partial<Record<OrderStatus, readonly Actor[]>>>> = {
  pending_payment: { paid: ['system'], cancelled: ['buyer', 'system'] },
  paid: { waiting_submission: ['system'] },
  waiting_submission: { submitted: ['buyer'] },
  submitted: { in_review: ['expert'] },
  in_review: { feedback_completed: ['expert'] },
  feedback_completed: { completed: ['buyer'] },
  refund_requested: { refunded: ['admin', 'system'] },
};

export function canTransition(from: OrderStatus, to: OrderStatus, actor: Actor): boolean {
  return TRANSITIONS[from]?.[to]?.includes(actor) ?? false;
}

const STAMP: Partial<Record<OrderStatus, string>> = {
  paid: 'paid_at',
  completed: 'completed_at',
  cancelled: 'cancelled_at',
};

/**
 * 주문 상태를 바꾸고 기록을 남긴다. 반드시 트랜잭션 안에서 부른다 — 행을 잠그고 지금 상태를 다시 읽어,
 * 두 요청이 동시에 와도 한쪽만 통과한다.
 */
export async function transitionOrder(
  tx: SqlExecutor,
  orderId: string,
  to: OrderStatus,
  by: { actor: Actor; userId: string | null; reason?: string | undefined },
): Promise<{ from: OrderStatus; to: OrderStatus }> {
  const cur = (
    await tx.query<{ status: OrderStatus }>('select status from orders where id = $1 for update', [orderId])
  ).rows[0];
  if (!cur) throw new ApiError(404, 'not_found', '주문이 없어요.');
  if (!canTransition(cur.status, to, by.actor)) {
    throw new ApiError(409, 'order.invalid_transition', '지금 주문 상태에서는 할 수 없는 일이에요.');
  }
  const stamp = STAMP[to];
  await tx.query(`update orders set status = $2${stamp ? `, ${stamp} = now()` : ''} where id = $1`, [orderId, to]);
  await tx.query(
    `insert into order_status_history (order_id, from_status, to_status, actor_id, reason) values ($1, $2, $3, $4, $5)`,
    [orderId, cur.status, to, by.userId, by.reason ?? null],
  );
  return { from: cur.status, to };
}
