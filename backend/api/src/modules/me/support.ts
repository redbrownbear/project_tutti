// 고객센터 — 1:1 문의 · 신고 · FAQ.
// 모두 로그인한 본인 것만 다룬다(사용자 id는 토큰에서 온 값만 쓴다).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSettings } from '../../lib/settings.js';

// ── 고객센터 ─────────────────────────────────────────────

export type Inquiry = {
  id: string;
  category: string;
  title: string;
  body: string;
  orderId: string | null;
  status: string;
  answer: string | null;
  answeredAt: string | null;
  createdAt: string;
};

type InquiryRow = {
  id: string;
  category: string;
  title: string;
  body: string;
  order_id: string | null;
  status: string;
  answer: string | null;
  answered_at: string | null;
  created_at: string;
};
export const INQUIRY_COLS = 'id, category, title, body, order_id, status, answer, answered_at::text, created_at::text';
export const toInquiry = (r: InquiryRow): Inquiry => ({
  id: r.id,
  category: r.category,
  title: r.title,
  body: r.body,
  orderId: r.order_id,
  status: r.status,
  answer: r.answer,
  answeredAt: r.answered_at,
  createdAt: r.created_at,
});

export async function listMyInquiries(db: SqlExecutor, userId: string) {
  const { rows } = await db.query<InquiryRow>(`select ${INQUIRY_COLS} from inquiries where user_id = $1 order by created_at desc limit 100`, [userId]);
  return rows.map(toInquiry);
}

export async function createInquiry(
  db: SqlExecutor,
  userId: string,
  input: { category: string; title: string; body: string; orderId?: string | undefined },
) {
  if (input.orderId) {
    const mine = await db.query('select 1 from orders where id = $1 and (buyer_id = $2 or expert_id = $2)', [input.orderId, userId]);
    if (!mine.rows.length) throw new ApiError(404, 'not_found', '주문이 없어요.');
  }
  const { rows } = await db.query<InquiryRow>(
    `insert into inquiries (user_id, category, title, body, order_id) values ($1, $2, $3, $4, $5) returning ${INQUIRY_COLS}`,
    [userId, input.category, input.title, input.body, input.orderId ?? null],
  );
  return toInquiry(rows[0]!);
}

export const REPORT_TARGETS = ['expert', 'review', 'intro_video', 'note', 'order', 'comment', 'user'] as const;

/** 신고. 같은 대상을 처리 전에 또 신고하면 같은 건으로 본다 */
export async function createReport(
  db: SqlExecutor,
  userId: string,
  input: { targetType: (typeof REPORT_TARGETS)[number]; targetId: string; reason: string; detail?: string | undefined },
) {
  const { rows } = await db.query<{ id: string; status: string; created_at: string }>(
    `insert into reports (reporter_id, target_type, target_id, reason, detail) values ($1, $2, $3, $4, $5)
     on conflict (reporter_id, target_type, target_id) where status in ('open', 'reviewing') do update set detail = coalesce(excluded.detail, reports.detail)
     returning id, status, created_at::text`,
    [userId, input.targetType, input.targetId, input.reason, input.detail ?? null],
  );
  return { id: rows[0]!.id, status: rows[0]!.status, createdAt: rows[0]!.created_at };
}

/** 답변 속 {{ACCEPT_DAYS}} · {{DELIVER_DAYS}}는 지금 정책값(일)으로 바꿔 내보낸다 — 정책을 바꾸면 FAQ도 따라간다 */
export async function listFaqs(db: SqlExecutor) {
  const { rows } = await db.query<{ id: string; category: string; question: string; answer: string }>(
    'select id, category, question, answer from faqs where is_active order by sort_order, created_at',
  );
  if (!rows.some((r) => r.answer.includes('{{'))) return rows;
  const s = await getSettings(db, ['order_accept_hours', 'order_feedback_deadline_hours']);
  const days = (h: unknown) => (typeof h === 'number' && h > 0 ? `${Math.max(1, Math.round(h / 24))}일` : '정해진 기한');
  return rows.map((r) => ({
    ...r,
    answer: r.answer.replaceAll('{{ACCEPT_DAYS}}일', days(s.order_accept_hours)).replaceAll('{{DELIVER_DAYS}}일', days(s.order_feedback_deadline_hours)),
  }));
}
