// 어드민 v8(12.27) 조회 전용 — 대시보드 추이 · 매출 분석 · 추천인 순위 · 세무 자료 달별 합계.
// 값을 바꾸지 않는다. /admin/* 미들웨어(관리자 확인) 뒤에서만 등록한다.
//
// 금액 기준
//  - 매출액(추이) = 승인된 결제 − 환불(테스트 결제 제외). 통계 화면(statsSummary)과 같은 기준.
//  - 매출 분석 · 추천인 · 세무 자료 = 정산 확정분(취소된 정산 · 테스트 정산 제외). 수수료와 추천 보상이 건마다 정해진 뒤의 숫자다.
//  - 레슨링크 수익 = 수수료 − 추천 보상(추천 보상은 수수료 안에서 나간다).
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { BadRequest, UUID } from '../../lib/http.js';
import { kstAt, kstDate } from '../../lib/kst.js';
import { getSetting } from '../../lib/settings.js';
import { KST, orderKindSql, REAL_PAID, REAL_SETTLED } from '../../lib/sql.js';

const KIND_OF = orderKindSql('o.');
const num = (v: unknown) => Number(v ?? 0);

export type Period = { year: number | null; month: number | null };

/** 기간 조건: 시작 이상 · 끝 미만. 비면 그 조건은 뺀다. $1 = 시작, $2 = 끝(periodRange가 만든 값) */
const inPeriod = (col: string) => `($1::timestamptz is null or ${col} >= $1::timestamptz) and ($2::timestamptz is null or ${col} < $2::timestamptz)`;

/** 한국 시간의 한 해(또는 그해 한 달)를 실제 시각 [시작, 끝)으로. 해를 안 고르면 전체 */
export function periodRange({ year, month }: Period): [string | null, string | null] {
  if (year === null) return [null, null];
  const first = (y: number, m: number) => kstAt(`${m > 12 ? y + 1 : y}-${String(m > 12 ? 1 : m).padStart(2, '0')}-01`, 0).toISOString();
  return month === null ? [first(year, 1), first(year + 1, 1)] : [first(year, month), first(year, month + 1)];
}

/** 자료가 있는 첫 해 ~ 올해(한국 시간) */
async function yearsWithData(db: SqlExecutor): Promise<number[]> {
  const r = (
    await db.query<{ first: number | null; now: number }>(
      `select extract(year from least((select min(created_at) from users), (select min(confirmed_at) from settlements)) ${KST})::int as first,
              extract(year from now() ${KST})::int as now`,
    )
  ).rows[0]!;
  const first = Math.min(r.first ?? r.now, r.now);
  return Array.from({ length: r.now - first + 1 }, (_, i) => r.now - i);
}

export type TrendPoint = { key: string; salesKrw: number; feeKrw: number; rewardKrw: number; ourKrw: number; orders: number; signups: number };

