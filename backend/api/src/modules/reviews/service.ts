// 리뷰 · 추가 질문. 리뷰는 확정된 주문의 수강생만, 추가 질문은 코멘트 도착 뒤 정책 기간 안에 한 번.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';

export type Review = {
  id: string;
  orderId: string;
  stars: number;
  tags: string[];
  body: string | null;
  /** 공개 목록에서는 이름 첫 글자만 */
  author: string;
  serviceTitle: string;
  createdAt: string;
};

type ReviewRow = { id: string; order_id: string; stars: number; tags: string[]; body: string | null; author: string | null; anonymous: boolean; title: string | null; created_at: string };
const REVIEW_SELECT = `
  select r.id, r.order_id, r.buyer_id, r.stars, r.tags, r.body, u.display_name as author, o.service_snapshot->>'title' as title, r.created_at::text,
         coalesce((select s.anonymous from submissions s where s.order_id = r.order_id order by s.seq desc limit 1), false) as anonymous
    from reviews r join users u on u.id = r.buyer_id join orders o on o.id = r.order_id`;

const mask = (name: string | null) => (name ? `${[...name][0]}**` : '수강생');
const toReview = (r: ReviewRow, masked = true): Review => ({
  id: r.id,
  orderId: r.order_id,
  stars: r.stars,
  tags: r.tags,
  body: r.body,
  // 익명 신청이면 첫 글자도 주지 않는다
  author: masked ? mask(r.anonymous ? null : r.author) : (r.author ?? '수강생'),
  serviceTitle: r.title ?? '',
  createdAt: r.created_at,
});

/** 추가 질문 기한(일). 정책값이 없으면 null = 기한 없음 */
function followupDays(v: number | null | undefined) {
  return typeof v === 'number' && v > 0 ? Math.round(v) : null;
}

