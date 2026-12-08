import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { fail, readBody, UUID } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { createComment, deleteComment, listComments, updateComment } from './service.js';

const ms = z.number().int().min(0).max(24 * 3600 * 1000);
const unit = z.number().min(0).max(1);
const body = z.string().max(5000);

const createBody = z
  .object({
    targetType: z.enum(['time', 'position', 'general']),
    atMs: ms.optional(),
    endMs: ms.optional(),
    positionX: unit.optional(),
    positionY: unit.optional(),
    body: body.optional(),
    voiceFileId: z.string().regex(UUID).optional(),
    attachmentFileId: z.string().regex(UUID).optional(),
    pageNo: z.number().int().min(1).max(500).optional(),
  })
  .strict();

const patchBody = z
  .object({
    atMs: ms.optional(),
    endMs: ms.nullable().optional(),
    positionX: unit.optional(),
    positionY: unit.optional(),
    body: body.nullable().optional(),
    voiceFileId: z.string().regex(UUID).nullable().optional(),
    attachmentFileId: z.string().regex(UUID).nullable().optional(),
    pageNo: z.number().int().min(1).max(500).nullable().optional(),
  })
  .strict();

/** 피드백 코멘트 — 시간 · 위치 · 일반 공통 구조. 쓰기는 주문의 전문가, 읽기는 구매자와 전문가. */
export function registerCommentRoutes(app: App, deps: AppDeps) {
  app.use('/comments/*', requireUser(deps));

  app.post('/submissions/:id/comments', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '제출물이 없어요.');
    const input = await readBody(c, createBody);
    return c.json({ comment: await createComment(deps.db, c.get('user').id, id, input) }, 201);
  });

  app.get('/submissions/:id/comments', async (c) => {
    const id = c.req.param('id');
    const comments = UUID.test(id) ? await listComments(deps.db, c.get('user').id, id) : null;
    if (!comments) return fail(c, 404, 'not_found', '제출물이 없어요.');
    return c.json({ comments });
  });

  app.patch('/comments/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '피드백이 없어요.');
    const patch = await readBody(c, patchBody);
    return c.json({ comment: await updateComment(deps.db, c.get('user').id, id, patch) });
  });

  app.delete('/comments/:id', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '피드백이 없어요.');
    await deleteComment(deps.db, c.get('user').id, id);
    return c.body(null, 204);
  });
}
