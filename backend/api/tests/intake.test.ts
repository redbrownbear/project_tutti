import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('선생님 접수 설정(주간 한도 · 잠시 멈춤)', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld();
  });
  const order = (buyer: string) => w.call('POST', '/orders', buyer, { serviceId: w.services.audio });

  it('기본은 한도 없음 · 받는 중, 본인만 바꾼다', async () => {
    const r = await w.json(await w.call('GET', '/experts/profile/intake', 'w-expert'));
    expect(r.intake).toEqual({ weeklyLimit: null, paused: false, thisWeekCount: 0, accepting: true });
    expect((await w.call('PUT', '/experts/profile/intake', 'w-expert', { weeklyLimit: 0 })).status).toBe(400);
    expect((await w.call('PUT', '/experts/profile/intake', 'buyer1', { paused: true })).status).toBe(404);
  });

  it('멈추면 새 코멘트 신청을 막고, 공개 상태에 보인다', async () => {
    await w.call('PUT', '/experts/profile/intake', 'w-expert', { paused: true });
    expect((await order('buyer1')).status).toBe(409);
    expect(await w.json(await w.call('GET', `/experts/${w.expertId}/intake`))).toMatchObject({ accepting: false, paused: true });
    await w.call('PUT', '/experts/profile/intake', 'w-expert', { paused: false });
    expect((await order('buyer1')).status).toBe(201);
  });

  it('이번 주 한도를 채우면 마감, 취소된 신청은 세지 않는다', async () => {
    await w.call('PUT', '/experts/profile/intake', 'w-expert', { weeklyLimit: 2 });
    const a = await w.json(await order('buyer1'));
    expect((await order('buyer2')).status).toBe(201);
    const full = await order('buyer3');
    expect(full.status).toBe(409);
    expect((await w.json(full)).error.code).toBe('intake.full');
    await w.call('POST', `/orders/${a.order.id}/cancel`, 'buyer1', {});
    expect((await order('buyer1')).status).toBe(201);
    // 한도를 지우면 다시 받는다
    const r = await w.json(await w.call('PUT', '/experts/profile/intake', 'w-expert', { weeklyLimit: null }));
    expect(r.intake).toMatchObject({ weeklyLimit: null, thisWeekCount: 2, accepting: true });
  });

  it('주문 목록을 상품 유형으로 거른다', async () => {
    const o = await w.json(await order('buyer1'));
    // 결제 전 코멘트는 아직 주문이 아니라 목록에 없다(2026-12-15)
    expect((await w.json(await w.call('GET', '/orders?kind=crit', 'buyer1'))).orders).toHaveLength(0);
    await w.db.query(`update orders set status = 'paid', paid_at = now() where id = $1`, [o.order.id]);
    expect((await w.json(await w.call('GET', '/orders?kind=crit', 'buyer1'))).orders).toHaveLength(1);
    expect((await w.json(await w.call('GET', '/orders?kind=lesson', 'buyer1'))).orders).toHaveLength(0);
    expect((await w.call('GET', '/orders?kind=x', 'buyer1')).status).toBe(400);
  });

  it('결제 전 코멘트는 탈퇴를 막지 않고 함께 정리된다(결제한 주문은 막는다)', async () => {
    const draft = await w.json(await order('buyer1'));
    expect((await w.call('DELETE', '/me', 'buyer1', {})).status).toBe(200);
    expect((await w.db.query(`select status from orders where id = $1`, [draft.order.id])).rows[0]).toEqual({ status: 'cancelled' });
    const paid = await w.json(await order('buyer2'));
    await w.db.query(`update orders set status = 'paid', paid_at = now() where id = $1`, [paid.order.id]);
    const res = await w.call('DELETE', '/me', 'buyer2', {});
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('user.has_open_orders');
  });
});
