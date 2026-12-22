import { tradeOpen } from '../../lib/trade.js';
import type { Context } from 'hono';
import { z } from 'zod';
import type { App, AppDeps } from '../../lib/context.js';
import { fail, readBody, UUID } from '../../lib/http.js';
import { requireUser } from '../auth/middleware.js';
import { confirmPayment, handlePaypleResult, handlePaypleWebhook, handleTossWebhook, paymentTestMode, preparePayment, testPay } from './service.js';

const prepareBody = z.object({ orderId: z.string().regex(UUID) }).strict();
const confirmBody = z
  .object({
    paymentKey: z.string().min(1).max(200),
    orderId: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/),
    amount: z.number().int().positive(),
  })
  .strict();

/** 결제 본문: 페이플은 JSON 또는 폼(application/x-www-form-urlencoded)으로 보낸다 */
async function readLooseBody(c: Context): Promise<Record<string, unknown>> {
  const type = c.req.header('content-type') ?? '';
  if (type.includes('application/json')) {
    const b = await c.req.json().catch(() => null);
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
  }
  const form = await c.req.parseBody().catch(() => ({}));
  return Object.fromEntries(Object.entries(form).filter(([, v]) => typeof v === 'string'));
}

/** 출처가 허용 목록(CORS)에 있을 때만 그 출처로 돌려보낸다 */
function allowedOrigin(deps: AppDeps, origin: string): boolean {
  if (!/^https?:\/\/[^/]+$/.test(origin)) return false;
  return (deps.corsOrigins ?? []).some((o) => (typeof o === 'string' ? o === origin : o.test(origin)));
}

/** 결제(페이플 · 토스페이먼츠). 결제 키가 없으면(설정 전) 준비 · 승인은 503. */
export function registerPaymentRoutes(app: App, deps: AppDeps) {
  // 웹훅은 결제사가 부르므로 로그인 없이 받는다 — 본문은 믿지 않고 결제사에 다시 확인한다
  app.post('/payments/webhook', async (c) => {
    if (!deps.payments?.toss) return fail(c, 503, 'payment.unavailable', '결제 준비 중이에요.');
    const body = await c.req.json().catch(() => null);
    await handleTossWebhook(deps.db, deps.payments.toss, body);
    return c.json({ ok: true });
  });
  app.post('/payments/payple/webhook', async (c) => {
    if (!deps.payments?.payple) return fail(c, 503, 'payment.unavailable', '결제 준비 중이에요.');
    await handlePaypleWebhook(deps.db, deps.payments.payple.client, await readLooseBody(c));
    return c.json({ ok: true });
  });

  // 페이플 결제창이 인증 결과를 POST로 보내는 곳(PCD_RST_URL, 절대 주소 = 화면 전환 방식).
  // 승인까지 끝내고 웹 주문 화면으로 돌려보낸다: 성공 ?paid=주문&done=1, 실패 ?payfail=주문&message=
  app.post('/payments/payple/result', async (c) => {
    const pp = deps.payments?.payple;
    if (!pp) return fail(c, 503, 'payment.unavailable', '결제 준비 중이에요.');
    const body = await readLooseBody(c);
    const r = await handlePaypleResult(deps.db, deps.payments!, body);
    // 돌아갈 웹 출처: 결제창에 넘긴 PCD_USER_DEFINE1(허용 목록에 있을 때만), 아니면 기본 웹 주소
    const back = typeof body.PCD_USER_DEFINE1 === 'string' && allowedOrigin(deps, body.PCD_USER_DEFINE1) ? body.PCD_USER_DEFINE1 : pp.webBaseUrl.replace(/\/$/, '');
    const q = new URLSearchParams();
    if (!r.orderId) return c.redirect(`${back}/`, 303);
    if (r.ok) {
      q.set('paid', r.orderId);
      q.set('done', '1');
    } else {
      q.set('payfail', r.orderId);
      if (r.message) q.set('message', r.message);
      if (body.PCD_PAY_RST === 'close') q.set('code', 'PAY_PROCESS_CANCELED');
    }
    return c.redirect(`${back}/?${q.toString()}`, 303);
  });

  // 거래 열림 여부(정책 trade_open) — 화면이 신청 · 구매 버튼을 바꾸는 데 쓴다. 로그인 없이
  app.get('/trade/status', async (c) => c.json({ open: await tradeOpen(deps.db) }));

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
    if (!deps.payments?.toss) return fail(c, 503, 'payment.unavailable', '결제 준비 중이에요.');
    const body = await readBody(c, confirmBody);
    const result = await confirmPayment(deps.db, deps.payments, c.get('user').id, {
      paymentKey: body.paymentKey,
      providerOrderId: body.orderId,
      amount: body.amount,
    });
    return c.json(result);
  });
}
