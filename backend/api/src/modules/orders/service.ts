import { assertTradeOpen } from '../../lib/trade.js';
import { assertCustomerInfo } from '../me/customer.js';
import type { LengthPrice } from './critPricing.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getOrderQuestion, getOrderReview } from '../reviews/service.js';
import type { OrderQuestion, Review } from '../reviews/service.js';
import { getSetting } from '../../lib/settings.js';
import { orderKindSql } from '../../lib/sql.js';
import type { LessonOptions } from '../services/service.js';
import { readFeedback } from './feedback.js';
import { maskStudentName, publicNameSql } from '../experts/publicName.js';
import { PUBLIC_WHERE } from '../experts/service.js';
import { assertAccepting } from '../experts/intake.js';
import { readLessonBooking } from './lessons.js';
import { assertBookable } from '../lessons/schedule.js';
import type { LessonBooking } from './lessons.js';
import type { OrderFeedback } from './feedback.js';
import { fixRequestOpenUntil, latestFixRequest } from './fixRequests.js';
import type { FixRequest } from './fixRequests.js';
import { critDraftSql, transitionOrder, type OrderStatus } from './orderStates.js';
import { expectedNet } from '../settlements/service.js';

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
  /** 예전 취미 코멘트 주문(2026-12-16에 없앰): priceKrw는 취미 가격, basePriceKrw는 그때의 기본 코멘트 가격 */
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
  /** 코멘트를 영상 없이 먼저 결제하는 주문(정책 crit_upload_before_pay=false일 때 만든 주문). 영상은 결제 뒤에 내고 길이 추가 금액은 없다 */
  payBeforeUpload?: true;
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
  /** 학생이 알린 문제(고른 사유). 학생 본인에게만 준다 */
  issueReason: string | null;
  refundedAt: string | null;
  createdAt: string;
  /** 선생님이 마감을 미룬 횟수 · 마지막으로 미룬 때 */
  deadlineExtensionCount: number;
  deadlineExtendedAt: string | null;
  /** 학생 보완 요청이 선생님 답을 기다리는 중 */
  fixRequestOpen: boolean;
  /** 선생님이 요청한 자료 보완을 학생이 다시 올려 이어지는 중(보완 도착) */
  resubmittedAfterRevision: boolean;
  /** 곡(마지막 제출물). 파일은 선생님이 수락한 뒤에만 보이지만 곡 이름은 목록에 쓴다 */
  piece: { composer: string | null; title: string | null; movement: string | null } | null;
  /** 가장 최근 학생 보완 요청 요약(글은 상세에만) */
  lastFix: Pick<FixRequest, 'status' | 'reasonCode' | 'createdAt' | 'respondBy' | 'resolvedAt' | 'escalatedAt' | 'escalatedBy'> | null;
  /** 운영팀 확인 중(보완 답 기한 지남 · 학생 이견 · 처리 안 된 문제 신고). 자동 확정 · 학생 확인 · 정산이 멈춘다 */
  opsReview: 'late' | 'dispute' | 'issue' | null;
  /** 취소 · 환불된 이유: 수락 기한 지남 · 완료 마감 지남 · 학생 취소 · 그 밖(선생님 · 운영팀 · 시스템) */
  endReason: 'accept_timeout' | 'deliver_timeout' | 'buyer' | 'other' | null;
  /** 확정된 방식: 학생 확인 · 자동 · 자료를 다시 안 올려 코멘트 없이 종료 */
  completedBy: 'buyer' | 'auto' | 'no_material' | null;
  /** 선생님이 자료를 다시 요청해 기다리는 중이면 다시 올릴 기한(지나면 코멘트 없이 종료) */
  materialDueAt: string | null;
  /** 선생님이 마지막으로 자료를 다시 요청한 때 · 학생이 마지막으로 다시 올린 때 */
  materialRequestedAt: string | null;
  resubmittedAt: string | null;
  /** 문제 신고 처리가 끝난 시각. 있으면(처리 전 신고도 없으면) 자동 확정이 이때부터 다시 센다 */
  issueClosedAt: string | null;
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
  /** 코멘트를 받은 학생에게만: 선생님이 공개를 켠 이메일(입학 · 서머스쿨 문의용). 이름을 가린 선생님은 null */
  expertEmail: string | null;
  /** 선생님이 지금 마감을 미룰 수 있으면 몇 시간(선생님에게만) */
  deadlineExtendHours: number | null;
} & Partial<TeacherView>;

