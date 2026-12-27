import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers.js';
import { decryptAccount } from '../src/modules/payouts/bank.js';
import { computeWithholding } from '../src/modules/settlements/tax.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const KEY = Buffer.alloc(32, 7);

describe('자체 정산(원천징수 · 검토 · 승인 · 대량이체 · 차감)', () => {
  let w: World;
  const B = 'ss-buyer';
  const E = 'w-expert';
  const A = 'w-admin';
  const ACCOUNT = { bankCode: '004', accountNumber: '100012345678', holderName: '김선생' };

  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' }, bankPayout: { accountKey: KEY }, jobsToken: 'j' });
    await w.db.query(`update app_settings set value = 'true' where key = 'self_settlement_enabled'`);
  });

  /** 결제 → 피드백 보내기 → 지급 대상(크리틱 30,000원, 수수료 10,000 → 실수령 20,000) */
  async function payable(): Promise<string> {
    const orderId = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    const { submission } = await w.json(await w.call('POST', `/orders/${orderId}/submissions`, B, { mediaId: await w.upload(B) }));
    await w.call('POST', `/orders/${orderId}/review/start`, E);
    await w.call('POST', `/submissions/${submission.id}/comments`, E, { targetType: 'general', body: '좋아요' });
    expect((await w.call('POST', `/orders/${orderId}/review/finish`, E)).status).toBe(200);
    // 정산은 학생이 확인(또는 자동 확정)할 때 생긴다(웹 v15 12.20)
    expect((await w.call('POST', `/orders/${orderId}/complete`, B)).status).toBe(200);
    await w.db.query(`update settlements set status = 'payable' where order_id = $1`, [orderId]);
    return orderId;
  }
  async function ready() {
    expect((await w.call('PUT', '/payout-account', E, ACCOUNT)).status).toBe(200);
    expect((await w.call('PUT', '/settlements/tax-profile', E, { incomeType: 'business', legalName: '김선생', consent: true })).status).toBe(200);
  }
  const st = async (orderId: string) => (await w.db.query<any>('select status, payout_id from settlements where order_id = $1', [orderId])).rows[0];
  const create = async () => w.json(await w.call('POST', '/admin/bank-payouts', A));
  const act = (id: string, a: string, body: object = {}) => w.call('POST', `/admin/bank-payouts/${id}/${a}`, A, body);
  async function toProcessing(id: string) {
    expect((await act(id, 'review')).status).toBe(200);
    expect((await act(id, 'approve')).status).toBe(200);
    const res = await w.call('POST', '/admin/bank-payouts/export', A, { ids: [id] });
    expect(res.status).toBe(200);
    return w.json(res);
  }
  async function refund(orderId: string) {
    const { transitionOrder } = await import('../src/modules/orders/orderStates.js');
    await w.db.transaction((tx: any) => transitionOrder(tx, orderId, 'refund_requested', { actor: 'admin', userId: null }));
  }

  it('원천세: 소득세 · 지방세를 따로 계산하고 10원 미만 절사', () => {
    expect(computeWithholding(34000, { incomeRateBp: 300, localRateBp: 30 })).toEqual({ incomeKrw: 1020, localKrw: 100 });
    expect(computeWithholding(20000, { incomeRateBp: 300, localRateBp: 30 })).toEqual({ incomeKrw: 600, localKrw: 60 });
    expect(computeWithholding(0, { incomeRateBp: 300, localRateBp: 30 })).toEqual({ incomeKrw: 0, localKrw: 0 });
  });

  it('계좌는 암호화해 두고 끝 4자리만 보여 준다 · 세무 정보 없으면 지급을 만들지 않는다', async () => {
    const o = await payable();
    const res = await w.json(await w.call('PUT', '/payout-account', E, ACCOUNT));
    expect(res.account).toMatchObject({ provider: 'bank', accountMasked: '****5678', canReceive: true });
    const row = (await w.db.query<any>(`select account_number_enc from payout_accounts where is_active`)).rows[0];
    expect(row.account_number_enc).not.toContain('100012345678');
    expect(decryptAccount(KEY, row.account_number_enc)).toBe('100012345678');
    expect(await w.json(await w.call('GET', '/payout-account', E))).toMatchObject({ provider: 'bank', available: true });

    const r = await create();
    expect(r.payouts).toEqual([]);
    expect(r.skipped[0]).toMatchObject({ expertId: expect.any(String), reason: expect.stringContaining('세무 정보') });
    expect((await st(o)).status).toBe('payable');
    // 자체 정산 중에는 정산 하나씩 '지급 완료' 표시를 막는다(원천세가 빠지므로)
    const sid = (await w.db.query<any>('select id from settlements where order_id = $1', [o])).rows[0].id;
    expect((await w.call('POST', `/admin/settlements/${sid}/mark-paid`, A, {})).status).toBe(409);
  });

  it('지급 묶음 → 검토 → 승인 → 대량이체 파일 → 성공: 원천세를 빼고 정산 지급 완료, 이력이 남는다', async () => {
    const o1 = await payable();
    const o2 = await payable();
    await ready();
    const { payouts } = await create();
    expect(payouts).toHaveLength(1);
    const p = payouts[0];
    expect(p).toMatchObject({
      status: 'pending',
      grossKrw: 40000,
      adjustmentKrw: 0,
      withholdingIncomeKrw: 1200,
      withholdingLocalKrw: 120,
      amountKrw: 38680,
      incomeType: 'business',
      settlementCount: 2,
      legalName: '김선생',
    });
    expect((await st(o1)).status).toBe('processing');
    // 다시 만들어도 같은 정산은 또 묶이지 않는다
    expect((await create()).payouts).toEqual([]);
    // 승인 없이 파일 불가, 순서 건너뛰기 불가
    expect((await w.call('POST', '/admin/bank-payouts/export', A, { ids: [p.id] })).status).toBe(409);
    expect((await act(p.id, 'approve')).status).toBe(409);
    // 선생님은 못 한다
    expect((await w.call('POST', `/admin/bank-payouts/${p.id}/review`, E)).status).toBe(403);

    const file = await toProcessing(p.id);
    expect(file).toMatchObject({ count: 1, totalKrw: 38680 });
    expect(file.csv).toContain(`004,100012345678,김선생,38680,레슨링크정산,${p.id}`);
    // 같은 지급은 두 번 내보내지 않는다
    expect((await w.call('POST', '/admin/bank-payouts/export', A, { ids: [p.id] })).status).toBe(409);

    const done = await act(p.id, 'result', { result: 'success', bankRef: 'TX123' });
    expect(done.status).toBe(200);
    expect((await w.json(done)).payout).toMatchObject({ status: 'completed' });
    expect((await st(o1)).status).toBe('paid');
    expect((await st(o2)).status).toBe('paid');
    const { events } = await w.json(await w.call('GET', `/admin/bank-payouts/${p.id}/events`, A));
    expect(events.map((e: any) => e.to)).toEqual(['pending', 'reviewing', 'approved', 'processing', 'completed']);
    // 이력은 고칠 수 없다
    await expect(w.db.query(`delete from settlement_events`)).rejects.toThrow();
    await expect(w.db.query(`update payout_transactions set result = 'failed'`)).rejects.toThrow();
    const tx = (await w.db.query<any>(`select kind, result from payout_transactions where payout_id = $1 order by created_at`, [p.id])).rows;
    expect(tx).toEqual([{ kind: 'export', result: 'sent' }, { kind: 'result', result: 'success' }]);

    const mine = await w.json(await w.call('GET', '/settlements/self', E));
    expect(mine).toMatchObject({ enabled: true, taxProfile: { incomeType: 'business' }, payouts: [{ amountKrw: 38680, status: 'completed' }] });
  });

  it('결과 모름(UNKNOWN)이면 정산을 묶어 두고 다시 보내지 않는다 · 실패면 되돌려 새 지급으로', async () => {
    const o = await payable();
    await ready();
    const p = (await create()).payouts[0];
    await toProcessing(p.id);
    expect((await act(p.id, 'result', { result: 'unknown', note: '응답 없음' })).status).toBe(200);
    expect((await st(o)).status).toBe('processing');
    expect((await create()).payouts).toEqual([]);
    // unknown에서 다시 unknown은 안 된다
    expect((await act(p.id, 'result', { result: 'unknown' })).status).toBe(409);
    expect((await act(p.id, 'result', { result: 'failed', note: '예금주 불일치' })).status).toBe(200);
    expect(await st(o)).toMatchObject({ status: 'payable', payout_id: null });
    const again = (await create()).payouts;
    expect(again).toHaveLength(1);
    expect(again[0].id).not.toBe(p.id);
  });

  it('이체 전 취소는 정산을 되돌리고, 계좌가 바뀌면 승인을 막는다', async () => {
    const o = await payable();
    await ready();
    const p = (await create()).payouts[0];
    // 진행 중인 지급이 있으면 계좌를 못 바꾼다
    expect((await w.call('PUT', '/payout-account', E, { ...ACCOUNT, accountNumber: '200012345678' })).status).toBe(409);
    expect((await act(p.id, 'cancel', { reason: '금액 확인' })).status).toBe(200);
    expect((await st(o)).status).toBe('payable');
    expect((await act(p.id, 'review')).status).toBe(409);
  });

  it('지급 뒤 환불: 정산은 adjusted, 차감 조정이 다음 지급에서 빠진다', async () => {
    const o1 = await payable();
    await ready();
    const p1 = (await create()).payouts[0];
    await toProcessing(p1.id);
    await act(p1.id, 'result', { result: 'success' });
    await refund(o1);
    expect((await st(o1)).status).toBe('adjusted');
    const adj = (await w.json(await w.call('GET', '/admin/settlement-adjustments?status=open', A))).adjustments;
    expect(adj).toMatchObject([{ amountKrw: -20000, reason: 'refund_after_payout' }]);

    // 다음 정산 하나(20,000)로는 차감 후 0원 → 지급을 만들지 않고 이월
    await payable();
    const r1 = await create();
    expect(r1.payouts).toEqual([]);
    expect(r1.skipped[0].reason).toContain('이월');
    // 하나 더(40,000 - 20,000 = 20,000)
    await payable();
    const p2 = (await create()).payouts[0];
    expect(p2).toMatchObject({ grossKrw: 40000, adjustmentKrw: -20000, withholdingIncomeKrw: 600, withholdingLocalKrw: 60, amountKrw: 19340 });
    await toProcessing(p2.id);
    await act(p2.id, 'result', { result: 'success' });
    const applied = (await w.json(await w.call('GET', '/admin/settlement-adjustments?status=applied', A))).adjustments;
    expect(applied).toHaveLength(1);
  });

  it('이체 중에 환불되면 성공 입력 때 차감을 만들고, 실패면 정산을 취소한다', async () => {
    const o1 = await payable();
    await ready();
    const p = (await create()).payouts[0];
    await toProcessing(p.id);
    await refund(o1);
    expect((await st(o1)).status).toBe('processing');
    await act(p.id, 'result', { result: 'success' });
    expect((await st(o1)).status).toBe('adjusted');
    expect((await w.json(await w.call('GET', '/admin/settlement-adjustments?status=open', A))).adjustments).toHaveLength(1);

    const o2 = await payable();
    await payable();
    const q = (await create()).payouts[0];
    await toProcessing(q.id);
    await refund(o2);
    await act(q.id, 'result', { result: 'failed' });
    expect((await st(o2)).status).toBe('cancelled');
    // 실패로 되돌린 차감은 다시 열린다
    expect((await w.json(await w.call('GET', '/admin/settlement-adjustments?status=open', A))).adjustments).toHaveLength(1);
  });

  it('가입 중 · 심사 중에도 계좌를 등록할 수 있고, 가입 전 · 정지된 선생님은 못 한다', async () => {
    const N = 'ss-new';
    expect((await w.call('PUT', '/payout-account', N, ACCOUNT)).status).toBe(403);
    const cat = (await w.db.query<any>(`select id from categories where slug = 'music-voice'`)).rows[0].id;
    expect((await w.call('POST', '/experts/profile', N, { displayName: '새선생', categoryIds: [cat] })).status).toBe(201);
    expect((await w.call('PUT', '/payout-account', N, ACCOUNT)).status).toBe(200);
    const uid = await w.userId(N);
    await w.db.query(`update expert_profiles set status = 'pending' where user_id = $1`, [uid]);
    expect((await w.call('PUT', '/payout-account', N, { ...ACCOUNT, accountNumber: '200012349999' })).status).toBe(200);
    expect((await w.json(await w.call('GET', '/payout-account', N))).account.accountMasked).toBe('****9999');
    await w.db.query(`update expert_profiles set status = 'suspended' where user_id = $1`, [uid]);
    expect((await w.call('PUT', '/payout-account', N, ACCOUNT)).status).toBe(403);
  });

  it('스위치가 꺼져 있으면 지급 묶음을 만들지 않고 계좌는 지급대행 방식 그대로', async () => {
    await w.db.query(`update app_settings set value = 'false' where key = 'self_settlement_enabled'`);
    expect((await w.call('POST', '/admin/bank-payouts', A)).status).toBe(409);
    expect((await w.json(await w.call('GET', '/payout-account', E))).provider).toBe('toss');
  });

  it('세율 변경은 새 지급부터, 이전 세율은 끝난다', async () => {
    const res = await w.call('POST', '/admin/tax-rules', A, { incomeType: 'business', incomeRateBp: 300, localRateBp: 30, note: '세무사 확인' });
    expect(res.status).toBe(201);
    const rules = (await w.json(res)).rules.filter((r: any) => r.incomeType === 'business');
    expect(rules).toHaveLength(2);
    expect(rules.filter((r: any) => r.effectiveTo === null)).toHaveLength(1);
  });

  it('세율 인하(0100): 2027-01-01 지급분부터 사업소득 2% + 0.2%, 그 전은 3% + 0.3%, 기타소득은 그대로', async () => {
    const db = await freshDb();
    const at = async (type: string, t: string) =>
      (
        await db.query<{ income_rate_bp: number; local_rate_bp: number }>(
          `select income_rate_bp, local_rate_bp from tax_rules
            where income_type = $1 and effective_from <= $2::timestamptz and (effective_to is null or effective_to > $2::timestamptz)`,
          [type, t],
        )
      ).rows;
    expect(await at('business', '2027-01-01T00:00:00+09:00')).toEqual([{ income_rate_bp: 200, local_rate_bp: 20 }]);
    expect(await at('business', '2030-06-01T00:00:00+09:00')).toEqual([{ income_rate_bp: 200, local_rate_bp: 20 }]);
    if (Date.now() < Date.parse('2027-01-01T00:00:00+09:00')) expect(await at('business', '2026-12-31T23:59:59+09:00')).toEqual([{ income_rate_bp: 300, local_rate_bp: 30 }]);
    expect((await db.query(`select 1 from tax_rules where income_type = 'business' and effective_to is null`)).rows).toHaveLength(1);
    expect(await at('other', '2027-06-01T00:00:00+09:00')).toEqual([{ income_rate_bp: 800, local_rate_bp: 80 }]);

    // 예정 세율이 있을 때 관리자가 세율을 바꾸면 예정분은 지우고 새 세율 하나만 열어 둔다
    await w.db.query(`update tax_rules set effective_to = now() + interval '1 day' where income_type = 'business'`);
    await w.db.query(`insert into tax_rules (income_type, income_rate_bp, local_rate_bp, effective_from) values ('business', 200, 20, now() + interval '1 day')`);
    const rules = (await w.json(await w.call('POST', '/admin/tax-rules', A, { incomeType: 'business', incomeRateBp: 250, localRateBp: 25 }))).rules.filter((r: any) => r.incomeType === 'business');
    expect(rules.map((r: any) => [r.incomeRateBp, r.effectiveTo === null])).toEqual([[250, true], [300, false]]);
  });
});
