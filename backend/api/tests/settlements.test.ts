import { beforeEach, describe, expect, it } from 'vitest';
import { computeFee } from '../src/modules/settlements/service.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('정산', () => {
  let w: World;
  const B = 'st-buyer';
  const E = 'w-expert';
  const JOBS = 'j';
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' }, jobsToken: JOBS });
  });

  /** 실제 결제 → 제출 → 작성 → 보내기까지 */
  async function delivered(confirm = true): Promise<string> {
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    const { submission } = await w.json(
      await w.call('POST', `/orders/${orderId}/submissions`, B, { mediaId: await w.upload(B) }),
    );
    await w.call('POST', `/orders/${orderId}/review/start`, E);
    await w.call('POST', `/submissions/${submission.id}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${orderId}/review/finish`, E)).status).toBe(200);
    // 정산은 학생이 확인(또는 자동 확정)할 때 생긴다(웹 v15 12.20)
    if (confirm) expect((await w.call('POST', `/orders/${orderId}/complete`, B)).status).toBe(200);
    return orderId;
  }
  const mine = async (uid = E) => w.json(await w.call('GET', '/settlements', uid));
  const jobs = () => w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS });

  it('수수료 = 정액 + 정률, 주문 금액을 넘지 않는다', () => {
    expect(computeFee(50000, { rate_bp: 0, fixed_krw: 10000 })).toBe(10000);
    expect(computeFee(33333, { rate_bp: 1500, fixed_krw: 0 })).toBe(4999);
    expect(computeFee(5000, { rate_bp: 0, fixed_krw: 10000 })).toBe(5000);
  });

  it('학생이 확인하는 순간 정산이 확정된다(크리틱 10,000원 고정, 다음 달 10일 지급 예정)', async () => {
    const orderId = await delivered();
    const { settlements, totals } = await mine();
    expect(settlements).toHaveLength(1);
    expect(settlements[0]).toMatchObject({ orderId, productType: 'crit', grossKrw: 30000, feeKrw: 10000, netKrw: 20000, status: 'pending' });
    const due = new Date(settlements[0].payableAt);
    const seoul = new Date(due.getTime() + 9 * 3600_000);
    expect(seoul.getUTCDate()).toBe(10);
    expect(seoul.getUTCHours()).toBe(0);
    const nowSeoul = new Date(Date.now() + 9 * 3600_000);
    expect((seoul.getUTCMonth() - nowSeoul.getUTCMonth() + 12) % 12).toBe(1);
    expect(totals).toEqual({ pendingKrw: 20000, payableKrw: 0, processingKrw: 0, paidKrw: 0 });
    // 수강생 · 남은 볼 수 없다
    expect((await mine(B)).settlements).toEqual([]);
    expect((await w.call('GET', `/settlements/${settlements[0].id}`, B)).status).toBe(404);
  });

  it('지급일이 지나면 지급 대상, 관리자가 지급 완료로 기록(감사 로그)', async () => {
    await delivered();
    const id = (await mine()).settlements[0].id;
    expect((await w.call('POST', `/admin/settlements/${id}/mark-paid`, 'w-admin', {})).status).toBe(409);
    await w.db.query(`update settlements set payable_at = now() - interval '1 minute'`);
    expect(await w.json(await jobs())).toMatchObject({ settlementsPayable: 1 });
    const paid = await w.call('POST', `/admin/settlements/${id}/mark-paid`, 'w-admin', { note: '12월분 이체' });
    expect(paid.status).toBe(200);
    expect((await w.json(paid)).settlement.status).toBe('paid');
    expect((await mine()).totals).toEqual({ pendingKrw: 0, payableKrw: 0, processingKrw: 0, paidKrw: 20000 });
    const log = await w.db.query<any>(`select action from audit_logs where target_id = $1`, [id]);
    expect(log.rows).toEqual([{ action: 'settlement.mark_paid' }]);
    // 관리자가 아니면 못 한다
    expect((await w.call('GET', '/admin/settlements', E)).status).toBe(403);
  });

  it('도착 뒤 관리자 환불이면 지급 전 정산은 취소된다', async () => {
    const orderId = await delivered();
    const { transitionOrder } = await import('../src/modules/orders/orderStates.js');
    await w.db.transaction((tx: any) => transitionOrder(tx, orderId, 'refund_requested', { actor: 'admin', userId: null }));
    expect((await mine()).settlements[0].status).toBe('cancelled');
  });

  it('정책이 없을 때 보낸 주문은 정책이 생긴 뒤 예약 작업이 채운다 · 새 정책은 이전 정책을 끝낸다', async () => {
    await w.db.query(`delete from fee_policies`);
    await delivered();
    expect((await mine()).settlements).toEqual([]);
    const created = await w.call('POST', '/admin/fee-policies', 'w-admin', { productType: 'crit', rateBp: 1000, fixedKrw: 0, note: '테스트' });
    expect(created.status).toBe(201);
    expect(await w.json(await jobs())).toMatchObject({ settlementsCreated: 1 });
    expect((await mine()).settlements[0]).toMatchObject({ feeKrw: 3000, netKrw: 27000 });

    await w.call('POST', '/admin/fee-policies', 'w-admin', { productType: 'crit', rateBp: 2000, fixedKrw: 0, note: '테스트' });
    const { policies } = await w.json(await w.call('GET', '/admin/fee-policies', 'w-admin'));
    const crit = policies.filter((p: any) => p.productType === 'crit');
    expect(crit).toHaveLength(2);
    expect(crit.filter((p: any) => p.effectiveTo === null).map((p: any) => p.rateBp)).toEqual([2000]);
  });

  it('코멘트를 보내기만 하면 정산 없음 → 도착 후 자동 확정 기간이 지나면 예약 작업이 확정 · 정산', async () => {
    const orderId = await delivered(false);
    expect((await mine()).settlements).toEqual([]);
    await w.db.query(`update orders set delivered_at = now() - interval '8 days' where id = $1`, [orderId]);
    expect(await w.json(await jobs())).toMatchObject({ autoConfirmed: 1 });
    expect((await mine()).settlements).toMatchObject([{ orderId, netKrw: 20000, status: 'pending' }]);
  });

  it('자료 보완 요청에 학생이 기한(3일) 안에 답하지 않으면 코멘트 없이 확정 · 정산', async () => {
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    await w.call('POST', `/orders/${orderId}/submissions`, B, { mediaId: await w.upload(B) });
    await w.call('POST', `/orders/${orderId}/review/start`, E);
    expect((await w.call('POST', `/orders/${orderId}/revision-request`, E, { reason: '악보가 흐려요' })).status).toBe(200);
    expect(await w.json(await jobs())).toMatchObject({ materialFixExpired: 0 });
    await w.db.query(`update order_status_history set created_at = now() - interval '4 days' where order_id = $1 and to_status = 'revision_requested'`, [orderId]);
    expect(await w.json(await jobs())).toMatchObject({ materialFixExpired: 1 });
    const o = (await w.db.query<any>('select status from orders where id = $1', [orderId])).rows[0];
    expect(o.status).toBe('completed');
    expect((await mine()).settlements).toMatchObject([{ orderId, netKrw: 20000 }]);
  });
});