/** 선생님에게만 주는 값(코멘트 주문) */
export type TeacherView = {
  /** 가운데를 가린 학생 이름. 익명 신청이면 null */
  studentName: string | null;
  anonymous: boolean;
  /** 정산 확정 전 예상 정산액(지금 수수료 기준). 취소 · 환불이나 이미 확정된 주문, 수수료 정책이 없으면 null */
  expectedNetKrw: number | null;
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
  issue_reason: string | null;
  refunded_at: string | null;
  created_at: string;
  deadline_extension_count: number;
  deadline_extended_at: string | null;
  fix_request_open: boolean;
  resubmitted: boolean;
  piece: Order['piece'];
  last_fix: Order['lastFix'];
  ops_review: Order['opsReview'];
  end_reason: Order['endReason'];
  completed_by: Order['completedBy'];
  material_due_at: string | null;
  material_requested_at: string | null;
  resubmitted_at: string | null;
  issue_closed_at: string | null;
};

const SELECT = `
  select id, buyer_id, expert_id, service_id, note_id, service_snapshot, amount_krw, discount_krw, repeat_of_order_id, status,
         paid_at::text, completed_at::text, cancelled_at::text, due_at::text, deadline_remaining_s,
         review_started_at::text, delivered_at::text, issue_reported_at::text, refunded_at::text, created_at::text,
         deadline_extension_count, deadline_extended_at::text,
         exists (select 1 from comment_fix_requests f where f.order_id = orders.id and f.status = 'waiting' and (f.respond_by is null or f.respond_by > now())) as fix_request_open,
         case when issue_reported_at is not null then (select r.reason from reports r where r.target_type = 'order' and r.target_id = orders.id
            and r.reporter_id = orders.buyer_id order by r.created_at desc limit 1) end as issue_reason,
         (status in ('submitted', 'in_review') and (select h.from_status from order_status_history h
            where h.order_id = orders.id order by h.id desc limit 1) = 'revision_requested') as resubmitted,
         (select json_build_object('composer', s.composer, 'title', s.piece_title, 'movement', s.movement) from submissions s
           where s.order_id = orders.id and s.piece_title is not null order by s.seq desc limit 1) as piece,
         (select json_build_object('status', f.status, 'reasonCode', f.reason_code, 'createdAt', f.created_at::text, 'respondBy', f.respond_by::text,
                   'resolvedAt', f.resolved_at::text, 'escalatedAt', f.escalated_at::text, 'escalatedBy', f.escalated_by)
            from comment_fix_requests f where f.order_id = orders.id order by f.created_at desc, f.id desc limit 1) as last_fix,
         case when status <> 'feedback_completed' then null
              else coalesce(
                (select case when f.escalated_by = 'buyer' then 'dispute' else 'late' end from comment_fix_requests f
                  where f.order_id = orders.id and (f.status = 'escalated' or (f.status = 'waiting' and f.respond_by <= now()))
                  order by f.created_at desc limit 1),
                case when issue_reported_at is not null and exists (select 1 from reports r where r.target_type = 'order' and r.target_id = orders.id
                       and r.reporter_id = orders.buyer_id and r.status in ('open', 'reviewing')) then 'issue' end) end as ops_review,
         case when status in ('cancelled', 'refund_requested', 'refunded') then coalesce(
                (select n.stage || '_timeout' from expert_no_responses n where n.order_id = orders.id order by n.id desc limit 1),
                (select case when h.actor_id = orders.buyer_id then 'buyer' else 'other' end from order_status_history h
                  where h.order_id = orders.id and h.to_status in ('cancelled', 'refund_requested') order by h.id desc limit 1)) end as end_reason,
         case when status = 'completed' then
                (select case when h.from_status = 'revision_requested' then 'no_material' when h.actor_id = orders.buyer_id then 'buyer' else 'auto' end
                   from order_status_history h where h.order_id = orders.id and h.to_status = 'completed' order by h.id desc limit 1) end as completed_by,
         case when status = 'revision_requested' then
                ((select max(h.created_at) from order_status_history h where h.order_id = orders.id and h.to_status = 'revision_requested')
                 + make_interval(secs => (select (a.value #>> '{}')::numeric * 86400 from app_settings a
                     where a.key = 'material_fix_reply_days' and jsonb_typeof(a.value) = 'number')::double precision))::text end as material_due_at,
         (select max(h.created_at)::text from order_status_history h where h.order_id = orders.id and h.to_status = 'revision_requested') as material_requested_at,
         (select max(h.created_at)::text from order_status_history h where h.order_id = orders.id and h.from_status = 'revision_requested'
            and h.to_status in ('submitted', 'in_review')) as resubmitted_at,
         case when issue_reported_at is not null then
                (select max(r.resolved_at)::text from reports r where r.target_type = 'order' and r.target_id = orders.id and r.reporter_id = orders.buyer_id) end as issue_closed_at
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
    issueReason: r.issue_reason,
    refundedAt: r.refunded_at,
    createdAt: r.created_at,
    deadlineExtensionCount: r.deadline_extension_count,
    deadlineExtendedAt: r.deadline_extended_at,
    fixRequestOpen: r.fix_request_open,
    resubmittedAfterRevision: r.resubmitted,
    piece: r.piece,
    lastFix: r.last_fix,
    opsReview: r.ops_review,
    endReason: r.end_reason,
    completedBy: r.completed_by,
    materialDueAt: r.material_due_at,
    materialRequestedAt: r.material_requested_at,
    resubmittedAt: r.resubmitted_at,
    issueClosedAt: r.issue_closed_at,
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
): Promise<Order> {
  const id = await db.transaction((tx) => insertOrder(tx, buyerId, serviceId, lesson, audience));
  return (await getOrderRow(db, id))!;
}

type OrderableService = {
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
  per_minute_krw: number | null;
};

/** 주문할 수 있는 상품(판매 중 · 승인된 선생님 · 열린 분야). 아니면 404 */
async function orderableService(tx: SqlExecutor, serviceId: string): Promise<OrderableService> {
  const svc = (
    await tx.query<OrderableService>(
      `select s.expert_id, s.kind, s.title, s.description, s.media_type, s.price_krw, s.lesson_options, s.per_minute_krw,
              c.id as category_id, c.slug as category_slug, c.name as category_name,
              ${publicNameSql()} as display_name
         from expert_services s
         join expert_profiles p on p.user_id = s.expert_id
         join users u on u.id = s.expert_id
         join categories c on c.id = s.category_id
        where s.id = $1 and s.status = 'active' and c.is_active and c.is_open and ${PUBLIC_WHERE}`,
      [serviceId],
    )
  ).rows[0];
  if (!svc) throw new ApiError(404, 'not_found', '주문할 수 있는 서비스가 아니에요.');
  return svc;
}

/** createOrder의 본체(트랜잭션 안에서 부른다). 만든 주문 id를 돌려준다. */
export async function insertOrder(
  tx: SqlExecutor,
  buyerId: string,
  serviceId: string,
  lesson?: LessonRequest | undefined,
  audience?: 'hobby' | undefined,
): Promise<string> {
  await assertTradeOpen(tx);
  await assertCustomerInfo(tx, buyerId);
  const svc = await orderableService(tx, serviceId);
  if (svc.expert_id === buyerId) throw new ApiError(400, 'order.own_service', '내 서비스는 주문할 수 없어요.');
  if (svc.kind === 'note') throw new ApiError(409, 'order.kind_not_ready', '코멘트 노트 구매는 준비 중이에요.');
  if ((svc.kind === 'lesson') !== (lesson !== undefined)) {
    throw new ApiError(400, 'validation', svc.kind === 'lesson' ? '레슨 예약 정보가 필요해요.' : '레슨 상품이 아니에요.');
  }
  if (svc.kind === 'crit') await assertAccepting(tx, svc.expert_id);
  // 취미 코멘트 별도 가격은 없앴다(2026-12-16 사용자: 상품마다 가격이 다른데 취미 가격은 모두 2만 원으로 같게 나왔다)
  if (audience === 'hobby') {
    throw new ApiError(400, 'order.hobby_unavailable', '취미 코멘트는 따로 없어요. 상품 금액으로 신청해 주세요.');
  }
  // 레슨은 고른 방식(대면 · 온라인)의 가격, 그 밖에는 서비스 가격
  const booking = lesson ? await checkBooking(tx, svc, lesson) : null;
  const priceKrw = booking ? booking.priceKrw : Number(svc.price_krw);
  const snapshot: ServiceSnapshot = {
    serviceId,
    kind: svc.kind,
    title: svc.title,
    description: svc.description,
    mediaType: svc.media_type,
    priceKrw,
    category: { id: svc.category_id, slug: svc.category_slug, name: svc.category_name },
    expertDisplayName: svc.display_name,
    ...(svc.kind === 'crit' && svc.per_minute_krw ? { perMinuteKrw: svc.per_minute_krw } : {}),
  };
  if (svc.kind === 'crit') {
    // 코멘트를 영상 없이 바로 결제(2026-12-15 사용자: 결제 테스트 동안). 정책을 켜면(true · 없음) 예전처럼 영상 먼저
    if ((await getSetting<boolean>(tx, 'crit_upload_before_pay')) === false) snapshot.payBeforeUpload = true;
    const draft = await reuseCritDraft(tx, buyerId, snapshot);
    if (draft) return draft;
  }
  // 같은 곡 다시 신청 할인은 없앴다(어드민 v8, 2026-12-21). discount_krw · repeat_of_order_id는 예전 주문 기록용으로만 남는다
  // 레슨: 먼저 결제 → 선생님 수락(lesson_pay_first, 2026-12-12 회의). 끄면 예전처럼 선생님 확정을 기다린 뒤 결제
  const payFirst = lesson ? (await getSetting<boolean>(tx, 'lesson_pay_first')) === true : false;
  const firstStatus: OrderStatus = lesson && !payFirst ? 'awaiting_confirmation' : 'pending_payment';
  const row = (
    await tx.query<{ id: string }>(
      `insert into orders (buyer_id, expert_id, service_id, service_snapshot, amount_krw, status)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [buyerId, svc.expert_id, serviceId, JSON.stringify(snapshot), priceKrw, firstStatus],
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

