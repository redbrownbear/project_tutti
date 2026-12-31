// 관리자 주문 · 결제 메뉴 — 주문 검색 · 상세(상태 이력 · 결제 · 정산), 관리자 환불, 결제 내역.
import { z } from 'zod';
import { paymentMethodSql } from '../payments/method.js';
import { audit } from '../../lib/audit.js';
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { BadRequest, fail, idParam, parseCursor, parseLimit, readBody, UUID } from '../../lib/http.js';
import { encodeCursor } from '../../lib/pagination.js';
import type { Cursor } from '../../lib/pagination.js';
import { orderKindSql } from '../../lib/sql.js';
import { IS_PROFESSOR } from '../experts/search.js';
import { readFeedback } from '../orders/feedback.js';
import type { OrderFeedback } from '../orders/feedback.js';
import { closeFixRequest, latestFixRequest, listFixRequestsForAdmin } from '../orders/fixRequests.js';
import type { FixRequest, FixStatus } from '../orders/fixRequests.js';
import { readLessonBooking } from '../orders/lessons.js';
import type { LessonBooking } from '../orders/lessons.js';
import { critDraftSql, ORDER_STATUSES } from '../orders/orderStates.js';
import type { OrderStatus } from '../orders/orderStates.js';
import { extendDeadlineByAdmin } from '../orders/actions.js';
import { getOrderRow } from '../orders/service.js';
import type { Order } from '../orders/service.js';
import { processRefund, refundOrder } from '../payments/service.js';
import type { PaymentStatus } from '../payments/service.js';

const KINDS = ['crit', 'lesson', 'note'] as const;
type Kind = (typeof KINDS)[number];
const TIERS = ['professor', 'regular'] as const;
type Tier = (typeof TIERS)[number];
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
  /** 운영자가 마감을 미룬 마지막 시각 · 미룬 날 수의 합(선생님이 미룬 것과 따로) */
  opsExtendedAt: string | null;
  opsExtendedDays: number;
  createdAt: string;
  /** 어드민 v8 주문 표 · 상세에 보이는 값 */
  category: { name: string; genre: string | null } | null;
  /** 학생이 낸 가장 최근 자료(없으면 null) */
  request: {
    composer: string | null;
    title: string | null;
    movement: string | null;
    purpose: string | null;
    anonymous: boolean;
    wantScores: boolean;
    media: 'audio' | 'video' | 'youtube' | null;
    seq: number;
    at: string;
    /** 목표별 정보 · 질문(0097). 칸이 없던 때의 제출물은 null이고 requestNote만 있다 */
    info: Record<string, unknown> | null;
    resubmitNote: string | null;
  } | null;
  acceptedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  /** 자료 요청 중 멈춘 마감이 얼마나 남았는지(초) */
  deadlineRemainingSec: number | null;
  /** 자료를 다시 요청한 때(지금 자료 요청 상태일 때) · 다시 올릴 기한 */
  materialRequestedAt: string | null;
  /** 가장 최근에 자료를 다시 요청하며 보낸 말(없으면 null) */
  materialRequestNote: string | null;
  rating: number | null;
  fix: { status: string; respondBy: string } | null;
  /** 확정을 누가 했는지: buyer(직접) · system(자동). 확정 전이면 null */
  completedBy: 'buyer' | 'system' | 'admin' | null;
  /** 자료를 다시 올리지 않아 코멘트 없이 끝난 주문 */
  noComment: boolean;
  /** 기한이 지나 자동 환불된 주문: 수락 기한 · 도착 마감 */
  expired: 'accept' | 'deliver' | null;
  /** 운영팀 확인 중(학생 확인 · 자동 확정 · 정산이 멈춤): 보완 답 기한 지남 · 학생이 답에 동의 안 함 · 처리 안 된 문제 신고 */
  opsReview: 'late' | 'dispute' | 'issue' | null;
  settlement: { status: string; netKrw: number } | null;
  payMethod: string | null;
  /** 악보마켓: 산 악보를 내려받은 때 */
  noteDownloadedAt: string | null;
};