async function buyerOrder(tx: SqlExecutor, buyerId: string, orderId: string) {
  const o = (
    await tx.query<{ buyer_id: string; expert_id: string; status: string; delivered_at: string | null; within: boolean | null }>(
      `select buyer_id, expert_id, status, delivered_at::text,
              ($2::int is null or delivered_at + make_interval(days => $2::int) > now()) as within
         from orders where id = $1 for update`,
      [orderId, followupDays(await getSetting<number>(tx, 'order_followup_days'))],
    )
  ).rows[0];
  if (!o || o.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
  return o;
}

export async function writeReview(db: Db, buyerId: string, orderId: string, input: { stars: number; tags: string[]; body?: string | undefined }) {
  return db.transaction(async (tx) => {
    const o = await buyerOrder(tx, buyerId, orderId);
    if (o.status !== 'completed') throw new ApiError(409, 'review.not_completed', '확정한 주문에만 리뷰를 쓸 수 있어요.');
    const r = await tx.query<{ id: string }>(
      `insert into reviews (order_id, buyer_id, expert_id, stars, tags, body) values ($1, $2, $3, $4, $5, $6)
       on conflict (order_id) do nothing returning id`,
      [orderId, buyerId, o.expert_id, input.stars, [...new Set(input.tags)], input.body?.trim() || null],
    );
    if (!r.rows[0]) throw new ApiError(409, 'review.exists', '이미 리뷰를 썼어요.');
    await notify(tx, o.expert_id, { kind: 'order', title: '새 리뷰가 달렸어요', body: `별점 ${input.stars}`, link: `#/orders/${orderId}` });
    return toReview((await tx.query<ReviewRow>(`${REVIEW_SELECT} where r.id = $1`, [r.rows[0].id])).rows[0]!, false);
  });
}

/** 주문의 리뷰. 이름은 쓴 학생 본인에게만 그대로 주고 선생님에게는 가린다 */
export async function getOrderReview(db: SqlExecutor, orderId: string, viewerId: string) {
  const r = (await db.query<ReviewRow & { mine: boolean }>(`select x.*, x.buyer_id = $2 as mine from (${REVIEW_SELECT} where r.order_id = $1) x`, [orderId, viewerId])).rows[0];
  return r ? toReview(r, !r.mine) : null;
}

/** 선생님 공개 리뷰 · 평균 별점 · 리뷰 수 · 받은 코멘트 수 */
export async function listExpertReviews(db: SqlExecutor, expertId: string, limit = 50) {
  const { rows } = await db.query<ReviewRow>(
    `${REVIEW_SELECT} where r.expert_id = $1 and not r.is_hidden order by r.created_at desc limit $2`,
    [expertId, limit],
  );
  const s = (
    await db.query<{ avg: string | null; n: number; done: number }>(
      `select round(avg(stars)::numeric, 1)::text as avg, count(*)::int as n,
              (select count(*)::int from orders where expert_id = $1 and status in ('feedback_completed', 'completed')) as done
         from reviews where expert_id = $1 and not is_hidden`,
      [expertId],
    )
  ).rows[0]!;
  return { reviews: rows.map((r) => toReview(r)), summary: { averageStars: s.avg === null ? null : Number(s.avg), reviewCount: s.n, completedCount: s.done } };
}

// ── 추가 질문 ──

export type OrderQuestion = { question: string; askedAt: string; answer: string | null; answerFileId: string | null; answeredAt: string | null };

export async function getOrderQuestion(db: SqlExecutor, orderId: string): Promise<OrderQuestion | null> {
  const r = (
    await db.query<{ question: string; asked_at: string; answer: string | null; answer_file_id: string | null; answered_at: string | null }>(
      'select question, asked_at::text, answer, answer_file_id, answered_at::text from order_questions where order_id = $1',
      [orderId],
    )
  ).rows[0];
  return r ? { question: r.question, askedAt: r.asked_at, answer: r.answer, answerFileId: r.answer_file_id, answeredAt: r.answered_at } : null;
}

export async function askQuestion(db: Db, buyerId: string, orderId: string, question: string) {
  await db.transaction(async (tx) => {
    const o = await buyerOrder(tx, buyerId, orderId);
    if (!['feedback_completed', 'completed'].includes(o.status) || !o.delivered_at) {
      throw new ApiError(409, 'question.not_delivered', '코멘트가 도착한 뒤에 질문할 수 있어요.');
    }
    if (!o.within) throw new ApiError(409, 'question.expired', '추가 질문 기간이 지났어요.');
    const r = await tx.query('insert into order_questions (order_id, question) values ($1, $2) on conflict do nothing returning order_id', [orderId, question]);
    if (!r.rows.length) throw new ApiError(409, 'question.exists', '추가 질문은 한 번만 할 수 있어요.');
    await notify(tx, o.expert_id, { kind: 'order', title: '수강생이 추가 질문을 남겼어요', body: question.slice(0, 60), link: `#/orders/${orderId}` });
  });
  return (await getOrderQuestion(db, orderId))!;
}

export async function answerQuestion(db: Db, expertId: string, orderId: string, input: { answer: string; fileId?: string | undefined }) {
  await db.transaction(async (tx) => {
    const o = (await tx.query<{ expert_id: string; buyer_id: string }>('select expert_id, buyer_id from orders where id = $1', [orderId])).rows[0];
    if (!o || o.expert_id !== expertId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    if (input.fileId) {
      const f = await tx.query(`select 1 from media_files where id = $1 and owner_id = $2 and purpose = 'feedback_page' and status = 'uploaded'`, [input.fileId, expertId]);
      if (!f.rows.length) throw new ApiError(400, 'validation', '올리기가 끝난 필기 이미지만 붙일 수 있어요.');
    }
    const r = await tx.query(
      `update order_questions set answer = $2, answer_file_id = $3, answered_at = now() where order_id = $1 and answered_at is null returning order_id`,
      [orderId, input.answer, input.fileId ?? null],
    );
    if (!r.rows.length) throw new ApiError(409, 'question.not_open', '답할 질문이 없어요.');
    await notify(tx, o.buyer_id, { kind: 'order', title: '선생님이 추가 질문에 답했어요', link: `#/orders/${orderId}` });
  });
  return (await getOrderQuestion(db, orderId))!;
}
