import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 선생님 마감 미루기(웹 v4 #27) */
describe('마감 미루기', () => {
  let w: World;
  const B = 'dl-buyer';
  const E = 'w-expert';
  beforeEach(async () => {
    w = await makeWorld();
  });
  /** 수락한(작성 중) 주문 */
  async function submitted(accept = true): Promise<string> {
    const id = await w.orderReady(B);
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await w.upload(B) })).status).toBe(201);
    if (accept) expect((await w.call('POST', `/orders/${id}/review/start`, E)).status).toBe(200);
    return id;
  }
  const order = async (id: string, uid = E) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;

  it('시안 값(한 번 · 24시간), 한 번 미루면 마감 +24시간 · 기록 · 수강생 알림, 두 번째는 막힘', async () => {
    const id = await submitted();
    const before = await order(id);
    expect(before.deadlineExtendHours).toBe(24);
    expect((await order(id, B)).deadlineExtendHours).toBeNull();
    expect((await w.call('POST', `/orders/${id}/extend-deadline`, B)).status).toBe(404);

    const res = await w.call('POST', `/orders/${id}/extend-deadline`, E);
    expect(res.status).toBe(200);
    const after = (await w.json(res)).order;
    expect(Date.parse(after.dueAt) - Date.parse(before.dueAt)).toBe(24 * 3600_000);
    expect(after).toMatchObject({ deadlineExtensionCount: 1, deadlineExtendHours: null });
    expect(after.deadlineExtendedAt).not.toBeNull();
    const by = (await w.db.query<any>('select deadline_extended_by from orders where id = $1', [id])).rows[0].deadline_extended_by;
    expect(by).toBe(w.expertId);
    const n = await w.db.query<any>(`select title from notifications where user_id = (select buyer_id from orders where id = $1) and title like '%미뤘어요%'`, [id]);
    expect(n.rows).toHaveLength(1);
    expect((await w.call('POST', `/orders/${id}/extend-deadline`, E)).status).toBe(409);
    const admin = await w.json(await w.call('GET', `/admin/orders?q=${id}`, 'w-admin'));
    expect(admin.orders[0].deadlineExtendedAt).not.toBeNull();
  });

  it('수락 전에는 수락 기한(3일)을 미룰 수 없다', async () => {
    const id = await submitted(false);
    expect((await order(id)).deadlineExtendHours).toBeNull();
    expect((await w.call('POST', `/orders/${id}/extend-deadline`, E)).status).toBe(409);
  });

  it('마감을 미뤄도 결제일은 그대로다', async () => {
    const id = await submitted();
    const before = await order(id);
    await w.call('POST', `/orders/${id}/extend-deadline`, E);
    const after = await order(id);
    expect([after.paidAt, after.reviewStartedAt, after.createdAt]).toEqual([before.paidAt, before.reviewStartedAt, before.createdAt]);
  });

  it('보완 요청으로 멈춘 동안은 남은 시간에 더하고, 정책값이 없거나 마감이 없으면 못 미룬다', async () => {
    const id = await submitted();
    await w.call('POST', `/orders/${id}/revision-request`, E, { reason: '악보가 흐려요' });
    const r0 = (await w.db.query<any>('select deadline_remaining_s from orders where id = $1', [id])).rows[0].deadline_remaining_s;
    expect((await w.call('POST', `/orders/${id}/extend-deadline`, E)).status).toBe(200);
    const r1 = (await w.db.query<any>('select deadline_remaining_s from orders where id = $1', [id])).rows[0].deadline_remaining_s;
    expect(Number(r1) - Number(r0)).toBe(86400);

    await w.db.query(`delete from app_settings where key = 'order_deadline_extension'`);
    const other = await submitted();
    expect((await w.call('POST', `/orders/${other}/extend-deadline`, E)).status).toBe(409);
    const waiting = await w.orderReady(B);
    await w.db.query(`insert into app_settings (key, value) values ('order_deadline_extension', '{"maxCount":1,"hours":24}')`);
    expect((await w.call('POST', `/orders/${waiting}/extend-deadline`, E)).status).toBe(409);
  });
});
