// 운영 기능 — 오픈 알림 신청 · 일정(공개 · 내 목표 일정) · 관리자 대시보드 · 통계 · 분야 · 일정 · 운영 기록 · 파일 삭제 실패.
import { z } from 'zod';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { App, AppDeps } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { BadRequest, fail, idParam, readBody, UUID } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { dashboardExtras } from '../admin/overview.js';
import { audit } from '../experts/review.js';
import { critDraftSql } from '../orders/orderStates.js';

const KST_TODAY = `(now() at time zone 'Asia/Seoul')::date`;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SCHEDULE_KINDS = ['competition', 'admission', 'audition', 'other'] as const;

type ScheduleRow = {
  id: string;
  category_id: string | null;
  category_name: string | null;
  kind: (typeof SCHEDULE_KINDS)[number];
  title: string;
  starts_on: string;
  ends_on: string | null;
  apply_ends_on: string | null;
  place: string | null;
  url: string | null;
  note: string | null;
  is_active: boolean;
};
const SCHEDULE_SELECT = `select s.id, s.category_id, c.name as category_name, s.kind, s.title, s.starts_on::text, s.ends_on::text,
       s.apply_ends_on::text, s.place, s.url, s.note, s.is_active
  from schedules s left join categories c on c.id = s.category_id`;
const toSchedule = (r: ScheduleRow) => ({
  id: r.id,
  categoryId: r.category_id,
  categoryName: r.category_name,
  kind: r.kind,
  title: r.title,
  startsOn: r.starts_on,
  endsOn: r.ends_on,
  applyEndsOn: r.apply_ends_on,
  place: r.place,
  url: r.url,
  note: r.note,
  isActive: r.is_active,
});

