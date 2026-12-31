// 어드민 v8 조회 전용 묶음 — 정산 묶음(달 · 주) · 선생님 요약. 대시보드 · 통계 · 파일은 각각 dashboard.ts · stats.ts · files.ts.
// 값을 바꾸지 않는다. /admin/* 미들웨어(관리자 확인) 뒤에서만 등록한다.
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { BadRequest, fail, idParam } from '../../lib/http.js';
import { batchKeySql, batchWhereSql, getSettlementCycle } from '../../lib/settlementCycle.js';
import type { SettlementCycle } from '../../lib/settlementCycle.js';
import { KST, orderKindSql, REAL_SETTLED } from '../../lib/sql.js';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const WEEK = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/**
 * 정산 묶음. 달 정산은 확정된 달(YYYY-MM), 주 정산은 확정된 주의 첫날(YYYY-MM-DD)로 묶는다(한국 시간) — 묶음 이름은 month 칸에 담는다.
 * 취소된 정산은 빼고 지급 뒤 환불(차감)은 따로 센다
 */
export async function settlementBatches(db: SqlExecutor, cycle: SettlementCycle) {
  const { rows } = await db.query<Record<string, string | number | null>>(
    `select ${batchKeySql(cycle, 'st.confirmed_at')} as month, count(distinct st.expert_id)::int as experts, count(*)::int as n,
            sum(st.gross_krw)::text as gross, sum(st.fee_krw)::text as fee, sum(st.net_krw)::text as net,
            coalesce(sum(st.net_krw) filter (where st.status = 'adjusted'), 0)::text as adjusted,
            count(*) filter (where st.status = 'held')::int as held,
            count(*) filter (where st.status in ('paid', 'adjusted'))::int as paid,
            count(*) filter (where st.status = 'processing')::int as processing,
            coalesce(sum(rr.amount_krw), 0)::text as reward,
            min(st.payable_at)::text as pay_at
       from settlements st
       left join referral_rewards rr on rr.order_id = st.order_id and rr.status <> 'cancelled' -- 주문마다 하나(유일)
      where ${REAL_SETTLED}
      group by 1 order by 1 desc limit 60`,
  );
  return rows.map((r) => ({
    month: r.month as string,
    experts: Number(r.experts),
    count: Number(r.n),
    grossKrw: Number(r.gross),
    feeKrw: Number(r.fee),
    netKrw: Number(r.net),
    adjustedKrw: Number(r.adjusted),
    held: Number(r.held),
    paid: Number(r.paid),
    processing: Number(r.processing),
    rewardKrw: Number(r.reward),
    payAt: r.pay_at as string | null,
  }));
}

/** 한 묶음(달 YYYY-MM 또는 주 YYYY-MM-DD)의 선생님별 명세와 상품별 구성 */
export async function settlementBatch(db: SqlExecutor, month: string) {
  const where = `${batchWhereSql(month, 'st.confirmed_at', 1)} and ${REAL_SETTLED}`;
  const experts = (
    await db.query<Record<string, string | number | null>>(
      `select st.expert_id as id, u.display_name as name, count(*)::int as n, sum(st.gross_krw)::text as gross, sum(st.fee_krw)::text as fee, sum(st.net_krw)::text as net,
              coalesce(sum(st.net_krw) filter (where st.status = 'adjusted'), 0)::text as adjusted,
              count(*) filter (where st.status = 'held')::int as held, count(*) filter (where st.status in ('paid', 'adjusted'))::int as paid,
              (select pa.business_type from payout_accounts pa where pa.expert_id = st.expert_id and pa.is_active limit 1) as business_type
         from settlements st join users u on u.id = st.expert_id where ${where}
        group by st.expert_id, u.display_name order by sum(st.net_krw) desc`,
      [month],
    )
  ).rows;
  const kinds = (
    await db.query<{ kind: string; n: number; gross: string; fee: string }>(
      `select ${orderKindSql('o.')} as kind, count(*)::int as n, sum(st.gross_krw)::text as gross, sum(st.fee_krw)::text as fee
         from settlements st join orders o on o.id = st.order_id where ${where} group by 1 order by 1`,
      [month],
    )
  ).rows;
  return {
    experts: experts.map((r) => ({
      id: r.id as string,
      displayName: r.name as string | null,
      businessType: r.business_type as string | null,
      count: Number(r.n),
      grossKrw: Number(r.gross),
      feeKrw: Number(r.fee),
      netKrw: Number(r.net),
      adjustedKrw: Number(r.adjusted),
      held: Number(r.held),
      paid: Number(r.paid),
    })),
    kinds: kinds.map((k) => ({ kind: k.kind, count: k.n, grossKrw: Number(k.gross), feeKrw: Number(k.fee) })),
  };
}

type ExpertMetrics = { stars: number | null; reviews: number; replyDays: number | null; netKrw: number };

