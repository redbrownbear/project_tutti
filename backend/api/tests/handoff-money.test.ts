import { beforeEach, describe, expect, it } from 'vitest';
import type { TransferRequest } from '../src/modules/payouts/bankTransfer.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 12-31 전달 문서: 정산 · 지급 · 결제 쪽 구멍(QA-012 · 013 · 015 · 016 · 017 · 018 · 024 · 067 · 084) */
const E = 'w-expert';
const A = 'w-admin';
const S = 'ho-buyer';

describe('환불된 주문의 정산은 보내지 않는다(QA-012)', () => {
  let w: World;
  let sent: TransferRequest[];
  let seq = 0;
  const act = (id: string, a: string, body: object = {}) => w.call('POST', `/admin/bank-payouts/${id}/${a}`, A, body);
  const auto = (on: boolean) => w.db.query(`update app_settings set value = $1 where key = 'bank_auto_transfer_enabled'`, [String(on)]);
  beforeEach(async () => {
    sent = [];
    w = await makeWorld({
      bankPayout: {
        accountKey: Buffer.alloc(32, 7),
        transfer: { name: 'fake', send: async (r) => (sent.push(r), { state: 'success', bankRef: 'B1' }), lookup: async () => ({ state: 'pending' }) },
      },
    });
    await w.call('PUT', '/payout-account', E, { bankCode: '004', accountNumber: '100012345678', holderName: '김선생' });
    await w.call('PUT', '/settlements/tax-profile', E, { incomeType: 'business', legalName: '김선생', consent: true });
  });
  /** 확정된 주문 둘을 한 지급으로 묶는다. 앞 주문 id를 돌려준다 */
  async function bundled(): Promise<{ payout: string; orderId: string }> {
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const { order } = await w.json(await w.call('POST', '/orders', `ho-b${++seq}`, { serviceId: w.services.audio }));
      await w.db.query(`update orders set status = 'completed', completed_at = now() where id = $1`, [order.id]);
      await w.db.query(
        `insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw, status, payable_at)
         select id, expert_id, 30000, 10000, 20000, 'payable', now() from orders where id = $1`,
        [order.id],
      );
      ids.push(order.id);
    }
    const { payouts } = await w.json(await w.call('POST', '/admin/bank-payouts', A));
    await act(payouts[0].id, 'review');
    return { payout: payouts[0].id, orderId: ids[0]! };
  }

  it('승인 전에 환불되면 승인(자동 송금)을 막고, 취소하고 다시 만들면 환불된 주문만 빠진다', async () => {
    await auto(true);
    const { payout, orderId } = await bundled();
    expect((await w.call('POST', `/admin/orders/${orderId}/refund`, A, { reason: '분쟁' })).status).toBe(200);
    const res = await act(payout, 'approve');
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('payout.refunded_order');
    expect(sent).toHaveLength(0);
    expect((await act(payout, 'cancel', { reason: '환불' })).status).toBe(200);
    const { payouts } = await w.json(await w.call('POST', '/admin/bank-payouts', A));
    expect(payouts[0]).toMatchObject({ grossKrw: 20000, settlementCount: 1 });
    await act(payouts[0].id, 'review');
    expect((await act(payouts[0].id, 'approve')).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it('승인한 뒤에 환불되면 자동 송금 · 이체 파일 모두 막는다', async () => {
    await auto(false);
    const { payout, orderId } = await bundled();
    expect((await act(payout, 'approve')).status).toBe(200);
    await w.call('POST', `/admin/orders/${orderId}/refund`, A, { reason: '분쟁' });
    expect((await w.call('POST', '/admin/bank-payouts/export', A, { ids: [payout] })).status).toBe(409);
    await auto(true);
    expect((await act(payout, 'send')).status).toBe(409);
    expect(sent).toHaveLength(0);
    expect((await w.db.query<any>('select status from payouts where id = $1', [payout])).rows[0].status).toBe('approved');
  });
});

describe('결제 직전 확인(QA-013)', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'ck' } });
  });
  const draft = async () => (await w.json(await w.call('POST', '/orders', S, { serviceId: w.services.audio }))).order.id as string;
  const prepare = (orderId: string) => w.call('POST', '/payments/prepare', S, { orderId });
  const confirm = (p: { providerOrderId: string }, key = 'pk') =>
    w.call('POST', '/payments/confirm', S, { paymentKey: key, orderId: p.providerOrderId, amount: 30000 });
  /** 결제 전 확인과 승인 직전 확인을 둘 다 본다. 승인 직전에 막히면 결제사를 부르지 않는다 */
  async function blocked(orderId: string, breakIt: () => Promise<unknown>, code: string) {
    const p = (await w.json(await prepare(orderId))).payment;
    expect(p.providerOrderId).toBeTruthy();
    await breakIt();
    for (const res of [await prepare(orderId), await confirm(p)]) {
      expect(res.status).toBe(409);
      expect((await w.json(res)).error.code).toBe(code);
    }
    expect(t.calls).toHaveLength(0);
    expect((await w.db.query<any>('select status from orders where id = $1', [orderId])).rows[0].status).toBe('pending_payment');
  }

  it('선생님 이용 정지', async () => {
    await blocked(await draft(), () => w.call('POST', `/admin/users/${w.expertId}/suspend`, A, { reason: 'x' }), 'payment.not_orderable');
  });
  it('선생님 노출 중지', async () => {
    await blocked(await draft(), () => w.call('POST', `/admin/experts/${w.expertId}/hide`, A, { reason: 'x' }), 'payment.not_orderable');
  });
  it('상품 판매 중지 · 분야 닫힘', async () => {
    await blocked(await draft(), () => w.call('PATCH', `/expert-services/${w.services.audio}`, E, { status: 'paused' }), 'payment.not_orderable');
  });
  it('악보 판매 중지', async () => {
    const cat = (await w.db.query<any>(`select id from categories where slug = 'music-piano'`)).rows[0].id;
    const note = (await w.db.query<any>(
      `insert into comment_notes (expert_id, category_id, title, price_krw, status) values ($1, $2, '월광', 30000, 'on_sale') returning id`,
      [w.expertId, cat],
    )).rows[0].id;
    const res = await w.call('POST', `/notes/${note}/purchase`, S, { agreed: true });
    expect(res.status).toBe(201);
    await blocked((await w.json(res)).order.id, () => w.db.query(`update comment_notes set status = 'suspended' where id = $1`, [note]), 'payment.not_orderable');
  });
  it('낸 파일 만료', async () => {
    const id = await draft();
    const mediaId = await w.upload(S);
    expect((await w.call('POST', `/orders/${id}/submissions`, S, { mediaId })).status).toBe(201);
    await blocked(id, () => w.db.query(`update media_files set expires_at = now() - interval '1 minute' where id = $1`, [mediaId]), 'submission.media_not_ready');
  });
  it('고객정보 없음', async () => {
    await blocked(await draft(), () => w.db.query(`update app_settings set value = 'true' where key = 'customer_info_required'`), 'user.customer_required');
  });
  it('문제가 없으면 결제되고, 같은 승인을 두 번 불러도 성공으로 답한다', async () => {
    const p = (await w.json(await prepare(await draft()))).payment;
    const rs = await Promise.all([confirm(p), confirm(p)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect((await confirm(p)).status).toBe(200);
  });
  it('결제 전 신청의 파일은 지울 수 있고, 지운 채로는 결제되지 않는다(QA-084)', async () => {
    const id = await draft();
    const mediaId = await w.upload(S);
    await w.call('POST', `/orders/${id}/submissions`, S, { mediaId });
    expect((await w.json(await w.call('GET', '/me/files', S))).files[0].deletable).toBe(true);
    expect((await w.call('DELETE', `/me/files/${mediaId}`, S)).status).toBe(200);
    expect((await prepare(id)).status).toBe(409);
    // 새 파일로 다시 내면 결제할 수 있다
    expect((await w.call('POST', `/orders/${id}/submissions`, S, { mediaId: await w.upload(S) })).status).toBe(201);
    expect((await prepare(id)).status).toBe(200);
  });
});

