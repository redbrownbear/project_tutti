import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { fail, idParam, readBody, UUID } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { createService, listOwnServices, listPublicServices, updateService } from './service.js';

// 가격 상한은 정책이 아니라 입력 오류를 막는 안전선(1억 원). 실제 가격 정책은 정해지면 따로 둔다
const MAX_PRICE_KRW = 100_000_000;
const priceKrw = z.number().int().min(0).max(MAX_PRICE_KRW);
const lessonOptions = z
  .object({
    offline: z.object({ priceKrw, location: z.string().trim().min(1).max(200) }).strict().optional(),
    online: z.object({ priceKrw }).strict().optional(),
    // 한 번 레슨은 4시간까지(QA H-2: 600분이 저장되던 것)
    durationMin: z.number().int().min(10).max(240),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7),
    timeNote: z.string().trim().max(200).optional(),
  })
  .strict();
const createServiceBody = z
  .object({
    categoryId: z.string().regex(UUID),
    kind: z.enum(['crit', 'lesson', 'note']).optional(),
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(2000).optional(),
    mediaType: z.enum(['audio', 'video', 'image', 'document', 'other']),
    priceKrw,
    // 코멘트 영상 · 녹음: 기본 길이(정책)를 넘으면 1분마다 더 받는 금액. 비우면 곡당 단일가
    perMinuteKrw: priceKrw.min(1).nullable().optional(),
    lessonOptions: lessonOptions.optional(),
  })
  .strict();
const updateServiceBody = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(2000).optional(),
    priceKrw: priceKrw.optional(),
    perMinuteKrw: priceKrw.min(1).nullable().optional(),
    status: z.enum(['active', 'paused', 'deleted']).optional(),
    // 레슨 상품만: 방식 · 가격 · 시간 안내를 통째로 바꾼다(이미 만든 예약은 주문 사본을 따른다)
    lessonOptions: lessonOptions.optional(),
  })
  .strict();

/** 전문가 서비스. `/experts/profile/*` 미들웨어 뒤에 등록해야 내 서비스 목록이 로그인을 거친다. */
export function registerServiceRoutes(app: App, deps: AppDeps) {
  app.get('/experts/profile/services', async (c) => {
    return c.json({ services: await listOwnServices(deps.db, c.get('user').id) });
  });

  // 등록 · 수정 — 본인 것만
  app.use('/expert-services', requireUser(deps));
  app.use('/expert-services/*', requireUser(deps));

  app.post('/expert-services', async (c) => {
    const input = await readBody(c, createServiceBody);
    return c.json({ service: await createService(deps.db, c.get('user').id, input) }, 201);
  });

  app.patch('/expert-services/:id', async (c) => {
    const id = idParam(c, '서비스가 없어요.');
    const input = await readBody(c, updateServiceBody);
    return c.json({ service: await updateService(deps.db, c.get('user').id, id, input) });
  });

  // 승인된 전문가의 판매 중인 서비스 — 로그인 없이 볼 수 있다
  app.get('/experts/:id/services', async (c) => {
    const id = idParam(c, '찾을 수 없어요.');
    const services = await listPublicServices(deps.db, id);
    if (!services) return fail(c, 404, 'not_found', '찾을 수 없어요.');
    return c.json({ services });
  });
}
