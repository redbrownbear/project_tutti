import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting, getSettings } from '../../lib/settings.js';
import { transitionOrder } from './orderStates.js';
import { ROOM_WINDOW_KEYS, roomWindowFrom } from '../video/service.js';
import type { RoomWindow } from '../video/service.js';
import { expertCancelLesson, listChangeRequests } from '../lessons/changes.js';
import { notify } from '../notifications/notify.js';
import { postOrderSystemMessage } from '../chat/service.js';
import { recordNoResponse } from './noResponse.js';
import type { PaymentDeps } from '../payments/service.js';
import type { ChangeRequest } from '../lessons/changes.js';

/** 수강생 취소 사유 코드(시안: 일정이 바뀌었어요 · 다른 선생님과 하기로 했어요 · 기타(글 필수)) */
export const LESSON_CANCEL_REASONS = { schedule_changed: '일정이 바뀌었어요', other_teacher: '다른 선생님과 하기로 했어요', other: '기타' } as const;
export type LessonCancelReason = keyof typeof LESSON_CANCEL_REASONS;

/** 1:1 레슨 예약. 주문 하나에 하나. */
export type LessonBooking = {
  mode: 'offline' | 'online';
  startsAt: string;
  durationMin: number;
  location: string | null;
  buyerNote: string | null;
  respondBy: string | null;
  confirmedAt: string | null;
  rejectReason: string | null;
  completedAt: string | null;
  /** 화상 레슨 입장 가능 시간(온라인만). 입장은 POST /orders/:id/lesson/room */
  room: RoomWindow | null;
  /** 수강생 무료 취소 마감(정책값 lesson_free_cancel_hours, 없으면 null = 수강생 취소 없음) */
  freeCancelUntil: string | null;
  /** 무료 취소 기한 안 예약에 "취소 · 환불이 안 되는 것을 확인했어요"에 동의한 시각 */
  lateAckAt: string | null;
  cancelledBy: 'buyer' | 'expert' | 'admin' | 'system' | null;
  cancelReasonCode: LessonCancelReason | 'expert' | null;
  cancelReasonText: string | null;
  /** 시간 변경 요청(부탁 · 제안) 기록, 오래된 것부터. 열린 것은 status = 'open' */
  changeRequests: ChangeRequest[];
};