describe('그 밖의 돈 관련 확인', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld({ bankPayout: { accountKey: Buffer.alloc(32, 7) } });
  });

  it('돌려받을 차감이 남은 선생님은 탈퇴할 수 없다(QA-015)', async () => {
    const add = (status: string) =>
      w.db.query(`insert into settlement_adjustments (expert_id, amount_krw, reason, status) values ($1, -20000, 'refund_after_payout', $2)`, [w.expertId, status]);
    await add('open');
    const res = await w.call('DELETE', '/me', E, {});
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('user.has_open_adjustments');
    await w.db.query(`update settlement_adjustments set status = 'in_payout'`);
    expect((await w.call('DELETE', '/me', E, {})).status).toBe(409);
    await w.db.query(`update settlement_adjustments set status = 'applied'`);
    expect((await w.call('DELETE', '/me', E, {})).status).toBe(200);
  });

  it('0% 수수료 · 원천징수는 따로 확인해야 저장된다(QA-016)', async () => {
    const fee = { productType: 'crit', rateBp: 0, fixedKrw: 0, note: 'x' };
    const res = await w.call('POST', '/admin/fee-policies', A, fee);
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('fee_policy.zero_unconfirmed');
    expect((await w.call('POST', '/admin/fee-policies', A, { ...fee, confirmZero: true })).status).toBe(201);
    // 고정 금액만 받는 수수료는 0%여도 그대로 된다
    expect((await w.call('POST', '/admin/fee-policies', A, { ...fee, fixedKrw: 10000 })).status).toBe(201);
    const tax = { incomeType: 'business', incomeRateBp: 200, localRateBp: 0 };
    expect((await w.call('POST', '/admin/tax-rules', A, tax)).status).toBe(400);
    expect((await w.call('POST', '/admin/tax-rules', A, { ...tax, confirmZero: true })).status).toBe(201);
    expect((await w.call('POST', '/admin/tax-rules', A, { ...tax, localRateBp: 20 })).status).toBe(201);
  });

  it('오픈예정으로 바꾼 분야는 새 신청을 받지 않는다(QA-017)', async () => {
    const cat = (await w.db.query<any>(`select id from categories where slug = 'music-voice'`)).rows[0].id;
    expect((await w.call('PATCH', `/admin/categories/${cat}`, A, { isOpen: false })).status).toBe(200);
    expect((await w.call('POST', '/orders', S, { serviceId: w.services.audio })).status).toBe(404);
    expect((await w.call('POST', '/orders', S, { serviceId: w.services.image })).status).toBe(201);
  });

  it('파는 상품이 있는 분야는 뺄 수 없다(QA-024)', async () => {
    const id = async (slug: string) => (await w.db.query<any>('select id from categories where slug = $1', [slug])).rows[0].id;
    const vocal = await id('music-voice');
    const piano = await id('music-piano');
    const res = await w.call('PATCH', '/experts/profile', E, { categoryIds: [piano] });
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('expert.category_in_use');
    for (const k of ['audio', 'video']) await w.call('PATCH', `/expert-services/${w.services[k]}`, E, { status: 'paused' });
    expect((await w.call('PATCH', '/experts/profile', E, { categoryIds: [piano] })).status).toBe(200);
    expect((await w.call('PATCH', '/experts/profile', E, { categoryIds: [piano, vocal] })).status).toBe(200);
    // 빼 둔 분야의 상품은 다시 켤 수 없다
    await w.call('PATCH', '/experts/profile', E, { categoryIds: [piano] });
    expect((await w.call('PATCH', `/expert-services/${w.services.audio}`, E, { status: 'active' })).status).toBe(409);
  });

  it('사업자 계좌의 예금주가 상호 · 대표자와 다르면 저장하지 않고, 지급에서 빠지면 한 번 알린다(QA-018)', async () => {
    const business = { type: 'INDIVIDUAL_BUSINESS', number: '1234567891', name: '소리공방', owner: '김대표' };
    const acct = (holderName: string) =>
      w.call('PUT', '/payout-account', E, { bankCode: '004', accountNumber: '100012345678', holderName, consent: true, taxpayerKind: 'business', business });
    const bad = await acct('남의이름');
    expect(bad.status).toBe(400);
    expect((await w.json(bad)).error.code).toBe('payout.holder_mismatch');
    expect((await acct('소리공방')).status).toBe(200);
    // 세무 정보가 없어 지급에서 빠진다
    await w.db.query(`insert into settlement_adjustments (expert_id, amount_krw, reason) values ($1, 5000, 'manual')`, [w.expertId]).catch(() =>
      w.db.query(`insert into settlement_adjustments (expert_id, amount_krw, reason) values ($1, 5000, 'refund_after_payout')`, [w.expertId]),
    );
    for (let i = 0; i < 2; i++) expect((await w.json(await w.call('POST', '/admin/bank-payouts', A))).skipped).toHaveLength(1);
    const n = await w.db.query<any>(`select title, body from notifications where user_id = $1 and title like '%정산%'`, [w.expertId]);
    expect(n.rows).toHaveLength(1);
  });
});
