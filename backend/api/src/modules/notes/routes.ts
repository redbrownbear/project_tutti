import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, readBody, UUID } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import {
  adminNotePages,
  createNote,
  deleteNotePage,
  getNoteOnSale,
  listMyNotes,
  listNotesForAdmin,
  listNotesOnSale,
  listPurchasedNotes,
  notePagesFor,
  purchaseNote,
  reviewNote,
  setNotePage,
  setNoteSelling,
  submitNote,
  updateNote,
} from './service.js';
import type { NoteStatus } from './service.js';

const price = z.number().int().min(1).max(10_000_000);
const pages = z.array(z.number().int().min(1).max(500)).max(100);
const createBody = z
  .object({
    categoryId: z.string().regex(UUID),
    title: z.string().trim().min(1).max(200),
    composer: z.string().trim().max(200).optional(),
    description: z.string().trim().max(2000).optional(),
    priceKrw: price,
    previewPages: pages.optional(),
    copyrightConfirmed: z.boolean().optional(),
  })
  .strict();
const patchBody = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    composer: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    priceKrw: price.optional(),
    previewPages: pages.optional(),
    copyrightConfirmed: z.boolean().optional(),
  })
  .strict();
const pageBody = z.object({ fileId: z.string().regex(UUID) }).strict();
const reasonBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const noteBody = z.object({ note: z.string().trim().max(500).optional() }).strict();
const STATUSES = ['draft', 'pending', 'on_sale', 'paused', 'rejected', 'suspended'] as const;

const id = (raw: string | undefined) => (raw && UUID.test(raw) ? raw : null);
const pageNo = (raw: string | undefined) => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 500) throw new BadRequest('쪽 번호가 올바르지 않아요.');
  return n;
};

/** 코멘트 노트(필기 악보 판매). 목록 · 상세는 로그인 없이, 쪽 보기 · 구매 · 등록은 로그인. */
export function registerNoteRoutes(app: App, deps: AppDeps) {
  // 로그인 필요한 경로를 먼저(/notes/mine · /notes/purchased가 /notes/:id에 잡히지 않게)
  app.use('/notes/mine', requireUser(deps));
  app.use('/notes/purchased', requireUser(deps));
  app.get('/notes/mine', async (c) => c.json({ notes: await listMyNotes(deps.db, c.get('user').id) }));
  app.get('/notes/purchased', async (c) => c.json({ notes: await listPurchasedNotes(deps.db, c.get('user').id) }));

  app.get('/notes', async (c) => {
    const categoryId = c.req.query('categoryId');
    const expertId = c.req.query('expertId');
    if ((categoryId && !UUID.test(categoryId)) || (expertId && !UUID.test(expertId))) throw new BadRequest('id가 올바르지 않아요.');
    return c.json({ notes: await listNotesOnSale(deps.db, { categoryId, expertId }) });
  });

  app.get('/notes/:id', async (c) => {
    const nid = id(c.req.param('id'));
    const note = nid ? await getNoteOnSale(deps.db, nid) : null;
    if (!note) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json({ note });
  });

  app.use('/notes/:id/*', requireUser(deps));
  app.post('/notes', requireUser(deps), async (c) => {
    const input = await readBody(c, createBody);
    return c.json({ note: await createNote(deps.db, c.get('user').id, input) }, 201);
  });
  app.patch('/notes/:id', requireUser(deps), async (c) => {
    const nid = id(c.req.param('id'));
    if (!nid) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json({ note: await updateNote(deps.db, c.get('user').id, nid, await readBody(c, patchBody)) });
  });

  app.get('/notes/:id/pages', async (c) => {
    const nid = id(c.req.param('id'));
    const r = nid ? await notePagesFor(deps.db, c.get('user').id, nid) : null;
    if (!r) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json(r);
  });
  app.put('/notes/:id/pages/:pageNo', async (c) => {
    const nid = id(c.req.param('id'));
    if (!nid) return fail(c, 404, 'not_found', '노트가 없어요.');
    const { fileId } = await readBody(c, pageBody);
    return c.json({ note: await setNotePage(deps.db, c.get('user').id, nid, pageNo(c.req.param('pageNo')), fileId) });
  });
  app.delete('/notes/:id/pages/:pageNo', async (c) => {
    const nid = id(c.req.param('id'));
    if (!nid) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json({ note: await deleteNotePage(deps.db, c.get('user').id, nid, pageNo(c.req.param('pageNo'))) });
  });
  const step = (path: string, fn: (uid: string, nid: string) => Promise<unknown>, key = 'note', status = 200 as 200 | 201) =>
    app.post(path, async (c) => {
      const nid = id(c.req.param('id'));
      if (!nid) return fail(c, 404, 'not_found', '노트가 없어요.');
      return c.json({ [key]: await fn(c.get('user').id, nid) }, status);
    });
  step('/notes/:id/submit', (uid, nid) => submitNote(deps.db, uid, nid));
  step('/notes/:id/pause', (uid, nid) => setNoteSelling(deps.db, uid, nid, false));
  step('/notes/:id/resume', (uid, nid) => setNoteSelling(deps.db, uid, nid, true));
  step('/notes/:id/purchase', (uid, nid) => purchaseNote(deps.db, uid, nid), 'order', 201);
}

/** 관리자 노트 검수. /admin/* 미들웨어 뒤에서 등록한다. */
export function registerAdminNoteRoutes(app: App, deps: AppDeps) {
  app.get('/admin/notes', async (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!(STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ notes: await listNotesForAdmin(deps.db, status as NoteStatus) });
  });
  app.get('/admin/notes/:id/pages', async (c) => {
    const nid = id(c.req.param('id'));
    const r = nid ? await adminNotePages(deps.db, deps.storage, nid) : null;
    if (!r) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json(r);
  });
  app.post('/admin/notes/:id/approve', async (c) => {
    const nid = id(c.req.param('id'));
    if (!nid) return fail(c, 404, 'not_found', '노트가 없어요.');
    const { note } = await readBody(c, noteBody);
    return c.json({ note: await reviewNote(deps.db, c.get('user').id, nid, 'approve', note) });
  });
  for (const action of ['reject', 'suspend'] as const) {
    app.post(`/admin/notes/:id/${action}`, async (c) => {
      const nid = id(c.req.param('id'));
      if (!nid) return fail(c, 404, 'not_found', '노트가 없어요.');
      const { reason } = await readBody(c, reasonBody);
      return c.json({ note: await reviewNote(deps.db, c.get('user').id, nid, action, reason) });
    });
  }
}
