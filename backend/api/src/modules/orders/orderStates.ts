import { restoreFixSnapshot } from './fixSnapshot.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { orderKindSql } from '../../lib/sql.js';
import { notifyOrderTransition } from '../notifications/notify.js';
import { cancelSettlementForRefund, createSettlement } from '../settlements/service.js';

export const ORDER_STATUSES = [
  'awaiting_confirmation',
  'pending_payment',
  'paid',
  'waiting_submission',
  'submitted',
  'in_review',
  'revision_requested',
  'feedback_completed',
  'scheduled',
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
 * 크리틱 흐름(시안): 접수(submitted) → 작성 중(in_review) → (보완 요청) → 도착(feedback_completed) → 확정(completed).
 * 환불은 refund_requested(결제사 취소 대기)를 거쳐 refunded가 된다.
 *  - 수강생 취소 · 환불: 선생님이 작성을 시작하기 전(제출 대기 · 접수)만. 접수 상태라도 작성을 시작한 적이 있으면
 *    서비스에서 막는다(보완 요청 뒤 다시 낸 경우).
 *  - 마감 초과 자동 환불(system), 관리자 환불(admin)
 *  - 자동 확정(system)은 정책값이 있을 때만 예약 작업이 한다.
 */
export const TRANSITIONS: Partial<Record<OrderStatus, Partial<Record<OrderStatus, readonly Actor[]>>>> = {
  // 1:1 레슨: 예약 요청 → 선생님 확정(결제 대기) / 거절 · 수강생 철회 · 답변 기한 지남(취소)
  awaiting_confirmation: { pending_payment: ['expert'], cancelled: ['expert', 'buyer', 'system'] },
  // 선생님 사정 취소(expert)는 결제 전이면 취소, 확정 레슨이면 전액 환불
  pending_payment: { paid: ['system'], cancelled: ['buyer', 'expert', 'system'] },
  // 결제 뒤: 크리틱은 제출 대기, 레슨은 예약 확정, 코멘트 노트는 바로 제공(완료)
  paid: { waiting_submission: ['system'], scheduled: ['system'], completed: ['system'], refund_requested: ['admin', 'system'] },
  // 레슨 확정 · 결제 완료 → 선생님이 레슨 뒤 완료 처리. 무료 취소 기한 안이면 수강생 환불
  scheduled: { completed: ['expert', 'admin'], refund_requested: ['buyer', 'expert', 'admin', 'system'] },
  // 결제 전에 영상을 낸 코멘트는 결제 확인(system)과 함께 바로 접수
  waiting_submission: { submitted: ['buyer', 'system'], refund_requested: ['buyer', 'admin', 'system'] },
  submitted: {
    in_review: ['expert'],
    revision_requested: ['expert'],
    refund_requested: ['buyer', 'admin', 'system'],
  },
  in_review: {
    feedback_completed: ['expert'],
    revision_requested: ['expert'],
    refund_requested: ['admin', 'system'],
  },
  // 자료 보완 요청 뒤 학생이 기한(material_fix_reply_days) 안에 다시 올리지 않으면 코멘트 없이 그대로 정산(웹 v15 12.20, 가정)
  revision_requested: { submitted: ['buyer'], in_review: ['buyer'], completed: ['system'], refund_requested: ['admin'] },
  feedback_completed: { completed: ['buyer', 'system'], refund_requested: ['admin'] },
  completed: { refund_requested: ['admin'] },
  refund_requested: { refunded: ['admin', 'system'] },
};

/**
 * 마감(수락 전이면 수락 기한)이 지난 주문은 선생님이 더 진행할 수 없다. 자동 환불(예약 작업)이 돌기 전 몇 분 사이에
 * 자료를 다시 요청해 환불을 피하는 일을 막는다. 주문을 잠근 뒤에 부른다.
 */
export async function assertBeforeDeadline(tx: SqlExecutor, orderId: string): Promise<void> {
  const { rows } = await tx.query(`select 1 from orders where id = $1 and status in ('submitted', 'in_review') and due_at <= now()`, [orderId]);
  if (rows.length) throw new ApiError(409, 'order.deadline_passed', '마감이 지나 자동 환불되는 주문이에요.');
}

/** 자료를 다시 올릴 기한이 지난 주문. seconds = 기한(정책 material_fix_reply_days)이 담긴 SQL 자리(예: '$1') */
export const materialFixStaleSql = (seconds: string) => `status = 'revision_requested'
  and (select max(h.created_at) from order_status_history h where h.order_id = orders.id and h.to_status = 'revision_requested')
      <= now() - make_interval(secs => ${seconds})`;

export function canTransition(from: OrderStatus, to: OrderStatus, actor: Actor): boolean {
  return TRANSITIONS[from]?.[to]?.includes(actor) ?? false;
}

const STAMP: Partial<Record<OrderStatus, string>> = {
  paid: 'paid_at',
  completed: 'completed_at',
  cancelled: 'cancelled_at',
  refunded: 'refunded_at',
};

/**
 * 상태가 바뀔 때 함께 바꾸는 마감 · 시각 칸.
 *  - 접수(제출 대기 → 접수): 수락 기한 = 지금 + order_accept_hours (없으면 작성 마감)
 *  - 수락(접수 → 작성 중): 완료 마감 = 지금 + order_feedback_deadline_hours
 *  - 보완 요청: 남은 시간을 적어 두고 마감을 멈춤 / 다시 내면 남은 시간만큼 이어짐
 *  - 작성 시작: review_started_at(처음 한 번) / 도착: delivered_at, 마감 해제
 *  - 처음 접수된 시각(submitted_at)은 transitionOrder가 함께 적는다
 */
async function timingUpdate(tx: SqlExecutor, from: OrderStatus, to: OrderStatus): Promise<string[]> {
  // 접수: 선생님 수락 기한(정책 order_accept_hours, 회의 결정 3일). 없으면 예전처럼 작성 마감을 바로 건다
  if (from === 'waiting_submission' && to === 'submitted') {
    const accept = await getSetting<number>(tx, 'order_accept_hours');
    const hours = typeof accept === 'number' && accept > 0 ? accept : await getSetting<number>(tx, 'order_feedback_deadline_hours');
    return typeof hours === 'number' && hours > 0 ? [`due_at = now() + make_interval(secs => ${Math.round(hours * 3600)})`] : [];
  }
  // 수락(작성 시작): 이때부터 완료 마감(정책 order_feedback_deadline_hours, 웹 v17 확정 5일)
  if (from === 'submitted' && to === 'in_review') {
    const accept = await getSetting<number>(tx, 'order_accept_hours');
    const hours = await getSetting<number>(tx, 'order_feedback_deadline_hours');
    const sets = ['review_started_at = coalesce(review_started_at, now())'];
    // 수락 기한을 따로 쓰는 경우에만 마감을 새로 건다(아니면 접수 때 건 마감 유지)
    if (typeof accept === 'number' && accept > 0) {
      sets.push(typeof hours === 'number' && hours > 0 ? `due_at = now() + make_interval(secs => ${Math.round(hours * 3600)})` : 'due_at = null');
    }
    return sets;
  }
  if (to === 'revision_requested') {
    return [
      `deadline_remaining_s = case when due_at is null then null else greatest(0, floor(extract(epoch from due_at - now())))::bigint end`,
      'due_at = null',
    ];
  }
  if (from === 'revision_requested' && to === 'completed') return ['due_at = null', 'deadline_remaining_s = null'];
  if (from === 'revision_requested') {
    const sets = [
      `due_at = case when deadline_remaining_s is null then null else now() + make_interval(secs => deadline_remaining_s) end`,
      'deadline_remaining_s = null',
    ];
    if (to === 'in_review') sets.push('review_started_at = coalesce(review_started_at, now())');
    return sets;
  }
  if (to === 'in_review') return ['review_started_at = coalesce(review_started_at, now())'];
  if (to === 'feedback_completed') return ['delivered_at = now()', 'due_at = null'];
  if (to === 'refund_requested' || to === 'completed') return ['due_at = null'];
  return [];
}

/**
 * 결제 전 코멘트(영상 올리기 · 금액 확인 · 결제 단계)는 아직 주문이 아니다(2026-12-15 사용자: 실제로 결제해야 주문).
 * 행은 영상 · 금액을 붙이려고 남기지만 주문 목록 · 집계 · 진행 중 주문 검사에서는 뺀다. a: 테이블 별칭(예: 'o.')
 */
export const critDraftSql = (a = '') =>
  `(${a}status = 'pending_payment' and ${orderKindSql(a)} = 'crit')`;

/** 결제 전 코멘트를 정리한다(탈퇴 · 선생님 자격 해제). 결제 전 취소는 알림이 없다. */
export async function cancelCritDrafts(tx: SqlExecutor, who: 'buyer_id' | 'expert_id', userId: string, reason: string) {
  const { rows } = await tx.query<{ id: string }>(`select id from orders where ${who} = $1 and ${critDraftSql()}`, [userId]);
  for (const r of rows) await transitionOrder(tx, r.id, 'cancelled', { actor: 'system', userId: null, reason });
  return rows.length;
}

/** 환불하면 이 주문의 열린 보완 요청과 신고를 함께 닫는다(운영팀 할 일에 남지 않게). 학생은 환불 알림을 따로 받는다 */
async function closeDisputes(tx: SqlExecutor, orderId: string, actorId: string | null): Promise<void> {
  await restoreFixSnapshot(tx, orderId);
  const note = '주문이 환불돼 함께 닫혔어요.';
  await tx.query(
    `update comment_fix_requests set status = 'closed', closed_by = $2, closed_note = $3, resolved_at = now()
      where order_id = $1 and status in ('waiting', 'escalated')`,
    [orderId, actorId, note],
  );
  await tx.query(
    `update reports set status = 'resolved', resolved_by = $2, resolved_at = now(), resolution_note = $3, resolution_action = '환불'
      where target_type = 'order' and target_id = $1 and status in ('open', 'reviewing')`,
    [orderId, actorId, note],
  );
}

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
  const sets = [
    'status = $2',
    ...(stamp ? [`${stamp} = now()`] : []),
    ...(to === 'submitted' ? ['submitted_at = coalesce(submitted_at, now())'] : []),
    ...(await timingUpdate(tx, cur.status, to)),
  ];
  await tx.query(`update orders set ${sets.join(', ')} where id = $1`, [orderId, to]);
  await tx.query(
    `insert into order_status_history (order_id, from_status, to_status, actor_id, reason) values ($1, $2, $3, $4, $5)`,
    [orderId, cur.status, to, by.userId, by.reason ?? null],
  );
  // 정산: 학생이 확인하거나 자동 확정(도착 후 정책 기간)될 때 확정(웹 v15 12.20 — 보낼 때가 아님).
  // 악보마켓 · 레슨은 완료(completed)되는 순간. 환불로 가면 지급 전 정산은 취소
  if (to === 'completed') await createSettlement(tx, orderId);
  if (to === 'refund_requested') {
    await cancelSettlementForRefund(tx, orderId);
    await closeDisputes(tx, orderId, by.userId);
  }
  await notifyOrderTransition(tx, orderId, cur.status, to);
  return { from: cur.status, to };
}
