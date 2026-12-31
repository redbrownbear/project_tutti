import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, idParam, readBody, UUID } from '../../lib/http.js';
import { sendThumb } from '../../lib/thumbs.js';
import { listMarket, marketDetail, marketThumbPath, MARKET_SORTS, setMarketCopy } from './market.js';
import { requireUser } from '../auth/middleware.js';
import { notePdfDownload } from './pdf.js';
import { adminNotePages, listNotesForAdmin, noteTotals, recentNotePurchases, reviewNote } from './admin.js';
import { getNoteOnSale, listNotesOnSale, listPurchasedNotes, notePagesFor, purchaseNote } from './sales.js';
import { createNote, deleteNotePage, listMyNotes, notePricePolicy, setNotePage, setNoteSelling, submitNote, updateNote } from './service.js';
import { NOTE_KINDS, PREVIEW_BARS } from './service.js';
import type { NoteKind, NoteStatus } from './service.js';

const price = z.number().int().min(1).max(10_000_000);
const pages = z.array(z.number().int().min(1).max(500)).max(100);
// 맛보기 구절: 1~4 · 1~6 · 1~8마디
const bars = z.union(PREVIEW_BARS.map((b) => z.literal(b)) as [z.ZodLiteral<4>, z.ZodLiteral<6>, z.ZodLiteral<8>]);
const createBody = z
  .object({
    categoryId: z.string().regex(UUID),
    title: z.string().trim().min(1).max(200),
    composer: z.string().trim().max(200).optional(),
    description: z.string().trim().max(2000).optional(),
    priceKrw: price,
    previewPages: pages.optional(),
    previewBars: bars.optional(),
    copyrightConfirmed: z.boolean().optional(),
    kind: z.enum(NOTE_KINDS).optional(),
  })
  .strict();
const patchBody = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    composer: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    priceKrw: price.optional(),
    previewPages: pages.optional(),
    previewBars: bars.optional(),
    copyrightConfirmed: z.boolean().optional(),
    kind: z.enum(NOTE_KINDS).optional(),
  })
  .strict();
const marketQuery = z
  .object({
    q: z.string().trim().min(1).max(60).optional(),
    kind: z.enum(NOTE_KINDS).optional(),
    categoryId: z.string().regex(UUID).optional(),
    expertId: z.string().regex(UUID).optional(),
    sort: z.enum(MARKET_SORTS).optional(),
  })
  .strict();
const marketCopyBody = z
  .object({
    tagline: z.string().trim().max(60).nullable().optional(),
    includes: z.array(z.string().trim().min(1).max(20)).max(8).optional(),
  })
  .strict();
