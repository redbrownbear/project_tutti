// 레슨 시간 변경 · 선생님 사정 취소(web v4 #17 #28).
//  - 수강생 → 선생님 "시간 변경 부탁"(무료 취소 기한 안에서도 가능), 선생님이 받아들이거나(새 시간) 거절한다.
//  - 선생님 → 수강생 "새 시간 제안", 수강생이 받아들이거나 거절한다. 거절하면 원래 시간 그대로.
//  - 선생님 사정 취소(한 건 · 하루 통째)는 늘 전액 환불(기존 환불 경로 refundOrder).
//  - 하루 통째 옮기기: 학생마다 같은 시각으로 제안, 답 기한(정책값)이 지나면 그 학생은 취소 · 전액 환불.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';
import { postOrderSystemMessage } from '../chat/service.js';
import { refundOrder } from '../payments/service.js';
import type { PaymentDeps } from '../payments/service.js';
import { transitionOrder } from '../orders/orderStates.js';
import type { OrderStatus } from '../orders/orderStates.js';
import { ACTIVE_LESSON_STATUSES, assertBookable } from './schedule.js';
import { kstAt, kstDate, kstHourMin } from '../../lib/kst.js';

export type ChangeRequest = {
  id: string;
  requestedBy: 'buyer' | 'expert';
  proposedStartsAt: string | null;
  previousStartsAt: string;
  message: string | null;
  status: 'open' | 'accepted' | 'declined' | 'replaced' | 'expired' | 'cancelled';
  respondBy: string | null;
  refundOnExpire: boolean;
  respondedAt: string | null;
  createdAt: string;
};

type ReqRow = {
  id: string;
  requested_by: 'buyer' | 'expert';
  proposed_starts_at: string | null;
  previous_starts_at: string;
  message: string | null;
  status: ChangeRequest['status'];
  respond_by: string | null;
  refund_on_expire: boolean;
  responded_at: string | null;
  created_at: string;
};
const REQ_COLS = `id, requested_by, proposed_starts_at::text, previous_starts_at::text, message, status, respond_by::text,
  refund_on_expire, responded_at::text, created_at::text`;
const toReq = (r: ReqRow): ChangeRequest => ({
  id: r.id,
  requestedBy: r.requested_by,
  proposedStartsAt: r.proposed_starts_at,
  previousStartsAt: r.previous_starts_at,
  message: r.message,
  status: r.status,
  respondBy: r.respond_by,
  refundOnExpire: r.refund_on_expire,
  respondedAt: r.responded_at,
  createdAt: r.created_at,
});

export async function listChangeRequests(db: SqlExecutor, orderId: string): Promise<ChangeRequest[]> {
  return (
    await db.query<ReqRow>(`select ${REQ_COLS} from lesson_change_requests where order_id = $1 order by created_at`, [orderId])
  ).rows.map(toReq);
}

type LessonCtx = {
  order_id: string;
  confirmed_at: string | null;
  buyer_id: string;
  expert_id: string;
  status: OrderStatus;
  starts_at: string;
  duration_min: number;
  title: string | null;
};

async function lockLesson(tx: SqlExecutor, orderId: string): Promise<LessonCtx | null> {
  return (
    (
      await tx.query<LessonCtx>(
        `select o.id as order_id, b.confirmed_at::text, o.buyer_id, o.expert_id, o.status, b.starts_at::text, b.duration_min,
                o.service_snapshot->>'title' as title
           from orders o join lesson_bookings b on b.order_id = o.id where o.id = $1 for update of o`,
        [orderId],
      )
    ).rows[0] ?? null
  );
}

const isActive = (s: OrderStatus) => (ACTIVE_LESSON_STATUSES as readonly string[]).includes(s);

function whenText(iso: string): string {
  const d = kstDate(Date.parse(iso));
  const { hour, minute } = kstHourMin(Date.parse(iso));
  return `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 ${hour}:${String(minute).padStart(2, '0')}`;
}