export async function readLessonBooking(db: SqlExecutor, orderId: string): Promise<LessonBooking | null> {
  const r = (
    await db.query<{
      mode: 'offline' | 'online';
      starts_at: string;
      duration_min: number;
      location: string | null;
      buyer_note: string | null;
      respond_by: string | null;
      confirmed_at: string | null;
      reject_reason: string | null;
      completed_at: string | null;
      late_ack_at: string | null;
      cancelled_by: LessonBooking['cancelledBy'];
      cancel_reason_code: LessonBooking['cancelReasonCode'];
      cancel_reason_text: string | null;
    }>(
      `select mode, starts_at::text, duration_min, location, buyer_note, respond_by::text, confirmed_at::text,
              reject_reason, completed_at::text, late_ack_at::text, cancelled_by, cancel_reason_code, cancel_reason_text
         from lesson_bookings where order_id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!r) return null;
  // 정책값은 한 번에 읽는다(무료 취소 기한 + 화상 방 시간)
  const settings = await getSettings(db, ['lesson_free_cancel_hours', ...ROOM_WINDOW_KEYS]);
  const cancelHours = settings.lesson_free_cancel_hours;
  const roomWindow = roomWindowFrom(settings, r.starts_at, r.duration_min);
  const changeRequests = await listChangeRequests(db, orderId);
  return {
    mode: r.mode,
    startsAt: r.starts_at,
    durationMin: r.duration_min,
    location: r.location,
    buyerNote: r.buyer_note,
    respondBy: r.respond_by,
    confirmedAt: r.confirmed_at,
    rejectReason: r.reject_reason,
    completedAt: r.completed_at,
    // 무료 취소 기한 안에 '환불 불가'를 확인하고 예약한 레슨은 시간을 옮겨도 무료 취소가 없다
    freeCancelUntil:
      !r.late_ack_at && typeof cancelHours === 'number' ? new Date(Date.parse(r.starts_at) - cancelHours * 3600_000).toISOString() : null,
    lateAckAt: r.late_ack_at,
    cancelledBy: r.cancelled_by,
    cancelReasonCode: r.cancel_reason_code,
    cancelReasonText: r.cancel_reason_text,
    changeRequests,
    // 대면 레슨은 방이 없다 — 테스트 모드에서만 대면 예약도 화상 방을 연다
    room: r.mode === 'online' || roomWindow.testMode ? roomWindow : null,
  };
}

async function lockExpertLesson(tx: SqlExecutor, expertId: string, orderId: string) {
  const r = (
    await tx.query<{ expert_id: string; starts_at: string; confirmed: boolean }>(
      `select o.expert_id, b.starts_at::text, b.confirmed_at is not null as confirmed from orders o join lesson_bookings b on b.order_id = o.id
        where o.id = $1 for update of o`,
      [orderId],
    )
  ).rows[0];
  if (!r || r.expert_id !== expertId) throw new ApiError(404, 'not_found', '레슨 예약이 없어요.');
  return r;
}

/** 먼저 결제한 레슨인데 선생님이 아직 수락하지 않았는지(결제 완료 + confirmed_at 없음) */
async function awaitingAccept(tx: SqlExecutor, orderId: string): Promise<boolean> {
  return (
    (
      await tx.query<{ ok: boolean }>(
        `select o.status = 'scheduled' and b.confirmed_at is null as ok from orders o join lesson_bookings b on b.order_id = o.id where o.id = $1`,
        [orderId],
      )
    ).rows[0]?.ok === true
  );
}

/**
 * 선생님이 예약을 확정한다(시안 "확정하기"). 먼저 결제한 레슨이면 그대로 확정, 예전 흐름이면 수강생 결제 대기로.
 */
export async function confirmLesson(db: Db, expertId: string, orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await lockExpertLesson(tx, expertId, orderId);
    if (await awaitingAccept(tx, orderId)) {
      if (Date.parse(r.starts_at) <= Date.now()) {
        throw new ApiError(409, 'lesson.already_started', '레슨 시작 시각이 지나 확정할 수 없어요. 거절하면 전액 환불돼요.');
      }
      const open = (
        await tx.query(`select 1 from lesson_change_requests where order_id = $1 and status = 'open' and requested_by = 'expert'`, [orderId])
      ).rows.length;
      if (open) throw new ApiError(409, 'lesson.change_pending', '시간 변경 제안에 수강생이 답한 뒤에 확정할 수 있어요.');
      await tx.query('update lesson_bookings set confirmed_at = now(), respond_by = null where order_id = $1', [orderId]);
      const o = (await tx.query<{ buyer_id: string; title: string | null }>(`select buyer_id, service_snapshot->>'title' as title from orders where id = $1`, [orderId])).rows[0]!;
      await notify(tx, o.buyer_id, { kind: 'order', title: '선생님이 레슨을 확정했어요', body: o.title ?? '', link: `#/orders/${orderId}` });
      await postOrderSystemMessage(tx, orderId, '선생님이 레슨을 확정했어요.');
      return;
    }
    if (Date.parse(r.starts_at) <= Date.now()) {
      throw new ApiError(409, 'lesson.already_started', '레슨 시작 시각이 지나 확정할 수 없어요. 거절하고 새 시간으로 다시 받아 주세요.');
    }
    // 시간 변경 제안에 답을 기다리는 동안은 어느 시간으로 확정하는지 모호하다(QA M-6)
    const open = (
      await tx.query(`select 1 from lesson_change_requests where order_id = $1 and status = 'open' and requested_by = 'expert'`, [orderId])
    ).rows.length;
    if (open) throw new ApiError(409, 'lesson.change_pending', '시간 변경 제안에 수강생이 답한 뒤에 확정할 수 있어요.');
    await transitionOrder(tx, orderId, 'pending_payment', { actor: 'expert', userId: expertId, reason: '레슨 확정' });
    await tx.query('update lesson_bookings set confirmed_at = now() where order_id = $1', [orderId]);
  });
}

