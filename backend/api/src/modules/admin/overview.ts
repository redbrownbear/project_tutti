// 어드민 v8 조회 전용 묶음 — 대시보드 보조 숫자 · 정산 월별 묶음 · 통계 요약 · 파일 목록 · 선생님 요약.
// 값을 바꾸지 않는다. /admin/* 미들웨어(관리자 확인) 뒤에서만 등록한다.
import type { App, AppDeps } from '../../lib/context.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { BadRequest, fail, idParam } from '../../lib/http.js';
import { batchKeySql, batchWhereSql, getSettlementCycle } from '../../lib/settlementCycle.js';
import type { SettlementCycle } from '../../lib/settlementCycle.js';
import { ORDER_VIEWS } from './orders.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const WEEK = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const KST = `at time zone 'Asia/Seoul'`;
const MONTH_START = `(date_trunc('month', now() ${KST}) ${KST})`;
const KIND_OF = `coalesce(o.service_snapshot->>'kind', 'crit')`;
/** 실제 돈이 오간 결제만(테스트 결제 제외) */
const REAL_PAID = `p.status in ('done', 'canceled', 'partial_canceled') and p.provider <> 'test'`;

async function count(db: SqlExecutor, sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: string | number }>(sql, params)).rows[0]?.n ?? 0);
}

/** 대시보드 v8에서 더 쓰는 숫자와 목록. 기존 /admin/dashboard 응답에 더한다 */
export async function dashboardExtras(db: SqlExecutor) {
  const orders = (where: string) => count(db, `select count(*) as n from orders o where ${where}`);
  const paidMonthKrw = await count(db, `select coalesce(sum(p.amount_krw), 0) as n from payments p where ${REAL_PAID} and p.approved_at >= ${MONTH_START}`);
  const critToday = await orders(`${KIND_OF} = 'crit' and o.paid_at >= (date_trunc('day', now() ${KST}) ${KST})`);
  const activeCrit = await orders(`${KIND_OF} = 'crit' and ${ORDER_VIEWS.active}`);
  const urgent = await orders(`${ORDER_VIEWS.urgent} and o.due_at >= now()`);
  const expiredMonth = await count(db, `select count(distinct n.order_id) as n from expert_no_responses n where n.created_at >= ${MONTH_START}`);
  const disputes = await count(db, `select count(*) as n from reports where target_type = 'order' and status in ('open', 'reviewing')`);
  const fixLate = await orders(ORDER_VIEWS.fix_late);
  const scoreMissing = await orders(`${ORDER_VIEWS.score_missing} and o.status = 'feedback_completed'`);
  const pendingAnonymity = await count(db, `select count(*) as n from expert_profiles where anon_status = 'pending'`);
  const pendingCareerLines = await count(db, `select count(*) as n from expert_profiles where career_line is not null and career_line_status = 'pending'`);
  const pendingCandidates = await count(db, `select count(*) as n from schedule_candidates where status = 'pending'`);
  // 가장 먼저 지급할 정산 묶음(달 정산은 확정된 달, 주 정산은 확정된 주)
  const cycle = await getSettlementCycle(db);
  const payout = (
    await db.query<{ month: string; net: string; pay_at: string | null }>(
      `select ${batchKeySql(cycle, 'st.confirmed_at')} as month, sum(st.net_krw)::text as net, min(st.payable_at)::text as pay_at
         from settlements st where st.status in ('pending', 'payable', 'processing') and not st.is_test
        group by 1 order by 1 limit 1`,
    )
  ).rows[0];
  const soon = (
    await db.query<{ id: string; status: string; due_at: string | null; title: string | null; expert: string | null }>(
      `select o.id, o.status, o.due_at::text, e.display_name as expert,
              coalesce((select nullif(concat_ws(' ', s.piece_title, s.movement), '') from submissions s where s.order_id = o.id order by s.seq desc limit 1), o.service_snapshot->>'title') as title
         from orders o join users e on e.id = o.expert_id
        where ${ORDER_VIEWS.urgent} order by o.due_at limit 8`,
    )
  ).rows;
  return {
    paidMonthKrw,
    critToday,
    activeCrit,
    urgent,
    expiredMonth,
    disputes,
    fixLate,
    scoreMissing,
    pendingAnonymity,
    pendingCareerLines,
    pendingCandidates,
    nextPayout: payout ? { month: payout.month, netKrw: Number(payout.net), payAt: payout.pay_at } : null,
    urgentOrders: soon.map((o) => ({ id: o.id, status: o.status, dueAt: o.due_at, title: o.title, expertName: o.expert })),
  };
}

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
            min(st.payable_at)::text as pay_at
       from settlements st where st.status <> 'cancelled' and not st.is_test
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
    payAt: r.pay_at as string | null,
  }));
}

