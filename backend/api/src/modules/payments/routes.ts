import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { fail, readBody, UUID } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { confirmPayment, handleTossWebhook, paymentTestMode, preparePayment, testPay } from './service.js';

const prepareBody = z.object({ orderId: z.string().regex(UUID) }).strict();
const confirmBody = z
  .object({
    paymentKey: z.string().min(1).max(200),
    orderId: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/),
    amount: z.number().int().positive(),
  })
  .strict();

/** 결제(토스페이먼츠). 결제 키가 없으면(설정 전) 준비 · 승인은 503. */
export function registerPaymentRoutes(app: App, deps: AppDeps) {
  // 웹훅은 토스가 부르므로 로그인 없이 받는다 — 본문은 믿지 않고 토스에 다시 확인한다
  app.post('/payments/webhook', async (c) => {
    if (!deps.payments) return fail(c, 503, 'payment.unavailable', '결제 준비 중이에요.');
    const body = await c.req.json().catch(() => null);
    await handleTossWebhook(deps.db, deps.payments.toss, body);
    return c.json({ ok: true });
  });

  app.use('/payments/prepare', requireUser(deps));
  app.use('/payments/confirm', requireUser(deps));
  app.use('/payments/test/*', requireUser(deps));

  // 테스트 결제(정책 payment_test_mode). 결제 키가 없어도 된다 — 화면은 testMode를 보고 버튼을 바꾼다
  app.get('/payments/test/status', async (c) => c.json({ testMode: await paymentTestMode(deps.db) }));
  app.post('/payments/test/pay', async (c) => {
    const { orderId } = await readBody(c, prepareBody);
    return c.json(await testPay(deps.db, c.get('user').id, orderId));
  });

  app.post('/payments/prepare', async (c) => {
    if (!deps.payments) return fail(c, 503, 'payment.unavailable', '결제 준비 중이에요.');
    const { orderId } = await readBody(c, prepareBody);
    return c.json({ payment: await preparePayment(deps.db, deps.payments, c.get('user').id, orderId) });
  });

  app.post('/payments/confirm', async (c) => {
    if (!deps.payments) return fail(c, 503, 'payment.unavailable', '결제 준비 중이에요.');
    const body = await readBody(c, confirmBody);
    const result = await confirmPayment(deps.db, deps.payments, c.get('user').id, {
      paymentKey: body.paymentKey,
      providerOrderId: body.orderId,
      amount: body.amount,
    });
    return c.json(result);
  });
}