/** 선생님이 확정된 레슨의 시간 변경을 제안할 수 있는 기한(정책값 lesson_change_min_days_before, 없으면 제한 없음) */
async function assertExpertChangeWindow(tx: SqlExecutor, l: LessonCtx) {
  if (l.status !== 'scheduled') return;
  // 먼저 결제하고 수락을 기다리는 예약은 기한 없이 다른 시간을 제안할 수 있다
  if (!l.confirmed_at) return;
  const days = await getSetting<number>(tx, 'lesson_change_min_days_before');
  if (typeof days !== 'number' || days <= 0) return;
  if (Date.parse(l.starts_at) - Date.now() < days * 86_400_000) {
    throw new ApiError(409, 'lesson.change_closed', `확정된 레슨은 ${days}일 전까지 시간 변경을 요청할 수 있어요.`);
  }
}

async function respondBy(tx: SqlExecutor, startsAt: string): Promise<string | null> {
  const hours = await getSetting<number>(tx, 'lesson_change_response_hours');
  if (typeof hours !== 'number' || hours <= 0) return null;
  // 레슨 시작보다 늦게 답할 수는 없다
  return new Date(Math.min(Date.now() + hours * 3600_000, Date.parse(startsAt))).toISOString();
}

async function insertRequest(
  tx: SqlExecutor,
  orderId: string,
  l: LessonCtx,
  by: { role: 'buyer' | 'expert'; userId: string },
  input: { startsAt?: string | null | undefined; message?: string | undefined; refundOnExpire?: boolean },
): Promise<void> {
  await tx.query(
    `update lesson_change_requests set status = 'replaced', responded_at = now() where order_id = $1 and status = 'open'`,
    [orderId],
  );
  await tx.query(
    `insert into lesson_change_requests (order_id, requested_by, requester_id, proposed_starts_at, previous_starts_at, message, respond_by, refund_on_expire)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      orderId,
      by.role,
      by.userId,
      input.startsAt ?? null,
      l.starts_at,
      input.message ?? null,
      await respondBy(tx, l.starts_at),
      input.refundOnExpire ?? false,
    ],
  );
  const toBuyer = by.role === 'expert';
  await postOrderSystemMessage(
    tx,
    orderId,
    toBuyer ? `선생님이 ${whenText(input.startsAt!)}로 시간 변경을 제안했어요.` : `수강생이 시간 변경을 부탁했어요${input.startsAt ? ` (${whenText(input.startsAt)})` : ''}.`,
  );
  await notify(tx, toBuyer ? l.buyer_id : l.expert_id, {
    kind: 'order',
    title: toBuyer
      ? `선생님이 레슨 시간을 ${whenText(input.startsAt!)}로 바꾸자고 했어요`
      : '수강생이 레슨 시간 변경을 부탁했어요',
    body: input.message ?? l.title,
    link: `#/orders/${orderId}`,
  });
}

function assertOnTheHour(iso: string) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t) || t % 3_600_000 !== 0) throw new ApiError(400, 'validation', '레슨 시간은 정각으로 골라 주세요.');
}

/** 시간 변경 부탁(수강생) · 새 시간 제안(선생님). 한 예약에 열린 요청은 하나 — 새로 내면 이전 것은 대체된다. */
export async function requestLessonChange(
  db: Db,
  userId: string,
  orderId: string,
  input: { startsAt?: string | undefined; message?: string | undefined },
): Promise<void> {
  await db.transaction(async (tx) => {
    const l = await lockLesson(tx, orderId);
    if (!l || (l.buyer_id !== userId && l.expert_id !== userId)) throw new ApiError(404, 'not_found', '레슨 예약이 없어요.');
    const role = l.buyer_id === userId ? 'buyer' : 'expert';
    if (!isActive(l.status)) throw new ApiError(409, 'order.invalid_transition', '지금은 시간을 바꿀 수 없는 예약이에요.');
    if (Date.parse(l.starts_at) <= Date.now()) throw new ApiError(409, 'lesson.change_closed', '이미 시작한 레슨이에요.');
    if (input.startsAt && Date.parse(input.startsAt) === Date.parse(l.starts_at)) {
      throw new ApiError(400, 'validation', '지금 예약과 같은 시간이에요.');
    }
    if (role === 'buyer') {
      if (l.status !== 'scheduled') {
        throw new ApiError(409, 'order.invalid_transition', '확정 전 예약은 취소하고 다시 요청해 주세요.');
      }
      if (input.startsAt) {
        await assertBookable(tx, l.expert_id, input.startsAt, l.duration_min, { excludeOrderIds: [orderId], requireAvailability: true });
      }
    } else {
      if (!input.startsAt) throw new ApiError(400, 'validation', '바꿀 시간을 골라 주세요.');
      const askOpen = (
        await tx.query(`select 1 from lesson_change_requests where order_id = $1 and status = 'open' and requested_by = 'buyer'`, [orderId])
      ).rows.length;
      if (!askOpen) await assertExpertChangeWindow(tx, l);
      // 선생님 제안도 가능 시간 칸 안에서만(QA H-6: 새벽 3:07 제안이 들어가던 것). 가능 시간을 안 정한 선생님은 정각만
      assertOnTheHour(input.startsAt);
      await assertBookable(tx, l.expert_id, input.startsAt, l.duration_min, { excludeOrderIds: [orderId], requireAvailability: true });
    }
    await insertRequest(tx, orderId, l, { role, userId }, input);
  });
}

