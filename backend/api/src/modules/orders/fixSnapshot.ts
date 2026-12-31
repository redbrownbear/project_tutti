// 보완 요청을 받는 동안 학생에게 보여 줄 '보낸 내용'(코멘트 · 평점)을 담아 둔다.
// 학생이 읽는 쪽은 lib/sql.ts의 sentCommentsSql과 아래 sentFeedback을 쓴다. 담아 둔 것이 없으면(예전 요청) 지금 내용을 그대로 본다.
import type { SqlExecutor } from '../../lib/db/migrate.js';

/** 보완 요청이 생길 때 지금 내용을 담는다 */
export async function saveFixSnapshot(tx: SqlExecutor, orderId: string, fixId: string): Promise<void> {
  await tx.query(
    `insert into comment_fix_snapshots (fix_id, order_id, comments, feedback)
     select $2, $1,
            coalesce((select jsonb_agg(to_jsonb(c)) from comments c join submissions s on s.id = c.submission_id
                       where s.order_id = $1 and c.deleted_at is null), '[]'::jsonb),
            (select jsonb_build_object('rating', f.rating, 'headline', f.headline, 'scores', f.scores) from order_feedbacks f where f.order_id = $1)`,
    [orderId, fixId],
  );
}

/** 다시 보냈다 — 고친 내용이 학생에게 보인다 */
export async function dropFixSnapshot(tx: SqlExecutor, orderId: string): Promise<void> {
  await tx.query('delete from comment_fix_snapshots where order_id = $1', [orderId]);
}

/** 다시 보내지 않고 끝났다 — 고치던 내용을 버리고 보낸 내용으로 되돌린다. 담아 둔 것이 없으면 아무 일도 하지 않는다 */
export async function restoreFixSnapshot(tx: SqlExecutor, orderId: string): Promise<void> {
  const snap = (
    await tx.query<{ comments: unknown; feedback: unknown }>('select comments, feedback from comment_fix_snapshots where order_id = $1 for update', [orderId])
  ).rows[0];
  if (!snap) return;
  const comments = JSON.stringify(snap.comments);
  // 쪽 · 질문 번호가 겹치지 않게 먼저 모두 내린 뒤 보낸 것만 되살린다
  await tx.query(
    `update comments c set deleted_at = now() from submissions s where s.id = c.submission_id and s.order_id = $1 and c.deleted_at is null`,
    [orderId],
  );
  await tx.query(
    `update comments c set at_ms = r.at_ms, end_ms = r.end_ms, position_x = r.position_x, position_y = r.position_y, body = r.body,
            voice_file_id = r.voice_file_id, attachment_file_id = r.attachment_file_id, page_no = r.page_no, question_no = r.question_no, deleted_at = null
       from jsonb_populate_recordset(null::comments, $1::jsonb) r where c.id = r.id`,
    [comments],
  );
  if (snap.feedback === null) await tx.query('delete from order_feedbacks where order_id = $1', [orderId]);
  else {
    await tx.query(
      `update order_feedbacks f set rating = r.rating, headline = r.headline, scores = r.scores
         from jsonb_populate_record(null::order_feedbacks, $2::jsonb) r where f.order_id = $1`,
      [orderId, JSON.stringify(snap.feedback)],
    );
  }
  await dropFixSnapshot(tx, orderId);
}
