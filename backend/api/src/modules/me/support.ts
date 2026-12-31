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

const FAQ_POLICIES = [
  'order_accept_hours',
  'order_feedback_deadline_hours',
  'material_fix_reply_days',
  'comment_fix_request_days',
  'comment_fix_request_max',
  'comment_fix_reply_days',
  'order_auto_confirm_days',
  'order_deadline_extension',
  'crit_included_minutes',
  'media_max_duration_sec',
  'upload_limits',
] as const;

/** 답변에 쓸 수 있는 자리표({{이름}} + 단위). 정책이 비어 있으면 단위까지 `none`으로 바꾼다 */
function faqValues(s: Record<(typeof FAQ_POLICIES)[number], unknown>): Record<string, { value: number | null; unit: string; none: string }> {
  const num = (v: unknown, per = 1) => (typeof v === 'number' && v > 0 ? Math.max(1, Math.round(v / per)) : null);
  const ext = s.order_deadline_extension as { maxCount?: number; hours?: number } | null;
  const upload = s.upload_limits as { video?: { maxBytes?: number } } | null;
  const day = (v: number | null) => ({ value: v, unit: '일', none: '정해진 기한' });
  return {
    ACCEPT_DAYS: day(num(s.order_accept_hours, 24)),
    DELIVER_DAYS: day(num(s.order_feedback_deadline_hours, 24)),
    MATERIAL_DAYS: day(num(s.material_fix_reply_days)),
    FIX_DAYS: day(num(s.comment_fix_request_days)),
    FIX_REPLY_DAYS: day(num(s.comment_fix_reply_days)),
    CONFIRM_DAYS: day(num(s.order_auto_confirm_days)),
    FIX_COUNT: { value: num(s.comment_fix_request_max), unit: '번', none: '정해진 횟수' },
    EXTEND_COUNT: { value: num(ext?.maxCount), unit: '번', none: '정해진 횟수' },
    EXTEND_HOURS: { value: num(ext?.hours), unit: '시간', none: '정해진 시간' },
    INCLUDED_MINUTES: { value: num(s.crit_included_minutes), unit: '분', none: '정해진 길이' },
    VIDEO_MINUTES: { value: num(s.media_max_duration_sec, 60), unit: '분', none: '정해진 길이' },
    VIDEO_GB: { value: num(upload?.video?.maxBytes, 1024 ** 3), unit: 'GB', none: '정해진 용량' },
  };
}

/** 답변 속 자리표({{ACCEPT_DAYS}}일 등)는 지금 정책값으로 바꿔 내보낸다 — 정책을 바꾸면 FAQ도 따라간다 */
export async function listFaqs(db: SqlExecutor) {
  const { rows } = await db.query<{ id: string; category: string; question: string; answer: string }>(
    'select id, category, question, answer from faqs where is_active order by sort_order, created_at',
  );
  if (!rows.some((r) => r.answer.includes('{{'))) return rows;
  const values = Object.entries(faqValues(await getSettings(db, FAQ_POLICIES)));
  const fill = (text: string) =>
    values.reduce((out, [name, v]) => out.replaceAll(`{{${name}}}${v.unit}`, v.value === null ? v.none : `${v.value}${v.unit}`), text);
  return rows.map((r) => ({ ...r, answer: fill(r.answer) }));
}
