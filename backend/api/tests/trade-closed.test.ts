import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';
import { setTradeForcedOpen } from '../src/lib/trade.js';

describe('거래 닫기(정책 trade_open)', () => {
  let w: World;
  const B = 'tc-buyer';
  const setOpen = (v: boolean) => w.db.query(`update app_settings set value = $1 where key = 'trade_open'`, [String(v)]);
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
  });

  it('닫혀 있으면 주문 · 악보 구매 · 결제를 모두 막고, 켜면 다시 된다', async () => {
    // 열려 있을 때 만든 결제 전 주문도 결제는 못 한다
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    await setOpen(false);
    await w.db.query(`update app_settings set value = 'true' where key = 'payment_test_mode'`);
    expect(await w.json(await w.call('GET', '/trade/status'))).toEqual({ open: false });
    for (const [path, body] of [
      ['/orders', { serviceId: w.services.video }],
      ['/payments/prepare', { orderId }],
      ['/payments/test/pay', { orderId }],
      ['/notes/00000000-0000-4000-8000-000000000000/purchase', {}],
    ] as const) {
      const res = await w.call('POST', path, B, body);
      expect([path, res.status]).toEqual([path, 503]);
      expect(JSON.stringify(await res.json())).toContain('trade.closed');
    }
    expect((await w.db.query<{ n: number }>('select count(*)::int as n from orders')).rows[0]!.n).toBe(1);
    // 환경이 거래를 늘 열어 두면(TRADE_OPEN=1, DEV) 정책이 꺼져 있어도 열린다
    setTradeForcedOpen(true);
    try {
      expect(await w.json(await w.call('GET', '/trade/status'))).toEqual({ open: true });
      expect((await w.call('POST', '/notes/00000000-0000-4000-8000-000000000000/purchase', B, { agreed: true })).status).toBe(404);
    } finally {
      setTradeForcedOpen(false);
    }
    expect(await w.json(await w.call('GET', '/trade/status'))).toEqual({ open: false });
    await setOpen(true);
    expect(await w.json(await w.call('GET', '/trade/status'))).toEqual({ open: true });
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.video })).status).toBe(201);
  });
});
