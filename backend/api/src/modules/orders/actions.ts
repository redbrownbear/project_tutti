// 주문 상태를 바꾸는 동작(취소 · 마감 연장 · 보완 요청 · 문제 신고 · 검토 시작/마침 · 확정)과 같은 곡 다시 신청 금액.
// 주문 모델 · 조회 · 생성은 service.ts.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { audit } from '../../lib/audit.js';
import { ApiError } from '../../lib/errors.js';
import { refundOrder } from '../payments/service.js';
import type { PaymentDeps } from '../payments/service.js';
import { notify } from '../notifications/notify.js';
import { LESSON_CANCEL_REASONS, requireLessonFreeCancel } from './lessons.js';
import type { LessonCancelReason } from './lessons.js';
import { assertBeforeDeadline, transitionOrder } from './orderStates.js';
import type { OrderStatus } from './orderStates.js';
import { assertHasComments } from './fixRequests.js';
import { deadlineExtendHours, getOrderFor, getOrderRow } from './service.js';
import type { OrderDetail } from './service.js';

/**
 * 수강생이 주문을 취소한다. 결제 전(레슨 확정 대기 포함)이면 그냥 취소, 결제 뒤에는 선생님이 작성을 시작하기 전
 * (제출 대기 · 접수)까지만 전액 환불로 취소한다. 확정된 레슨은 무료 취소 기한 안에서만 환불된다.
 */
export async function cancelOrder(
  db: Db,
  pg: PaymentDeps | undefined,
  buyerId: string,
  id: string,
  reason?: string,
  reasonCode?: LessonCancelReason,
): Promise<OrderDetail> {
  if (reasonCode === 'other' && !reason) throw new ApiError(400, 'validation', '취소 이유를 적어 주세요.');
  // 레슨 취소 사유는 예약에 남긴다(관리자 목록 · 통계). 상태 기록에는 사유 글을 함께 적는다
  const label = reasonCode ? (reasonCode === 'other' ? reason : LESSON_CANCEL_REASONS[reasonCode]) : reason;
  reason = label || reason;
  const markLesson = async (tx: SqlExecutor) => {
    if (reasonCode || reason) {
      await tx.query(
        `update lesson_bookings set cancelled_by = 'buyer', cancel_reason_code = $2, cancel_reason_text = $3 where order_id = $1`,
        [id, reasonCode ?? null, reasonCode && reasonCode !== 'other' ? null : (reason ?? null)],
      );
    } else await tx.query(`update lesson_bookings set cancelled_by = 'buyer' where order_id = $1`, [id]);
    await tx.query(
      `update lesson_change_requests set status = 'cancelled', responded_at = now() where order_id = $1 and status = 'open'`,
      [id],
    );
  };
  const cur = (
    await db.query<{ buyer_id: string; status: OrderStatus }>('select buyer_id, status from orders where id = $1', [id])
  ).rows[0];
  if (!cur || cur.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
  if (cur.status === 'pending_payment' || cur.status === 'awaiting_confirmation') {
    await db.transaction(async (tx) => {
      await transitionOrder(tx, id, 'cancelled', { actor: 'buyer', userId: buyerId, reason });
      await markLesson(tx);
    });
  } else {
    await refundOrder(db, pg, id, { actor: 'buyer', userId: buyerId, reason: reason || '수강생 취소' }, async (tx) => {
      const o = (
        await tx.query<{ status: OrderStatus; review_started_at: string | null }>(
          'select status, review_started_at::text from orders where id = $1',
          [id],
        )
      ).rows[0]!;
      if (o.status === 'scheduled') {
        await requireLessonFreeCancel(tx, id);
        await markLesson(tx);
        return;
      }
      if (o.review_started_at || o.status === 'in_review' || o.status === 'revision_requested') {
        throw new ApiError(409, 'order.review_started', '선생님이 작성을 시작해서 취소할 수 없어요.');
      }
    });
  }
  return (await getOrderFor(db, buyerId, id))!;
}

/** 선생님이 마감을 미룬다(정책 횟수 · 시간). 누가 · 언제 미뤘는지 남기고 수강생에게 알린다. */
export async function extendDeadline(db: Db, expertId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await tx.query('select 1 from orders where id = $1 for update', [id]);
    const o = await getOrderRow(tx, id);
    if (!o || o.expertId !== expertId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    await assertBeforeDeadline(tx, id);
    const hours = await deadlineExtendHours(tx, o);
    if (hours === null) throw new ApiError(409, 'order.deadline_not_extendable', '이 주문은 마감을 더 미룰 수 없어요.');
    const secs = Math.round(hours * 3600);
    await tx.query(
      `update orders set
          due_at = case when due_at is null then null else due_at + make_interval(secs => $2) end,
          deadline_remaining_s = case when deadline_remaining_s is null then null else deadline_remaining_s + $2 end,
          deadline_extension_count = deadline_extension_count + 1, deadline_extended_at = now(), deadline_extended_by = $3
        where id = $1`,
      [id, secs, expertId],
    );
    const when = dueText((await getOrderRow(tx, id))!.dueAt);
    await notify(tx, o.buyerId, {
      kind: 'order',
      title: `선생님이 코멘트 마감을 ${hours % 24 === 0 ? `${hours / 24}일` : `${hours}시간`} 미뤘어요${when ? ` · 새 마감 ${when}` : ''}`,
      body: o.service.title,
      link: `#/orders/${id}`,
    });
  });
  return (await getOrderFor(db, expertId, id))!;
}

