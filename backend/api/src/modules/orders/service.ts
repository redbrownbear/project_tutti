import type { LengthPrice } from './critPricing.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { refundOrder } from '../payments/service.js';
import { getOrderQuestion, getOrderReview } from '../reviews/service.js';
import type { OrderQuestion, Review } from '../reviews/service.js';
import type { TossClient } from '../payments/toss.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../me/notify.js';
import type { LessonOptions } from '../services/service.js';
import { readFeedback } from './feedback.js';
import { assertAccepting } from '../experts/intake.js';
import { hobbyPriceFor, hobbyPricePolicy } from '../experts/profileFields.js';
import { LESSON_CANCEL_REASONS, readLessonBooking, requireLessonFreeCancel } from './lessons.js';
import type { LessonCancelReason } from './lessons.js';
import { assertBookable } from '../lessons/schedule.js';
import type { LessonBooking } from './lessons.js';
import type { OrderFeedback } from './feedback.js';
import { transitionOrder } from './orderStates.js';
import { checkRepeatOrder, repeatDiscountKrw } from './repeatDiscount.js';
import { fixRequestOpenUntil, latestFixRequest } from './fixRequests.js';
import type { FixRequest } from './fixRequests.js';
import type { OrderStatus } from './orderStates.js';

export type ServiceSnapshot = {
  /** 노트 구매면 null이고 noteId가 있다 */
  serviceId: string | null;
  noteId?: string;
  /** 상품 유형(없으면 예전 주문 = 크리틱) */
  kind?: 'crit' | 'lesson' | 'note';
  title: string;
  description: string | null;
  mediaType: string;
  priceKrw: number;
  category: { id: string; slug: string; name: string };
  expertDisplayName: string | null;
  /** 취미 코멘트로 신청한 주문: priceKrw는 취미 가격, basePriceKrw는 그때의 기본 코멘트 가격 */
  audience?: 'hobby';
  basePriceKrw?: number;
  /** 같은 곡 다시 신청 할인(정가는 priceKrw, 결제 금액은 주문 amountKrw) */
  discount?: { kind: 'repeat'; pct: number; krw: number; repeatOfOrderId: string };
  /** 주문 때 상품의 1분당 추가 금액(선생님이 정함, 없으면 곡당 단일가) */
  perMinuteKrw?: number;
  /** 영상 길이 가격(결제 전에 낸 영상 기준). priceKrw는 기본가, 결제 금액은 주문 amountKrw */
  length?: LengthPrice;
  /** 채팅 결제 요청으로 만든 코멘트: 선생님이 정한 길이(분) · 곡. 금액은 주문 amountKrw로 고정 */
  chatBill?: { minutes: number | null; piece: string | null };
};

export type Order = {
  id: string;
  buyerId: string;
  expertId: string;
  serviceId: string | null;
  noteId: string | null;
  service: ServiceSnapshot;
  amountKrw: number;
  /** 할인 금액(없으면 0). amountKrw가 실제 결제 금액 */
  discountKrw: number;
  /** 같은 곡 다시 신청이면 예전 신청 id */
  repeatOfOrderId: string | null;
  status: OrderStatus;
  paidAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  /** 피드백 마감. 보완 요청 중이면 null이고 남은 시간은 deadlineRemainingSec */
  dueAt: string | null;
  deadlineRemainingSec: number | null;
  reviewStartedAt: string | null;
  deliveredAt: string | null;
  issueReportedAt: string | null;
  refundedAt: string | null;
  createdAt: string;
  /** 선생님이 마감을 미룬 횟수 · 마지막으로 미룬 때 */
  deadlineExtensionCount: number;
  deadlineExtendedAt: string | null;
  /** 학생 보완 요청이 선생님 답을 기다리는 중 */
  fixRequestOpen: boolean;
  /** 선생님이 요청한 자료 보완을 학생이 다시 올려 이어지는 중(보완 도착) */
  resubmittedAfterRevision: boolean;
};