/**
 * 열린 요청에 답한다(요청하지 않은 쪽만). 받아들이면 레슨 시간이 바뀐다 — 선생님이 수강생 부탁을 받을 때는
 * 새 시간(startsAt)을 정할 수 있다(부탁에 시간이 없으면 꼭 필요). 확정 전 예약에서 수강생이 선생님 제안을 받으면
 * 선생님이 확정한 것으로 보고 결제 대기로 넘어간다(선생님 확정 → 수강생 결제 순서 유지).
 */
export async function respondLessonChange(
  db: Db,
  userId: string,
  orderId: string,
  input: { accept: boolean; startsAt?: string | undefined },
): Promise<void> {
  await db.transaction(async (tx) => {
    const l = await lockLesson(tx, orderId);
    if (!l || (l.buyer_id !== userId && l.expert_id !== userId)) throw new ApiError(404, 'not_found', '레슨 예약이 없어요.');
    const role = l.buyer_id === userId ? 'buyer' : 'expert';
    const req = (
      await tx.query<ReqRow>(`select ${REQ_COLS} from lesson_change_requests where order_id = $1 and status = 'open' for update`, [orderId])
    ).rows[0];
    if (!req) throw new ApiError(404, 'lesson.no_change_request', '답할 시간 변경 요청이 없어요.');
    if (req.requested_by === role) throw new ApiError(409, 'lesson.change_own', '내가 보낸 요청에는 답할 수 없어요.');
    const requester = role === 'buyer' ? l.expert_id : l.buyer_id;
    if (!input.accept) {
      await tx.query(`update lesson_change_requests set status = 'declined', responded_at = now() where id = $1`, [req.id]);
      await notify(tx, requester, {
        kind: 'order',
        title: role === 'buyer' ? '수강생이 시간 변경 제안을 거절했어요. 원래 시간 그대로예요' : '선생님이 시간 변경 부탁을 거절했어요. 원래 시간 그대로예요',
        body: l.title,
        link: `#/orders/${orderId}`,
      });
      return;
    }
    if (!isActive(l.status)) throw new ApiError(409, 'order.invalid_transition', '지금은 시간을 바꿀 수 없는 예약이에요.');
    const newStart = (role === 'expert' ? input.startsAt : undefined) ?? req.proposed_starts_at;
    if (!newStart) throw new ApiError(400, 'validation', '바꿀 시간을 골라 주세요.');
    if (role === 'expert' && input.startsAt) assertOnTheHour(input.startsAt);
    await assertBookable(tx, l.expert_id, newStart, l.duration_min, {
      excludeOrderIds: [orderId],
      // 선생님이 새로 정하는 시간은 가능 시간 칸 안에서만
      requireAvailability: role === 'expert' && !!input.startsAt,
    });
    await tx.query('update lesson_bookings set starts_at = $2, room_started_at = null where order_id = $1', [orderId, newStart]);
    await tx.query(
      `update lesson_change_requests set status = 'accepted', responded_at = now(), proposed_starts_at = $2 where id = $1`,
      [req.id, newStart],
    );
    // 먼저 결제한 레슨: 시간이 합의되면 그 시간으로 확정(시안 "이 시간으로 확정")
    if (l.status === 'scheduled') {
      await tx.query('update lesson_bookings set confirmed_at = coalesce(confirmed_at, now()), respond_by = null where order_id = $1', [orderId]);
    }
    if (l.status === 'awaiting_confirmation' && role === 'buyer') {
      await transitionOrder(tx, orderId, 'pending_payment', { actor: 'expert', userId: l.expert_id, reason: '시간 변경 합의' });
      await tx.query('update lesson_bookings set confirmed_at = now() where order_id = $1', [orderId]);
    }
    await postOrderSystemMessage(tx, orderId, `레슨 시간이 ${whenText(newStart)}로 정해졌어요.`);
    await notify(tx, requester, {
      kind: 'order',
      title: `레슨 시간이 ${whenText(newStart)}로 바뀌었어요`,
      body: l.title,
      link: `#/orders/${orderId}`,
    });
  });
}

