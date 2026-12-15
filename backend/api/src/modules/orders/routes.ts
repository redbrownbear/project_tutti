import { ApiError } from '../../lib/errors.js';
import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, fail, idParam, parseCursor, parseLimit, readBody, UUID } from '../../lib/http.js';
import { encodeCursor } from '../../lib/pagination.js';
import { requireUser } from '../auth/middleware.js';
import { saveOrderFeedback, SCORE_ITEMS } from './feedback.js';
import { createFixRequest, escalateFixRequest, FIX_REASONS, replyFixRequest, resendFixRequest } from './fixRequests.js';
import { completeLesson, confirmLesson, rejectLesson } from './lessons.js';
import { joinLessonRoom } from '../video/service.js';
import { answerQuestion, askQuestion, writeReview } from '../reviews/service.js';
import { ORDER_STATUSES } from './orderStates.js';
import type { OrderStatus } from './orderStates.js';
import { createOrder, getOrderFor, listOrdersFor } from './service.js';
import {
  cancelOrder,
  completeOrder,
  extendDeadline,
  finishReview,
  getRepeatOffer,
  reportOrderIssue,
  requestRevision,
  startReview,
} from './actions.js';

const createOrderBody = z
  .object({
    serviceId: z.string().regex(UUID),
    // 취미 코멘트 별도 가격은 없앴다(2026-12-16). 예전 앱이 보내면 서비스가 400으로 막는다
    audience: z.enum(['hobby']).optional(),
    // 1:1 레슨만: 방식 · 희망 시각(ISO) · 남길 말
    lesson: z
      .object({
        mode: z.enum(['offline', 'online']),
        startsAt: z.string().datetime({ offset: true }),
        note: z.string().trim().max(500).optional(),
        lateAck: z.boolean().optional(),
      })
      .strict()
      .optional(),
    // 같은 곡 다시 신청: 코멘트를 받은 예전 신청 id. 금액은 서버가 정한다
    repeatOfOrderId: z.string().regex(UUID).optional(),
  })
  .strict();
const cancelOrderBody = z
  .object({
    reason: z.string().trim().max(500).optional(),
    // 레슨 취소 사유(기타면 reason 글 필수)
    reasonCode: z.enum(['schedule_changed', 'other_teacher', 'other']).optional(),
  })
  .strict();
const feedbackBody = z
  .object({
    rating: z.number().min(0).max(100).nullable().optional(),
    headline: z.string().max(500).nullable().optional(),
    scores: z.partialRecord(z.enum(SCORE_ITEMS), z.number().int().min(0).max(100)).nullable().optional(),
  })
  .strict();
const reasonBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const fixRequestBody = z
  .object({ reasonCode: z.enum(FIX_REASONS), body: z.string().trim().max(1000).optional() })
  .strict();
const fixReplyBody = z.object({ body: z.string().trim().min(1).max(2000) }).strict();
const fixEscalateBody = z.object({ note: z.string().trim().max(1000).optional() }).strict();
const reviewBody = z
  .object({
    stars: z.number().int().min(1).max(5),
    tags: z.array(z.string().trim().min(1).max(20)).max(8).default([]),
    body: z.string().trim().max(1000).optional(),
  })
  .strict();
const questionBody = z.object({ question: z.string().trim().min(1).max(1000) }).strict();
const answerBody = z.object({ answer: z.string().trim().min(1).max(3000), fileId: z.string().regex(UUID).optional() }).strict();

