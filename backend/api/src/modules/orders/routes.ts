import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, parseCursor, parseLimit, readBody, UUID } from '../../lib/http.js';
import { encodeCursor } from '../../lib/pagination.js';
import { requireUser } from '../auth/middleware.js';
import { saveOrderFeedback } from './feedback.js';
import { completeLesson, confirmLesson, rejectLesson } from './lessons.js';
import { ORDER_STATUSES } from './orderStates.js';
import type { OrderStatus } from './orderStates.js';
import {
  cancelOrder,
  completeOrder,
  createOrder,
  finishReview,
  getOrderFor,
  listOrdersFor,
  reportOrderIssue,
  requestRevision,
  startReview,
} from './service.js';

const createOrderBody = z
  .object({
    serviceId: z.string().regex(UUID),
    // 1:1 레슨만: 방식 · 희망 시각(ISO) · 남길 말
    lesson: z
      .object({
        mode: z.enum(['offline', 'online']),
        startsAt: z.string().datetime({ offset: true }),
        note: z.string().trim().max(500).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const cancelOrderBody = z.object({ reason: z.string().trim().max(500).optional() }).strict();
const feedbackBody = z
  .object({
    rating: z.number().min(0).max(100).nullable().optional(),
    headline: z.string().max(500).nullable().optional(),
  })
  .strict();
const reasonBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

/** 주문 — 구매자와 그 전문가만 본다. */
export function registerOrderRoutes(app: App, deps: AppDeps) {
  app.use('/orders', requireUser(deps));
  app.use('/orders/*', requireUser(deps));

  app.post('/orders', async (c) => {
    const { serviceId, lesson } = await readBody(c, createOrderBody);
    return c.json({ order: await createOrder(deps.db, c.get('user').id, serviceId, lesson) }, 201);
  });

  app.get('/orders', async (c) => {
    const role = c.req.query('role') ?? 'buyer';
    if (role !== 'buyer' && role !== 'expert') throw new BadRequest('role은 buyer 또는 expert예요.');
    const status = c.req.query('status');
    if (status !== undefined && !(ORDER_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequest('status가 올바르지 않아요.');
    }
    const limit = parseLimit(c.req.query('limit'));
    const cursor = parseCursor(c.req.query('cursor'));
    const { orders, nextCursor } = await listOrdersFor(deps.db, c.get('user').id, {
      role,
      status: status as OrderStatus | undefined,
      limit,
      cursor,
    });
    return c.json({ orders, nextCursor: nextCursor ? encodeCursor(nextCursor) : null });
  });

  app.get('/orders/:id', async (c) => {
    const id = c.req.param('id');
    const order = UUID.test(id) ? await getOrderFor(deps.db, c.get('user').id, id) : null;
    if (!order) return fail(c, 404, 'not_found', '주문이 없어요.');
    return c.json({ order });
  });

  app.post('/orders/:id/cancel', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '주문이 없어요.');
    const { reason } = await readBody(c, cancelOrderBody);
    return c.json({ order: await cancelOrder(deps.db, deps.payments?.toss, c.get('user').id, id, reason) });
  });

  // 검토 시작 · 피드백 완료(전문가), 완료 확인(구매자) — 모두 상태 전이표를 거친다
  const step = (path: string, fn: typeof startReview) =>
    app.post(path, async (c) => {
      const id = c.req.param('id');
      if (!id || !UUID.test(id)) return fail(c, 404, 'not_found', '주문이 없어요.');
      return c.json({ order: await fn(deps.db, c.get('user').id, id) });
    });
  step('/orders/:id/review/start', startReview);
  step('/orders/:id/review/finish', finishReview);
  step('/orders/:id/complete', completeOrder);

  // 보완 요청(선생님) · 문제 신고(수강생) — 사유가 필요하다
  const withReason = (path: string, fn: typeof requestRevision) =>
    app.post(path, async (c) => {
      const id = c.req.param('id');
      if (!id || !UUID.test(id)) return fail(c, 404, 'not_found', '주문이 없어요.');
      const { reason } = await readBody(c, reasonBody);
      return c.json({ order: await fn(deps.db, c.get('user').id, id, reason) });
    });
  withReason('/orders/:id/revision-request', requestRevision);
  withReason('/orders/:id/report-issue', reportOrderIssue);

  // 1:1 레슨(선생님): 예약 확정 · 거절(사유) · 레슨 완료
  const lessonStep = (path: string, fn: (db: AppDeps['db'], uid: string, id: string) => Promise<void>) =>
    app.post(path, async (c) => {
      const id = c.req.param('id');
      if (!id || !UUID.test(id)) return fail(c, 404, 'not_found', '주문이 없어요.');
      await fn(deps.db, c.get('user').id, id);
      return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
    });
  lessonStep('/orders/:id/lesson/confirm', confirmLesson);
  lessonStep('/orders/:id/lesson/complete', completeLesson);
  app.post('/orders/:id/lesson/reject', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '주문이 없어요.');
    const { reason } = await readBody(c, reasonBody);
    await rejectLesson(deps.db, c.get('user').id, id, reason);
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
  });

  // 평점 · 한줄평(선생님, 작성 중). 쪽별 필기 이미지는 /submissions/:id/comments(첨부 + 쪽 번호)
  app.put('/orders/:id/feedback', async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return fail(c, 404, 'not_found', '주문이 없어요.');
    const body = await readBody(c, feedbackBody);
    return c.json({ feedback: await saveOrderFeedback(deps.db, c.get('user').id, id, body) });
  });
}