const phoneBody = z.object({ phone: z.string().trim().transform((s) => s.replace(/[^0-9]/g, '')).pipe(z.string().regex(/^01[0-9]{8,9}$/, '휴대폰 번호를 확인해 주세요.')) }).strict();
const scheduleBody = z
  .object({
    categoryId: z.string().regex(UUID).nullable().optional(),
    kind: z.enum(SCHEDULE_KINDS),
    title: z.string().trim().min(1).max(200),
    startsOn: z.string().regex(DATE),
    endsOn: z.string().regex(DATE).nullable().optional(),
    applyEndsOn: z.string().regex(DATE).nullable().optional(),
    place: z.string().trim().max(200).nullable().optional(),
    url: z.string().trim().max(500).regex(/^https?:\/\//).nullable().optional(),
    note: z.string().trim().max(1000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
const categoryBody = z
  .object({
    parentId: z.string().regex(UUID).nullable().optional(),
    slug: z.string().trim().regex(/^[a-z0-9-]{1,50}$/),
    name: z.string().trim().min(1).max(50),
    mediaTypes: z.array(z.enum(['audio', 'video', 'image', 'document', 'other'])).max(5).optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
    isOpen: z.boolean().optional(),
    isActive: z.boolean().optional(),
    genre: z.enum(['classical', 'popular', 'gugak']).nullable().optional(),
  })
  .strict();

async function listSchedules(db: SqlExecutor, opts: { categoryId?: string | undefined; from?: string | undefined; all?: boolean }) {
  const params: unknown[] = [];
  const where: string[] = [];
  if (!opts.all) where.push('s.is_active');
  if (opts.categoryId) {
    params.push(opts.categoryId);
    where.push(`(s.category_id = $${params.length} or s.category_id in (select id from categories where parent_id = $${params.length}) or s.category_id is null)`);
  }
  params.push(opts.from ?? null);
  where.push(`coalesce(s.ends_on, s.starts_on) >= coalesce($${params.length}::date, ${KST_TODAY})`);
  const { rows } = await db.query<ScheduleRow>(`${SCHEDULE_SELECT} where ${where.join(' and ')} order by s.starts_on, s.title limit 300`, params);
  return rows.map(toSchedule);
}

/** 사용자: 오픈 알림 · 일정 · 내 목표 일정. registerMeRoutes 다음에 등록한다(/me/* 로그인 미들웨어). */
export function registerOpsRoutes(app: App, deps: AppDeps) {
  app.get('/schedules', async (c) => {
    const categoryId = c.req.query('categoryId');
    if (categoryId && !UUID.test(categoryId)) throw new BadRequest('categoryId가 올바르지 않아요.');
    return c.json({ schedules: await listSchedules(deps.db, { categoryId }) });
  });

  app.post('/categories/:id/notify-open', requireUser(deps), async (c) => {
    const id = idParam(c, '분야가 없어요.');
    const { phone } = await readBody(c, phoneBody);
    const cat = (await deps.db.query<{ is_open: boolean }>('select is_open from categories where id = $1 and is_active', [id])).rows[0];
    if (!cat) return fail(c, 404, 'not_found', '분야가 없어요.');
    if (cat.is_open) return fail(c, 409, 'category.open', '이미 열린 분야예요.');
    await deps.db.query(
      `insert into open_waitlist (category_id, user_id, phone) values ($1, $2, $3)
       on conflict (category_id, phone) do update set user_id = excluded.user_id`,
      [id, c.get('user').id, phone],
    );
    return c.json({ ok: true }, 201);
  });

  app.get('/me/schedules', async (c) => {
    const { rows } = await deps.db.query<ScheduleRow>(
      `${SCHEDULE_SELECT} join schedule_follows f on f.schedule_id = s.id where f.user_id = $1 and s.is_active order by s.starts_on`,
      [c.get('user').id],
    );
    return c.json({ schedules: rows.map(toSchedule) });
  });
  app.put('/me/schedules/:id', async (c) => {
    const id = idParam(c, '일정이 없어요.');
    const r = await deps.db.query(
      `insert into schedule_follows (user_id, schedule_id) select $1, id from schedules where id = $2 and is_active
       on conflict do nothing returning schedule_id`,
      [c.get('user').id, id],
    );
    if (!r.rows.length) {
      const exists = (await deps.db.query('select 1 from schedules where id = $1 and is_active', [id])).rows.length;
      if (!exists) return fail(c, 404, 'not_found', '일정이 없어요.');
    }
    return c.json({ ok: true });
  });
  app.delete('/me/schedules/:id', async (c) => {
    await deps.db.query('delete from schedule_follows where user_id = $1 and schedule_id = $2', [c.get('user').id, idParam(c, '일정이 없어요.')]);
    return c.json({ ok: true });
  });
}

/** 관리자 운영 메뉴. /admin/* 미들웨어 뒤에서 등록한다. */
export function registerAdminOpsRoutes(app: App, deps: AppDeps) {
  const one = async (sql: string, params: unknown[] = []) => Number((await deps.db.query<{ n: string | number }>(sql, params)).rows[0]?.n ?? 0);

  app.get('/admin/dashboard', async (c) => {
    const today = `o.created_at >= (${KST_TODAY})::timestamp at time zone 'Asia/Seoul'`;
    const [ordersToday, paidToday, overdue, refunds, reports, inquiries, experts, docs, media, notes, payable, deleteFailed] = await Promise.all([
      one(`select count(*) as n from orders o where ${today} and not ${critDraftSql('o.')}`),
      // 통계와 같은 기준(오늘 승인된 결제, 뒤에 환불돼도 포함 · 테스트 결제 제외, QA L-1)
      one(`select coalesce(sum(p.amount_krw), 0) as n from payments p where p.status in ('done', 'canceled', 'partial_canceled') and p.provider <> 'test' and p.approved_at >= (${KST_TODAY})::timestamp at time zone 'Asia/Seoul'`),
      one(`select count(*) as n from orders o where o.status in ('submitted', 'in_review') and o.due_at < now()`),
      one(`select count(*) as n from orders o where o.status = 'refund_requested'`),
      one(`select count(*) as n from reports where status in ('open', 'reviewing')`),
      one(`select count(*) as n from inquiries where status = 'open'`),
      one(`select count(*) as n from expert_profiles where status = 'pending'`),
      one(`select count(*) as n from expert_documents where status = 'pending'`),
      one(`select count(*) as n from expert_media where status = 'pending'`),
      one(`select count(*) as n from comment_notes where status = 'pending'`),
      one(`select coalesce(sum(net_krw), 0) as n from settlements where status = 'payable' and not is_test`),
      one(`select count(*) as n from media_files where status = 'delete_failed'`),
    ]);
    return c.json({ ordersToday, paidTodayKrw: paidToday, overdue, refundRequested: refunds, openReports: reports, openInquiries: inquiries, pendingExperts: experts, pendingDocuments: docs, pendingMedia: media, pendingNotes: notes, payableKrw: payable, deleteFailed, ...(await dashboardExtras(deps.db)) });
  });

  app.get('/admin/stats', async (c) => {
    const from = c.req.query('from');
    const to = c.req.query('to');
    if ((from && !DATE.test(from)) || (to && !DATE.test(to))) throw new BadRequest('날짜는 YYYY-MM-DD로 보내 주세요.');
    if (from && to && from > to) throw new BadRequest('시작일이 끝나는 날보다 늦어요.'); // QA L-19
    const { rows } = await deps.db.query<{ day: string; orders: number; paid_krw: string; refunded_krw: string; signups: number; completed: number }>(
      `with days as (
         select d::date as day from generate_series(coalesce($1::date, ${KST_TODAY} - 29), coalesce($2::date, ${KST_TODAY}), interval '1 day') d
       )
       select days.day::text,
              (select count(*)::int from orders o where (o.created_at at time zone 'Asia/Seoul')::date = days.day and not ${critDraftSql('o.')}) as orders,
              (select coalesce(sum(p.amount_krw), 0)::text from payments p where p.status in ('done', 'canceled', 'partial_canceled') and p.provider <> 'test' and (p.approved_at at time zone 'Asia/Seoul')::date = days.day) as paid_krw,
              (select coalesce(sum(o.amount_krw), 0)::text from orders o where o.status = 'refunded' and (o.refunded_at at time zone 'Asia/Seoul')::date = days.day
                and not exists (select 1 from payments tp where tp.order_id = o.id and tp.provider = 'test')) as refunded_krw,
              (select count(*)::int from users u where (u.created_at at time zone 'Asia/Seoul')::date = days.day) as signups,
              (select count(*)::int from orders o where o.status = 'completed' and (o.completed_at at time zone 'Asia/Seoul')::date = days.day) as completed
         from days order by days.day`,
      [from ?? null, to ?? null],
    );
    if (rows.length > 366) throw new BadRequest('기간은 1년 안으로 골라 주세요.');
    return c.json({
      days: rows.map((r) => ({ day: r.day, orders: r.orders, paidKrw: Number(r.paid_krw), refundedKrw: Number(r.refunded_krw), signups: r.signups, completed: r.completed })),
    });
  });

  // 분야
  app.get('/admin/categories', async (c) => {
    const { rows } = await deps.db.query<{ id: string; parent_id: string | null; slug: string; name: string; media_types: string[]; sort_order: number; is_open: boolean; is_active: boolean; genre: string | null; experts: number; waitlist: number }>(
      `select c.id, c.parent_id, c.slug, c.name, c.media_types, c.sort_order, c.is_open, c.is_active, c.genre,
              (select count(*)::int from expert_categories ec where ec.category_id = c.id) as experts,
              (select count(*)::int from open_waitlist w where w.category_id = c.id) as waitlist
         from categories c order by c.sort_order, c.name`,
    );
    return c.json({
      categories: rows.map((r) => ({ id: r.id, parentId: r.parent_id, slug: r.slug, name: r.name, mediaTypes: r.media_types, sortOrder: r.sort_order, isOpen: r.is_open, isActive: r.is_active, genre: r.genre, expertCount: r.experts, waitlistCount: r.waitlist })),
    });
  });
  app.post('/admin/categories', async (c) => {
    const b = await readBody(c, categoryBody);
    const r = await deps.db.transaction(async (tx) => {
      const row = (
        await tx.query<{ id: string }>(
          `insert into categories (parent_id, slug, name, media_types, sort_order, is_open, is_active, genre) values ($1, $2, $3, $4::text[], $5, $6, $7, $8)
           on conflict (slug) do nothing returning id`,
          [b.parentId ?? null, b.slug, b.name, b.mediaTypes ?? ['audio', 'video', 'document'], b.sortOrder ?? 0, b.isOpen ?? true, b.isActive ?? true, b.genre ?? null],
        )
      ).rows[0];
      if (!row) throw new ApiError(409, 'category.exists', '같은 slug의 분야가 있어요.');
      await audit(tx, { actorId: c.get('user').id, action: 'category.create', targetType: 'category', targetId: row.id, detail: b });
      return row;
    });
    return c.json({ id: r.id }, 201);
  });
  app.patch('/admin/categories/:id', async (c) => {
    const id = idParam(c, '분야가 없어요.');
    const b = await readBody(c, categoryBody.omit({ slug: true, parentId: true }).partial());
    const sets: string[] = [];
    const params: unknown[] = [id];
    const put = (col: string, v: unknown, cast = '') => (params.push(v), sets.push(`${col} = $${params.length}${cast}`));
    if (b.name !== undefined) put('name', b.name);
    if (b.mediaTypes !== undefined) put('media_types', b.mediaTypes, '::text[]');
    if (b.sortOrder !== undefined) put('sort_order', b.sortOrder);
    if (b.isOpen !== undefined) put('is_open', b.isOpen);
    if (b.isActive !== undefined) put('is_active', b.isActive);
    if (b.genre !== undefined) put('genre', b.genre);
    if (!sets.length) throw new BadRequest('바꿀 값이 없어요.');
    await deps.db.transaction(async (tx) => {
      const r = await tx.query(`update categories set ${sets.join(', ')} where id = $1 returning id`, params);
      if (!r.rows.length) throw new ApiError(404, 'not_found', '분야가 없어요.');
      await audit(tx, { actorId: c.get('user').id, action: 'category.update', targetType: 'category', targetId: id, detail: b });
    });
    return c.json({ ok: true });
  });
  app.get('/admin/categories/:id/waitlist', async (c) => {
    const id = idParam(c, '분야가 없어요.');
    const { rows } = await deps.db.query<{ phone: string; created_at: string; notified_at: string | null }>(
      'select phone, created_at::text, notified_at::text from open_waitlist where category_id = $1 order by created_at',
      [id],
    );
    return c.json({ waitlist: rows.map((r) => ({ phone: r.phone, createdAt: r.created_at, notifiedAt: r.notified_at })) });
  });

  // 일정
  app.get('/admin/schedules', async (c) => c.json({ schedules: await listSchedules(deps.db, { all: true, from: c.req.query('from') && DATE.test(c.req.query('from')!) ? c.req.query('from') : '2000-01-01' }) }));
  app.post('/admin/schedules', async (c) => {
    const b = await readBody(c, scheduleBody);
    // 끝나는 날이 시작일보다 빠르면 DB 제약에서 500이 나던 것(QA M-11)
    if (b.endsOn && b.endsOn < b.startsOn) throw new BadRequest('끝나는 날이 시작일보다 빨라요.');
    const row = (
      await deps.db.query<{ id: string }>(
        `insert into schedules (category_id, kind, title, starts_on, ends_on, apply_ends_on, place, url, note, is_active, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
        [b.categoryId ?? null, b.kind, b.title, b.startsOn, b.endsOn ?? null, b.applyEndsOn ?? null, b.place ?? null, b.url ?? null, b.note ?? null, b.isActive ?? true, c.get('user').id],
      )
    ).rows[0]!;
    return c.json({ id: row.id }, 201);
  });
  app.patch('/admin/schedules/:id', async (c) => {
    const id = idParam(c, '일정이 없어요.');
    const b = await readBody(c, scheduleBody.partial());
    const cols: [keyof typeof b, string][] = [
      ['categoryId', 'category_id'],
      ['kind', 'kind'],
      ['title', 'title'],
      ['startsOn', 'starts_on'],
      ['endsOn', 'ends_on'],
      ['applyEndsOn', 'apply_ends_on'],
      ['place', 'place'],
      ['url', 'url'],
      ['note', 'note'],
      ['isActive', 'is_active'],
    ];
    const params: unknown[] = [id];
    const sets = cols.filter(([k]) => b[k] !== undefined).map(([k, col]) => (params.push(b[k]), `${col} = $${params.length}`));
    if (!sets.length) throw new BadRequest('바꿀 값이 없어요.');
    const r = await deps.db.query(`update schedules set ${sets.join(', ')} where id = $1 returning id`, params).catch((err: { code?: string }) => {
      if (err?.code === '23514') throw new BadRequest('끝나는 날이 시작일보다 빨라요.');
      throw err;
    });
    if (!r.rows.length) return fail(c, 404, 'not_found', '일정이 없어요.');
    return c.json({ ok: true });
  });

  // QA L-3: 일정 지우기(수강생이 담아 둔 것도 함께 빠진다)
  app.delete('/admin/schedules/:id', async (c) => {
    const id = idParam(c, '일정이 없어요.');
    const r = await deps.db.query('delete from schedules where id = $1 returning id', [id]);
    if (!r.rows.length) return fail(c, 404, 'not_found', '일정이 없어요.');
    return c.json({ ok: true });
  });

  // 운영 기록
  app.get('/admin/audit-logs', async (c) => {
    const before = c.req.query('before');
    if (before && !/^\d+$/.test(before)) throw new BadRequest('before가 올바르지 않아요.');
    const action = c.req.query('action')?.trim() || null;
    const { rows } = await deps.db.query<{ id: string; action: string; target_type: string | null; target_id: string | null; detail: unknown; created_at: string; actor: string | null; actor_email: string | null; actor_id: string | null }>(
      `select l.id::text, l.action, l.target_type, l.target_id, l.detail, l.created_at::text, u.display_name as actor, u.email as actor_email, l.actor_id::text
         from audit_logs l left join users u on u.id = l.actor_id
        where ($1::bigint is null or l.id < $1::bigint) and ($2::text is null or l.action ilike '%' || replace(replace($2, '%', '\\%'), '_', '\\_') || '%')
        order by l.id desc limit 100`,
      [before ?? null, action],
    );
    return c.json({
      logs: rows.map((r) => ({ id: r.id, action: r.action, targetType: r.target_type, targetId: r.target_id, detail: r.detail, createdAt: r.created_at, actor: r.actor ?? r.actor_email, actorId: r.actor_id })),
      nextBefore: rows.length === 100 ? rows[rows.length - 1]!.id : null,
    });
  });

  // 파일 삭제 실패
  app.get('/admin/media/deletion-failures', async (c) => {
    const { rows } = await deps.db.query<{ id: string; purpose: string; storage_path: string; delete_attempts: number; last_delete_error: string | null; expires_at: string | null; owner: string | null }>(
      `select m.id, m.purpose, m.storage_path, m.delete_attempts, m.last_delete_error, m.expires_at::text, u.display_name as owner
         from media_files m left join users u on u.id = m.owner_id where m.status = 'delete_failed' order by m.expires_at limit 200`,
    );
    return c.json({
      files: rows.map((r) => ({ id: r.id, purpose: r.purpose, storagePath: r.storage_path, attempts: r.delete_attempts, lastError: r.last_delete_error, expiresAt: r.expires_at, owner: r.owner })),
    });
  });
  app.post('/admin/media/:id/retry-delete', async (c) => {
    const id = idParam(c, '파일이 없어요.');
    await deps.db.transaction(async (tx) => {
      const r = await tx.query(`update media_files set delete_attempts = 0 where id = $1 and status = 'delete_failed' returning id`, [id]);
      if (!r.rows.length) throw new ApiError(409, 'media.not_failed', '삭제에 실패한 파일이 아니에요.');
      await audit(tx, { actorId: c.get('user').id, action: 'media.retry_delete', targetType: 'media', targetId: id });
    });
    return c.json({ ok: true });
  });
}