export type OrderDetail = Order & {
  myRole: 'buyer' | 'expert';
  /** 1:1 레슨 예약 정보(레슨 주문만) */
  lesson: LessonBooking | null;
  /** 평점 · 한줄평. 수강생에게는 피드백이 도착한 뒤에만 보인다 */
  feedback: OrderFeedback | null;
  /** 선생님 무응답으로 자동 환불된 주문이면 어느 단계였는지(수락 · 완료). 화면이 비슷한 선생님을 추천한다 */
  noResponse: 'accept' | 'deliver' | null;
  /** 평점 범위 · 단위(정책값 feedback_rating). 없으면 평점을 받지 않는다 */
  ratingRule: { max: number; step: number } | null;
  review: Review | null;
  /** 추가 질문(코멘트 도착 뒤 한 번) */
  question: OrderQuestion | null;
  history: { from: OrderStatus | null; to: OrderStatus; at: string; byMe: boolean; reason: string | null }[];
  /** 가장 최근 학생 보완 요청 */
  fixRequest: FixRequest | null;
  /** 지금 새 보완 요청을 낼 수 있으면 그 마감(수강생에게만) */
  fixRequestOpenUntil: string | null;
  /** 선생님이 지금 마감을 미룰 수 있으면 몇 시간(선생님에게만) */
  deadlineExtendHours: number | null;
};

type OrderRow = {
  id: string;
  buyer_id: string;
  expert_id: string;
  service_id: string | null;
  note_id: string | null;
  service_snapshot: ServiceSnapshot;
  amount_krw: string | number;
  discount_krw: string | number;
  repeat_of_order_id: string | null;
  status: OrderStatus;
  paid_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  due_at: string | null;
  deadline_remaining_s: string | number | null;
  review_started_at: string | null;
  delivered_at: string | null;
  issue_reported_at: string | null;
  refunded_at: string | null;
  created_at: string;
  deadline_extension_count: number;
  deadline_extended_at: string | null;
  fix_request_open: boolean;
  resubmitted: boolean;
};

const SELECT = `
  select id, buyer_id, expert_id, service_id, note_id, service_snapshot, amount_krw, discount_krw, repeat_of_order_id, status,
         paid_at::text, completed_at::text, cancelled_at::text, due_at::text, deadline_remaining_s,
         review_started_at::text, delivered_at::text, issue_reported_at::text, refunded_at::text, created_at::text,
         deadline_extension_count, deadline_extended_at::text,
         exists (select 1 from comment_fix_requests f where f.order_id = orders.id and f.status = 'waiting') as fix_request_open,
         (status in ('submitted', 'in_review') and (select h.from_status from order_status_history h
            where h.order_id = orders.id order by h.id desc limit 1) = 'revision_requested') as resubmitted
    from orders`;

function toOrder(r: OrderRow): Order {
  return {
    id: r.id,
    buyerId: r.buyer_id,
    expertId: r.expert_id,
    serviceId: r.service_id,
    noteId: r.note_id,
    service: r.service_snapshot,
    amountKrw: Number(r.amount_krw),
    discountKrw: Number(r.discount_krw),
    repeatOfOrderId: r.repeat_of_order_id,
    status: r.status,
    paidAt: r.paid_at,
    completedAt: r.completed_at,
    cancelledAt: r.cancelled_at,
    dueAt: r.due_at,
    deadlineRemainingSec: r.deadline_remaining_s === null ? null : Number(r.deadline_remaining_s),
    reviewStartedAt: r.review_started_at,
    deliveredAt: r.delivered_at,
    issueReportedAt: r.issue_reported_at,
    refundedAt: r.refunded_at,
    createdAt: r.created_at,
    deadlineExtensionCount: r.deadline_extension_count,
    deadlineExtendedAt: r.deadline_extended_at,
    fixRequestOpen: r.fix_request_open,
    resubmittedAfterRevision: r.resubmitted,
  };
}