/** 선생님이 예약을 거절한다(사유). 먼저 결제한 레슨이면 전액 환불, 결제 전이면 그냥 취소. */
export async function rejectLesson(db: Db, expertId: string, orderId: string, reason: string, pg?: PaymentDeps): Promise<void> {
  const unaccepted = await db.transaction(async (tx) => {
    await lockExpertLesson(tx, expertId, orderId);
    return awaitingAccept(tx, orderId);
  });
  if (unaccepted) {
    await expertCancelLesson(db, pg, expertId, orderId, reason);
    await db.query('update lesson_bookings set reject_reason = $2 where order_id = $1', [orderId, reason]);
    await postOrderSystemMessage(db, orderId, `선생님이 레슨 요청을 거절했어요. 전액 환불돼요. (${reason})`);
    return;
  }
  await db.transaction(async (tx) => {
    await lockExpertLesson(tx, expertId, orderId);
    const st = (await tx.query<{ status: string }>('select status from orders where id = $1', [orderId])).rows[0]!;
    if (st.status !== 'awaiting_confirmation') {
      throw new ApiError(409, 'order.invalid_transition', '확정 전 예약만 거절할 수 있어요.');
    }
    await transitionOrder(tx, orderId, 'cancelled', { actor: 'expert', userId: expertId, reason });
    await tx.query('update lesson_bookings set reject_reason = $2 where order_id = $1', [orderId, reason]);
  });
}

/** 선생님이 레슨을 마쳤다고 처리한다(시작 시각 이후). 이 순간 정산이 확정된다. */
export async function completeLesson(db: Db, expertId: string, orderId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await lockExpertLesson(tx, expertId, orderId);
    if (Date.parse(r.starts_at) > Date.now()) {
      throw new ApiError(409, 'lesson.not_started', '레슨 시작 시각이 지난 뒤에 완료할 수 있어요.');
    }
    // 수락하지 않은 레슨은 끝낼 수 없다(정산이 잡히면 안 된다). 시작이 지나면 예약 작업이 환불한다
    if (!r.confirmed) throw new ApiError(409, 'lesson.not_confirmed', '확정하지 않은 레슨은 완료할 수 없어요.');
    await transitionOrder(tx, orderId, 'completed', { actor: 'expert', userId: expertId, reason: '레슨 완료' });
    await tx.query('update lesson_bookings set completed_at = now() where order_id = $1', [orderId]);
  });
}

/**
 * 확정된 레슨의 수강생 취소는 정책값 lesson_free_cancel_hours(레슨 시작 몇 시간 전까지) 안에서만.
 * 정책값이 없으면 수강생 취소를 받지 않는다(관리자 환불만).
 */
export async function requireLessonFreeCancel(tx: SqlExecutor, orderId: string): Promise<void> {
  // 선생님이 수락하기 전에는 언제든 무료 취소(시안 v14 취소 · 환불 안내)
  if (await awaitingAccept(tx, orderId)) return;
  const hours = await getSetting<number>(tx, 'lesson_free_cancel_hours');
  if (typeof hours !== 'number') {
    throw new ApiError(409, 'lesson.cancel_closed', '확정된 레슨은 고객센터로 취소를 문의해 주세요.');
  }
  const row = (
    await tx.query<{ ok: boolean; late: boolean }>(
      `select starts_at - now() >= make_interval(secs => $2) as ok, late_ack_at is not null as late from lesson_bookings where order_id = $1`,
      [orderId, Math.round(hours * 3600)],
    )
  ).rows[0];
  if (row?.late) {
    throw new ApiError(409, 'lesson.cancel_closed', '취소 · 환불이 안 되는 것을 확인하고 예약한 레슨이라 무료로 취소할 수 없어요. 선생님께 시간 변경을 부탁해 보세요.');
  }
  if (!row?.ok) {
    const when = hours % 24 === 0 ? `${hours / 24}일` : `${hours}시간`;
    throw new ApiError(409, 'lesson.cancel_closed', `지금은 무료로 취소할 수 없어요. 레슨 ${when} 전까지만 무료로 취소할 수 있어요. 선생님께 시간 변경을 부탁해 보세요.`);
  }
}

