import { beforeEach, describe, expect, it } from 'vitest';
import { TossError } from '../src/modules/payments/toss.js';
import type { TossClient, TossPayment } from '../src/modules/payments/toss.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 토스 흉내: 승인한 결제를 기억하고, 같은 멱등 키로 다시 오면 같은 결과를 준다 */
function fakeToss() {
  const payments = new Map<string, TossPayment>();
  const calls: { op: string; key?: string }[] = [];
  let failNext: TossError | null = null;
  const toss: TossClient = {
    async confirm(input, key) {
      calls.push({ op: 'confirm', key });
      if (failNext) {
        const e = failNext;
        failNext = null;
        throw e;
      }
      const existing = payments.get(input.paymentKey);
      if (existing) return existing;
      const p: TossPayment = {
        paymentKey: input.paymentKey,
        orderId: input.orderId,
        status: 'DONE',
        totalAmount: input.amount,
        balanceAmount: input.amount,
        approvedAt: '2026-12-08T15:00:00+09:00',
      };
      payments.set(input.paymentKey, p);
      return p;
    },
    async get(paymentKey) {
      calls.push({ op: 'get' });
      const p = payments.get(paymentKey);
      if (!p) throw new TossError(404, 'NOT_FOUND_PAYMENT', '없음');
      return p;
    },
    async cancel(paymentKey, input, key) {
      calls.push({ op: 'cancel', key });
      const p = payments.get(paymentKey)!;
      const amt = input.cancelAmount ?? p.balanceAmount;
      const next: TossPayment = {
        ...p,
        balanceAmount: p.balanceAmount - amt,
        status: p.balanceAmount - amt === 0 ? 'CANCELED' : 'PARTIAL_CANCELED',
      };
      payments.set(paymentKey, next);
      return next;
    },
  };
  return {
    toss,
    payments,
    calls,
    failWith: (e: TossError) => {
      failNext = e;
    },
  };
}

