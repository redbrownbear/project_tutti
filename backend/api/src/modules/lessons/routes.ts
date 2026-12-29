import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { fail, idParam, readBody, UUID } from '../../lib/http.js';
import { ApiError } from '../../lib/errors.js';
import { getSettings } from '../../lib/settings.js';
import { isYmd, YMD } from '../../lib/kst.js';
import { getPublicExpert } from '../experts/service.js';
import { getOrderFor } from '../orders/service.js';
import { cancelLessonDay, expertCancelLesson, moveLessonDay, requestLessonChange, respondLessonChange } from './changes.js';
import {
  addBusyBlock,
  checkRange,
  deleteBusyBlock,
  freeSlots,
  lessonCalendar,
  readAvailability,
  saveAvailability,
  SLOT_MIN,
} from './schedule.js';

const iso = z.string().datetime({ offset: true });
const date = z.string().regex(YMD);
const availabilityBody = z
  .object({
    slots: z
      .array(z.object({ weekday: z.number().int().min(0).max(6), hour: z.number().int().min(0).max(23), cycle: z.enum(['weekly', 'biweekly']) }).strict())
      .max(7 * 24),
    offDays: z.array(date).max(366).default([]),
    lessonFrom: date.nullable().default(null),
    lessonUntil: date.nullable().default(null),
    biweeklyAnchor: date.optional(),
  })
  .strict();
const blockBody = z.object({ startsAt: iso, endsAt: iso, label: z.string().trim().max(50).optional() }).strict();
const reasonBody = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const moveBody = z.object({ toDate: date, message: z.string().trim().max(500).optional() }).strict();
const changeBody = z.object({ startsAt: iso.optional(), message: z.string().trim().max(500).optional() }).strict();
const respondBody = z.object({ accept: z.boolean(), startsAt: iso.optional() }).strict();

/** 승인된 선생님 본인만(선생님 화면 API) */
async function requireExpert(deps: AppDeps, userId: string) {
  const p = (await deps.db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [userId])).rows[0];
  if (p?.status !== 'approved') throw new ApiError(403, 'expert.not_approved', '승인된 선생님만 쓸 수 있어요.');
}

function dayParam(d: string | undefined): string {
  if (!d || !isYmd(d)) throw new ApiError(400, 'validation', '날짜(YYYY-MM-DD)가 올바르지 않아요.');
  return d;
}

/**
 * 레슨 일정 · 시간 변경 · 자료. `/experts/profile/*` · `/orders/*` 로그인 미들웨어가 먼저 등록돼 있어야 한다.
 * 모든 시각은 한국 시간(KST) 기준으로 계산한다.
 */
