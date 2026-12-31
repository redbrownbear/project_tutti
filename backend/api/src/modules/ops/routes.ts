// 운영 기능 — 오픈 알림 신청 · 일정(공개 · 내 목표 일정) · 관리자의 분야 · 일정 · 운영 기록.
import { z } from 'zod';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { audit } from '../../lib/audit.js';
import type { App, AppDeps } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { BadRequest, fail, idParam, readBody, UUID } from '../../lib/http.js';
import { YMD } from '../../lib/kst.js';
import { KST_TODAY } from '../../lib/sql.js';
import { requireUser } from '../auth/middleware.js';
import { requestGoal } from '../submissions/requestGoal.js';

const SCHEDULE_KINDS = ['competition', 'admission', 'audition', 'other'] as const;
const SCHEDULE_SCOPES = ['international', 'domestic'] as const;

type ScheduleRow = {
  id: string;
  category_id: string | null;
  category_name: string | null;
  kind: (typeof SCHEDULE_KINDS)[number];
  scope: (typeof SCHEDULE_SCOPES)[number] | null;
  title: string;
  starts_on: string;
  ends_on: string | null;
  apply_ends_on: string | null;
  place: string | null;
  url: string | null;
  note: string | null;
  is_estimate: boolean;
  video_screening: boolean;
  is_active: boolean;
};
const SCHEDULE_SELECT = `select s.id, s.category_id, c.name as category_name, s.kind, s.scope, s.title, s.starts_on::text, s.ends_on::text,
       s.apply_ends_on::text, s.place, s.url, s.note, s.is_estimate, s.video_screening, s.is_active
  from schedules s left join categories c on c.id = s.category_id`;
const toSchedule = (r: ScheduleRow) => ({
  id: r.id,
  categoryId: r.category_id,
  categoryName: r.category_name,
  kind: r.kind,
  scope: r.scope,
  title: r.title,
  startsOn: r.starts_on,
  endsOn: r.ends_on,
  applyEndsOn: r.apply_ends_on,
  place: r.place,
  url: r.url,
  note: r.note,
  isEstimate: r.is_estimate,
  videoScreening: r.video_screening,
  isActive: r.is_active,
});

const phoneBody = z.object({ phone: z.string().trim().transform((s) => s.replace(/[^0-9]/g, '')).pipe(z.string().regex(/^01[0-9]{8,9}$/, '휴대폰 번호를 확인해 주세요.')) }).strict();
const scheduleBody = z
  .object({
    categoryId: z.string().regex(UUID).nullable().optional(),
    kind: z.enum(SCHEDULE_KINDS),
    /** 콩쿠르의 국제 · 국내. 다른 종류는 비운다 */
    scope: z.enum(SCHEDULE_SCOPES).nullable().optional(),
    title: z.string().trim().min(1).max(200),
    startsOn: z.string().regex(YMD),
    endsOn: z.string().regex(YMD).nullable().optional(),
    applyEndsOn: z.string().regex(YMD).nullable().optional(),
    place: z.string().trim().max(200).nullable().optional(),
    url: z.string().trim().max(500).regex(/^https?:\/\//).nullable().optional(),
    note: z.string().trim().max(1000).nullable().optional(),
    /** 올해 공지 전이라 작년 날짜로 적은 일정 */
    isEstimate: z.boolean().optional(),
    /** 영상으로 심사하는 일정 */
    videoScreening: z.boolean().optional(),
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
    return c.json({ schedules: rows.map(toSchedule), goal: await requestGoal(deps.db, c.get('user').id) });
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
  app.get('/admin/schedules', async (c) => c.json({ schedules: await listSchedules(deps.db, { all: true, from: c.req.query('from') && YMD.test(c.req.query('from')!) ? c.req.query('from') : '2000-01-01' }) }));
  app.post('/admin/schedules', async (c) => {
    const b = await readBody(c, scheduleBody);
    // 끝나는 날이 시작일보다 빠르면 DB 제약에서 500이 나던 것(QA M-11)
    if (b.endsOn && b.endsOn < b.startsOn) throw new BadRequest('끝나는 날이 시작일보다 빨라요.');
    const row = await deps.db.transaction(async (tx) => {
      const s = (await tx.query<{ id: string }>(
        `insert into schedules (category_id, kind, title, starts_on, ends_on, apply_ends_on, place, url, note, is_active, created_by, scope, is_estimate, video_screening)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
        [b.categoryId ?? null, b.kind, b.title, b.startsOn, b.endsOn ?? null, b.applyEndsOn ?? null, b.place ?? null, b.url ?? null, b.note ?? null, b.isActive ?? true, c.get('user').id, b.scope ?? null, b.isEstimate ?? false, b.videoScreening ?? false],
      )).rows[0]!;
      await audit(tx, { actorId: c.get('user').id, action: 'schedule.create', targetType: 'schedule', targetId: s.id, detail: b });
      return s;
    });
    return c.json({ id: row.id }, 201);
  });
  app.patch('/admin/schedules/:id', async (c) => {
    const id = idParam(c, '일정이 없어요.');
    const b = await readBody(c, scheduleBody.partial());
    const cols: [keyof typeof b, string][] = [
      ['categoryId', 'category_id'],
      ['kind', 'kind'],
      ['scope', 'scope'],
      ['title', 'title'],
      ['startsOn', 'starts_on'],
      ['endsOn', 'ends_on'],
      ['applyEndsOn', 'apply_ends_on'],
      ['place', 'place'],
      ['url', 'url'],
      ['note', 'note'],
      ['isEstimate', 'is_estimate'],
      ['videoScreening', 'video_screening'],
      ['isActive', 'is_active'],
    ];
    const params: unknown[] = [id];
    const sets = cols.filter(([k]) => b[k] !== undefined).map(([k, col]) => (params.push(b[k]), `${col} = $${params.length}`));
    if (!sets.length) throw new BadRequest('바꿀 값이 없어요.');
    const r = await deps.db.transaction(async (tx) => {
      const updated = await tx.query(`update schedules set ${sets.join(', ')} where id = $1 returning id`, params);
      if (updated.rows.length) await audit(tx, { actorId: c.get('user').id, action: 'schedule.update', targetType: 'schedule', targetId: id, detail: b });
      return updated;
    }).catch((err: { code?: string }) => {
      if (err?.code === '23514') throw new BadRequest('끝나는 날이 시작일보다 빨라요.');
      throw err;
    });
    if (!r.rows.length) return fail(c, 404, 'not_found', '일정이 없어요.');
    return c.json({ ok: true });
  });

  // QA L-3: 일정 지우기(수강생이 담아 둔 것도 함께 빠진다)
  app.delete('/admin/schedules/:id', async (c) => {
    const id = idParam(c, '일정이 없어요.');
    const r = await deps.db.transaction(async (tx) => {
      const gone = await tx.query<{ title: string; starts_on: string }>('delete from schedules where id = $1 returning title, starts_on::text', [id]);
      if (gone.rows[0]) await audit(tx, { actorId: c.get('user').id, action: 'schedule.delete', targetType: 'schedule', targetId: id, detail: { title: gone.rows[0].title, startsOn: gone.rows[0].starts_on } });
      return gone;
    });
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
}