/**
 * 주문을 만든다. 금액은 클라이언트가 보낸 값이 아니라 지금 서비스 가격으로 서버가 정하고,
 * 그때의 서비스 내용을 사본으로 남긴다. 결제 전(pending_payment) 상태로 시작한다.
 */
export type LessonRequest = {
  mode: 'offline' | 'online';
  startsAt: string;
  note?: string | undefined;
  /** 무료 취소 기한 안 시간을 고를 때 "취소 · 환불이 안 되는 것을 확인했어요" */
  lateAck?: boolean | undefined;
};

export async function createOrder(
  db: Db,
  buyerId: string,
  serviceId: string,
  lesson?: LessonRequest | undefined,
  audience?: 'hobby' | undefined,
  repeatOfOrderId?: string | undefined,
): Promise<Order> {
  const id = await db.transaction((tx) => insertOrder(tx, buyerId, serviceId, lesson, audience, repeatOfOrderId));
  return (await getOrderRow(db, id))!;
}

/** createOrder의 본체(트랜잭션 안에서 부른다). 만든 주문 id를 돌려준다. */
export async function insertOrder(
  tx: SqlExecutor,
  buyerId: string,
  serviceId: string,
  lesson?: LessonRequest | undefined,
  audience?: 'hobby' | undefined,
  repeatOfOrderId?: string | undefined,
): Promise<string> {
  const svc = (
    await tx.query<{
      expert_id: string;
      kind: 'crit' | 'lesson' | 'note';
      title: string;
      description: string | null;
      media_type: string;
      price_krw: string | number;
      category_id: string;
      category_slug: string;
      category_name: string;
      display_name: string | null;
      lesson_options: LessonOptions | null;
      lesson_goals: string[];
      hobby_price_krw: number | null;
      per_minute_krw: number | null;
    }>(
      `select s.expert_id, s.kind, s.title, s.description, s.media_type, s.price_krw, s.lesson_options, s.per_minute_krw,
              p.lesson_goals, p.hobby_price_krw,
              c.id as category_id, c.slug as category_slug, c.name as category_name,
              (case when p.anon_status = 'approved' then left(btrim(u.display_name), 1) || 'OO' else u.display_name end) as display_name
         from expert_services s
         join expert_profiles p on p.user_id = s.expert_id
         join users u on u.id = s.expert_id
         join categories c on c.id = s.category_id
        where s.id = $1 and s.status = 'active' and p.status = 'approved' and u.status = 'active'`,
      [serviceId],
    )
  ).rows[0];
  if (!svc) throw new ApiError(404, 'not_found', '주문할 수 있는 서비스가 아니에요.');
  if (svc.expert_id === buyerId) throw new ApiError(400, 'order.own_service', '내 서비스는 주문할 수 없어요.');
  if (svc.kind === 'note') throw new ApiError(409, 'order.kind_not_ready', '코멘트 노트 구매는 준비 중이에요.');
  if ((svc.kind === 'lesson') !== (lesson !== undefined)) {
    throw new ApiError(400, 'validation', svc.kind === 'lesson' ? '레슨 예약 정보가 필요해요.' : '레슨 상품이 아니에요.');
  }
  if (svc.kind === 'crit') await assertAccepting(tx, svc.expert_id);
  if (repeatOfOrderId && svc.kind !== 'crit') throw new ApiError(400, 'validation', '같은 곡 다시 신청은 코멘트 상품만 돼요.');

  // 레슨은 고른 방식(대면 · 온라인)의 가격, 취미 코멘트는 취미 가격, 그 밖에는 서비스 가격
  let priceKrw = Number(svc.price_krw);
  if (audience === 'hobby') {
    if (svc.kind !== 'crit' || !svc.lesson_goals.includes('hobby')) {
      throw new ApiError(400, 'order.hobby_unavailable', '이 상품은 취미 코멘트로 신청할 수 없어요.');
    }
    const hobby = hobbyPriceFor(priceKrw, svc.hobby_price_krw, await hobbyPricePolicy(tx));
    if (hobby === null) throw new ApiError(409, 'order.hobby_unavailable', '취미 코멘트 가격이 아직 정해지지 않았어요.');
    priceKrw = hobby;
  }
  let booking: { mode: 'offline' | 'online'; location: string | null; durationMin: number; lateAck: boolean } | null = null;
  if (lesson) {
    const opt = svc.lesson_options!;
    const mode = lesson.mode === 'offline' ? opt.offline : opt.online;
    if (!mode) throw new ApiError(400, 'validation', '이 선생님은 그 방식의 레슨을 열지 않았어요.');
    if (!(Date.parse(lesson.startsAt) > Date.now())) throw new ApiError(400, 'validation', '레슨 시간은 지금 이후여야 해요.');
    priceKrw = mode.priceKrw;
    // 빈 시간 · 겹침 검사(선생님이 가능 시간을 정해 뒀으면 그 빈 칸만)
    await assertBookable(tx, svc.expert_id, lesson.startsAt, opt.durationMin, { requireAvailability: true });
    // 무료 취소 기한 안 예약은 "환불 불가 확인"이 있어야 받는다(동의 시각을 남긴다)
    const cancelHours = await getSetting<number>(tx, 'lesson_free_cancel_hours');
    const late = typeof cancelHours === 'number' && Date.parse(lesson.startsAt) - Date.now() < cancelHours * 3600_000;
    if (late && !lesson.lateAck) {
      throw new ApiError(400, 'lesson.late_ack_required', '레슨까지 시간이 얼마 안 남았어요. 취소 · 환불이 안 되는 것을 확인해 주세요.');
    }
    booking = {
      mode: lesson.mode,
      location: lesson.mode === 'offline' ? (opt.offline?.location ?? null) : null,
      durationMin: opt.durationMin,
      lateAck: late,
    };
  }
  const snapshot: ServiceSnapshot = {
    serviceId,
    kind: svc.kind,
    title: svc.title,
    description: svc.description,
    mediaType: svc.media_type,
    priceKrw,
    category: { id: svc.category_id, slug: svc.category_slug, name: svc.category_name },
    expertDisplayName: svc.display_name,
    ...(audience === 'hobby' ? { audience, basePriceKrw: Number(svc.price_krw) } : {}),
    ...(svc.kind === 'crit' && svc.per_minute_krw ? { perMinuteKrw: svc.per_minute_krw } : {}),
  };
  // 같은 곡 다시 신청: 서버가 조건을 확인하고 할인한 금액으로 주문한다(정산도 이 금액 기준)
  let discountKrw = 0;
  if (repeatOfOrderId) {
    const pct = await checkRepeatOrder(tx, buyerId, svc.expert_id, repeatOfOrderId, true);
    discountKrw = repeatDiscountKrw(priceKrw, pct);
    snapshot.discount = { kind: 'repeat', pct, krw: discountKrw, repeatOfOrderId };
  }
  // 레슨: 먼저 결제 → 선생님 수락(lesson_pay_first, 2026-12-12 회의). 끄면 예전처럼 선생님 확정을 기다린 뒤 결제
  const payFirst = lesson ? (await getSetting<boolean>(tx, 'lesson_pay_first')) === true : false;
  const firstStatus: OrderStatus = lesson && !payFirst ? 'awaiting_confirmation' : 'pending_payment';
  const row = (
    await tx.query<{ id: string }>(
      `insert into orders (buyer_id, expert_id, service_id, service_snapshot, amount_krw, status, discount_krw, repeat_of_order_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [buyerId, svc.expert_id, serviceId, JSON.stringify(snapshot), priceKrw - discountKrw, firstStatus, discountKrw, repeatOfOrderId ?? null],
    )
  ).rows[0]!;
  await tx.query(
    `insert into order_status_history (order_id, from_status, to_status, actor_id) values ($1, null, $3, $2)`,
    [row.id, buyerId, firstStatus],
  );
  if (booking && lesson) {
    // 먼저 결제하는 흐름은 결제 뒤에 수락 기한(lesson_accept_hours)을 잡는다
    const hours = payFirst ? null : await getSetting<number>(tx, 'lesson_response_hours');
    await tx.query(
      `insert into lesson_bookings (order_id, mode, starts_at, duration_min, location, buyer_note, late_ack_at, respond_by)
       values ($1, $2, $3, $4, $5, $6, case when $7 then now() end, ${typeof hours === 'number' && hours > 0 ? `now() + make_interval(secs => ${Math.round(hours * 3600)})` : 'null'})`,
      [row.id, booking.mode, lesson.startsAt, booking.durationMin, booking.location, lesson.note ?? null, booking.lateAck],
    );
  }
  return row.id;
}

export async function getOrderRow(db: SqlExecutor, id: string): Promise<Order | null> {
  const row = (await db.query<OrderRow>(`${SELECT} where id = $1`, [id])).rows[0];
  return row ? toOrder(row) : null;
}

/**
 * 구매자나 전문가 본인에게만 보인다. 남의 주문은 있는지도 알려 주지 않게 null.
 * 주문 행을 확인한 뒤 나머지 읽기는 서로 기대지 않아 한꺼번에 보낸다 — 그래서 트랜잭션(tx)이 아닌 db로만 부른다.
 */
export async function getOrderFor(db: Db, userId: string, id: string): Promise<OrderDetail | null> {
  const order = await getOrderRow(db, id);
  if (!order || (order.buyerId !== userId && order.expertId !== userId)) return null;
  const isBuyer = order.buyerId === userId;
  const [history, feedback, ratingRule, lesson, review, question, fixRequest, openUntil, extendHours, noResp] = await Promise.all([
    db.query<{
      from_status: OrderStatus | null;
      to_status: OrderStatus;
      created_at: string;
      actor_id: string | null;
      reason: string | null;
    }>(
      `select from_status, to_status, created_at::text, actor_id, reason
         from order_status_history where order_id = $1 order by id`,
      [id],
    ),
    isBuyer && !order.deliveredAt ? null : readFeedback(db, id),
    getSetting<{ max: number; step: number }>(db, 'feedback_rating'),
    readLessonBooking(db, id),
    getOrderReview(db, id),
    getOrderQuestion(db, id),
    latestFixRequest(db, id),
    isBuyer ? fixRequestOpenUntil(db, id) : null,
    isBuyer ? null : deadlineExtendHours(db, order),
    db.query<{ stage: 'accept' | 'deliver' }>('select stage from expert_no_responses where order_id = $1 order by id desc limit 1', [id]),
  ]);
  return {
    ...order,
    myRole: isBuyer ? 'buyer' : 'expert',
    feedback,
    ratingRule: ratingRule ?? null,
    lesson,
    review,
    question,
    fixRequest,
    fixRequestOpenUntil: openUntil,
    deadlineExtendHours: extendHours,
    noResponse: noResp.rows[0]?.stage ?? null,
    history: history.rows.map((h) => ({
      from: h.from_status,
      to: h.to_status,
      at: h.created_at,
      byMe: h.actor_id === userId,
      reason: h.reason,
    })),
  };
}

/** 내 주문(구매자로 또는 전문가로). 최신 먼저, 커서로 넘긴다. */
/** 목록 한 줄: 레슨이면 레슨 시각 · 방식 · 수강생 이름을 덧붙인다 */
export type OrderListItem = Order & { lessonSummary?: { startsAt: string; mode: 'offline' | 'online'; buyerName: string | null; confirmedAt: string | null } };

export async function listOrdersFor(
  db: SqlExecutor,
  userId: string,
  opts: {
    role: 'buyer' | 'expert';
    status?: OrderStatus | undefined;
    kind?: 'crit' | 'lesson' | 'note' | undefined;
    limit: number;
    cursor?: { createdAt: string; id: string } | undefined;
  },
): Promise<{ orders: OrderListItem[]; nextCursor: { createdAt: string; id: string } | null }> {
  const params: unknown[] = [userId, opts.limit + 1];
  // 선생님에게 코멘트는 결제가 끝난 뒤부터 보인다(결제 전에 영상을 올리는 흐름, 2026-12-10 회의)
  const where = [
    opts.role === 'buyer'
      ? 'buyer_id = $1'
      : `expert_id = $1 and not (status = 'pending_payment' and coalesce(service_snapshot->>'kind', 'crit') = 'crit')`,
  ];
  if (opts.status) {
    params.push(opts.status);
    where.push(`status = $${params.length}`);
  }
  if (opts.kind) {
    params.push(opts.kind);
    where.push(`coalesce(service_snapshot->>'kind', 'crit') = $${params.length}`);
  }
  if (opts.cursor) {
    params.push(opts.cursor.createdAt, opts.cursor.id);
    where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  const { rows } = await db.query<OrderRow>(
    `${SELECT} where ${where.join(' and ')} order by created_at desc, id desc limit $2`,
    params,
  );
  const page: OrderListItem[] = rows.slice(0, opts.limit).map(toOrder);
  // 목록에서 레슨은 신청일보다 레슨 시각 · 방식 · 상대 이름이 중요하다
  const lessonIds = page.filter((o) => o.service.kind === 'lesson').map((o) => o.id);
  if (lessonIds.length) {
    const info = await db.query<{ order_id: string; starts_at: string; mode: 'offline' | 'online'; buyer_name: string | null; confirmed_at: string | null }>(
      `select b.order_id, b.starts_at::text, b.mode, u.display_name as buyer_name, b.confirmed_at::text
         from lesson_bookings b join orders o on o.id = b.order_id join users u on u.id = o.buyer_id
        where b.order_id = any($1::uuid[])`,
      [lessonIds],
    );
    const by = new Map(info.rows.map((r) => [r.order_id, r]));
    for (const o of page) {
      const r = by.get(o.id);
      if (r) o.lessonSummary = { startsAt: r.starts_at, mode: r.mode, buyerName: r.buyer_name, confirmedAt: r.confirmed_at };
    }
  }
  const last = page[page.length - 1];
  return {
    orders: page,
    nextCursor: rows.length > opts.limit && last ? { createdAt: last.createdAt, id: last.id } : null,
  };
}

/**
 * 수강생이 주문을 취소한다. 결제 전(레슨 확정 대기 포함)이면 그냥 취소, 결제 뒤에는 선생님이 작성을 시작하기 전
 * (제출 대기 · 접수)까지만 전액 환불로 취소한다. 확정된 레슨은 무료 취소 기한 안에서만 환불된다.
 */
export async function cancelOrder(
  db: Db,
  toss: TossClient | undefined,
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
    await refundOrder(db, toss, id, { actor: 'buyer', userId: buyerId, reason: reason || '수강생 취소' }, async (tx) => {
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

type DeadlineExtensionPolicy = { maxCount: number; hours: number };

/** 마감이 걸려 있고(접수 · 작성 중, 또는 보완 요청으로 멈춘 남은 시간) 횟수가 남았으면 미룰 시간 */
async function deadlineExtendHours(db: SqlExecutor, o: Order): Promise<number | null> {
  const p = await getSetting<DeadlineExtensionPolicy>(db, 'order_deadline_extension');
  if (!p || !(p.hours > 0) || !(p.maxCount > 0)) return null;
  const running = (o.status === 'submitted' || o.status === 'in_review') && o.dueAt !== null;
  const paused = o.status === 'revision_requested' && o.deadlineRemainingSec !== null;
  return (running || paused) && o.deadlineExtensionCount < p.maxCount ? p.hours : null;
}

/** 선생님이 마감을 미룬다(정책 횟수 · 시간). 누가 · 언제 미뤘는지 남기고 수강생에게 알린다. */
export async function extendDeadline(db: Db, expertId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await tx.query('select 1 from orders where id = $1 for update', [id]);
    const o = await getOrderRow(tx, id);
    if (!o || o.expertId !== expertId) throw new ApiError(404, 'not_found', '주문이 없어요.');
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
    const after = (await getOrderRow(tx, id))!;
    const when = after.dueAt
      ? new Date(after.dueAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : null;
    await notify(tx, o.buyerId, {
      kind: 'order',
      title: `선생님이 코멘트 마감을 ${hours % 24 === 0 ? `${hours / 24}일` : `${hours}시간`} 미뤘어요${when ? ` · 새 마감 ${when}` : ''}`,
      body: o.service.title,
      link: `#/orders/${id}`,
    });
  });
  return (await getOrderFor(db, expertId, id))!;
}

