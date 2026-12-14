import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { BadRequest, idParam, readBody, UUID } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { cancelBill, createBill, orderFromBill } from './bills.js';
import { listMessages, listThreads, markRead, openThread, sendText } from './service.js';

const openBody = z.object({ userId: z.string().regex(UUID) }).strict();
const textBody = z.object({ body: z.string().trim().min(1).max(2000) }).strict();
const billBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('lesson'), serviceId: z.string().regex(UUID), mode: z.enum(['online', 'offline']), startsAt: z.string().datetime({ offset: true }) }).strict(),
  z
    .object({ kind: z.literal('crit'), serviceId: z.string().regex(UUID), minutes: z.number().int().min(1).max(60), piece: z.string().trim().max(100).optional() })
    .strict(),
]);

/** 채팅(앱 v14): 대화방 목록 · 메시지 · 결제 요청 */
export function registerChatRoutes(app: App, deps: AppDeps) {
  app.use('/chat/*', requireUser(deps));
  app.get('/chat/threads', async (c) => c.json({ threads: await listThreads(deps.db, c.get('user').id) }));
  app.post('/chat/threads', async (c) => {
    const { userId } = await readBody(c, openBody);
    return c.json({ threadId: await openThread(deps.db, c.get('user').id, userId) }, 201);
  });
  app.get('/chat/threads/:id/messages', async (c) => {
    const id = idParam(c, '대화방이 없어요.');
    const after = c.req.query('after');
    if (after !== undefined && !Number.isFinite(Date.parse(after))) throw new BadRequest('after가 올바르지 않아요.');
    return c.json(await listMessages(deps.db, c.get('user').id, id, after));
  });
  app.post('/chat/threads/:id/messages', async (c) => {
    const id = idParam(c, '대화방이 없어요.');
    const { body } = await readBody(c, textBody);
    await sendText(deps.db, c.get('user').id, id, body);
    return c.json(await listMessages(deps.db, c.get('user').id, id), 201);
  });
  app.post('/chat/threads/:id/read', async (c) => {
    const id = idParam(c, '대화방이 없어요.');
    await markRead(deps.db, c.get('user').id, id);
    return c.json({ ok: true });
  });
  app.post('/chat/threads/:id/bills', async (c) => {
    const id = idParam(c, '대화방이 없어요.');
    const body = await readBody(c, billBody);
    return c.json({ bill: await createBill(deps.db, c.get('user').id, id, body) }, 201);
  });
  app.post('/chat/bills/:id/cancel', async (c) => {
    const id = idParam(c, '결제 요청이 없어요.');
    await cancelBill(deps.db, c.get('user').id, id);
    return c.json({ ok: true });
  });
  app.post('/chat/bills/:id/order', async (c) => {
    const id = idParam(c, '결제 요청이 없어요.');
    return c.json({ order: await orderFromBill(deps.db, c.get('user').id, id) }, 201);
  });
}