export type AdminPayment = {
  id: string;
  orderId: string;
  orderTitle: string;
  orderStatus: OrderStatus;
  opsReview: AdminOrder['opsReview'];
  buyer: Person;
  expert: Person;
  kind: Kind;
  orderCreatedAt: string;
  provider: string;
  /** 결제 수단(결제사가 준 값, 모르면 null). 카드 번호는 뒷자리만 */
  method: string | null;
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
  history: { from: OrderStatus | null; to: OrderStatus; at: string; by: string | null; role: 'buyer' | 'expert' | 'admin' | null; reason: string | null }[];
  payments: AdminPayment[];
  settlement: { id: string; status: string; grossKrw: number; feeKrw: number; netKrw: number; payableAt: string } | null;
  /** 가장 최근 학생 보완 요청 */
  fixRequest: FixRequest | null;
  /** 학생이 낸 자료 묶음(처음 것부터) · 선생님이 쓴 필기 쪽 수 */
  files: { kind: string; version: number; type: string; owner: 'buyer' | 'expert'; bytes: number | null; durationMs: number | null; status: string; at: string }[];
  requestNote: string | null;
  buyerInfo: { birthYear: number | null; guardianConsentAt: string | null };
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
  ops_extended_at: string | null;
  ops_extended_days: number;
  created_at: string;
  category: AdminOrder['category'];
  request: AdminOrder['request'];
  review_started_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  deadline_remaining_s: string | number | null;
  material_requested_at: string | null;
  material_note: string | null;
  rating: string | null;
  fix: AdminOrder['fix'];
  completed_by: AdminOrder['completedBy'];
  no_comment: boolean;
  expired: AdminOrder['expired'];
  ops_review: AdminOrder['opsReview'];
  settlement: { status: string; netKrw: number } | null;
  method: string | null;
  note_downloaded_at: string | null;
};

const OPS_REVIEW = `
  case when o.status <> 'feedback_completed' then null
       else coalesce(
         (select case when f.escalated_by = 'buyer' then 'dispute' else 'late' end from comment_fix_requests f
           where f.order_id = o.id and (f.status = 'escalated' or (f.status = 'waiting' and f.respond_by <= now())) order by f.created_at desc limit 1),
         case when o.issue_reported_at is not null and exists (select 1 from reports r where r.target_type = 'order' and r.target_id = o.id
                and r.reporter_id = o.buyer_id and r.status in ('open', 'reviewing')) then 'issue' end) end`;