const dueText = (dueAt: string | null) =>
  dueAt ? new Date(dueAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;

/**
 * 운영자가 마감(수락 전이면 수락 기한)을 미룬다. 기한 초과 자동 환불도 새 마감을 따른다. 학생 · 선생님 모두에게 알린다.
 * 선생님이 미룬 기록 · 횟수(deadline_extension_*)는 건드리지 않는다.
 */
export async function extendDeadlineByAdmin(db: Db, adminId: string, id: string, days: number, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query('select 1 from orders where id = $1 for update', [id]);
    const o = await getOrderRow(tx, id);
    if (!o) throw new ApiError(404, 'not_found', '주문이 없어요.');
    const running = (o.status === 'submitted' || o.status === 'in_review') && o.dueAt !== null;
    const paused = o.status === 'revision_requested' && o.deadlineRemainingSec !== null;
    if (!running && !paused) throw new ApiError(409, 'order.deadline_not_extendable', '마감이 걸려 있는 주문이 아니에요.');
    if (running && Date.parse(o.dueAt!) + days * 86400_000 <= Date.now()) {
      throw new ApiError(409, 'order.deadline_still_past', '미뤄도 새 마감이 이미 지난 때예요. 일수를 늘려 주세요.');
    }
    await tx.query(
      `update orders set due_at = due_at + make_interval(days => $2), deadline_remaining_s = deadline_remaining_s + $2 * 86400,
              ops_extended_at = now(), ops_extended_days = ops_extended_days + $2 where id = $1`,
      [id, days],
    );
    const after = (await getOrderRow(tx, id))!;
    const when = dueText(after.dueAt);
    const title = `운영팀이 ${o.status === 'submitted' ? '수락 기한' : '코멘트 마감'}을 ${days}일 미뤘어요${when ? ` · 새 ${o.status === 'submitted' ? '기한' : '마감'} ${when}` : ''}`;
    for (const userId of [o.buyerId, o.expertId]) await notify(tx, userId, { kind: 'order', title, body: o.service.title, link: `#/orders/${id}` });
    await audit(tx, { actorId: adminId, action: 'order.extend', targetType: 'order', targetId: id, detail: { days, before: o.dueAt, after: after.dueAt, reason } });
  });
}

/** 선생님이 보완을 요청한다(수락한 뒤, 작성 중 → 보완 요청). 마감이 멈추고, 수강생이 다시 내면 이어진다. */
export async function requestRevision(db: Db, expertId: string, id: string, reason: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, expertId, 'expert');
    // 수락 전에는 자료를 볼 수 없다. 수락 없이 요청만 하면 3일 뒤 코멘트 없이 정산되는 구멍도 막는다
    const o = (await tx.query<{ accepted: boolean }>('select review_started_at is not null as accepted from orders where id = $1 for update', [id])).rows[0];
    if (!o?.accepted) throw new ApiError(409, 'order.not_accepted', '주문을 수락한 뒤에 자료를 다시 요청할 수 있어요.');
    await assertBeforeDeadline(tx, id);
    await transitionOrder(tx, id, 'revision_requested', { actor: 'expert', userId: expertId, reason });
  });
  return (await getOrderFor(db, expertId, id))!;
}