/**
 * 선생님 사정 취소 — 늘 전액 환불(결제 전이면 그냥 취소). 수강생에게 알린다.
 * actor: 선생님이 직접(expert) · 답 기한 지남(system)
 */
export async function expertCancelLesson(
  db: Db,
  pg: PaymentDeps | undefined,
  expertId: string,
  orderId: string,
  reason: string,
  actor: 'expert' | 'system' = 'expert',
  opts: { onlyUnaccepted?: boolean } = {},
): Promise<OrderStatus> {
  const cur = (
    await db.query<{ expert_id: string; status: OrderStatus }>(
      `select o.expert_id, o.status from orders o join lesson_bookings b on b.order_id = o.id where o.id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!cur || cur.expert_id !== expertId) throw new ApiError(404, 'not_found', '레슨 예약이 없어요.');
  const mark = async (tx: SqlExecutor) => {
    await tx.query(
      `update lesson_bookings set cancelled_by = 'expert', cancel_reason_code = 'expert', cancel_reason_text = $2 where order_id = $1`,
      [orderId, reason],
    );
    await tx.query(
      `update lesson_change_requests set status = 'cancelled', responded_at = now() where order_id = $1 and status = 'open'`,
      [orderId],
    );
  };
  const by = { actor, userId: actor === 'expert' ? expertId : null, reason: `선생님 사정 취소: ${reason}` };
  let paid = false;
  let status: OrderStatus;
  if (cur.status === 'scheduled') {
    paid = true;
    status = await refundOrder(db, pg, orderId, by, async (tx) => {
      const s = (await tx.query<{ status: OrderStatus }>('select status from orders where id = $1', [orderId])).rows[0]!;
      if (s.status !== 'scheduled') throw new ApiError(409, 'order.invalid_transition', '지금은 취소할 수 없는 예약이에요.');
      // 자동 환불: 조회한 뒤 선생님이 막 확정했으면 환불하지 않는다(주문 잠금 아래에서 다시 본다)
      if (opts.onlyUnaccepted) {
        const b = (await tx.query<{ ok: boolean }>('select confirmed_at is null as ok from lesson_bookings where order_id = $1', [orderId])).rows[0];
        if (!b?.ok) throw new ApiError(409, 'lesson.already_confirmed', '이미 확정된 레슨이에요.');
      }
      await mark(tx);
    });
  } else if (cur.status === 'awaiting_confirmation' || cur.status === 'pending_payment') {
    await db.transaction(async (tx) => {
      await transitionOrder(tx, orderId, 'cancelled', by);
      await mark(tx);
    });
    status = 'cancelled';
  } else {
    throw new ApiError(409, 'order.invalid_transition', '지금은 취소할 수 없는 예약이에요.');
  }
  const o = (await db.query<{ buyer_id: string; title: string | null }>(`select buyer_id, service_snapshot->>'title' as title from orders where id = $1`, [orderId])).rows[0]!;
  await notify(db, o.buyer_id, {
    kind: 'order',
    title: paid ? '선생님 사정으로 레슨이 취소됐어요. 전액 환불해 드려요' : '선생님 사정으로 레슨 예약이 취소됐어요',
    body: reason,
    link: `#/orders/${orderId}`,
  });
  return status;
}