/** 선생님별 활동 지표(회원 > 선생님 표). 공개 별점과 같은 기준: 숨긴 리뷰는 뺀다 */
export async function expertMetrics(db: SqlExecutor, ids: string[]): Promise<Map<string, ExpertMetrics>> {
  if (!ids.length) return new Map();
  const { rows } = await db.query<{ id: string; stars: string | null; reviews: number; reply: string | null; net: string }>(
    `select x.id::text,
            (select avg(r.stars) from reviews r where r.expert_id = x.id and not r.is_hidden)::text as stars,
            (select count(*)::int from reviews r where r.expert_id = x.id and not r.is_hidden) as reviews,
            (select avg(extract(epoch from o.delivered_at - o.review_started_at) / 86400) from orders o
              where o.expert_id = x.id and ${orderKindSql('o.')} = 'crit' and o.review_started_at is not null and o.delivered_at is not null)::text as reply,
            (select coalesce(sum(st.net_krw), 0) from settlements st where st.expert_id = x.id and ${REAL_SETTLED})::text as net
       from unnest($1::uuid[]) as x(id)`,
    [ids],
  );
  const one = (v: string | null) => (v == null ? null : Math.round(Number(v) * 10) / 10);
  return new Map(rows.map((r) => [r.id, { stars: one(r.stars), reviews: r.reviews, replyDays: one(r.reply), netKrw: Number(r.net) }]));
}

/** 선생님 상세의 가격 · 정산 계좌(가린 번호) · 월별 정산 · 리뷰 */
export async function expertSummary(db: SqlExecutor, id: string) {
  const profile = (
    await db.query<{ career_line: string | null; career_line_status: string | null; anon_status: string | null; intake_paused: boolean; weekly_limit: number | null; admin_memo: string | null }>(
      `select p.career_line, p.career_line_status, p.anon_status, p.intake_paused, p.weekly_limit, u.admin_memo
         from expert_profiles p join users u on u.id = p.user_id where p.user_id = $1`,
      [id],
    )
  ).rows[0];
  if (!profile) return null;
  const services = (
    await db.query<{ kind: string; name: string; title: string; price: string; per_minute: number | null; status: string }>(
      `select s.kind, c.name, s.title, s.price_krw::text as price, s.per_minute_krw as per_minute, s.status
         from expert_services s join categories c on c.id = s.category_id where s.expert_id = $1 and s.status <> 'deleted' order by s.kind, c.name`,
      [id],
    )
  ).rows;
  const account = (
    await db.query<{ bank_code: string; account_masked: string; business_type: string | null; verified: boolean }>(
      `select bank_code, account_masked, business_type, (verified_at is not null or holder_verified_at is not null) as verified from payout_accounts where expert_id = $1 and is_active limit 1`,
      [id],
    )
  ).rows[0];
  const months = (
    await db.query<{ month: string; n: number; net: string; open: number }>(
      `select to_char(confirmed_at ${KST}, 'YYYY-MM') as month, count(*)::int as n, sum(net_krw)::text as net, count(*) filter (where status not in ('paid', 'adjusted'))::int as open
         from settlements where expert_id = $1 and status <> 'cancelled' and not is_test group by 1 order by 1 desc limit 12`,
      [id],
    )
  ).rows;
  const reviews = (
    await db.query<{ stars: number; body: string | null; at: string; hidden: boolean }>(
      'select stars, body, created_at::text as at, is_hidden as hidden from reviews where expert_id = $1 order by created_at desc limit 10',
      [id],
    )
  ).rows;
  const notesOnSale = (await db.query<{ n: number }>(`select count(*)::int as n from comment_notes where expert_id = $1 and status = 'on_sale'`, [id])).rows[0]!.n;
  return {
    careerLine: profile.career_line,
    careerLineStatus: profile.career_line_status,
    anonStatus: profile.anon_status,
    intakePaused: profile.intake_paused,
    weeklyLimit: profile.weekly_limit,
    adminMemo: profile.admin_memo,
    services: services.map((s) => ({ kind: s.kind, category: s.name, title: s.title, priceKrw: Number(s.price), perMinuteKrw: s.per_minute, status: s.status })),
    account: account ? { bankCode: account.bank_code, masked: account.account_masked, businessType: account.business_type, verified: account.verified } : null,
    settlements: months.map((m) => ({ month: m.month, count: m.n, netKrw: Number(m.net), open: m.open })),
    reviews: reviews.map((r) => ({ stars: r.stars, body: r.body, createdAt: r.at, isHidden: r.hidden })),
    notesOnSale,
    metrics: (await expertMetrics(db, [id])).get(id) ?? null,
  };
}

export function registerAdminOverviewRoutes(app: App, deps: AppDeps) {
  app.get('/admin/settlement-batches', async (c) => {
    const cycle = await getSettlementCycle(deps.db);
    return c.json({ cycle, batches: await settlementBatches(deps.db, cycle) });
  });
  app.get('/admin/settlement-batches/:month', async (c) => {
    const month = c.req.param('month');
    if (!MONTH.test(month) && !WEEK.test(month)) throw new BadRequest('묶음은 YYYY-MM 또는 YYYY-MM-DD로 보내 주세요.');
    return c.json({ month, ...(await settlementBatch(deps.db, month)) });
  });

  app.get('/admin/experts/:id/summary', async (c) => {
    const id = idParam(c, '선생님이 없어요.');
    const s = await expertSummary(deps.db, id);
    return s ? c.json(s) : fail(c, 404, 'not_found', '선생님이 없어요.');
  });
}