export type RepeatOffer = { pct: number; serviceId: string; priceKrw: number; discountKrw: number; amountKrw: number };

/**
 * 같은 곡 다시 신청 금액 미리 보기(수강생). serviceId가 없으면 예전 신청의 상품. 다시 신청할 수 없으면 409.
 * 실제 금액은 주문을 만들 때 서버가 다시 계산한다.
 */
export async function getRepeatOffer(db: SqlExecutor, buyerId: string, orderId: string, serviceId?: string): Promise<RepeatOffer> {
  const o = await getOrderRow(db, orderId);
  if (!o || o.buyerId !== buyerId) throw new ApiError(404, 'not_found', '예전 신청이 없어요.');
  const sid = serviceId ?? o.serviceId;
  const svc = sid
    ? (
        await db.query<{ price_krw: string | number }>(
          `select price_krw from expert_services where id = $1 and expert_id = $2 and kind = 'crit' and status = 'active'`,
          [sid, o.expertId],
        )
      ).rows[0]
    : undefined;
  if (!sid || !svc) throw new ApiError(409, 'order.repeat_not_allowed', '지금 신청할 수 있는 상품이 없어요.');
  const pct = await checkRepeatOrder(db, buyerId, o.expertId, orderId);
  const price = Number(svc.price_krw);
  const discountKrw = repeatDiscountKrw(price, pct);
  return { pct, serviceId: sid, priceKrw: price, discountKrw, amountKrw: price - discountKrw };
}