describe('결제(토스)', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'test_ck_x' } });
  });

  async function newOrder(buyer = 'buyer1') {
    const res = await w.call('POST', '/orders', buyer, { serviceId: w.services.audio });
    return (await w.json(res)).order.id as string;
  }
  async function prepare(orderId: string, buyer = 'buyer1') {
    return w.call('POST', '/payments/prepare', buyer, { orderId });
  }
  const orderStatus = async (id: string) =>
    (await w.db.query<{ status: string }>('select status from orders where id = $1', [id])).rows[0]!.status;

  it('키가 없으면 503', async () => {
    const plain = await makeWorld();
    const res = await plain.call('POST', '/payments/prepare', 'buyer1', { orderId: '00000000-0000-0000-0000-000000000000' });
    expect(res.status).toBe(503);
  });

  it('준비: 금액은 서버 주문 금액, 다시 불러도 같은 주문번호', async () => {
    const orderId = await newOrder();
    const a = (await w.json(await prepare(orderId))).payment;
    expect(a).toMatchObject({ amountKrw: 30000, orderName: 'audio 피드백', clientKey: 'test_ck_x' });
    expect(a.providerOrderId).toMatch(/^[A-Za-z0-9_-]{6,64}$/);
    const b = (await w.json(await prepare(orderId))).payment;
    expect(b.providerOrderId).toBe(a.providerOrderId);
  });

  it('남의 주문은 준비할 수 없다', async () => {
    const orderId = await newOrder();
    expect((await prepare(orderId, 'someone')).status).toBe(404);
  });

  it('승인: 주문이 제출 대기로 가고, 두 번 불러도 한 번만 반영', async () => {
    const orderId = await newOrder();
    const { providerOrderId } = (await w.json(await prepare(orderId))).payment;
    const body = { paymentKey: 'pk_1', orderId: providerOrderId, amount: 30000 };
    const r1 = await w.call('POST', '/payments/confirm', 'buyer1', body);
    expect(r1.status).toBe(200);
    expect(await w.json(r1)).toEqual({ orderId, status: 'done' });
    expect(await orderStatus(orderId)).toBe('waiting_submission');
    const r2 = await w.call('POST', '/payments/confirm', 'buyer1', body);
    expect(r2.status).toBe(200);
    expect(t.calls.filter((c) => c.op === 'confirm')).toHaveLength(1);
    const hist = await w.db.query('select to_status from order_status_history where order_id = $1', [orderId]);
    expect(hist.rows.map((r: any) => r.to_status)).toEqual(['pending_payment', 'paid', 'waiting_submission']);
  });

  it('금액이 다르면 토스에 묻지 않고 거부', async () => {
    const orderId = await newOrder();
    const { providerOrderId } = (await w.json(await prepare(orderId))).payment;
    const res = await w.call('POST', '/payments/confirm', 'buyer1', { paymentKey: 'pk_1', orderId: providerOrderId, amount: 100 });
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('payment.amount_mismatch');
    expect(t.calls).toHaveLength(0);
    expect(await orderStatus(orderId)).toBe('pending_payment');
  });

  it('토스가 거절하면 402, 주문은 그대로', async () => {
    const orderId = await newOrder();
    const { providerOrderId } = (await w.json(await prepare(orderId))).payment;
    t.failWith(new TossError(400, 'REJECT_CARD_COMPANY', '카드사 거절'));
    const res = await w.call('POST', '/payments/confirm', 'buyer1', { paymentKey: 'pk_1', orderId: providerOrderId, amount: 30000 });
    expect(res.status).toBe(402);
    expect(await orderStatus(orderId)).toBe('pending_payment');
  });

  it('결제 사이에 주문이 취소됐으면 승인 뒤 바로 전액 취소', async () => {
    const orderId = await newOrder();
    const { providerOrderId } = (await w.json(await prepare(orderId))).payment;
    await w.call('POST', `/orders/${orderId}/cancel`, 'buyer1', {});
    const res = await w.call('POST', '/payments/confirm', 'buyer1', { paymentKey: 'pk_1', orderId: providerOrderId, amount: 30000 });
    expect(await w.json(res)).toMatchObject({ status: 'canceled' });
    expect(t.calls.map((c) => c.op)).toEqual(['confirm', 'cancel']);
    const pay = (await w.db.query<any>('select status, canceled_krw from payments where provider_order_id = $1', [providerOrderId])).rows[0];
    expect(pay.status).toBe('canceled');
    expect(Number(pay.canceled_krw)).toBe(30000);
    expect(await orderStatus(orderId)).toBe('cancelled');
  });

  it('웹훅: 본문 대신 토스에 다시 물어 반영하고, 같은 알림은 한 번만', async () => {
    const orderId = await newOrder();
    const { providerOrderId } = (await w.json(await prepare(orderId))).payment;
    // 승인 응답을 못 받고 끊겼다고 치고, 토스 쪽에만 승인돼 있게 한다
    await t.toss.confirm({ paymentKey: 'pk_w', orderId: providerOrderId, amount: 30000 }, 'x');
    t.calls.length = 0;
    const hook = {
      eventType: 'PAYMENT_STATUS_CHANGED',
      createdAt: '2026-12-08T15:00:01.000000',
      data: { paymentKey: 'pk_w', orderId: providerOrderId, status: 'DONE', totalAmount: 1 },
    };
    expect((await w.call('POST', '/payments/webhook', undefined, hook)).status).toBe(200);
    expect(await orderStatus(orderId)).toBe('waiting_submission');
    expect((await w.call('POST', '/payments/webhook', undefined, hook)).status).toBe(200);
    expect(t.calls.filter((c) => c.op === 'get')).toHaveLength(1);
  });

  it('웹훅: 토스에 없는 결제면 500으로 다시 보내게 하고 오류를 남긴다', async () => {
    const hook = { eventType: 'PAYMENT_STATUS_CHANGED', createdAt: 'x', data: { paymentKey: 'nope', status: 'DONE' } };
    expect((await w.call('POST', '/payments/webhook', undefined, hook)).status).toBe(500);
    const ev = (await w.db.query<any>('select processed_at, process_error from payment_events')).rows[0];
    expect(ev.processed_at).toBeNull();
    expect(ev.process_error).toBeTruthy();
  });

  it('웹훅: 위조 본문으로 금액 · 상태를 바꿀 수 없다', async () => {
    const orderId = await newOrder();
    const { providerOrderId } = (await w.json(await prepare(orderId))).payment;
    const hook = { eventType: 'PAYMENT_STATUS_CHANGED', createdAt: 'y', data: { paymentKey: 'forged', orderId: providerOrderId, status: 'DONE' } };
    expect((await w.call('POST', '/payments/webhook', undefined, hook)).status).toBe(500);
    expect(await orderStatus(orderId)).toBe('pending_payment');
  });
});
