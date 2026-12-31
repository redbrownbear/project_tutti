// 관리자 통계: 날마다 · 기간 요약. 조회 전용. 날짜는 모두 한국 시간이고 양 끝을 포함한다.
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { BadRequest } from '../../lib/http.js';
import { DAY_MS, isYmd, kstDate } from '../../lib/kst.js';
import { inKstDays, KST, orderKindSql, REAL_PAID, REAL_SETTLED } from '../../lib/sql.js';
import { critDraftSql } from '../orders/orderStates.js';
import { ORDER_VIEWS } from './orders.js';

const CRIT = `${orderKindSql('o.')} = 'crit'`;
const between = (col: string) => inKstDays(col, '$1::date', '$2::date');
const num = (v: string | null | undefined) => Number(v ?? 0);

const MAX_DAYS = 366;

/** 하루 한 줄: 주문 · 결제 · 환불 · 가입 · 완료. 표마다 기간 안을 한 번 훑어 날짜로 묶은 뒤 날짜 목록에 붙인다 */
export async function dailyStats(db: SqlExecutor, from: string, to: string) {
  const day = (col: string) => `(${col} ${KST})::date`;
  const { rows } = await db.query<{ day: string; orders: number; paid_krw: string; refunded_krw: string; signups: number; completed: number }>(
    `with ordered as (
       select ${day('o.created_at')} as day, count(*)::int as n from orders o where ${between('o.created_at')} and not ${critDraftSql('o.')} group by 1
     ), paid as (
       select ${day('p.approved_at')} as day, sum(p.amount_krw) as krw from payments p where ${REAL_PAID} and ${between('p.approved_at')} group by 1
     ), refunded as (
       select ${day('o.refunded_at')} as day, sum(o.amount_krw) as krw from orders o where o.status = 'refunded' and ${between('o.refunded_at')}
          and not exists (select 1 from payments tp where tp.order_id = o.id and tp.provider = 'test') group by 1
     ), joined as (
       select ${day('u.created_at')} as day, count(*)::int as n from users u where ${between('u.created_at')} group by 1
     ), completed as (
       select ${day('o.completed_at')} as day, count(*)::int as n from orders o where o.status = 'completed' and ${between('o.completed_at')} group by 1
     )
     select d::date::text as day, coalesce(ordered.n, 0) as orders, coalesce(paid.krw, 0)::text as paid_krw, coalesce(refunded.krw, 0)::text as refunded_krw,
            coalesce(joined.n, 0) as signups, coalesce(completed.n, 0) as completed
       from generate_series($1::date, $2::date, interval '1 day') d
       left join ordered on ordered.day = d::date
       left join paid on paid.day = d::date
       left join refunded on refunded.day = d::date
       left join joined on joined.day = d::date
       left join completed on completed.day = d::date
      order by d`,
    [from, to],
  );
  return rows.map((r) => ({ day: r.day, orders: r.orders, paidKrw: Number(r.paid_krw), refundedKrw: Number(r.refunded_krw), signups: r.signups, completed: r.completed }));
}

/** 통계 요약. 분모가 0이면 null로 두고 화면에서 「-」로 보인다 */
export async function statsSummary(db: SqlExecutor, from: string, to: string) {
  const p = [from, to];
  const [totals, byCategory, byProvider] = await Promise.all([
    db.query<Record<string, string | null>>(
      `select
         (select sum(p.amount_krw) from payments p where ${REAL_PAID} and ${between('p.approved_at')})::text as paid,
         (select sum(p.canceled_krw) from payments p join orders o on o.id = p.order_id
           where ${REAL_PAID} and ${between('o.refunded_at')})::text as refunded,
         (select sum(st.fee_krw) from settlements st where ${REAL_SETTLED} and ${between('st.confirmed_at')})::text as fee,
         (select avg(extract(epoch from o.delivered_at - o.review_started_at) / 86400) from orders o
           where ${CRIT} and o.review_started_at is not null and ${between('o.delivered_at')})::text as reply_days,
         (select count(*) from orders o where ${CRIT} and ${between('o.paid_at')})::text as received,
         (select count(*) from orders o where ${CRIT} and ${between('o.paid_at')} and ${ORDER_VIEWS.expired})::text as expired,
         (select count(*) from orders o where ${CRIT} and ${between('o.completed_at')})::text as confirmed,
         (select count(*) from orders o where ${CRIT} and ${between('o.completed_at')}
            and exists (select 1 from orders x where x.buyer_id = o.buyer_id and x.id <> o.id and x.paid_at > o.completed_at and x.paid_at <= o.completed_at + interval '60 days'))::text as again`,
      p,
    ),
    db.query<{ name: string; n: number }>(
      `select c.name, count(*)::int as n from orders o join expert_services s on s.id = o.service_id join categories c on c.id = s.category_id
        where ${CRIT} and ${between('o.paid_at')} group by c.name order by 2 desc, 1 limit 12`,
      p,
    ),
    db.query<{ provider: string; n: number }>(
      `select case when u.firebase_uid like 'kakao:%' then 'kakao' when u.firebase_uid like 'naver:%' then 'naver' else 'firebase' end as provider, count(*)::int as n
         from users u where ${between('u.created_at')} group by 1 order by 2 desc`,
      p,
    ),
  ]);
  const r = totals.rows[0]!;
  return {
    from,
    to,
    netSalesKrw: num(r.paid) - num(r.refunded),
    feeKrw: num(r.fee),
    avgReplyDays: r.reply_days == null ? null : Math.round(Number(r.reply_days) * 10) / 10,
    received: num(r.received),
    expired: num(r.expired),
    expiredRate: num(r.received) ? num(r.expired) / num(r.received) : null,
    confirmed: num(r.confirmed),
    reorderRate: num(r.confirmed) ? num(r.again) / num(r.confirmed) : null,
    byCategory: byCategory.rows.map((x) => ({ name: x.name, count: x.n })),
    byProvider: byProvider.rows.map((x) => ({ provider: x.provider, count: x.n })),
  };
}

/** 날짜 확인. 끝을 비우면 오늘, 시작을 비우면 오늘부터 29일 전 */
function daysOf(from: string | undefined, to: string | undefined): { from: string; to: string } {
  if ((from && !isYmd(from)) || (to && !isYmd(to))) throw new BadRequest('날짜는 YYYY-MM-DD로 보내 주세요.');
  if (from && to && from > to) throw new BadRequest('시작일이 끝나는 날보다 늦어요.'); // QA L-19
  const now = Date.now();
  return { from: from || kstDate(now - 29 * DAY_MS), to: to || kstDate(now) };
}

export function registerAdminStatsRoutes(app: App, deps: AppDeps) {
  app.get('/admin/stats', async (c) => {
    const { from, to } = daysOf(c.req.query('from'), c.req.query('to'));
    if ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1 > MAX_DAYS) throw new BadRequest('기간은 1년 안으로 골라 주세요.');
    return c.json({ days: await dailyStats(deps.db, from, to) });
  });

  app.get('/admin/stats/summary', async (c) => {
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (!from || !to) throw new BadRequest('날짜는 YYYY-MM-DD로 보내 주세요.');
    const days = daysOf(from, to);
    return c.json(await statsSummary(deps.db, days.from, days.to));
  });
}
