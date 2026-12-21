import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 같은 곡 다시 신청 할인(웹 v4 #21) */
describe('같은 곡 다시 신청 할인', () => {
  let w: World;
  const B = 'rp-buyer';
  const E = 'w-expert';
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
  });

  async function pay(orderId: string, uid = B) {
    const p = (await w.json(await w.call('POST', '/payments/prepare', uid, { orderId }))).payment;
    const r = await w.call('POST', '/payments/confirm', uid, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    expect(r.status).toBe(200);
    return p.amountKrw as number;
  }
  async function deliver(orderId: string, uid = B) {
    const { submission } = await w.json(await w.call('POST', `/orders/${orderId}/submissions`, uid, { mediaId: await w.upload(uid) }));
    await w.call('POST', `/orders/${orderId}/review/start`, E);
    await w.call('POST', `/submissions/${submission.id}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${orderId}/review/finish`, E)).status).toBe(200);
  }
  async function delivered(uid = B): Promise<string> {
    const id = (await w.json(await w.call('POST', '/orders', uid, { serviceId: w.services.audio }))).order.id;
    await pay(id, uid);
    await deliver(id, uid);
    return id;
  }
  const toggle = (enabled: boolean) => w.call('PUT', '/experts/profile/repeat-discount', E, { enabled });

  it('선생님 기본은 꺼짐(정책), 켜면 공개 정보에 비율이 보인다', async () => {
    expect((await w.json(await w.call('GET', '/experts/profile/repeat-discount', E))).repeatDiscount).toEqual({ enabled: false, pct: 10 });
    expect((await w.json(await w.call('GET', `/experts/${w.expertId}/intake`))).repeatDiscountPct).toBeNull();
    expect((await w.json(await toggle(true))).repeatDiscount).toEqual({ enabled: true, pct: 10 });
    expect((await w.json(await w.call('GET', `/experts/${w.expertId}/intake`))).repeatDiscountPct).toBe(10);
    expect((await w.call('PUT', '/experts/profile/repeat-discount', B, { enabled: true })).status).toBe(404);
  });

  it('도착한 신청을 이어 다시 신청하면 서버가 10% 깎고, 결제 · 정산은 깎은 금액 기준', async () => {
    const first = await delivered();
    // 꺼져 있으면 안 됨
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio, repeatOfOrderId: first })).status).toBe(409);
    await toggle(true);
    const offer = (await w.json(await w.call('GET', `/orders/${first}/repeat-offer`, B))).offer;
    expect(offer).toEqual({ pct: 10, serviceId: w.services.audio, priceKrw: 30000, discountKrw: 3000, amountKrw: 27000 });
    expect((await w.call('GET', `/orders/${first}/repeat-offer`, 'someone')).status).toBe(404);

    const res = await w.call('POST', '/orders', B, { serviceId: w.services.audio, repeatOfOrderId: first });
    expect(res.status).toBe(201);
    const o = (await w.json(res)).order;
    expect(o).toMatchObject({ amountKrw: 27000, discountKrw: 3000, repeatOfOrderId: first });
    expect(o.service).toMatchObject({ priceKrw: 30000, discount: { kind: 'repeat', pct: 10, krw: 3000 } });
    // 같은 예전 신청으로 또는 안 됨(진행 중인 재신청이 있으면)
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio, repeatOfOrderId: first })).status).toBe(409);
    expect(await pay(o.id)).toBe(27000);
    await deliver(o.id);
    await w.call('POST', `/orders/${o.id}/complete`, B);
    const st = (await w.db.query<any>('select gross_krw, fee_krw, net_krw from settlements where order_id = $1', [o.id])).rows[0];
    expect(st).toEqual({ gross_krw: 27000, fee_krw: 10000, net_krw: 17000 });
  });

  it('남의 신청 · 도착 전 신청 · 레슨에는 쓸 수 없다', async () => {
    await toggle(true);
    const other = await delivered('rp-other');
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio, repeatOfOrderId: other })).status).toBe(404);
    const notYet = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio, repeatOfOrderId: notYet })).status).toBe(409);
    await w.db.query(`delete from app_settings where key = 'repeat_request_discount_pct'`);
    const mine = await delivered();
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio, repeatOfOrderId: mine })).status).toBe(409);
  });
});
