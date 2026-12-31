// 관리자 대시보드: 오늘 할 일 숫자 · 다음 지급 · 곧 마감되는 주문. 조회 전용.
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { batchKeySql, getSettlementCycle } from '../../lib/settlementCycle.js';
import { KST, KST_TODAY, kstDayStart, orderKindSql, REAL_PAID } from '../../lib/sql.js';
import { critDraftSql } from '../orders/orderStates.js';
import { CAREER_EDIT_COUNT } from '../experts/careerReview.js';
import { UNLISTED_COUNT } from '../experts/schools.js';
import { ORDER_VIEWS } from './orders.js';

const TODAY = kstDayStart(KST_TODAY);
const MONTH_START = `(date_trunc('month', now() ${KST}) ${KST})`;
const CRIT = `${orderKindSql('o.')} = 'crit'`;
const orders = (where: string) => `select count(*) from orders o where ${where}`;

/** 응답 칸 이름 → 값 하나를 내는 조회. 한 문장에 모아 DB를 한 번만 다녀온다(각자 제 인덱스를 탄다) */
const NUMBERS = {
  ordersToday: orders(`o.created_at >= ${TODAY} and not ${critDraftSql('o.')}`),
  // 통계와 같은 기준(오늘 승인된 결제, 뒤에 환불돼도 포함 · 테스트 결제 제외, QA L-1)
  paidTodayKrw: `select sum(p.amount_krw) from payments p where ${REAL_PAID} and p.approved_at >= ${TODAY}`,
  overdue: orders(`o.status in ('submitted', 'in_review') and o.due_at < now()`),
  refundRequested: orders(`o.status = 'refund_requested'`),
  openReports: `select count(*) from reports where status in ('open', 'reviewing')`,
  openInquiries: `select count(*) from inquiries where status = 'open'`,
  pendingExperts: `select count(*) from expert_profiles where status = 'pending'`,
  pendingDocuments: `select count(*) from expert_documents where status = 'pending'`,
  pendingMedia: `select count(*) from expert_media where status = 'pending'`,
  pendingNotes: `select count(*) from comment_notes where status = 'pending'`,
  payableKrw: `select sum(net_krw) from settlements where status = 'payable' and not is_test`,
  deleteFailed: `select count(*) from media_files where status = 'delete_failed'`,
  paidMonthKrw: `select sum(p.amount_krw) from payments p where ${REAL_PAID} and p.approved_at >= ${MONTH_START}`,
  critToday: orders(`${CRIT} and o.paid_at >= ${TODAY}`),
  activeCrit: orders(`${CRIT} and ${ORDER_VIEWS.active}`),
  urgent: orders(`${ORDER_VIEWS.urgent} and o.due_at >= now()`),
  expiredMonth: `select count(distinct n.order_id) from expert_no_responses n where n.created_at >= ${MONTH_START}`,
  disputes: `select count(*) from reports where target_type = 'order' and status in ('open', 'reviewing')`,
  fixLate: orders(ORDER_VIEWS.fix_late),
  scoreMissing: orders(`${ORDER_VIEWS.score_missing} and o.status = 'feedback_completed'`),
  pendingAnonymity: `select count(*) from expert_profiles where anon_status = 'pending'`,
  pendingCareerLines: `select count(*) from expert_profiles where career_line is not null and career_line_status = 'pending'`,
  pendingCareerEdits: CAREER_EDIT_COUNT,
  unlistedSchools: UNLISTED_COUNT,
  pendingCandidates: `select count(*) from schedule_candidates where status = 'pending'`,
} as const;
type NumberKey = keyof typeof NUMBERS;
const NUMBER_KEYS = Object.keys(NUMBERS) as NumberKey[];
const NUMBERS_SQL = `select ${NUMBER_KEYS.map((k) => `coalesce((${NUMBERS[k]}), 0)::text as "${k}"`).join(',\n       ')}`;

async function numbers(db: SqlExecutor): Promise<Record<NumberKey, number>> {
  const row = (await db.query<Record<NumberKey, string>>(NUMBERS_SQL)).rows[0]!;
  return Object.fromEntries(NUMBER_KEYS.map((k) => [k, Number(row[k])])) as Record<NumberKey, number>;
}

/** 가장 먼저 지급할 정산 묶음(달 정산은 확정된 달, 주 정산은 확정된 주) */
async function nextPayout(db: SqlExecutor) {
  const cycle = await getSettlementCycle(db);
  const row = (
    await db.query<{ month: string; net: string; pay_at: string | null }>(
      `select ${batchKeySql(cycle, 'st.confirmed_at')} as month, sum(st.net_krw)::text as net, min(st.payable_at)::text as pay_at
         from settlements st where st.status in ('pending', 'payable', 'processing') and not st.is_test
        group by 1 order by 1 limit 1`,
    )
  ).rows[0];
  return row ? { month: row.month, netKrw: Number(row.net), payAt: row.pay_at } : null;
}

async function urgentOrders(db: SqlExecutor) {
  const { rows } = await db.query<{ id: string; status: string; due_at: string | null; title: string | null; expert: string | null }>(
    `select o.id, o.status, o.due_at::text, e.display_name as expert,
            coalesce((select nullif(concat_ws(' ', s.piece_title, s.movement), '') from submissions s where s.order_id = o.id order by s.seq desc limit 1), o.service_snapshot->>'title') as title
       from orders o join users e on e.id = o.expert_id
      where ${ORDER_VIEWS.urgent} order by o.due_at limit 8`,
  );
  return rows.map((o) => ({ id: o.id, status: o.status, dueAt: o.due_at, title: o.title, expertName: o.expert }));
}

export async function dashboard(db: SqlExecutor) {
  const [n, payout, urgent] = await Promise.all([numbers(db), nextPayout(db), urgentOrders(db)]);
  return { ...n, nextPayout: payout, urgentOrders: urgent };
}

export function registerAdminDashboardRoutes(app: App, deps: AppDeps) {
  app.get('/admin/dashboard', async (c) => c.json(await dashboard(deps.db)));
}