const pageBody = z.object({ fileId: z.string().regex(UUID) }).strict();
const reasonBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const noteBody = z.object({ note: z.string().trim().max(500).optional() }).strict();
// 구매 창의 동의. 빠져 있으면 서비스가 note.agree_required로 돌려준다
const purchaseBody = z.object({ agreed: z.boolean().optional() }).strict();
const STATUSES = ['draft', 'pending', 'on_sale', 'paused', 'rejected', 'suspended'] as const;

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

  // 악보 올리기 화면이 실제 규칙과 같은 가격 범위 · 단위를 보여 주도록 공개하는 정책값
  app.get('/policies/notes', async (c) => c.json(await notePricePolicy(deps.db)));

  app.get('/notes', async (c) => {
    const categoryId = c.req.query('categoryId');
    const expertId = c.req.query('expertId');
    if ((categoryId && !UUID.test(categoryId)) || (expertId && !UUID.test(expertId))) throw new BadRequest('id가 올바르지 않아요.');
    const kind = c.req.query('kind');
    if (kind && !(NOTE_KINDS as readonly string[]).includes(kind)) throw new BadRequest('종류가 올바르지 않아요.');
    return c.json({ notes: await listNotesOnSale(deps.db, { categoryId, expertId, kind: kind as NoteKind | undefined }) });
  });

  // 악보마켓(앱 v14): 검색(곡명 · 작곡가 · 선생님) · 해석/편곡 · 악기 · 정렬, 상세(같은 곡 다른 해석 · 선생님 · 리뷰)
  app.get('/market/notes', async (c) => {
    const r = marketQuery.safeParse(Object.fromEntries(['q', 'kind', 'categoryId', 'expertId', 'sort'].map((k) => [k, c.req.query(k) || undefined])));
    if (!r.success) throw new BadRequest('검색 조건이 올바르지 않아요.');
    return c.json({ notes: await listMarket(deps.db, r.data) });
  });
  // 목록의 악보 미리보기: <img src>로 바로 쓰도록 맛보기 이미지의 잠깐 쓰는 주소로 넘긴다(원본 쪽은 주지 않는다). ?w=320 · 640이면 줄인 이미지를 바로 준다
  app.get('/market/notes/:id/thumb', async (c) => {
    const nid = idParam(c, '미리보기가 없어요.');
    const path = await marketThumbPath(deps.db, nid);
    if (!path) return fail(c, 404, 'not_found', '미리보기가 없어요.');
    if (!deps.storage) return fail(c, 503, 'storage.unavailable', '파일 저장소가 설정되지 않았어요.');
    const small = await sendThumb(c, deps.storage, path);
    if (small) return small;
    c.header('Cache-Control', 'public, max-age=240');
    return c.redirect(await deps.storage.createDownloadUrl(path, { expiresInSec: 300 }), 302);
  });
  app.get('/market/notes/:id', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    const d = await marketDetail(deps.db, nid);
    if (!d) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json(d);
  });

  app.get('/notes/:id', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    const note = await getNoteOnSale(deps.db, nid);
    if (!note) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json({ note });
  });

  app.use('/notes/:id/*', requireUser(deps));
  app.post('/notes', requireUser(deps), async (c) => {
    const input = await readBody(c, createBody);
    return c.json({ note: await createNote(deps.db, c.get('user').id, input) }, 201);
  });
  app.patch('/notes/:id', requireUser(deps), async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    return c.json({ note: await updateNote(deps.db, c.get('user').id, nid, await readBody(c, patchBody)) });
  });

  app.put('/notes/:id/market', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    return c.json({ market: await setMarketCopy(deps.db, c.get('user').id, nid, await readBody(c, marketCopyBody)) });
  });

  app.get('/notes/:id/pages', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    const r = await notePagesFor(deps.db, c.get('user').id, nid);
    if (!r) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json(r);
  });
  // 산 악보 PDF(쪽 이미지를 묶은 것). 주소를 만드는 요청이라 POST — 처음 받은 시각을 주문에 남긴다
  app.post('/notes/:id/pdf', async (c) => {
    const nid = idParam(c, '악보가 없어요.');
    return c.json(await notePdfDownload(deps.db, deps.storage, c.get('user').id, nid));
  });
  app.put('/notes/:id/pages/:pageNo', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    const { fileId } = await readBody(c, pageBody);
    return c.json({ note: await setNotePage(deps.db, c.get('user').id, nid, pageNo(c.req.param('pageNo')), fileId) });
  });
  app.delete('/notes/:id/pages/:pageNo', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    return c.json({ note: await deleteNotePage(deps.db, c.get('user').id, nid, pageNo(c.req.param('pageNo'))) });
  });
  const step = (path: string, fn: (uid: string, nid: string) => Promise<unknown>) =>
    app.post(path, async (c) => {
      const nid = idParam(c, '노트가 없어요.');
      return c.json({ note: await fn(c.get('user').id, nid) });
    });
  step('/notes/:id/submit', (uid, nid) => submitNote(deps.db, deps.storage, uid, nid));
  step('/notes/:id/pause', (uid, nid) => setNoteSelling(deps.db, uid, nid, false));
  step('/notes/:id/resume', (uid, nid) => setNoteSelling(deps.db, uid, nid, true));
  app.post('/notes/:id/purchase', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    // 본문 없이 온 요청도 '동의 안 함'으로 읽어 같은 안내를 돌려준다
    const body = purchaseBody.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new BadRequest('요청이 올바르지 않아요.');
    return c.json({ order: await purchaseNote(deps.db, c.get('user').id, nid, { agreed: body.data.agreed === true }) }, 201);
  });
}

/** 관리자 노트 검수. /admin/* 미들웨어 뒤에서 등록한다. */
export function registerAdminNoteRoutes(app: App, deps: AppDeps) {
  app.get('/admin/notes', async (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!(STATUSES as readonly string[]).includes(status)) throw new BadRequest('status가 올바르지 않아요.');
    return c.json({ notes: await listNotesForAdmin(deps.db, status as NoteStatus), totals: await noteTotals(deps.db) });
  });
  app.get('/admin/notes/:id/pages', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    const r = await adminNotePages(deps.db, deps.storage, nid);
    if (!r) return fail(c, 404, 'not_found', '노트가 없어요.');
    return c.json(r);
  });
  app.get('/admin/notes/:id/purchases', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    return c.json({ purchases: await recentNotePurchases(deps.db, nid) });
  });
  app.post('/admin/notes/:id/approve', async (c) => {
    const nid = idParam(c, '노트가 없어요.');
    const { note } = await readBody(c, noteBody);
    return c.json({ note: await reviewNote(deps.db, deps.storage, c.get('user').id, nid, 'approve', note) });
  });
  app.post('/admin/notes/:id/resume', async (c) => c.json({ note: await reviewNote(deps.db, deps.storage, c.get('user').id, idParam(c, '노트가 없어요.'), 'resume') }));
  for (const action of ['reject', 'suspend'] as const) {
    app.post(`/admin/notes/:id/${action}`, async (c) => {
      const nid = idParam(c, '노트가 없어요.');
      const { reason } = await readBody(c, reasonBody);
      return c.json({ note: await reviewNote(deps.db, deps.storage, c.get('user').id, nid, action, reason) });
    });
  }
}