/** 주문 — 구매자와 그 전문가만 본다. */
export function registerOrderRoutes(app: App, deps: AppDeps) {
  app.use('/orders', requireUser(deps));
  app.use('/orders/*', requireUser(deps));

  app.post('/orders', async (c) => {
    const { serviceId, lesson, audience, repeatOfOrderId } = await readBody(c, createOrderBody);
    return c.json({ order: await createOrder(deps.db, c.get('user').id, serviceId, lesson, audience, repeatOfOrderId) }, 201);
  });

  // 같은 곡 다시 신청 금액 미리 보기(수강생)
  app.get('/orders/:id/repeat-offer', async (c) => {
    const id = idParam(c, '예전 신청이 없어요.');
    const serviceId = c.req.query('serviceId');
    if (serviceId !== undefined && !UUID.test(serviceId)) throw new BadRequest('serviceId가 올바르지 않아요.');
    // 할인을 받을 수 없는 경우(선생님이 껐음 · 이미 썼음 등)는 오류 대신 offer: null + 이유(화면이 매번 409를 받지 않게)
    try {
      return c.json({ offer: await getRepeatOffer(deps.db, c.get('user').id, id, serviceId) });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) return c.json({ offer: null, reason: err.message });
      throw err;
    }
  });

  app.get('/orders', async (c) => {
    const role = c.req.query('role') ?? 'buyer';
    if (role !== 'buyer' && role !== 'expert') throw new BadRequest('role은 buyer 또는 expert예요.');
    const status = c.req.query('status');
    if (status !== undefined && !(ORDER_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequest('status가 올바르지 않아요.');
    }
    const kind = c.req.query('kind');
    if (kind !== undefined && !['crit', 'lesson', 'note'].includes(kind)) throw new BadRequest('kind가 올바르지 않아요.');
    const limit = parseLimit(c.req.query('limit'));
    const cursor = parseCursor(c.req.query('cursor'));
    const { orders, nextCursor } = await listOrdersFor(deps.db, c.get('user').id, {
      role,
      status: status as OrderStatus | undefined,
      kind: kind as 'crit' | 'lesson' | 'note' | undefined,
      limit,
      cursor,
    });
    return c.json({ orders, nextCursor: nextCursor ? encodeCursor(nextCursor) : null });
  });

  app.get('/orders/:id', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const order = await getOrderFor(deps.db, c.get('user').id, id);
    if (!order) return fail(c, 404, 'not_found', '주문이 없어요.');
    return c.json({ order });
  });

  app.post('/orders/:id/cancel', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const { reason, reasonCode } = await readBody(c, cancelOrderBody);
    return c.json({ order: await cancelOrder(deps.db, deps.payments?.toss, c.get('user').id, id, reason, reasonCode) });
  });

  // 검토 시작 · 피드백 완료(전문가), 완료 확인(구매자) — 모두 상태 전이표를 거친다
  const step = (path: string, fn: typeof startReview) =>
    app.post(path, async (c) => {
      const id = idParam(c, '주문이 없어요.');
      return c.json({ order: await fn(deps.db, c.get('user').id, id) });
    });
  step('/orders/:id/review/start', startReview);
  step('/orders/:id/review/finish', finishReview);
  step('/orders/:id/complete', completeOrder);
  // 마감 미루기(선생님, 정책 횟수 · 시간)
  step('/orders/:id/extend-deadline', extendDeadline);

  // 보완 요청(선생님) · 문제 신고(수강생) — 사유가 필요하다
  const withReason = (path: string, fn: typeof requestRevision) =>
    app.post(path, async (c) => {
      const id = idParam(c, '주문이 없어요.');
      const { reason } = await readBody(c, reasonBody);
      return c.json({ order: await fn(deps.db, c.get('user').id, id, reason) });
    });
  withReason('/orders/:id/revision-request', requestRevision);
  withReason('/orders/:id/report-issue', reportOrderIssue);

  // 학생 → 선생님 코멘트 보완 요청: 요청(수강생) · 다시 보내기 · 답장(선생님) · 운영팀에 넘기기(수강생)
  app.post('/orders/:id/fix-request', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const body = await readBody(c, fixRequestBody);
    await createFixRequest(deps.db, c.get('user').id, id, body);
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) }, 201);
  });
  app.post('/orders/:id/fix-request/resend', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    await resendFixRequest(deps.db, c.get('user').id, id);
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
  });
  app.post('/orders/:id/fix-request/reply', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const { body } = await readBody(c, fixReplyBody);
    await replyFixRequest(deps.db, c.get('user').id, id, body);
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
  });
  app.post('/orders/:id/fix-request/escalate', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const { note } = await readBody(c, fixEscalateBody);
    await escalateFixRequest(deps.db, c.get('user').id, id, note);
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
  });

  // 1:1 레슨(선생님): 예약 확정 · 거절(사유) · 레슨 완료
  const lessonStep = (path: string, fn: (db: AppDeps['db'], uid: string, id: string) => Promise<void>) =>
    app.post(path, async (c) => {
      const id = idParam(c, '주문이 없어요.');
      await fn(deps.db, c.get('user').id, id);
      return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
    });
  lessonStep('/orders/:id/lesson/confirm', confirmLesson);
  lessonStep('/orders/:id/lesson/complete', completeLesson);
  app.post('/orders/:id/lesson/reject', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const { reason } = await readBody(c, reasonBody);
    await rejectLesson(deps.db, c.get('user').id, id, reason, deps.payments?.toss);
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
  });

  // 화상 레슨 입장(수강생 · 선생님): LiveKit 접속 주소와 토큰. 입장 시간 · 권한은 서버가 확인한다
  app.post('/orders/:id/lesson/room', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    return c.json(await joinLessonRoom(deps.db, deps.liveKit, c.get('user').id, id));
  });

  // 리뷰(수강생, 확정 뒤 한 번) · 추가 질문(수강생, 도착 뒤 기간 안 한 번) · 답변(선생님)
  app.post('/orders/:id/review', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const body = await readBody(c, reviewBody);
    return c.json({ review: await writeReview(deps.db, c.get('user').id, id, body) }, 201);
  });
  app.post('/orders/:id/question', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const { question } = await readBody(c, questionBody);
    return c.json({ question: await askQuestion(deps.db, c.get('user').id, id, question) }, 201);
  });
  app.post('/orders/:id/question/answer', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const body = await readBody(c, answerBody);
    return c.json({ question: await answerQuestion(deps.db, c.get('user').id, id, body) });
  });

  // 평점 · 한줄평(선생님, 작성 중). 쪽별 필기 이미지는 /submissions/:id/comments(첨부 + 쪽 번호)
  app.put('/orders/:id/feedback', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const body = await readBody(c, feedbackBody);
    return c.json({ feedback: await saveOrderFeedback(deps.db, c.get('user').id, id, body) });
  });
}