/** 한 묶음(달 YYYY-MM 또는 주 YYYY-MM-DD)의 선생님별 명세와 상품별 구성 */
export async function settlementBatch(db: SqlExecutor, month: string) {
  const where = `${batchWhereSql(month, 'st.confirmed_at', 1)} and st.status <> 'cancelled' and not st.is_test`;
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
      `select ${KIND_OF} as kind, count(*)::int as n, sum(st.gross_krw)::text as gross, sum(st.fee_krw)::text as fee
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

/** 통계 요약(기간 = 한국 날짜, 양 끝 포함). 분모가 0이면 null로 두고 화면에서 「-」로 보인다 */
export async function statsSummary(db: SqlExecutor, from: string, to: string) {
  const between = (col: string) => `(${col} ${KST})::date between $1::date and $2::date`;
  const p = [from, to];
  const r = (
    await db.query<Record<string, string | null>>(
      `select
         (select coalesce(sum(p.amount_krw), 0) from payments p where ${REAL_PAID} and ${between('p.approved_at')})::text as paid,
         (select coalesce(sum(p.canceled_krw), 0) from payments p join orders o on o.id = p.order_id
           where ${REAL_PAID} and o.refunded_at is not null and ${between('o.refunded_at')})::text as refunded,
         (select coalesce(sum(st.fee_krw), 0) from settlements st where st.status <> 'cancelled' and not st.is_test and ${between('st.confirmed_at')})::text as fee,
         (select avg(extract(epoch from o.delivered_at - o.review_started_at) / 86400) from orders o
           where ${KIND_OF} = 'crit' and o.review_started_at is not null and ${between('o.delivered_at')})::text as reply_days,
         (select count(*) from orders o where ${KIND_OF} = 'crit' and ${between('o.paid_at')})::text as received,
         (select count(*) from orders o where ${KIND_OF} = 'crit' and ${between('o.paid_at')} and ${ORDER_VIEWS.expired})::text as expired,
         (select count(*) from orders o where ${KIND_OF} = 'crit' and ${between('o.completed_at')})::text as confirmed,
         (select count(*) from orders o where ${KIND_OF} = 'crit' and ${between('o.completed_at')}
            and exists (select 1 from orders x where x.buyer_id = o.buyer_id and x.id <> o.id and x.paid_at > o.completed_at and x.paid_at <= o.completed_at + interval '60 days'))::text as again`,
      p,
    )
  ).rows[0]!;
  const byCategory = (
    await db.query<{ name: string; n: number }>(
      `select c.name, count(*)::int as n from orders o join expert_services s on s.id = o.service_id join categories c on c.id = s.category_id
        where ${KIND_OF} = 'crit' and ${between('o.paid_at')} group by c.name order by 2 desc, 1 limit 12`,
      p,
    )
  ).rows;
  const byProvider = (
    await db.query<{ provider: string; n: number }>(
      `select case when u.firebase_uid like 'kakao:%' then 'kakao' when u.firebase_uid like 'naver:%' then 'naver' else 'firebase' end as provider, count(*)::int as n
         from users u where ${between('u.created_at')} group by 1 order by 2 desc`,
      p,
    )
  ).rows;
  const num = (v: string | null | undefined) => Number(v ?? 0);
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
    byCategory: byCategory.map((x) => ({ name: x.name, count: x.n })),
    byProvider: byProvider.map((x) => ({ provider: x.provider, count: x.n })),
  };
}

/** 화면의 종류 이름 → 저장된 용도 · 형식 */
const FILE_KINDS = {
  video: `m.purpose = 'submission' and m.file_type = 'video'`,
  audio: `m.purpose in ('submission', 'voice_feedback') and m.file_type = 'audio'`,
  score: `m.purpose = 'submission' and m.file_type in ('document', 'image')`,
  comment: `m.purpose = 'feedback_page'`,
  market: `m.purpose in ('note_page', 'note_preview', 'note_pdf')`,
} as const;
type FileKind = keyof typeof FILE_KINDS;
const FILE_KIND_SQL = `case ${Object.entries(FILE_KINDS).map(([k, w]) => `when ${w} then '${k}'`).join(' ')} else 'other' end`;
/** 저장소에 남아 있는 파일 */
const STORED = `m.status in ('uploaded', 'expired', 'delete_failed')`;

/** 저장소 사용량과 최근 파일. 파일 주소 · 저장 경로는 내보내지 않는다 */
export async function filesOverview(db: SqlExecutor, opts: { kind?: FileKind | undefined; expired?: boolean; offset: number }) {
  const usage = (
    await db.query<{ kind: string; n: number; bytes: string }>(`select ${FILE_KIND_SQL} as kind, count(*)::int as n, sum(m.file_size)::text as bytes from media_files m where ${STORED} group by 1`)
  ).rows;
  const expired = await count(db, `select count(*) as n from media_files m where ${STORED} and m.expires_at < now()`);
  const where: string[] = [STORED];
  if (opts.kind) where.push(`(${FILE_KINDS[opts.kind]})`);
  if (opts.expired) where.push('m.expires_at < now()');
  const rows = (
    await db.query<Record<string, string | number | boolean | null>>(
      `select m.id, ${FILE_KIND_SQL} as kind, m.file_type, m.file_size::text as bytes, m.duration_ms, m.status, m.created_at::text as at, m.expires_at::text as expires_at,
              (m.expires_at < now()) as past, u.display_name as owner, exists (select 1 from expert_profiles p where p.user_id = u.id) as by_expert,
              coalesce((select s.order_id from submissions s where s.media_file_id = m.id or s.score_file_id = m.id limit 1),
                       (select s.order_id from comments c join submissions s on s.id = c.submission_id where c.attachment_file_id = m.id or c.voice_file_id = m.id limit 1))::text as order_id
         from media_files m left join users u on u.id = m.owner_id
        where ${where.join(' and ')} order by m.created_at desc, m.id desc limit 101 offset $1`,
      [opts.offset],
    )
  ).rows;
  return {
    usage: usage.map((u) => ({ kind: u.kind, count: u.n, bytes: Number(u.bytes) })),
    expired,
    files: rows.slice(0, 100).map((r) => ({
      id: r.id as string,
      kind: r.kind as string,
      type: r.file_type as string,
      bytes: Number(r.bytes),
      durationMs: r.duration_ms as number | null,
      status: r.status as string,
      createdAt: r.at as string,
      expiresAt: r.expires_at as string | null,
      past: Boolean(r.past),
      ownerName: r.owner as string | null,
      byExpert: Boolean(r.by_expert),
      orderId: r.order_id as string | null,
    })),
    nextOffset: rows.length > 100 ? opts.offset + 100 : null,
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
              where o.expert_id = x.id and ${KIND_OF} = 'crit' and o.review_started_at is not null and o.delivered_at is not null)::text as reply,
            (select coalesce(sum(st.net_krw), 0) from settlements st where st.expert_id = x.id and st.status <> 'cancelled' and not st.is_test)::text as net
       from unnest($1::uuid[]) as x(id)`,
    [ids],
  );
  const one = (v: string | null) => (v == null ? null : Math.round(Number(v) * 10) / 10);
  return new Map(rows.map((r) => [r.id, { stars: one(r.stars), reviews: r.reviews, replyDays: one(r.reply), netKrw: Number(r.net) }]));
}