/** 그날(KST) 살아 있고 아직 시작하지 않은 레슨(이미 한 레슨은 옮기거나 환불하지 않는다) */
async function lessonsOnDay(db: SqlExecutor, expertId: string, date: string) {
  return (
    await db.query<{ order_id: string; starts_at: string; status: OrderStatus }>(
      `select b.order_id, b.starts_at::text, o.status from lesson_bookings b join orders o on o.id = b.order_id
        where o.expert_id = $1 and o.status = any($4::text[]) and b.starts_at >= $2 and b.starts_at < $3
          and b.starts_at > now()
        order by b.starts_at`,
      [expertId, kstAt(date, 0).toISOString(), kstAt(date, 24).toISOString(), [...ACTIVE_LESSON_STATUSES]],
    )
  ).rows;
}

/** 이 날 레슨 모두 취소(선생님 사정 · 전액 환불) */
export async function cancelLessonDay(db: Db, pg: PaymentDeps | undefined, expertId: string, date: string, reason: string) {
  const rows = await lessonsOnDay(db, expertId, date);
  if (!rows.length) throw new ApiError(404, 'not_found', '그날 잡힌 레슨이 없어요.');
  const results: { orderId: string; status: OrderStatus }[] = [];
  for (const r of rows) results.push({ orderId: r.order_id, status: await expertCancelLesson(db, pg, expertId, r.order_id, reason) });
  return { cancelled: results.length, results };
}

/**
 * 이 날 레슨 모두 옮기기: 학생마다 같은 시각(toDate)으로 제안. 새 시간이 하나라도 겹치면 아무것도 보내지 않는다.
 * 답 기한(lesson_change_response_hours)이 지나면 그 학생은 취소 · 전액 환불(refund_on_expire).
 */
export async function moveLessonDay(db: Db, expertId: string, date: string, toDate: string, message?: string) {
  if (toDate === date) throw new ApiError(400, 'validation', '다른 날짜를 골라 주세요.');
  return db.transaction(async (tx) => {
    const rows = await lessonsOnDay(tx, expertId, date);
    if (!rows.length) throw new ApiError(404, 'not_found', '그날 잡힌 레슨이 없어요.');
    const ids = rows.map((r) => r.order_id);
    const moves: { orderId: string; from: string; to: string }[] = [];
    for (const r of rows) {
      const l = (await lockLesson(tx, r.order_id))!;
      const { hour, minute } = kstHourMin(Date.parse(l.starts_at));
      const to = kstAt(toDate, hour, minute).toISOString();
      await assertExpertChangeWindow(tx, l);
      try {
        await assertBookable(tx, expertId, to, l.duration_min, { excludeOrderIds: ids });
      } catch (err) {
        if (err instanceof ApiError) throw new ApiError(err.status, err.code, `${whenText(to)}: ${err.message}`);
        throw err;
      }
      moves.push({ orderId: r.order_id, from: l.starts_at, to });
      await insertRequest(tx, r.order_id, l, { role: 'expert', userId: expertId }, { startsAt: to, message, refundOnExpire: true });
    }
    return { proposed: moves.length, moves };
  });
}

/** 예약 작업: 답 기한이 지난 요청을 닫는다. 하루 옮기기 제안이면 그 레슨은 취소 · 전액 환불. */
export async function expireLessonChanges(db: Db, pg: PaymentDeps | undefined): Promise<{ expired: number; refunded: number }> {
  const due = (
    await db.query<{ id: string; order_id: string; refund_on_expire: boolean; expert_id: string }>(
      `update lesson_change_requests r set status = 'expired', responded_at = now()
         from orders o where o.id = r.order_id and r.status = 'open' and r.respond_by <= now()
       returning r.id, r.order_id, r.refund_on_expire, o.expert_id`,
    )
  ).rows;
  let refunded = 0;
  for (const r of due) {
    if (!r.refund_on_expire) continue;
    try {
      await expertCancelLesson(db, pg, r.expert_id, r.order_id, '시간 변경 제안에 답이 없어 취소', 'system');
      refunded++;
    } catch (err) {
      if (!(err instanceof ApiError)) console.error('lesson change expire failed', r.order_id, err);
    }
  }
  return { expired: due.length, refunded };
}