/**
 * 예약 작업: 답변 기한이 지난 확정 대기 예약, 그리고 레슨 시작 시각이 지나도록 확정 · 결제되지 않은 예약을 취소한다
 * (QA M-5: 지난 레슨이 '결제 대기'로 계속 남던 것).
 */
export async function expireLessonRequests(db: Db): Promise<number> {
  // 결제 대기가 칸을 오래 붙잡지 않게: 수강생이 만들자마자 결제할 주문(먼저 결제 · 채팅 결제 요청)은
  // lesson_unpaid_hold_minutes가 지나면 취소. 선생님 확정 뒤 결제하는 예전 흐름은 그대로 시작 시각까지
  const hold = await getSetting<number>(db, 'lesson_unpaid_hold_minutes');
  const holdSec = typeof hold === 'number' && hold > 0 ? Math.round(hold * 60) : null;
  const cond = `((o.status = 'awaiting_confirmation' and b.respond_by <= now())
      or (o.status in ('awaiting_confirmation', 'pending_payment') and b.starts_at <= now())
      or (o.status = 'pending_payment' and $1::int is not null and o.created_at <= now() - make_interval(secs => $1::int)
          and not exists (select 1 from order_status_history h where h.order_id = o.id and h.to_status = 'awaiting_confirmation')))`;
  const due = await db.query<{ order_id: string }>(
    `select b.order_id from lesson_bookings b join orders o on o.id = b.order_id where ${cond} limit 100`,
    [holdSec],
  );
  let n = 0;
  for (const { order_id } of due.rows) {
    const done = await db.transaction(async (tx) => {
      const still = (
        await tx.query<{ ok: boolean; unpaid: boolean }>(
          `select ${cond} as ok, o.status = 'pending_payment' as unpaid
             from orders o join lesson_bookings b on b.order_id = o.id where o.id = $2 for update of o`,
          [holdSec, order_id],
        )
      ).rows[0];
      if (!still?.ok) return false;
      await transitionOrder(tx, order_id, 'cancelled', {
        actor: 'system',
        userId: null,
        reason: still.unpaid ? '결제 기한 안에 결제 안 됨' : '답변 기한 지남',
      });
      if (still.unpaid) await tx.query(`update payments set status = 'failed' where order_id = $1 and status = 'ready'`, [order_id]);
      return true;
    });
    if (done) n++;
  }
  return n;
}

/**
 * 예약 작업: 먼저 결제했는데 수락 기한(lesson_accept_hours)이나 레슨 시작 시각이 지나도록
 * 선생님이 답하지 않은 레슨 → 전액 환불 + 무응답 기록(코멘트 수락 기한과 같은 기준)
 */
export async function refundUnacceptedLessons(db: Db, pg: PaymentDeps | undefined): Promise<number> {
  const due = await db.query<{ order_id: string; expert_id: string }>(
    `select b.order_id, o.expert_id from lesson_bookings b join orders o on o.id = b.order_id
      where o.status = 'scheduled' and b.confirmed_at is null and (b.respond_by <= now() or b.starts_at <= now()) limit 100`,
  );
  let n = 0;
  for (const r of due.rows) {
    try {
      await expertCancelLesson(db, pg, r.expert_id, r.order_id, '수락 기한 안에 선생님 답이 없어 자동 환불', 'system', {
        onlyUnaccepted: true,
      });
      await recordNoResponse(db, r.order_id, 'accept');
      await postOrderSystemMessage(db, r.order_id, '수락 기한 안에 선생님 답이 없어 전액 환불됐어요.');
      n++;
    } catch (err) {
      if (!(err instanceof ApiError)) console.error('unaccepted lesson refund failed', r.order_id, err);
    }
  }
  return n;
}