export function registerLessonRoutes(app: App, deps: AppDeps) {
  // ── 선생님: 가능 시간 · 쉬는 날 · 레슨 기간
  app.get('/experts/profile/availability', async (c) => {
    await requireExpert(deps, c.get('user').id);
    return c.json({ availability: await readAvailability(deps.db, c.get('user').id), timezone: 'Asia/Seoul' });
  });
  app.put('/experts/profile/availability', async (c) => {
    const uid = c.get('user').id;
    await requireExpert(deps, uid);
    const input = await readBody(c, availabilityBody);
    const availability = await deps.db.transaction((tx) => saveAvailability(tx, uid, input));
    return c.json({ availability, timezone: 'Asia/Seoul' });
  });

  // ── 선생님: 레슨 달력(대면 · 온라인 예약 + 내 레슨)
  app.get('/experts/profile/lesson-calendar', async (c) => {
    const uid = c.get('user').id;
    await requireExpert(deps, uid);
    const { from, to } = checkRange(c.req.query('from'), c.req.query('to'));
    return c.json(await lessonCalendar(deps.db, uid, from, to));
  });
  app.post('/experts/profile/busy-blocks', async (c) => {
    const uid = c.get('user').id;
    await requireExpert(deps, uid);
    const input = await readBody(c, blockBody);
    return c.json({ block: await addBusyBlock(deps.db, uid, input) }, 201);
  });
  app.delete('/experts/profile/busy-blocks/:id', async (c) => {
    const id = idParam(c, '내 레슨이 없어요.');
    await deleteBusyBlock(deps.db, c.get('user').id, id);
    return c.json({ ok: true });
  });
  // 이 날 레슨 모두 취소(선생님 사정 · 전액 환불) · 모두 옮기기(학생마다 같은 시각으로 제안)
  app.post('/experts/profile/lesson-days/:date/cancel', async (c) => {
    const uid = c.get('user').id;
    await requireExpert(deps, uid);
    const { reason } = await readBody(c, reasonBody);
    return c.json(await cancelLessonDay(deps.db, deps.payments, uid, dayParam(c.req.param('date')), reason));
  });
  app.post('/experts/profile/lesson-days/:date/move', async (c) => {
    const uid = c.get('user').id;
    await requireExpert(deps, uid);
    const { toDate, message } = await readBody(c, moveBody);
    return c.json(await moveLessonDay(deps.db, uid, dayParam(c.req.param('date')), dayParam(toDate), message));
  });

  // ── 공개: 빈 시간(60분 칸). 로그인 없이 본다
  app.get('/experts/:id/lesson-slots', async (c) => {
    const id = idParam(c, '찾을 수 없어요.');
    if (!(await getPublicExpert(deps.db, id))) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    const { from, to } = checkRange(c.req.query('from'), c.req.query('to'));
    const mode = c.req.query('mode');
    if (mode !== undefined && mode !== 'offline' && mode !== 'online') return fail(c, 400, 'validation', 'mode는 offline 또는 online이에요.');
    // 레슨 길이는 상품마다 다를 수 있다 — serviceId를 주면 그 길이로 겹침을 본다
    let durationMin = SLOT_MIN;
    const serviceId = c.req.query('serviceId');
    if (serviceId !== undefined) {
      if (!UUID.test(serviceId)) return fail(c, 400, 'validation', 'serviceId가 올바르지 않아요.');
      const s = (
        await deps.db.query<{ opt: { durationMin: number; offline?: unknown; online?: unknown } }>(
          `select lesson_options as opt from expert_services where id = $1 and expert_id = $2 and kind = 'lesson' and status = 'active'`,
          [serviceId, id],
        )
      ).rows[0];
      if (!s) return fail(c, 404, 'not_found', '레슨 상품이 없어요.');
      if (mode && !s.opt[mode]) return c.json({ timezone: 'Asia/Seoul', slotMin: SLOT_MIN, policy: {}, configured: true, days: [] });
      durationMin = s.opt.durationMin;
    }
    const configured = (await deps.db.query('select 1 from expert_availability where expert_id = $1 limit 1', [id])).rows.length > 0;
    const policy = await getSettings(deps.db, ['lesson_free_cancel_hours', 'lesson_room_open_before_min']);
    return c.json({
      timezone: 'Asia/Seoul',
      slotMin: SLOT_MIN,
      // 화면 안내용 정책값(무료 취소 기한 · 입장 몇 분 전). 검사는 서버가 예약 때 다시 한다
      policy: { freeCancelHours: policy.lesson_free_cancel_hours, roomOpenBeforeMin: policy.lesson_room_open_before_min },
      // 가능 시간을 정하지 않은 선생님은 빈 칸이 없다(예전처럼 희망 시간을 적어 요청)
      configured,
      days: configured ? await freeSlots(deps.db, id, from, to, { durationMin }) : [],
    });
  });

  // 환불 정책 화면이 실제 규칙과 같은 숫자를 보여 주도록 공개하는 정책값(QA H-7). 없으면 null
  app.get('/policies/refund', async (c) => {
    const p = await getSettings(deps.db, ['lesson_free_cancel_hours', 'order_accept_hours', 'order_feedback_deadline_hours', 'comment_fix_request_days']);
    return c.json({
      lessonFreeCancelHours: p.lesson_free_cancel_hours,
      orderAcceptHours: p.order_accept_hours,
      orderFeedbackDeadlineHours: p.order_feedback_deadline_hours,
      commentFixRequestDays: p.comment_fix_request_days,
    });
  });

  // ── 주문(레슨): 시간 변경 부탁 · 제안 · 답, 선생님 사정 취소
  app.post('/orders/:id/lesson/change-request', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    await requestLessonChange(deps.db, c.get('user').id, id, await readBody(c, changeBody));
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
  });
  app.post('/orders/:id/lesson/change-request/respond', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    await respondLessonChange(deps.db, c.get('user').id, id, await readBody(c, respondBody));
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
  });
  app.post('/orders/:id/lesson/expert-cancel', async (c) => {
    const id = idParam(c, '주문이 없어요.');
    const { reason } = await readBody(c, reasonBody);
    await expertCancelLesson(deps.db, deps.payments, c.get('user').id, id, reason);
    return c.json({ order: await getOrderFor(deps.db, c.get('user').id, id) });
  });
}
