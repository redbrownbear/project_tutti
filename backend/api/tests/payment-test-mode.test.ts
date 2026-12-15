import { beforeAll, describe, expect, it } from 'vitest';
import { createSettlement } from '../src/modules/settlements/service.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

// 2026-12-11: 테스트하는 동안 결제 건너뛰기(정책 payment_test_mode, 시드 true)
describe('테스트 결제', () => {
  let w: World;
  beforeAll(async () => {
    w = await makeWorld(); // 토스 키 없이도 된다
    // 2026-12-15부터 꺼 둔다(0070) — 켜졌을 때의 흐름을 본다
    await w.db.query(`update app_settings set value = 'true' where key = 'payment_test_mode'`);
  });
  const newOrder = async (buyer: string) =>
    (await w.json(await w.call('POST', '/orders', buyer, { serviceId: w.services.audio }))).order.id as string;
  const status = async (id: string) => (await w.db.query<{ status: string }>('select status from orders where id = $1', [id])).rows[0]!.status;

  it('켜져 있으면 결제창 없이 결제 완료로 가고, 정산은 테스트 정산으로 만든다', async () => {
    expect(await w.json(await w.call('GET', '/payments/test/status', 'tp1'))).toEqual({ testMode: true });
    const id = await newOrder('tp1');
    expect((await w.call('POST', '/payments/test/pay', 'someone', { orderId: id })).status).toBe(404);
    const res = await w.call('POST', '/payments/test/pay', 'tp1', { orderId: id });
    expect(res.status).toBe(200);
    expect(await status(id)).toBe('waiting_submission');
    const pay = (await w.db.query<any>('select provider, status, amount_krw::int as amt from payments where order_id = $1', [id])).rows;
    expect(pay).toEqual([{ provider: 'test', status: 'done', amt: 30000 }]);
    // 두 번은 안 된다
    expect((await w.call('POST', '/payments/test/pay', 'tp1', { orderId: id })).status).toBe(409);
    expect(await w.db.transaction((tx) => createSettlement(tx, id))).toBe(true);
    const st = (await w.db.query<any>('select is_test from settlements where order_id = $1', [id])).rows;
    expect(st).toEqual([{ is_test: true }]);
    // 추천 보상은 쌓지 않는다
    expect((await w.db.query('select 1 from referral_rewards where order_id = $1', [id])).rows).toEqual([]);
  });

  it('취소하면 결제사 없이 바로 환불 완료', async () => {
    const id = await newOrder('tp2');
    await w.call('POST', '/payments/test/pay', 'tp2', { orderId: id });
    const res = await w.call('POST', `/orders/${id}/cancel`, 'tp2', { reason: '테스트' });
    expect(res.status).toBeLessThan(300);
    expect(await status(id)).toBe('refunded');
    expect((await w.db.query<any>('select status from payments where order_id = $1', [id])).rows[0].status).toBe('canceled');
  });

  it('꺼져 있으면 막는다', async () => {
    await w.db.query(`update app_settings set value = 'false' where key = 'payment_test_mode'`);
    const id = await newOrder('tp3');
    const res = await w.call('POST', '/payments/test/pay', 'tp3', { orderId: id });
    expect(res.status).toBe(403);
    expect(await status(id)).toBe('pending_payment');
  });
});