/** 선생님이 보완을 요청한다(접수 · 작성 중 → 보완 요청). 마감이 멈추고, 수강생이 다시 내면 이어진다. */
export async function requestRevision(db: Db, expertId: string, id: string, reason: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, expertId, 'expert');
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
    await transitionOrder(tx, id, 'in_review', { actor: 'expert', userId: expertId });
  });
  return (await getOrderFor(db, expertId, id))!;
}

/** 전문가가 피드백을 마친다(in_review → feedback_completed). 남긴 코멘트가 하나도 없으면 막는다. */
export async function finishReview(db: Db, expertId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, expertId, 'expert');
    const count = (
      await tx.query<{ n: number }>(
        `select count(*)::int as n from comments c join submissions s on s.id = c.submission_id
          where s.order_id = $1 and c.deleted_at is null`,
        [id],
      )
    ).rows[0]!.n;
    if (count === 0) throw new ApiError(409, 'review.no_comments', '코멘트를 하나 이상 남긴 뒤 보낼 수 있어요.');
    await transitionOrder(tx, id, 'feedback_completed', { actor: 'expert', userId: expertId });
  });
  return (await getOrderFor(db, expertId, id))!;
}

/** 수강생이 피드백을 확인하고 확정한다(feedback_completed → completed). 자동 확정은 예약 작업(정책값이 있을 때). */
export async function completeOrder(db: Db, buyerId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, buyerId, 'buyer');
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