const ORDER_SELECT = `
  select o.id, o.service_snapshot->>'kind' as kind, o.service_snapshot->>'title' as title, o.amount_krw, o.status,
         o.paid_at::text, o.due_at::text, o.issue_reported_at::text, o.deadline_extended_at::text, o.ops_extended_at::text, o.ops_extended_days, o.created_at::text,
         o.review_started_at::text, o.delivered_at::text, o.completed_at::text, o.deadline_remaining_s, o.note_downloaded_at::text,
         (select json_build_object('name', c.name, 'genre', c.genre) from categories c
           where c.id = coalesce((select n.category_id from comment_notes n where n.id = o.note_id), (select s.category_id from expert_services s where s.id = o.service_id))) as category,
         (select json_build_object('composer', s.composer, 'title', s.piece_title, 'movement', s.movement, 'purpose', s.purpose, 'anonymous', s.anonymous,
                   'wantScores', s.want_scores, 'media', case when s.youtube_id is not null then 'youtube' else m.file_type end, 'seq', s.seq, 'at', s.created_at::text,
                   'info', s.request_info, 'resubmitNote', s.resubmit_note)
            from submissions s left join media_files m on m.id = s.media_file_id where s.order_id = o.id order by s.seq desc limit 1) as request,
         case when o.status = 'revision_requested' then
           (select max(h.created_at)::text from order_status_history h where h.order_id = o.id and h.to_status = 'revision_requested') end as material_requested_at,
         (select h.reason from order_status_history h where h.order_id = o.id and h.to_status = 'revision_requested' order by h.id desc limit 1) as material_note,
         (select f.rating::text from order_feedbacks f where f.order_id = o.id) as rating,
         (select json_build_object('status', f.status, 'respondBy', f.respond_by::text) from comment_fix_requests f where f.order_id = o.id order by f.created_at desc limit 1) as fix,
         case when o.completed_at is not null then
           (select case when h.actor_id is null then 'system' when h.actor_id = o.buyer_id then 'buyer' else 'admin' end
              from order_status_history h where h.order_id = o.id and h.to_status = 'completed' order by h.id desc limit 1) end as completed_by,
         (o.status = 'completed' and coalesce((select h.from_status = 'revision_requested' from order_status_history h
            where h.order_id = o.id and h.to_status = 'completed' order by h.id desc limit 1), false)) as no_comment,
         case when o.status in ('refund_requested', 'refunded') then
           (select n.stage from expert_no_responses n where n.order_id = o.id order by n.id desc limit 1) end as expired,
         ${OPS_REVIEW} as ops_review,
         (select json_build_object('status', st.status, 'netKrw', st.net_krw) from settlements st where st.order_id = o.id order by st.created_at desc limit 1) as settlement,
         (select ${paymentMethodSql('p')} from payments p where p.order_id = o.id and p.status <> 'ready' order by p.created_at desc limit 1) as method,
         ${PEOPLE}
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
    opsExtendedAt: r.ops_extended_at,
    opsExtendedDays: r.ops_extended_days,
    createdAt: r.created_at,
    category: r.category,
    request: r.request,
    acceptedAt: r.review_started_at,
    deliveredAt: r.delivered_at,
    completedAt: r.completed_at,
    deadlineRemainingSec: r.deadline_remaining_s === null ? null : Number(r.deadline_remaining_s),
    materialRequestedAt: r.material_requested_at,
    materialRequestNote: r.material_note,
    rating: r.rating === null ? null : Number(r.rating),
    fix: r.fix,
    completedBy: r.completed_by,
    noComment: r.no_comment,
    expired: r.expired,
    opsReview: r.ops_review,
    settlement: r.settlement && { status: r.settlement.status, netKrw: Number(r.settlement.netKrw) },
    payMethod: r.method,
    noteDownloadedAt: r.note_downloaded_at,
  };
}

type PaymentRow = {
  id: string;
  order_id: string;
  order_title: string | null;
  order_status: OrderStatus;
  ops_review: AdminOrder['opsReview'];
  buyer: Person;
  expert: Person;
  kind: Kind | null;
  order_created_at: string;
  method: string | null;
  provider: string;
  provider_order_id: string;
  amount_krw: string | number;
  canceled_krw: string | number;
  status: PaymentStatus;
  approved_at: string | null;
  created_at: string;
};

const PAYMENT_SELECT = `
  select p.id, p.order_id, o.service_snapshot->>'title' as order_title, o.status as order_status, ${OPS_REVIEW} as ops_review,
         json_build_object('id', b.id, 'displayName', b.display_name, 'email', b.email) as buyer,
         json_build_object('id', e.id, 'displayName', e.display_name, 'email', e.email) as expert,
         o.service_snapshot->>'kind' as kind, o.created_at::text as order_created_at, ${paymentMethodSql('p')} as method,
         p.provider, p.provider_order_id, p.amount_krw, p.canceled_krw, p.status,
         p.approved_at::text, p.created_at::text
    from payments p join orders o on o.id = p.order_id join users b on b.id = o.buyer_id join users e on e.id = o.expert_id`;

function toPayment(r: PaymentRow): AdminPayment {
  return {
    id: r.id,
    orderId: r.order_id,
    orderTitle: r.order_title ?? '',
    orderStatus: r.order_status,
    opsReview: r.ops_review,
    buyer: r.buyer,
    expert: r.expert,
    kind: r.kind ?? 'crit',
    orderCreatedAt: r.order_created_at,
    method: r.method,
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

/** 고객에게 보이는 주문번호: id 앞 여덟 자리 */
const ORDER_NO = /^[0-9a-f]{8}$/i;

export const ORDER_VIEWS = {
  /** 마감 임박(하루 이하) */
  urgent: `o.status in ('submitted', 'in_review') and o.due_at < now() + interval '1 day'`,
  /** 진행 중 전체 */
  active: `o.status in ('submitted', 'in_review', 'revision_requested')`,
  /** 운영팀 확인 중 */
  ops: `(${OPS_REVIEW}) is not null`,
  fix_late: `exists (select 1 from comment_fix_requests f where f.order_id = o.id and (f.status = 'escalated' or (f.status = 'waiting' and f.respond_by < now())))`,
  fix_wait: `exists (select 1 from comment_fix_requests f where f.order_id = o.id and f.status = 'waiting' and f.respond_by >= now())`,
  /** 점수를 요청했는데 점수 없이 도착 */
  score_missing: `o.delivered_at is not null and o.status not in ('refunded', 'cancelled')
    and coalesce((select s.want_scores from submissions s where s.order_id = o.id order by s.seq desc limit 1), false)
    and not exists (select 1 from order_feedbacks f where f.order_id = o.id and (f.rating is not null or f.scores is not null))`,
  extended: `(o.deadline_extended_at is not null or o.ops_extended_at is not null)`,
  /** 자료를 다시 요청한 적 있음(한 곡 수정 요청 포함) */
  material: `exists (select 1 from order_status_history h where h.order_id = o.id and h.to_status = 'revision_requested')`,
  issue: `o.issue_reported_at is not null`,
  /** 기한이 지나 자동 환불 */
  expired: `o.status = 'refunded' and exists (select 1 from expert_no_responses n where n.order_id = o.id)`,
} as const;
export type OrderView = keyof typeof ORDER_VIEWS;

/** 주문 검색. q는 주문 id(정확히) 또는 상품명 · 수강생 · 선생님 이름 · 이메일(부분). 최신 먼저. */
export async function listOrdersForAdmin(
  db: SqlExecutor,
  opts: {
    q?: string | undefined;
    status?: OrderStatus | undefined;
    kind?: Kind | undefined;
    /** 코멘트 마감이 지난 주문(접수 · 검토 중이고 due_at 지남). 대시보드 '마감 지난 코멘트'와 같은 기준. */
    overdue?: boolean | undefined;
    /** 어드민 v8 상태 조건 묶음 */
    view?: OrderView | undefined;
    genre?: string | undefined;
    category?: string | undefined;
    scores?: boolean | undefined;
    /** 선생님 구분: 교수진 · 일반 */
    tier?: Tier | undefined;
    /** due: 마감 빠른 순(offset으로 넘긴다). 없으면 최신 순(cursor) */
    /** 선생님 상세의 「주문」 표 */
    expertId?: string | undefined;
    sort?: 'due' | undefined;
    offset?: number | undefined;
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
    } else if (ORDER_NO.test(opts.q)) {
      params.push(`${opts.q.toLowerCase()}%`);
      where.push(`o.id::text like $${params.length}`);
    } else {
      params.push(likeParam(opts.q));
      const p = `$${params.length}`;
      where.push(
        `(o.service_snapshot->>'title' ilike ${p}
          or exists (select 1 from submissions s where s.order_id = o.id and concat_ws(' ', s.composer, s.piece_title, s.movement) ilike ${p}) or b.display_name ilike ${p} or b.email ilike ${p}
          or e.display_name ilike ${p} or e.email ilike ${p})`,
      );
    }
  }
  if (opts.status) {
    params.push(opts.status);
    where.push(`o.status = $${params.length}`);
  }
  if (opts.expertId) {
    params.push(opts.expertId);
    where.push(`o.expert_id = $${params.length}::uuid`);
  }
  if (opts.overdue) where.push(`o.status in ('submitted', 'in_review') and o.due_at < now()`);
  if (opts.view) where.push(`(${ORDER_VIEWS[opts.view]})`);
  const CAT = `coalesce((select n.category_id from comment_notes n where n.id = o.note_id), (select s.category_id from expert_services s where s.id = o.service_id))`;
  if (opts.genre) {
    params.push(opts.genre);
    where.push(`exists (select 1 from categories c where c.id = ${CAT} and c.genre = $${params.length})`);
  }
  if (opts.category) {
    params.push(opts.category);
    where.push(`${CAT} = $${params.length}::uuid`);
  }
  if (opts.scores !== undefined) {
    params.push(opts.scores);
    where.push(`coalesce((select s.want_scores from submissions s where s.order_id = o.id order by s.seq desc limit 1), false) = $${params.length}`);
  }
  if (opts.tier) where.push(`${opts.tier === 'professor' ? '' : 'not '}exists (select 1 from expert_profiles p where p.user_id = o.expert_id and ${IS_PROFESSOR})`);
  if (opts.kind) {
    params.push(opts.kind);
    where.push(`${orderKindSql('o.')} = $${params.length}`);
  }
  if (opts.cursor) {
    params.push(opts.cursor.createdAt, opts.cursor.id);
    where.push(`(o.created_at, o.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  if (opts.sort === 'due') {
    // 결제 전 임시 주문은 상태로 찾을 때만 보인다
    if (!opts.status && !opts.q) where.push(`not ${critDraftSql('o.')}`);
    params.push(opts.offset ?? 0);
    const { rows } = await db.query<OrderRow>(
      `${ORDER_SELECT} ${where.length ? `where ${where.join(' and ')}` : ''}
        order by case when o.status in ('submitted', 'in_review') then 0 when o.status = 'revision_requested' then 1 else 2 end,
                 case when o.status in ('submitted', 'in_review') then o.due_at end nulls last, o.created_at desc, o.id desc
        limit $1 offset $${params.length}`,
      params,
    );
    return { orders: rows.slice(0, opts.limit).map(toOrder), nextCursor: rows.length > opts.limit ? String((opts.offset ?? 0) + opts.limit) : null };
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
  const [rowRes, order, history, payments, stRes, lesson, feedback, fixRequest, files, extra] = await Promise.all([
    db.query<OrderRow>(`${ORDER_SELECT} where o.id = $1`, [id]),
    getOrderRow(db, id),
    db.query<{
      from_status: OrderStatus | null;
      to_status: OrderStatus;
      created_at: string;
      actor: string | null;
      role: 'buyer' | 'expert' | 'admin' | null;
      reason: string | null;
    }>(
      `select h.from_status, h.to_status, h.created_at::text, h.reason,
              coalesce(u.display_name, u.email, u.id::text) as actor,
              case when h.actor_id is null then null when h.actor_id = o.buyer_id then 'buyer' when h.actor_id = o.expert_id then 'expert' else 'admin' end as role
         from order_status_history h join orders o on o.id = h.order_id left join users u on u.id = h.actor_id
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
    db.query<{ kind: string; version: number; type: string; owner: 'buyer' | 'expert'; bytes: string | number | null; ms: number | null; status: string; at: string }>(
      `select 'media' as kind, s.seq as version, case when s.youtube_id is not null then 'youtube' else coalesce(m.file_type, '') end as type, 'buyer' as owner,
              m.file_size as bytes, m.duration_ms as ms, coalesce(m.status, 'uploaded') as status, s.created_at::text as at
         from submissions s left join media_files m on m.id = s.media_file_id where s.order_id = $1 and (s.media_file_id is not null or s.youtube_id is not null)
       union all
       select 'score', s.seq, coalesce(m.file_type, ''), 'buyer', m.file_size, null, m.status, s.created_at::text
         from submissions s join media_files m on m.id = s.score_file_id where s.order_id = $1
       union all
       select 'score', s.seq, 'imslp', 'buyer', null, null, 'uploaded', s.created_at::text
         from submissions s where s.order_id = $1 and s.score_imslp is not null
       union all
       select 'comment', s.seq, coalesce(m.file_type, ''), 'expert', m.file_size, m.duration_ms, m.status, c.created_at::text
         from comments c join submissions s on s.id = c.submission_id join media_files m on m.id = coalesce(c.attachment_file_id, c.voice_file_id)
        where s.order_id = $1 and c.deleted_at is null
       order by 2, 8`,
      [id],
    ),
    db.query<{ birth_year: number | null; guardian: string | null; note: string | null }>(
      `select b.birth_year, b.guardian_consent_at::text as guardian,
              (select s.note from submissions s where s.order_id = o.id and s.note is not null order by s.seq desc limit 1) as note
         from orders o join users b on b.id = o.buyer_id where o.id = $1`,
      [id],
    ),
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
      role: h.role,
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
    files: files.rows.map((f) => ({ kind: f.kind, version: f.version, type: f.type, owner: f.owner, bytes: f.bytes === null ? null : Number(f.bytes), durationMs: f.ms, status: f.status, at: f.at })),
    requestNote: extra.rows[0]?.note ?? null,
    buyerInfo: { birthYear: extra.rows[0]?.birth_year ?? null, guardianConsentAt: extra.rows[0]?.guardian ?? null },
  };
}

/** 결제 내역. 최신 먼저. */
export async function listPaymentsForAdmin(
  db: SqlExecutor,
  opts: { status?: PaymentStatus | undefined; kind?: Kind | undefined; q?: string | undefined; limit: number; cursor?: Cursor | undefined },
) {
  const params: unknown[] = [opts.limit + 1];
  const where: string[] = [];
  if (opts.status) {
    params.push(opts.status);
    where.push(`p.status = $${params.length}`);
  } else {
    where.push(`p.status <> 'ready'`); // 결제창만 열고 끝내지 않은 것은 결제 내역이 아니다
  }
  if (opts.kind) {
    params.push(opts.kind);
    where.push(`${orderKindSql('o.')} = $${params.length}`);
  }
  if (opts.q) {
    params.push(likeParam(opts.q));
    const p = `$${params.length}`;
    where.push(`(p.provider_order_id ilike ${p} or o.service_snapshot->>'title' ilike ${p} or b.display_name ilike ${p} or b.email ilike ${p} or o.id::text ilike ${p})`);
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
const extendBody = z.object({ days: z.number().int().min(1).max(3), reason: z.string().trim().min(1).max(500) }).strict();
const closeFixBody = z.object({ note: z.string().trim().min(1).max(1000) }).strict();
const FIX_STATUSES = ['waiting', 'resent', 'replied', 'escalated', 'closed'] as const;

function oneOf<T extends string>(v: string | undefined, all: readonly T[], name: string): T | undefined {
  if (v === undefined || v === '') return undefined;
  if (!(all as readonly string[]).includes(v)) throw new BadRequest(`${name}가 올바르지 않아요.`);
  return v as T;
}
function uuidOf(v: string | undefined, name: string): string | undefined {
  if (!v) return undefined;
  if (!UUID.test(v)) throw new BadRequest(`${name}가 올바르지 않아요.`);
  return v;
}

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
        view: oneOf(c.req.query('view'), Object.keys(ORDER_VIEWS) as OrderView[], 'view'),
        tier: oneOf(c.req.query('tier'), TIERS, 'tier'),
        genre: oneOf(c.req.query('genre'), ['classical', 'popular', 'gugak'], 'genre'),
        category: uuidOf(c.req.query('category'), 'category'),
        expertId: uuidOf(c.req.query('expertId'), 'expertId'),
        scores: { '1': true, '0': false }[c.req.query('scores') ?? ''],
        sort: oneOf(c.req.query('sort'), ['due'] as const, 'sort'),
        offset: Math.min(Math.max(Number.parseInt(c.req.query('offset') ?? '0', 10) || 0, 0), 100_000),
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
    const status = await refundOrder(deps.db, deps.payments, id, { actor: 'admin', userId: adminId, reason }, (tx) =>
      audit(tx, { actorId: adminId, action: 'order.refund', targetType: 'order', targetId: id, detail: { reason } }),
    );
    return c.json({ status, order: await getOrderForAdmin(deps.db, id) });
  });

  // 운영자 마감 연장 1~3일(어드민 v8). 선생님이 미룰 수 있는 횟수는 그대로
  app.post('/admin/orders/:id/extend', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const { days, reason } = await readBody(c, extendBody);
    await extendDeadlineByAdmin(deps.db, c.get('user').id, id, days, reason);
    return c.json({ order: await getOrderForAdmin(deps.db, id) });
  });

  // 환불 대기(결제사 취소 실패 등)를 지금 다시 시도한다
  app.post('/admin/orders/:id/retry-refund', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const order = await getOrderRow(deps.db, id);
    if (!order) return fail(c, 404, 'not_found', '주문이 없어요.');
    if (order.status !== 'refund_requested') return fail(c, 409, 'order.not_refund_requested', '환불 대기 주문이 아니에요.');
    const status = await processRefund(deps.db, deps.payments, id, '관리자 환불 재시도');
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
        kind: oneOf(c.req.query('kind'), ['crit', 'lesson', 'note'] as const, 'kind'),
        q: c.req.query('q')?.trim().slice(0, 100) || undefined,
        limit: parseLimit(c.req.query('limit')),
        cursor: parseCursor(c.req.query('cursor')),
      }),
    );
  });
}