type Booking = { mode: 'offline' | 'online'; priceKrw: number; location: string | null; durationMin: number; lateAck: boolean };

/** 레슨 신청이 예약할 수 있는 것인지: 방식 · 시간 · 빈칸 · 늦은 예약 동의 */
async function checkBooking(tx: SqlExecutor, svc: OrderableService, lesson: LessonRequest): Promise<Booking> {
  const opt = svc.lesson_options!;
  const mode = lesson.mode === 'offline' ? opt.offline : opt.online;
  if (!mode) throw new ApiError(400, 'validation', '이 선생님은 그 방식의 레슨을 열지 않았어요.');
  if (!(Date.parse(lesson.startsAt) > Date.now())) throw new ApiError(400, 'validation', '레슨 시간은 지금 이후여야 해요.');
  // 빈 시간 · 겹침 검사(선생님이 가능 시간을 정해 뒀으면 그 빈 칸만)
  await assertBookable(tx, svc.expert_id, lesson.startsAt, opt.durationMin, { requireAvailability: true });
  // 무료 취소 기한 안 예약은 "환불 불가 확인"이 있어야 받는다(동의 시각을 남긴다)
  const cancelHours = await getSetting<number>(tx, 'lesson_free_cancel_hours');
  const late = typeof cancelHours === 'number' && Date.parse(lesson.startsAt) - Date.now() < cancelHours * 3600_000;
  if (late && !lesson.lateAck) {
    throw new ApiError(400, 'lesson.late_ack_required', '레슨까지 시간이 얼마 안 남았어요. 취소 · 환불이 안 되는 것을 확인해 주세요.');
  }
  return {
    mode: lesson.mode,
    priceKrw: mode.priceKrw,
    location: lesson.mode === 'offline' ? (opt.offline?.location ?? null) : null,
    durationMin: opt.durationMin,
    lateAck: late,
  };
}

