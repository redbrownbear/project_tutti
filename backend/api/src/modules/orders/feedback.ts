import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';

/** 항목별 점수(앱 v14 점수 받기): 정확성 · 음정 / 리듬 · 템포 / 음색 · 터치 / 페달 · 소리 조절 / 해석 · 프레이징, 각 0~100 */
export const SCORE_ITEMS = ['accuracy', 'rhythm', 'tone', 'pedal', 'interpretation'] as const;
export type ScoreItem = (typeof SCORE_ITEMS)[number];
export type Scores = Partial<Record<ScoreItem, number>>;

/** 주문 한 건에 대한 선생님의 평점 · 한줄평 · 항목 점수(선택). 쪽별 필기 이미지는 공통 코멘트에 있다. */
export type OrderFeedback = { rating: number | null; headline: string | null; scores: Scores | null; updatedAt: string };

type RatingRule = { max: number; step: number };

/** 선생님이 평점 · 한줄평을 쓴다(작성 중일 때만, 덮어쓰기). null을 보내면 지운다. 범위 · 길이는 정책값. */
export async function saveOrderFeedback(
  db: Db,
  expertId: string,
  orderId: string,
  input: { rating?: number | null | undefined; headline?: string | null | undefined; scores?: Scores | null | undefined },
): Promise<OrderFeedback> {
  await db.transaction(async (tx) => {
    const o = (
      await tx.query<{ expert_id: string; status: string; fix_open: boolean }>(
        `select expert_id, status,
                exists (select 1 from comment_fix_requests f where f.order_id = orders.id and f.status = 'waiting' and (f.respond_by is null or f.respond_by > now())) as fix_open
           from orders where id = $1 for update`,
        [orderId],
      )
    ).rows[0];
    if (!o || o.expert_id !== expertId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    // 작성 중, 또는 도착 뒤 학생 보완 요청에 답하는 동안
    if (o.status !== 'in_review' && !(o.status === 'feedback_completed' && o.fix_open)) {
      throw new ApiError(409, 'comment.not_in_review', '작성 중일 때만 평점 · 한줄평을 쓸 수 있어요.');
    }
    const cur = (
      await tx.query<{ rating: string | null; headline: string | null; scores: Scores | null }>(
        'select rating::text, headline, scores from order_feedbacks where order_id = $1',
        [orderId],
      )
    ).rows[0];
    const rating = input.rating === undefined ? (cur?.rating == null ? null : Number(cur.rating)) : input.rating;
    const headline = input.headline === undefined ? (cur?.headline ?? null) : input.headline?.trim() || null;
    const scores = input.scores === undefined ? (cur?.scores ?? null) : input.scores && Object.keys(input.scores).length ? input.scores : null;

    if (rating !== null) {
      const rule = await getSetting<RatingRule>(tx, 'feedback_rating');
      if (!rule) throw new ApiError(409, 'feedback.rating_disabled', '평점 설정이 아직 없어요.');
      const steps = rating / rule.step;
      if (rating < 0 || rating > rule.max || Math.abs(steps - Math.round(steps)) > 1e-9) {
        throw new ApiError(400, 'validation', `평점은 0~${rule.max}, ${rule.step} 단위예요.`);
      }
    }
    if (headline !== null) {
      const max = await getSetting<number>(tx, 'feedback_headline_max_chars');
      if (typeof max !== 'number') throw new ApiError(409, 'feedback.headline_disabled', '한줄평 설정이 아직 없어요.');
      if ([...headline].length > max) throw new ApiError(400, 'validation', `한줄평은 ${max}자까지예요.`);
    }
    await tx.query(
      `insert into order_feedbacks (order_id, author_id, rating, headline, scores) values ($1, $2, $3, $4, $5)
       on conflict (order_id) do update set rating = excluded.rating, headline = excluded.headline, scores = excluded.scores`,
      [orderId, expertId, rating, headline, scores === null ? null : JSON.stringify(scores)],
    );
  });
  return (await readFeedback(db, orderId))!;
}

/** 평점 · 한줄평. sent = 학생이 볼 내용(보완 요청에 답하려고 고치는 동안에는 보낸 내용 그대로) */
export async function readFeedback(db: SqlExecutor, orderId: string, sent = false): Promise<OrderFeedback | null> {
  const row = (
    await db.query<{ rating: string | null; headline: string | null; scores: Scores | null; updated_at: string }>(
      sent
        ? `select r.rating::text, r.headline, r.scores, coalesce(r.updated_at, x.created_at)::text as updated_at
             from comment_fix_snapshots x, jsonb_populate_record(null::order_feedbacks, x.feedback) r where x.order_id = $1 and x.feedback is not null
           union all
           select rating::text, headline, scores, updated_at::text from order_feedbacks
            where order_id = $1 and not exists (select 1 from comment_fix_snapshots where order_id = $1)`
        : 'select rating::text, headline, scores, updated_at::text from order_feedbacks where order_id = $1',
      [orderId],
    )
  ).rows[0];
  return row
    ? { rating: row.rating === null ? null : Number(row.rating), headline: row.headline, scores: row.scores, updatedAt: row.updated_at }
    : null;
}