/**
 * 수강생이 도착한 피드백에 문제가 있다고 알린다. 자동 확정이 멈추고 관리자 신고 목록에 올라간다.
 * 한 주문에 한 번만.
 */
export async function reportOrderIssue(db: Db, buyerId: string, id: string, reason: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    const o = (
      await tx.query<{ buyer_id: string; status: OrderStatus; issue_reported_at: string | null }>(
        'select buyer_id, status, issue_reported_at::text from orders where id = $1 for update',
        [id],
      )
    ).rows[0];
    if (!o || o.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    if (o.status !== 'feedback_completed') {
      throw new ApiError(409, 'order.invalid_transition', '피드백이 도착한 주문만 신고할 수 있어요.');
    }
    if (o.issue_reported_at) throw new ApiError(409, 'order.issue_already_reported', '이미 문제를 알려 주셨어요.');
    // 보완 요청이 운영팀으로 넘어가 확인 중이면 새 신고를 만들지 않는다(처리 전인 신고는 주문마다 하나)
    const open = await tx.query(
      `select 1 from reports where reporter_id = $1 and target_type = 'order' and target_id = $2 and status in ('open', 'reviewing')`,
      [buyerId, id],
    );
    if (open.rows.length) throw new ApiError(409, 'order.issue_already_reported', '운영팀이 이미 이 주문을 확인하고 있어요.');
    await tx.query('update orders set issue_reported_at = now() where id = $1', [id]);
    await tx.query(
      `insert into reports (reporter_id, target_type, target_id, reason) values ($1, 'order', $2, $3)`,
      [buyerId, id, reason],
    );
  });
  return (await getOrderFor(db, buyerId, id))!;
}

/** 전문가가 제출물 검토를 시작한다(submitted → in_review). 이때부터 코멘트를 쓸 수 있다. */
export async function startReview(db: Db, expertId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, expertId, 'expert');
    await tx.query('select 1 from orders where id = $1 for update', [id]);
    await assertBeforeDeadline(tx, id);
    await transitionOrder(tx, id, 'in_review', { actor: 'expert', userId: expertId });
  });
  return (await getOrderFor(db, expertId, id))!;
}

/** 전문가가 피드백을 마친다(in_review → feedback_completed). 남긴 코멘트가 하나도 없으면 막는다. */
export async function finishReview(db: Db, expertId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, expertId, 'expert');
    await tx.query('select 1 from orders where id = $1 for update', [id]);
    await assertBeforeDeadline(tx, id);
    await assertHasComments(tx, id);
    await transitionOrder(tx, id, 'feedback_completed', { actor: 'expert', userId: expertId });
  });
  return (await getOrderFor(db, expertId, id))!;
}

/** 수강생이 피드백을 확인하고 확정한다(feedback_completed → completed). 자동 확정은 예약 작업(정책값이 있을 때). */
export async function completeOrder(db: Db, buyerId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, buyerId, 'buyer');
    await tx.query('select 1 from orders where id = $1 for update', [id]);
    const o = await getOrderRow(tx, id);
    // 보완 답을 기다리거나 운영팀이 확인하는 동안에는 확정(정산)되지 않는다 — 자동 확정과 같은 기준(웹 v17)
    if (o?.opsReview) throw new ApiError(409, 'order.under_review', '운영팀 확인이 끝나면 확인할 수 있어요.');
    if (o?.lastFix?.status === 'waiting') throw new ApiError(409, 'order.fix_waiting', '선생님이 보완 요청에 답한 뒤에 확인할 수 있어요.');
    await transitionOrder(tx, id, 'completed', { actor: 'buyer', userId: buyerId });
  });
  return (await getOrderFor(db, buyerId, id))!;
}

async function requireParty(tx: SqlExecutor, orderId: string, userId: string, as: 'buyer' | 'expert') {
  const row = (
    await tx.query<{ buyer_id: string; expert_id: string }>('select buyer_id, expert_id from orders where id = $1', [
      orderId,
    ])
  ).rows[0];
  const ok = row && (as === 'buyer' ? row.buyer_id === userId : row.expert_id === userId);
  if (!ok) throw new ApiError(404, 'not_found', '주문이 없어요.');
}