/**
 * 결제 전 코멘트는 아직 주문이 아니라 목록에 없다 → 같은 상품을 다시 누르면 새로 만들지 않고 이어서 쓴다
 * (올려 둔 영상 · 금액 그대로). 가격 · 결제 방식이 그 사이 바뀌었으면 예전 것은 정리하고 null(새로 만든다).
 */
async function reuseCritDraft(tx: SqlExecutor, buyerId: string, snapshot: ServiceSnapshot): Promise<string | null> {
  const drafts = (
    await tx.query<{ id: string; same: boolean }>(
      `select id, (service_snapshot->>'priceKrw')::int = $3
                  and coalesce(service_snapshot->>'audience', '') = ''
                  and coalesce((service_snapshot->>'payBeforeUpload')::boolean, false) = $4 as same
         from orders
        where buyer_id = $1 and service_id = $2 and repeat_of_order_id is null and ${critDraftSql()}
        order by created_at desc for update`,
      [buyerId, snapshot.serviceId, snapshot.priceKrw, snapshot.payBeforeUpload === true],
    )
  ).rows;
  const keep = drafts.find((d) => d.same);
  for (const d of drafts) {
    if (d !== keep) await transitionOrder(tx, d.id, 'cancelled', { actor: 'system', userId: null, reason: '새 신청으로 바뀜' });
  }
  return keep?.id ?? null;
}