/** 달별(한 해 12칸) 또는 해별 추이 */
export async function salesTrend(db: SqlExecutor, by: 'month' | 'year', year: number): Promise<{ by: 'month' | 'year'; year: number; years: number[]; points: TrendPoint[] }> {
  const fmt = by === 'month' ? 'YYYY-MM' : 'YYYY';
  const key = (col: string) => `to_char(${col} ${KST}, '${fmt}')`;
  // 달별은 그 해만, 해별은 전부
  const range = periodRange({ year: by === 'month' ? year : null, month: null });
  const grouped = async (sql: string) => new Map((await db.query<{ k: string; v: string }>(sql, range)).rows.map((r) => [r.k, num(r.v)]));
  const [years, paid, refunded, fee, reward, orders, signups] = await Promise.all([
    yearsWithData(db),
    grouped(`select ${key('p.approved_at')} as k, sum(p.amount_krw)::text as v from payments p where ${REAL_PAID} and p.approved_at is not null and ${inPeriod('p.approved_at')} group by 1`),
    grouped(
      `select ${key('o.refunded_at')} as k, sum(p.canceled_krw)::text as v from payments p join orders o on o.id = p.order_id
        where ${REAL_PAID} and o.refunded_at is not null and ${inPeriod('o.refunded_at')} group by 1`,
    ),
    grouped(`select ${key('st.confirmed_at')} as k, sum(st.fee_krw)::text as v from settlements st where ${REAL_SETTLED} and ${inPeriod('st.confirmed_at')} group by 1`),
    grouped(
      `select ${key('st.confirmed_at')} as k, sum(rr.amount_krw)::text as v from referral_rewards rr join settlements st on st.order_id = rr.order_id
        where rr.status <> 'cancelled' and ${REAL_SETTLED} and ${inPeriod('st.confirmed_at')} group by 1`,
    ),
    grouped(`select ${key('o.paid_at')} as k, count(*)::text as v from orders o where ${KIND_OF} = 'crit' and o.paid_at is not null and ${inPeriod('o.paid_at')} group by 1`),
    grouped(`select ${key('u.created_at')} as k, count(*)::text as v from users u where ${inPeriod('u.created_at')} group by 1`),
  ]);
  const keys = by === 'month' ? Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`) : [...years].reverse().map(String);
  const points = keys.map((k) => {
    const f = fee.get(k) ?? 0;
    const r = reward.get(k) ?? 0;
    return { key: k, salesKrw: (paid.get(k) ?? 0) - (refunded.get(k) ?? 0), feeKrw: f, rewardKrw: r, ourKrw: f - r, orders: orders.get(k) ?? 0, signups: signups.get(k) ?? 0 };
  });
  return { by, year, years, points };
}

export type SalesFilter = Period & { product: 'crit' | 'note' | null; genre: string | null; categoryId: string | null };

/** 정산 확정분 한 건씩: 선생님 · 상품 · 과목 · 금액 · 추천 보상 */
const SALES_BASE = `
  select st.expert_id, st.gross_krw, st.fee_krw, st.net_krw, ${KIND_OF} as kind, c.id as category_id, c.name as category, c.genre,
         coalesce(rr.amount_krw, 0) as reward_krw
    from settlements st
    join orders o on o.id = st.order_id
    left join referral_rewards rr on rr.order_id = st.order_id and rr.status <> 'cancelled' -- 주문마다 하나(유일)
    left join expert_services sv on sv.id = o.service_id
    left join comment_notes n on n.id = o.note_id
    left join categories c on c.id = coalesce(n.category_id, sv.category_id)
   where ${REAL_SETTLED} and ${inPeriod('st.confirmed_at')}
     and ($3::text is null or ${KIND_OF} = $3) and ($4::text is null or c.genre = $4) and ($5::uuid is null or c.id = $5::uuid)`;

type SalesRow = { id: string | null; name: string | null; subject: string | null; teachers: number; crit: number; note: number; gross: string; fee: string; reward: string };

/** 매출 분석: 선생님별 또는 과목별. 순서는 매출액 높은 순(화면에서 다시 정렬한다) */
export async function salesAnalysis(db: SqlExecutor, f: SalesFilter, by: 'teacher' | 'category') {
  const params = [...periodRange(f), f.product, f.genre, f.categoryId];
  const sums = `count(*) filter (where b.kind <> 'note')::int as crit, count(*) filter (where b.kind = 'note')::int as note,
                sum(b.gross_krw)::text as gross, sum(b.fee_krw)::text as fee, sum(b.reward_krw)::text as reward`;
  const sql =
    by === 'teacher'
      ? `with b as (${SALES_BASE})
         select b.expert_id as id, u.display_name as name, string_agg(distinct b.category, ' · ') as subject, 1 as teachers, ${sums}
           from b join users u on u.id = b.expert_id group by b.expert_id, u.display_name order by sum(b.gross_krw) desc, u.display_name`
      : `with b as (${SALES_BASE})
         select b.category_id as id, coalesce(b.category, '분류 없음') as name, min(b.genre) as subject, count(distinct b.expert_id)::int as teachers, ${sums}
           from b group by b.category_id, b.category order by sum(b.gross_krw) desc, 2`;
  const [{ rows }, years] = await Promise.all([db.query<SalesRow>(sql, params), yearsWithData(db)]);
  const list = rows.map((r) => {
    const fee = num(r.fee);
    const reward = num(r.reward);
    return { id: r.id, name: r.name, subject: r.subject, teachers: r.teachers, critCount: r.crit, noteCount: r.note, grossKrw: num(r.gross), feeKrw: fee, rewardKrw: reward, ourKrw: fee - reward };
  });
  const sum = (k: 'grossKrw' | 'feeKrw' | 'rewardKrw' | 'ourKrw' | 'critCount' | 'noteCount') => list.reduce((a, r) => a + r[k], 0);
  const gross = sum('grossKrw');
  return {
    by,
    years,
    rows: list,
    total: {
      grossKrw: gross,
      feeKrw: sum('feeKrw'),
      rewardKrw: sum('rewardKrw'),
      ourKrw: sum('ourKrw'),
      expertKrw: gross - sum('feeKrw'),
      critCount: sum('critCount'),
      noteCount: sum('noteCount'),
      // 위에서부터 세 줄(매출액 높은 순)이 차지하는 몫
      top3Share: gross > 0 ? list.slice(0, 3).reduce((a, r) => a + r.grossKrw, 0) / gross : null,
    },
  };
}

/** 추천인 순위: 선생님을 추천한 회원마다 추천한 선생님 수 · 그 선생님들의 매출(정산 확정분) · 추천 보상 */
export async function referralRanking(db: SqlExecutor, p: Period, categoryId: string | null) {
  type Row = {
    id: string;
    name: string | null;
    code: string | null;
    subject: string | null;
    referred: number;
    pending: number;
    fresh: number;
    sales: string;
    reward: string;
  };
  const sql = `select u.id, u.display_name as name, u.referral_code as code,
            (select string_agg(c.name, ' · ' order by c.sort_order, c.name) from expert_categories ec join categories c on c.id = ec.category_id where ec.expert_id = u.id) as subject,
            count(*) filter (where ep.status in ('approved', 'suspended'))::int as referred,
            count(*) filter (where ep.status = 'pending')::int as pending,
            count(*) filter (where ep.status in ('approved', 'suspended') and ${inPeriod('ep.referred_at')})::int as fresh,
            coalesce((select sum(st.gross_krw) from settlements st join expert_profiles x on x.user_id = st.expert_id
                       where x.referred_by = u.id and ${REAL_SETTLED} and ${inPeriod('st.confirmed_at')}), 0)::text as sales,
            coalesce((select sum(rr.amount_krw) from referral_rewards rr join settlements st on st.order_id = rr.order_id
                       where rr.referrer_id = u.id and rr.status <> 'cancelled' and ${REAL_SETTLED} and ${inPeriod('st.confirmed_at')}), 0)::text as reward
       from expert_profiles ep
       join users u on u.id = ep.referred_by
      where ep.status in ('pending', 'approved', 'suspended')
        and ($3::uuid is null or exists (select 1 from expert_categories ec where ec.expert_id = u.id and ec.category_id = $3::uuid))
      group by u.id, u.display_name, u.referral_code
      order by count(*) filter (where ep.status in ('approved', 'suspended')) desc, 2`;
  const [{ rows }, years, rewardPct] = await Promise.all([
    db.query<Row>(sql, [...periodRange(p), categoryId]),
    yearsWithData(db),
    getSetting(db, 'referral_reward_pct'),
  ]);
  const list = rows.map((r) => ({ id: r.id, name: r.name, code: r.code, subject: r.subject, referred: r.referred, pending: r.pending, fresh: r.fresh, salesKrw: num(r.sales), rewardKrw: num(r.reward) }));
  const sum = (k: 'referred' | 'pending' | 'fresh' | 'salesKrw' | 'rewardKrw') => list.reduce((a, r) => a + r[k], 0);
  return {
    years,
    rewardPct: Number(rewardPct ?? 0) || null,
    rows: list,
    total: { referred: sum('referred'), pending: sum('pending'), fresh: sum('fresh'), salesKrw: sum('salesKrw'), rewardKrw: sum('rewardKrw') },
  };
}

/**
 * 세무 자료 달별 합계(한 해): 정산 확정분의 매출액 · 수수료 · 추천 보상 · 레슨링크 수익과,
 * 그 달에 지급을 마친 자체 정산의 원천징수 · 선생님 지급액. 사업자 선생님은 원천징수하지 않은 지급으로 따로 센다.
 */
export async function taxMonths(db: SqlExecutor, year: number) {
  const key = (col: string) => `to_char(${col} ${KST}, 'YYYY-MM')`;
  const range = periodRange({ year, month: null });
  const [years, settled, rewards, paid] = await Promise.all([
    yearsWithData(db),
    db.query<{ k: string; gross: string; fee: string; held: string; experts: number; n: number }>(
      `select ${key('st.confirmed_at')} as k, sum(st.gross_krw)::text as gross, sum(st.fee_krw)::text as fee,
              coalesce(sum(st.net_krw) filter (where st.status = 'held'), 0)::text as held, count(distinct st.expert_id)::int as experts, count(*)::int as n
         from settlements st where ${REAL_SETTLED} and ${inPeriod('st.confirmed_at')} group by 1`,
      range,
    ),
    db.query<{ k: string; v: string }>(
      `select ${key('st.confirmed_at')} as k, sum(rr.amount_krw)::text as v from referral_rewards rr join settlements st on st.order_id = rr.order_id
        where rr.status <> 'cancelled' and ${REAL_SETTLED} and ${inPeriod('st.confirmed_at')} group by 1`,
      range,
    ),
    db.query<{ k: string; withheld: string; net: string; business: string; people: number }>(
      `select ${key('p.completed_at')} as k, sum(p.withholding_income_krw + p.withholding_local_krw)::text as withheld, sum(p.amount_krw)::text as net,
              coalesce(sum(p.amount_krw) filter (where not p.withheld), 0)::text as business, count(distinct p.expert_id)::int as people
         from payouts p where p.provider = 'bank' and p.status = 'completed' and ${inPeriod('p.completed_at')} group by 1`,
      range,
    ),
  ]);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map((month) => {
    const s = settled.rows.find((r) => r.k === month);
    const p = paid.rows.find((r) => r.k === month);
    const fee = num(s?.fee);
    const reward = num(rewards.rows.find((r) => r.k === month)?.v);
    return {
      month,
      experts: s?.experts ?? 0,
      count: s?.n ?? 0,
      grossKrw: num(s?.gross),
      feeKrw: fee,
      rewardKrw: reward,
      ourKrw: fee - reward,
      heldKrw: num(s?.held),
      withheldKrw: num(p?.withheld),
      paidKrw: num(p?.net),
      businessPaidKrw: num(p?.business),
      paidPeople: p?.people ?? 0,
    };
  });
  return { year, years, months };
}

function intParam(v: string | undefined, min: number, max: number, name: string): number | null {
  if (v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new BadRequest(`${name}이(가) 올바르지 않아요.`);
  return n;
}
function periodOf(q: (k: string) => string | undefined): Period {
  const year = intParam(q('year'), 2000, 2100, 'year');
  const month = intParam(q('month'), 1, 12, 'month');
  if (month !== null && year === null) throw new BadRequest('달을 고르려면 해도 골라 주세요.');
  return { year, month };
}
const kstYear = () => Number(kstDate(Date.now()).slice(0, 4));

export function registerAdminSalesRoutes(app: App, deps: AppDeps) {
  app.get('/admin/stats/trend', async (c) => {
    const by = c.req.query('by') ?? 'month';
    if (by !== 'month' && by !== 'year') throw new BadRequest('by가 올바르지 않아요.');
    return c.json(await salesTrend(deps.db, by, intParam(c.req.query('year'), 2000, 2100, 'year') ?? kstYear()));
  });

  app.get('/admin/sales', async (c) => {
    const q = (k: string) => c.req.query(k);
    const by = q('by') ?? 'teacher';
    if (by !== 'teacher' && by !== 'category') throw new BadRequest('by가 올바르지 않아요.');
    const product = q('product') || null;
    if (product !== null && product !== 'crit' && product !== 'note') throw new BadRequest('product가 올바르지 않아요.');
    const categoryId = q('categoryId') || null;
    if (categoryId !== null && !UUID.test(categoryId)) throw new BadRequest('categoryId가 올바르지 않아요.');
    return c.json(await salesAnalysis(deps.db, { ...periodOf(q), product, genre: q('genre') || null, categoryId }, by));
  });

  app.get('/admin/referral-ranking', async (c) => {
    const q = (k: string) => c.req.query(k);
    const categoryId = q('categoryId') || null;
    if (categoryId !== null && !UUID.test(categoryId)) throw new BadRequest('categoryId가 올바르지 않아요.');
    return c.json(await referralRanking(deps.db, periodOf(q), categoryId));
  });

  app.get('/admin/tax-months', async (c) => c.json(await taxMonths(deps.db, intParam(c.req.query('year'), 2000, 2100, 'year') ?? kstYear())));
}
