// 관리자 고객 지원 — 1:1 문의 답변 · 신고 처리 · 자주 묻는 질문 관리.
import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { BadRequest, idParam, readBody } from '../../lib/http.js';
import { notify } from '../me/notify.js';
import { INQUIRY_COLS, toInquiry } from '../me/service.js';
import { audit } from './service.js';

const INQUIRY_STATUSES = ['open', 'answered', 'closed'] as const;
const REPORT_STATUSES = ['open', 'reviewing', 'resolved', 'dismissed'] as const;

const answerBody = z.object({ answer: z.string().trim().min(1).max(3000) }).strict();
const resolveBody = z.object({ status: z.enum(['reviewing', 'resolved', 'dismissed']), note: z.string().trim().max(1000).optional() }).strict();
const faqBody = z
  .object({
    category: z.string().trim().min(1).max(30),
    question: z.string().trim().min(1).max(300),
    answer: z.string().trim().min(1).max(3000),
    sortOrder: z.number().int().min(0).max(10000),
    isActive: z.boolean(),
  })
  .strict();

function pick<T extends readonly string[]>(raw: string | undefined, all: T, def: T[number] | undefined): T[number] | undefined {
  if (raw === undefined) return def;
  if (!(all as readonly string[]).includes(raw)) throw new BadRequest('status가 올바르지 않아요.');
  return raw as T[number];
}