export async function getOrderRow(db: SqlExecutor, id: string): Promise<Order | null> {
  const row = (await db.query<OrderRow>(`${SELECT} where id = $1`, [id])).rows[0];
  return row ? toOrder(row) : null;
}

/** 선생님이 「이메일 공개」를 켰으면 그 주소. 이름을 가린 선생님은 켜 두었어도 주지 않는다 */
async function sharedEmail(db: SqlExecutor, expertId: string): Promise<string | null> {
  const { rows } = await db.query<{ email: string | null }>(
    `select contact_email as email from expert_profiles where user_id = $1 and contact_email_public and anon_status is distinct from 'approved'`,
    [expertId],
  );
  return rows[0]?.email ?? null;
}

/**
 * 구매자나 전문가 본인에게만 보인다. 남의 주문은 있는지도 알려 주지 않게 null.
 * 주문 행을 확인한 뒤 나머지 읽기는 서로 기대지 않아 한꺼번에 보낸다 — 그래서 트랜잭션(tx)이 아닌 db로만 부른다.
 */
export async function getOrderFor(db: Db, userId: string, id: string): Promise<OrderDetail | null> {
  const order = await getOrderRow(db, id);
  if (!order || (order.buyerId !== userId && order.expertId !== userId)) return null;
  const isBuyer = order.buyerId === userId;
  const [history, feedback, ratingRule, lesson, review, question, fixRequest, openUntil, extendHours, noResp, teacher, contact] = await Promise.all([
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
    isBuyer && !order.deliveredAt ? null : readFeedback(db, id, isBuyer),
    getSetting<{ max: number; step: number }>(db, 'feedback_rating'),
    readLessonBooking(db, id),
    getOrderReview(db, id, userId),
    getOrderQuestion(db, id),
    latestFixRequest(db, id),
    isBuyer ? fixRequestOpenUntil(db, id) : null,
    isBuyer ? null : deadlineExtendHours(db, order),
    db.query<{ stage: 'accept' | 'deliver' }>('select stage from expert_no_responses where order_id = $1 order by id desc limit 1', [id]),
    isBuyer ? null : teacherViews(db, [order]),
    isBuyer && order.deliveredAt ? sharedEmail(db, order.expertId) : null,
  ]);
  return {
    ...order,
    issueReason: isBuyer ? order.issueReason : null,
    ...teacher?.get(id),
    myRole: isBuyer ? 'buyer' : 'expert',
    feedback,
    ratingRule: ratingRule ?? null,
    lesson,
    review,
    question,
    fixRequest,
    fixRequestOpenUntil: openUntil,
    expertEmail: contact,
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

/** 코멘트 주문마다 선생님에게 보여 줄 학생 이름과 예상 정산액. 익명으로 신청한 학생의 이름은 여기서 빠져 화면까지 가지 않는다 */
async function teacherViews(db: SqlExecutor, orders: Order[]): Promise<Map<string, TeacherView>> {
  const isNote = (o: Order) => o.service.kind === 'note';
  const crit = orders.filter((o) => (o.service.kind ?? 'crit') === 'crit' || isNote(o));
  if (!crit.length) return new Map();
  const { rows } = await db.query<{ id: string; name: string | null; anonymous: boolean | null }>(
    `select o.id, u.display_name as name,
            (select s.anonymous from submissions s where s.order_id = o.id order by s.seq desc limit 1) as anonymous
       from orders o join users u on u.id = o.buyer_id where o.id = any($1::uuid[])`,
    [crit.map((o) => o.id)],
  );
  const by = new Map(rows.map((r) => [r.id, r]));
  const net = await expectedNet(db, 'crit');
  const over = ['completed', 'cancelled', 'refund_requested', 'refunded'];
  return new Map(
    crit.map((o) => {
      const r = by.get(o.id);
      // 악보마켓 판매: 산 사람의 가린 이름만(이미 정산이 확정돼 예정 금액은 없다)
      if (isNote(o)) return [o.id, { studentName: maskStudentName(r?.name ?? null), anonymous: false, expectedNetKrw: null }];
      // 아직 자료를 안 낸 주문은 익명 여부를 모르니 이름을 주지 않는다
      const named = r?.anonymous === false;
      return [o.id, { studentName: named ? maskStudentName(r.name) : null, anonymous: r?.anonymous === true, expectedNetKrw: over.includes(o.status) ? null : net(o.amountKrw, o.paidAt) }];
    }),
  );
}

/** 내 주문(구매자로 또는 전문가로). 최신 먼저, 커서로 넘긴다. */
/** 목록 한 줄: 레슨이면 레슨 시각 · 방식 · 수강생 이름을 덧붙인다 */
export type OrderListItem = Order & Partial<TeacherView> & { lessonSummary?: { startsAt: string; mode: 'offline' | 'online'; buyerName: string | null; confirmedAt: string | null } };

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
  // 코멘트는 결제가 끝난 뒤부터 주문이다(선생님 2026-12-10 회의, 수강생 2026-12-15 사용자) — 결제 전 단계는 목록에 없다
  const where = [`${opts.role === 'buyer' ? 'buyer_id' : 'expert_id'} = $1 and not ${critDraftSql()}`];
  if (opts.status) {
    params.push(opts.status);
    where.push(`status = $${params.length}`);
  }
  if (opts.kind) {
    params.push(opts.kind);
    where.push(`${orderKindSql()} = $${params.length}`);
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
  if (opts.role === 'expert') {
    const views = await teacherViews(db, page);
    for (const o of page) Object.assign(o, { issueReason: null }, views.get(o.id));
  }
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

type DeadlineExtensionPolicy = { maxCount: number; hours: number };

/** 수락한 주문만(수락 기한 3일은 미루지 못한다). 마감이 걸려 있고(작성 중, 또는 보완 요청으로 멈춘 남은 시간) 횟수가 남았으면 미룰 시간 */
export async function deadlineExtendHours(db: SqlExecutor, o: Order): Promise<number | null> {
  const p = await getSetting<DeadlineExtensionPolicy>(db, 'order_deadline_extension');
  if (!p || !(p.hours > 0) || !(p.maxCount > 0)) return null;
  if (!o.reviewStartedAt) return null;
  // 마감이 이미 지났으면 미룰 수 없다(자동 환불 대상)
  const running = (o.status === 'submitted' || o.status === 'in_review') && o.dueAt !== null && Date.parse(o.dueAt) > Date.now();
  const paused = o.status === 'revision_requested' && o.deadlineRemainingSec !== null;
  return (running || paused) && o.deadlineExtensionCount < p.maxCount ? p.hours : null;
}