/** 선생님 상세의 가격 · 정산 계좌(가린 번호) · 월별 정산 · 리뷰 */
export async function expertSummary(db: SqlExecutor, id: string) {
  const profile = (
    await db.query<{ career_line: string | null; career_line_status: string | null; anon_status: string | null; intake_paused: boolean; weekly_limit: number | null }>(
      'select career_line, career_line_status, anon_status, intake_paused, weekly_limit from expert_profiles where user_id = $1',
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
  const notesOnSale = await count(db, `select count(*) as n from comment_notes where expert_id = $1 and status = 'on_sale'`, [id]);
  return {
    careerLine: profile.career_line,
    careerLineStatus: profile.career_line_status,
    anonStatus: profile.anon_status,
    intakePaused: profile.intake_paused,
    weeklyLimit: profile.weekly_limit,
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

  app.get('/admin/stats/summary', async (c) => {
    const from = c.req.query('from') ?? '';
    const to = c.req.query('to') ?? '';
    if (!DATE.test(from) || !DATE.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw new BadRequest('날짜는 YYYY-MM-DD로 보내 주세요.');
    if (from > to) throw new BadRequest('시작일이 끝나는 날보다 늦어요.');
    return c.json(await statsSummary(deps.db, from, to));
  });

  app.get('/admin/media', async (c) => {
    const kind = c.req.query('kind') || undefined;
    if (kind && !Object.hasOwn(FILE_KINDS, kind)) throw new BadRequest('kind가 올바르지 않아요.');
    const offset = Number.parseInt(c.req.query('offset') ?? '0', 10);
    if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new BadRequest('offset이 올바르지 않아요.');
    return c.json(await filesOverview(deps.db, { kind: kind as FileKind | undefined, expired: c.req.query('expired') === '1', offset }));
  });

  app.get('/admin/experts/:id/summary', async (c) => {
    const id = idParam(c, '선생님이 없어요.');
    const s = await expertSummary(deps.db, id);
    return s ? c.json(s) : fail(c, 404, 'not_found', '선생님이 없어요.');
  });
}
