import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 어드민 v8(12.27): 대시보드 추이 · 매출 분석 · 추천인 순위 · 세무 자료 달별 합계(조회만) */
describe('관리자 매출 분석 · 추천인 순위', () => {
  let w: World;
  const B = 'sa-buyer';
  const E = 'w-expert';
  const FRIEND = 'sa-friend';
  const ADMIN = 'w-admin';
  const now = new Date(Date.now() + 9 * 3600_000);
  const YEAR = now.getUTCFullYear();
  const MONTH = now.getUTCMonth() + 1;
  const KEY = `${YEAR}-${String(MONTH).padStart(2, '0')}`;
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
  });

  /** 실제 결제 → 제출 → 작성 → 보내기 → 학생 확인(정산이 생긴다) */
  async function confirmed(): Promise<string> {
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    const { submission } = await w.json(await w.call('POST', `/orders/${orderId}/submissions`, B, { mediaId: await w.upload(B) }));
    await w.call('POST', `/orders/${orderId}/review/start`, E);
    await w.call('POST', `/submissions/${submission.id}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${orderId}/review/finish`, E)).status).toBe(200);
    expect((await w.call('POST', `/orders/${orderId}/complete`, B)).status).toBe(200);
    return orderId;
  }
  const get = async (path: string) => w.json(await w.call('GET', path, ADMIN));

  it('관리자만 볼 수 있고, 잘못된 기간은 400', async () => {
    for (const p of ['/admin/stats/trend', '/admin/sales', '/admin/referral-ranking', '/admin/tax-months']) {
      expect((await w.call('GET', p, B)).status).toBe(403);
      expect((await w.call('GET', p, ADMIN)).status).toBe(200);
    }
    expect((await w.call('GET', '/admin/sales?month=3', ADMIN)).status).toBe(400);
    expect((await w.call('GET', '/admin/sales?year=abc', ADMIN)).status).toBe(400);
    expect((await w.call('GET', '/admin/sales?product=lesson', ADMIN)).status).toBe(400);
    expect((await w.call('GET', '/admin/stats/trend?by=week', ADMIN)).status).toBe(400);
  });

  it('추천받은 선생님의 확정 주문: 매출 · 수수료 · 추천 보상 · 레슨링크 수익이 추이 · 분석 · 순위에 같은 값으로 잡힌다', async () => {
    const friendId = await w.userId(FRIEND);
    await w.db.query('update expert_profiles set referred_by = $2, referred_at = now() where user_id = $1', [w.expertId, friendId]);
    await confirmed();
    const st = (await w.db.query<{ gross: number; fee: number }>('select gross_krw::int as gross, fee_krw::int as fee from settlements')).rows[0]!;
    const reward = (await w.db.query<{ amount: number }>('select amount_krw::int as amount from referral_rewards')).rows[0]!.amount;
    expect(reward).toBe(Math.min(st.fee, Math.floor((st.gross * 3) / 100)));

    // 추이(달별): 이번 달 칸에만 잡힌다
    const trend = await get(`/admin/stats/trend?by=month&year=${YEAR}`);
    expect(trend.points).toHaveLength(12);
    const cur = trend.points.find((p: any) => p.key === KEY);
    expect(cur).toMatchObject({ salesKrw: st.gross, feeKrw: st.fee, rewardKrw: reward, ourKrw: st.fee - reward, orders: 1 });
    expect(trend.points.filter((p: any) => p.key !== KEY).every((p: any) => p.salesKrw === 0 && p.feeKrw === 0)).toBe(true);
    expect(trend.years[0]).toBe(YEAR);
    // 해별
    const yearly = await get('/admin/stats/trend?by=year');
    expect(yearly.points.at(-1)).toMatchObject({ key: String(YEAR), salesKrw: st.gross, ourKrw: st.fee - reward });

    // 매출 분석: 선생님별 · 과목별
    const sales = await get(`/admin/sales?year=${YEAR}&month=${MONTH}`);
    expect(sales.rows).toHaveLength(1);
    expect(sales.rows[0]).toMatchObject({ id: w.expertId, name: '김코치', critCount: 1, noteCount: 0, grossKrw: st.gross, feeKrw: st.fee, rewardKrw: reward, ourKrw: st.fee - reward });
    expect(sales.total).toMatchObject({ grossKrw: st.gross, feeKrw: st.fee, rewardKrw: reward, ourKrw: st.fee - reward, expertKrw: st.gross - st.fee, critCount: 1, top3Share: 1 });
    const byCat = await get(`/admin/sales?year=${YEAR}&by=category`);
    expect(byCat.rows).toHaveLength(1);
    expect(byCat.rows[0]).toMatchObject({ teachers: 1, critCount: 1, grossKrw: st.gross });
    // 거르기: 악보마켓만 · 다른 달 · 다른 과목은 비어 있다
    expect((await get(`/admin/sales?year=${YEAR}&product=note`)).rows).toEqual([]);
    expect((await get(`/admin/sales?year=${YEAR - 1}`)).rows).toEqual([]);
    expect((await get(`/admin/sales?year=${YEAR}&categoryId=00000000-0000-4000-8000-000000000001`)).rows).toEqual([]);
    expect((await get(`/admin/sales?year=${YEAR}&categoryId=${byCat.rows[0].id}`)).rows).toHaveLength(1);

    // 추천인 순위
    const rank = await get(`/admin/referral-ranking?year=${YEAR}`);
    expect(rank.rewardPct).toBe(3);
    expect(rank.rows).toEqual([expect.objectContaining({ id: friendId, referred: 1, pending: 0, fresh: 1, salesKrw: st.gross, rewardKrw: reward })]);
    expect(rank.total).toMatchObject({ referred: 1, salesKrw: st.gross, rewardKrw: reward });
    expect((await get(`/admin/referral-ranking?year=${YEAR - 1}`)).rows[0]).toMatchObject({ referred: 1, fresh: 0, salesKrw: 0, rewardKrw: 0 });

    // 세무 자료 달별 합계: 정산 확정분. 지급 전이라 원천징수 · 지급액은 0
    const tax = await get(`/admin/tax-months?year=${YEAR}`);
    expect(tax.months).toHaveLength(12);
    expect(tax.months.find((m: any) => m.month === KEY)).toMatchObject({ experts: 1, count: 1, grossKrw: st.gross, feeKrw: st.fee, rewardKrw: reward, ourKrw: st.fee - reward, withheldKrw: 0, paidKrw: 0 });
  });

  it('환불된 주문은 매출 추이에서 빠지고, 정산이 없어 분석에도 없다', async () => {
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    const before = (await get(`/admin/stats/trend?year=${YEAR}`)).points.find((x: any) => x.key === KEY);
    expect(before.salesKrw).toBe(p.amountKrw);
    expect((await w.call('POST', `/orders/${orderId}/cancel`, B, {})).status).toBe(200);
    const after = (await get(`/admin/stats/trend?year=${YEAR}`)).points.find((x: any) => x.key === KEY);
    expect(after.salesKrw).toBe(0);
    expect((await get(`/admin/sales?year=${YEAR}`)).rows).toEqual([]);
  });
});