/** /admin/* 미들웨어(관리자 확인) 뒤에서 등록한다. */
export function registerAdminSupportRoutes(app: App, deps: AppDeps) {
  app.get('/admin/inquiries', async (c) => {
    const status = pick(c.req.query('status'), INQUIRY_STATUSES, 'open');
    const { rows } = await deps.db.query<Parameters<typeof toInquiry>[0] & { user_id: string; user_name: string | null; user_email: string | null }>(
      `select ${INQUIRY_COLS.split(', ').map((col) => `i.${col}`).join(', ')}, i.user_id, u.display_name as user_name, u.email as user_email
         from inquiries i join users u on u.id = i.user_id
        where i.status = $1 order by i.created_at ${status === 'open' ? 'asc' : 'desc'} limit 200`,
      [status],
    );
    return c.json({
      inquiries: rows.map((r) => ({ ...toInquiry(r), user: { id: r.user_id, displayName: r.user_name, email: r.user_email } })),
    });
  });

  app.post('/admin/inquiries/:id/answer', async (c) => {
    const id = idParam(c, '문의가 없어요.');
    const { answer } = await readBody(c, answerBody);
    const adminId = c.get('user').id;
    const inquiry = await deps.db.transaction(async (tx) => {
      const r = (
        await tx.query<Parameters<typeof toInquiry>[0] & { user_id: string }>(
          `update inquiries set status = 'answered', answer = $2, answered_by = $3, answered_at = now()
            where id = $1 and status <> 'closed' returning ${INQUIRY_COLS}, user_id`,
          [id, answer, adminId],
        )
      ).rows[0];
      if (!r) throw new ApiError(404, 'not_found', '답변할 수 있는 문의가 없어요.');
      await notify(tx, r.user_id, { kind: 'notice', title: '1:1 문의에 답변이 달렸어요', body: r.title, link: '#/help' });
      await audit(tx, { actorId: adminId, action: 'inquiry.answer', targetType: 'inquiry', targetId: id });
      return toInquiry(r);
    });
    return c.json({ inquiry });
  });

  app.get('/admin/reports', async (c) => {
    const status = pick(c.req.query('status'), REPORT_STATUSES, 'open');
    const { rows } = await deps.db.query(
      `select r.id, r.target_type as "targetType", r.target_id as "targetId", r.reason, r.detail, r.status,
              r.resolution_note as "resolutionNote", r.created_at::text as "createdAt",
              json_build_object('id', u.id, 'displayName', u.display_name, 'email', u.email) as reporter
         from reports r join users u on u.id = r.reporter_id
        where r.status = $1 order by r.created_at ${status === 'open' ? 'asc' : 'desc'} limit 200`,
      [status],
    );
    return c.json({ reports: rows });
  });

  app.post('/admin/reports/:id/resolve', async (c) => {
    const id = idParam(c, '신고가 없어요.');
    const { status, note } = await readBody(c, resolveBody);
    const adminId = c.get('user').id;
    await deps.db.transaction(async (tx) => {
      const done = status !== 'reviewing';
      const r = await tx.query(
        `update reports set status = $2, resolution_note = coalesce($3, resolution_note),
                resolved_by = case when $4 then $5::uuid else resolved_by end, resolved_at = case when $4 then now() else resolved_at end
          where id = $1 and status in ('open', 'reviewing') returning id`,
        [id, status, note ?? null, done, adminId],
      );
      if (!r.rows.length) throw new ApiError(409, 'report.closed', '이미 처리한 신고예요.');
      await audit(tx, { actorId: adminId, action: `report.${status}`, targetType: 'report', targetId: id, detail: { note: note ?? null } });
    });
    return c.json({ id, status });
  });

  const FAQ_COLS = `id, category, question, answer, sort_order as "sortOrder", is_active as "isActive", updated_at::text as "updatedAt"`;
  app.get('/admin/faqs', async (c) =>
    c.json({ faqs: (await deps.db.query(`select ${FAQ_COLS} from faqs order by sort_order, created_at`)).rows }),
  );
  app.post('/admin/faqs', async (c) => {
    const f = await readBody(c, faqBody);
    const { rows } = await deps.db.query(
      `insert into faqs (category, question, answer, sort_order, is_active) values ($1, $2, $3, $4, $5) returning ${FAQ_COLS}`,
      [f.category, f.question, f.answer, f.sortOrder, f.isActive],
    );
    return c.json({ faq: rows[0] }, 201);
  });
  app.patch('/admin/faqs/:id', async (c) => {
    const id = idParam(c, '질문이 없어요.');
    const f = await readBody(c, faqBody.partial());
    const { rows } = await deps.db.query(
      `update faqs set category = coalesce($2, category), question = coalesce($3, question), answer = coalesce($4, answer),
              sort_order = coalesce($5, sort_order), is_active = coalesce($6, is_active)
        where id = $1 returning ${FAQ_COLS}`,
      [id, f.category ?? null, f.question ?? null, f.answer ?? null, f.sortOrder ?? null, f.isActive ?? null],
    );
    if (!rows[0]) throw new ApiError(404, 'not_found', '질문이 없어요.');
    return c.json({ faq: rows[0] });
  });
  // QA L-3: 자주 묻는 질문 지우기(다른 데서 쓰지 않아 바로 지운다)
  app.delete('/admin/faqs/:id', async (c) => {
    const id = idParam(c, '질문이 없어요.');
    const r = await deps.db.query('delete from faqs where id = $1 returning id', [id]);
    if (!r.rows.length) throw new ApiError(404, 'not_found', '질문이 없어요.');
    return c.json({ ok: true });
  });

  // QA L-2: 리뷰 관리 — 목록 · 숨김/다시 보이기(지우지 않고 숨긴다: 평점 계산에서도 빠진다)
  app.get('/admin/reviews', async (c) => {
    const hidden = c.req.query('hidden') === '1';
    const { rows } = await deps.db.query(
      `select r.id, r.order_id as "orderId", r.stars, r.tags, r.body, r.is_hidden as "isHidden", r.created_at::text as "createdAt",
              b.display_name as "buyerName", e.display_name as "expertName", r.expert_id as "expertId"
         from reviews r join users b on b.id = r.buyer_id join users e on e.id = r.expert_id
        where r.is_hidden = $1 order by r.created_at desc limit 200`,
      [hidden],
    );
    return c.json({ reviews: rows });
  });
  app.patch('/admin/reviews/:id', async (c) => {
    const id = idParam(c, '리뷰가 없어요.');
    const b = await readBody(c, z.object({ isHidden: z.boolean() }).strict());
    const r = await deps.db.transaction(async (tx) => {
      const r = await tx.query('update reviews set is_hidden = $2 where id = $1 returning id', [id, b.isHidden]);
      if (r.rows.length) await audit(tx, { actorId: c.get('user').id, action: b.isHidden ? 'review.hide' : 'review.show', targetType: 'review', targetId: id });
      return r;
    });
    if (!r.rows.length) throw new ApiError(404, 'not_found', '리뷰가 없어요.');
    return c.json({ ok: true });
  });
}
