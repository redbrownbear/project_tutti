import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, idParam, readBody, UUID } from '../../lib/http.js';
import { YMD } from '../../lib/kst.js';


const sourceBody = z
  .object({
    name: z.string().trim().min(1).max(200),
    scope: z.enum(['international', 'domestic']),
    country: z.string().trim().max(10).nullable().optional(),
    instruments: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
    url: z.string().trim().max(500).regex(/^https?:\/\//),
    categoryId: z.string().regex(UUID).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

// 승인하면서 날짜 · 제목을 고칠 수 있다(읽은 값이 틀렸을 때)
const approveBody = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    startsOn: z.string().regex(YMD).optional(),
    endsOn: z.string().regex(YMD).nullable().optional(),
    applyEndsOn: z.string().regex(YMD).nullable().optional(),
    categoryId: z.string().regex(UUID).nullable().optional(),
    place: z.string().trim().max(200).nullable().optional(),
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

type SourceRow = {
  id: string; name: string; scope: string; country: string | null; instruments: string[]; url: string;
  category_id: string | null; is_active: boolean; last_checked_at: string | null; last_status: string | null; last_error: string | null;
};
const toSource = (r: SourceRow) => ({
  id: r.id, name: r.name, scope: r.scope, country: r.country, instruments: r.instruments, url: r.url, categoryId: r.category_id,
  isActive: r.is_active, lastCheckedAt: r.last_checked_at, lastStatus: r.last_status, lastError: r.last_error,
});

/** 관리자: 콩쿠르 공식 페이지 목록 · 자동 수집 후보 확인(승인하면 일정으로 올라간다). */
export function registerAdminCompetitionRoutes(app: App, deps: AppDeps) {
  app.get('/admin/competition-sources', async (c) => {
    const { rows } = await deps.db.query<SourceRow>(
      `select id, name, scope, country, instruments, url, category_id, is_active, last_checked_at::text, last_status, last_error
         from competition_sources order by scope, name`,
    );
    return c.json({ sources: rows.map(toSource) });
  });

  app.post('/admin/competition-sources', async (c) => {
    const b = await readBody(c, sourceBody);
    const dup = await deps.db.query('select 1 from competition_sources where url = $1', [b.url]);
    if (dup.rows.length) return fail(c, 409, 'competition.source_exists', '이미 있는 주소예요.');
    const row = (
      await deps.db.query<{ id: string }>(
        `insert into competition_sources (name, scope, country, instruments, url, category_id, is_active)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [b.name, b.scope, b.country ?? null, b.instruments ?? [], b.url, b.categoryId ?? null, b.isActive ?? true],
      )
    ).rows[0]!;
    await audit(deps.db, { actorId: c.get('user').id, action: 'competition_source.create', targetType: 'competition_source', targetId: row.id, detail: b });
    return c.json({ id: row.id }, 201);
  });

  app.patch('/admin/competition-sources/:id', async (c) => {
    const id = idParam(c, '출처가 없어요.');
    const b = await readBody(c, sourceBody.partial());
    const cols: [keyof typeof b, string][] = [
      ['name', 'name'], ['scope', 'scope'], ['country', 'country'], ['instruments', 'instruments'], ['url', 'url'],
      ['categoryId', 'category_id'], ['isActive', 'is_active'],
    ];
    const params: unknown[] = [id];
    const sets = cols.filter(([k]) => b[k] !== undefined).map(([k, col]) => (params.push(b[k]), `${col} = $${params.length}`));
    if (!sets.length) throw new BadRequest('바꿀 값이 없어요.');
    // 주소가 바뀌면 다음 수집에서 바로 다시 읽는다
    if (b.url !== undefined) sets.push('last_hash = null', 'last_checked_at = null');
    const r = await deps.db.query(`update competition_sources set ${sets.join(', ')} where id = $1 returning id`, params);
    if (!r.rows.length) return fail(c, 404, 'not_found', '출처가 없어요.');
    return c.json({ ok: true });
  });

  app.get('/admin/schedule-candidates', async (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!['pending', 'approved', 'dismissed'].includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    const { rows } = await deps.db.query<{
      id: string; source_id: string; source_name: string; title: string; starts_on: string; ends_on: string | null;
      apply_ends_on: string | null; url: string; snippet: string | null; status: string; schedule_id: string | null; created_at: string;
    }>(
      `select k.id, k.source_id, s.name as source_name, k.title, k.starts_on::text, k.ends_on::text, k.apply_ends_on::text,
              k.url, k.snippet, k.status, k.schedule_id, k.created_at::text
         from schedule_candidates k join competition_sources s on s.id = k.source_id
        where k.status = $1 order by k.created_at desc limit 200`,
      [status],
    );
    return c.json({
      candidates: rows.map((r) => ({
        id: r.id, sourceId: r.source_id, sourceName: r.source_name, title: r.title, startsOn: r.starts_on, endsOn: r.ends_on,
        applyEndsOn: r.apply_ends_on, url: r.url, snippet: r.snippet, status: r.status, scheduleId: r.schedule_id, createdAt: r.created_at,
      })),
    });
  });

  app.post('/admin/schedule-candidates/:id/approve', async (c) => {
    const id = idParam(c, '후보가 없어요.');
    const b = await readBody(c, approveBody);
    const adminId = c.get('user').id;
    const scheduleId = await deps.db.transaction(async (tx) => {
      const k = (
        await tx.query<{ source_id: string; title: string; starts_on: string; ends_on: string | null; apply_ends_on: string | null; url: string; status: string; category_id: string | null; scope: string }>(
          `select k.source_id, k.title, k.starts_on::text, k.ends_on::text, k.apply_ends_on::text, k.url, k.status, s.category_id, s.scope
             from schedule_candidates k join competition_sources s on s.id = k.source_id where k.id = $1 for update of k`,
          [id],
        )
      ).rows[0];
      if (!k) return null;
      if (k.status !== 'pending') throw new BadRequest('이미 처리한 후보예요.');
      const startsOn = b.startsOn ?? k.starts_on;
      const endsOn = b.endsOn === undefined ? k.ends_on : b.endsOn;
      if (endsOn && endsOn < startsOn) throw new BadRequest('끝나는 날이 시작보다 빨라요.');
      const s = (
        await tx.query<{ id: string }>(
          `insert into schedules (category_id, kind, title, starts_on, ends_on, apply_ends_on, place, url, note, is_active, created_by, source_id, scope)
           values ($1, 'competition', $2, $3, $4, $5, $6, $7, $8, true, $9, $10, $11) returning id`,
          [
            b.categoryId === undefined ? k.category_id : b.categoryId, b.title ?? k.title, startsOn, endsOn,
            b.applyEndsOn === undefined ? k.apply_ends_on : b.applyEndsOn, b.place ?? null, k.url, b.note ?? null, adminId, k.source_id, k.scope,
          ],
        )
      ).rows[0]!;
      await tx.query(`update schedule_candidates set status = 'approved', schedule_id = $2, decided_by = $3, decided_at = now() where id = $1`, [id, s.id, adminId]);
      await audit(tx, { actorId: adminId, action: 'schedule_candidate.approve', targetType: 'schedule', targetId: s.id, detail: { candidateId: id } });
      return s.id;
    });
    if (!scheduleId) return fail(c, 404, 'not_found', '후보가 없어요.');
    return c.json({ scheduleId });
  });

  app.post('/admin/schedule-candidates/:id/dismiss', async (c) => {
    const id = idParam(c, '후보가 없어요.');
    const r = await deps.db.transaction(async (tx) => {
      const done = await tx.query(
      `update schedule_candidates set status = 'dismissed', decided_by = $2, decided_at = now() where id = $1 and status = 'pending' returning id`,
      [id, c.get('user').id],
      );
      if (done.rows.length) await audit(tx, { actorId: c.get('user').id, action: 'schedule_candidate.dismiss', targetType: 'schedule_candidate', targetId: id });
      return done;
    });
    if (!r.rows.length) return fail(c, 404, 'not_found', '처리할 후보가 없어요.');
    return c.json({ ok: true });
  });
}
