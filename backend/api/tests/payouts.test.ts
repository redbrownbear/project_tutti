import { beforeEach, describe, expect, it } from 'vitest';
import { TossError } from '../src/modules/payments/toss.js';
import {
  createTossPayoutClient,
  jweDecrypt,
  jweEncrypt,
  signWebhookForTest,
  verifyWebhookSignature,
} from '../src/modules/payouts/toss.js';
import type { PayoutRequest, SellerInput, TossPayout, TossPayoutClient, TossSeller } from '../src/modules/payouts/toss.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const KEY = 'a'.repeat(64);

/** 가짜 지급대행: 셀러는 개인이면 본인인증 전, 지급은 예약 요청 상태로 받는다 */
function fakePayouts() {
  const sellers = new Map<string, TossSeller & { input: SellerInput }>();
  const payouts = new Map<string, TossPayout>();
  const calls: { op: string; arg?: unknown; key?: string }[] = [];
  let fail: Error | null = null;
  let n = 0;
  const client: TossPayoutClient = {
    async registerSeller(input) {
      calls.push({ op: 'registerSeller', arg: input });
      if (fail) throw fail;
      const s = {
        id: `seller-${++n}`,
        refSellerId: input.refSellerId!,
        status: input.businessType === 'CORPORATE' ? ('PARTIALLY_APPROVED' as const) : ('APPROVAL_REQUIRED' as const),
        input,
      };
      sellers.set(s.id, s);
      return s;
    },
    async updateSeller(id, input) {
      calls.push({ op: 'updateSeller', arg: { id, input } });
      const s = sellers.get(id)!;
      s.input = { ...s.input, ...input };
      return s;
    },
    async getSeller(id) {
      calls.push({ op: 'getSeller', arg: id });
      return sellers.get(id)!;
    },
    async requestPayouts(items: PayoutRequest[], key) {
      calls.push({ op: 'requestPayouts', arg: items, key });
      if (fail) throw fail;
      return items.map((it) => {
        const existing = [...payouts.values()].find((p) => p.refPayoutId === it.refPayoutId);
        if (existing) return existing;
        const p: TossPayout = {
          id: `FPA_${++n}`,
          refPayoutId: it.refPayoutId,
          destination: it.destination,
          status: it.scheduleType === 'EXPRESS' ? 'IN_PROGRESS' : 'REQUESTED',
          amount: { currency: 'KRW', value: it.amount.value },
          error: null,
        };
        payouts.set(p.id, p);
        return p;
      });
    },
    async getPayout(id) {
      calls.push({ op: 'getPayout', arg: id });
      return payouts.get(id)!;
    },
  };
  return {
    client,
    calls,
    sellers,
    payouts,
    failWith: (e: Error | null) => {
      fail = e;
    },
  };
}

describe('지급대행 JWE · 웹훅 서명', () => {
  it('암호화한 본문을 같은 키로 풀 수 있고, 헤더는 dir + A256GCM', () => {
    const token = jweEncrypt(JSON.stringify({ a: '한글' }), KEY);
    const [h, enc] = token.split('.');
    expect(enc).toBe('');
    const header = JSON.parse(Buffer.from(h!, 'base64url').toString());
    expect(header).toMatchObject({ alg: 'dir', enc: 'A256GCM' });
    expect(header.iat).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/);
    expect(header.nonce).toBeTruthy();
    expect(JSON.parse(jweDecrypt(token, KEY))).toEqual({ a: '한글' });
    expect(() => jweDecrypt(token, 'b'.repeat(64))).toThrow();
  });

  it('클라이언트는 본문을 암호화해 보내고 암호화된 응답을 푼다', async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const client = createTossPayoutClient('test_sk_x', KEY, {
      fetch: (async (url: string, init: RequestInit) => {
        sent = { url, init };
        const reply = { entityBody: { id: 'seller-1', refSellerId: 'llabc12345', status: 'APPROVAL_REQUIRED' } };
        return new Response(jweEncrypt(JSON.stringify(reply), KEY), { status: 200 });
      }) as typeof fetch,
    });
    const seller = await client.registerSeller({ refSellerId: 'llabc12345', businessType: 'INDIVIDUAL' });
    expect(seller).toMatchObject({ id: 'seller-1', status: 'APPROVAL_REQUIRED' });
    expect(sent!.url).toBe('https://api.tosspayments.com/v2/sellers');
    const headers = sent!.init.headers as Record<string, string>;
    expect(headers['TossPayments-api-security-mode']).toBe('ENCRYPTION');
    expect(headers['Content-Type']).toBe('text/plain');
    expect(JSON.parse(jweDecrypt(String(sent!.init.body), KEY))).toMatchObject({ refSellerId: 'llabc12345' });
  });

  it('오류 응답은 TossError', async () => {
    const client = createTossPayoutClient('test_sk_x', KEY, {
      fetch: (async () => new Response(JSON.stringify({ error: { code: 'INVALID_REQUEST', message: '잘못' } }), { status: 400 })) as unknown as typeof fetch,
    });
    await expect(client.getPayout('x')).rejects.toMatchObject({ httpStatus: 400, code: 'INVALID_REQUEST' });
  });

  it('서명: 맞는 서명 · 여러 서명 중 하나 · 틀린 서명 · 5분 지난 전송', () => {
    const now = new Date('2026-12-10T10:00:00Z');
    const t = '2026-12-10T19:00:00+09:00';
    const sig = signWebhookForTest('{"a":1}', t, KEY);
    expect(verifyWebhookSignature('{"a":1}', sig, t, KEY, now)).toBe(true);
    expect(verifyWebhookSignature('{"a":1}', `v1:AAAA,${sig}`, t, KEY, now)).toBe(true);
    expect(verifyWebhookSignature('{"a":2}', sig, t, KEY, now)).toBe(false);
    expect(verifyWebhookSignature('{"a":1}', sig, t, KEY, new Date('2026-12-10T10:06:00Z'))).toBe(false);
    expect(verifyWebhookSignature('{"a":1}', undefined, t, KEY, now)).toBe(false);
  });
});

describe('지급대행 — 정산 계좌 · 지급', () => {
  let w: World;
  let f: ReturnType<typeof fakePayouts>;
  const B = 'po-buyer';
  const E = 'w-expert';
  const ACCOUNT = {
    businessType: 'INDIVIDUAL',
    bankCode: '092',
    accountNumber: '100012345678',
    holderName: '김선생',
    email: 'teacher@example.com',
    phone: '01012345678',
  };

  beforeEach(async () => {
    f = fakePayouts();
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' }, payouts: { client: f.client, securityKey: KEY }, jobsToken: 'j' });
  });

  async function payableSettlement(): Promise<string> {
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
  const settlementStatus = async (orderId: string) =>
    (await w.db.query<{ status: string; failure_reason: string | null }>('select status, failure_reason from settlements where order_id = $1', [orderId])).rows[0]!;
  async function verifiedAccount() {
    expect((await w.call('PUT', '/payout-account', E, ACCOUNT)).status).toBe(200);
    for (const s of f.sellers.values()) s.status = 'PARTIALLY_APPROVED';
  }
  function webhook(body: object, opts: { sign?: boolean } = {}) {
    const raw = JSON.stringify(body);
    const t = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 19) + '+09:00';
    return w.app.request('/payouts/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'tosspayments-webhook-transmission-time': t,
        'tosspayments-webhook-signature': opts.sign === false ? 'v1:bad' : signWebhookForTest(raw, t, KEY),
      },
      body: raw,
    });
  }

  it('키가 없으면 계좌 등록 · 지급 요청은 503, 조회는 된다', async () => {
    const plain = await makeWorld();
    expect((await plain.call('PUT', '/payout-account', E, ACCOUNT)).status).toBe(503);
    const got = await plain.json(await plain.call('GET', '/payout-account', E));
    expect(got).toEqual({ account: null, available: false, provider: 'toss' });
    expect((await plain.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' })).status).toBe(503);
  });

  it('계좌 등록: 토스 셀러를 만들고 계좌번호는 가린 값만 저장 · 본인인증 전에는 지급 불가', async () => {
    const res = await w.call('PUT', '/payout-account', E, ACCOUNT);
    expect(res.status).toBe(200);
    const { account } = await w.json(res);
    expect(account).toMatchObject({ bankCode: '092', accountMasked: '****5678', holderName: '김선생', status: 'APPROVAL_REQUIRED', canReceive: false });
    const sent = f.calls[0]!.arg as SellerInput;
    expect(sent).toMatchObject({
      businessType: 'INDIVIDUAL',
      individual: { name: '김선생', email: 'teacher@example.com', phone: '01012345678' },
      account: { bankCode: '092', accountNumber: '100012345678', holderName: '김선생' },
    });
    expect(sent.refSellerId).toMatch(/^[a-z0-9]{7,20}$/);
    const dump = JSON.stringify((await w.db.query('select * from payout_accounts')).rows);
    expect(dump).not.toContain('100012345678');

    // 본인인증이 끝나면 조회할 때 토스 상태를 반영
    for (const s of f.sellers.values()) s.status = 'PARTIALLY_APPROVED';
    const after = (await w.json(await w.call('GET', '/payout-account', E))).account;
    expect(after).toMatchObject({ status: 'PARTIALLY_APPROVED', canReceive: true });
  });

  it('계좌를 바꾸면 같은 셀러를 고친다', async () => {
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    const res = await w.call('PUT', '/payout-account', E, { ...ACCOUNT, bankCode: '088', accountNumber: '11122223333' });
    expect((await w.json(res)).account).toMatchObject({ bankCode: '088', accountMasked: '****3333' });
    expect(f.calls.map((c) => c.op)).toEqual(['registerSeller', 'updateSeller']);
    const rows = await w.db.query<any>('select is_active, toss_seller_id from payout_accounts order by created_at');
    expect(rows.rows.map((r: any) => r.is_active)).toEqual([false, true]);
    expect(new Set(rows.rows.map((r: any) => r.toss_seller_id)).size).toBe(1);
  });

  it('선생님이 아니면 등록할 수 없고, 사업자는 사업자 정보가 필요하다 · 입력 검증', async () => {
    expect((await w.call('PUT', '/payout-account', B, ACCOUNT)).status).toBe(403);
    expect((await w.call('PUT', '/payout-account', E, { ...ACCOUNT, businessType: 'INDIVIDUAL_BUSINESS' })).status).toBe(400);
    expect((await w.call('PUT', '/payout-account', E, { ...ACCOUNT, bankCode: '92' })).status).toBe(400);
    expect((await w.call('PUT', '/payout-account', E, { ...ACCOUNT, phone: '021234567' })).status).toBe(400);
    expect(f.calls).toHaveLength(0);
  });

  it('토스가 셀러 등록을 거절하면 400, 저장하지 않는다', async () => {
    f.failWith(new TossError(400, 'INVALID_ACCOUNT', '계좌 확인 실패'));
    const res = await w.call('PUT', '/payout-account', E, ACCOUNT);
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('payout.seller_rejected');
    expect((await w.db.query('select 1 from payout_accounts')).rows).toHaveLength(0);
  });

  it('지급: 선생님별로 모아 한 번에 요청 → 완료 웹훅이면 정산 지급 완료', async () => {
    const o1 = await payableSettlement();
    const o2 = await payableSettlement();
    await verifiedAccount();
    const res = await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'SCHEDULED', payoutDate: '2099-01-10' });
    expect(res.status).toBe(201);
    const out = await w.json(res);
    expect(out.skipped).toEqual([]);
    expect(out.errors).toEqual([]);
    expect(out.payouts).toHaveLength(1);
    expect(out.payouts[0]).toMatchObject({ amountKrw: 40000, status: 'requested', settlementCount: 2, payoutDate: '2099-01-10' });
    const req = f.calls.find((c) => c.op === 'requestPayouts')!;
    expect(req.key).toBe(`payout-${out.payouts[0].id}`);
    expect((req.arg as PayoutRequest[])[0]).toMatchObject({
      refPayoutId: out.payouts[0].id,
      scheduleType: 'SCHEDULED',
      payoutDate: '2099-01-10',
      amount: { currency: 'KRW', value: 40000 },
      transactionDescription: '레슨링크정산',
    });
    expect((await settlementStatus(o1)).status).toBe('processing');
    const mine = await w.json(await w.call('GET', '/settlements', E));
    expect(mine.totals).toMatchObject({ payableKrw: 0, processingKrw: 40000 });

    // 다시 눌러도 같은 정산을 또 보내지 않는다
    expect((await w.json(await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' }))).payouts).toEqual([]);

    // 웹훅 본문의 상태는 믿지 않는다: 토스 쪽이 아직 REQUESTED면 그대로
    const tossId = [...f.payouts.keys()][0]!;
    const fakeBody = { eventType: 'payout.changed', eventId: 'ev-1', entityBody: { id: tossId, status: 'COMPLETED' } };
    expect((await webhook(fakeBody)).status).toBe(200);
    expect((await settlementStatus(o1)).status).toBe('processing');

    // 실제로 완료되면 반영, 같은 알림은 한 번만
    f.payouts.get(tossId)!.status = 'COMPLETED';
    expect((await webhook({ ...fakeBody, eventId: 'ev-2' })).status).toBe(200);
    expect((await settlementStatus(o1)).status).toBe('paid');
    expect((await settlementStatus(o2)).status).toBe('paid');
    const n = f.calls.filter((c) => c.op === 'getPayout').length;
    await webhook({ ...fakeBody, eventId: 'ev-2' });
    expect(f.calls.filter((c) => c.op === 'getPayout').length).toBe(n);
    const list = await w.json(await w.call('GET', '/admin/payouts', 'w-admin'));
    expect(list.payouts[0]).toMatchObject({ status: 'completed', tossStatus: 'COMPLETED' });
  });

  it('테스트 결제로 생긴 정산은 지급 요청에서 빠진다', async () => {
    const real = await payableSettlement();
    const test = await payableSettlement();
    await w.db.query(`update settlements set is_test = true where order_id = $1`, [test]);
    await verifiedAccount();
    const out = await w.json(await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' }));
    expect(out.payouts).toHaveLength(1);
    expect(out.payouts[0]).toMatchObject({ amountKrw: 20000, settlementCount: 1 });
    expect((await settlementStatus(real)).status).toBe('processing');
    expect((await settlementStatus(test)).status).toBe('payable');
    const mine = (await w.json(await w.call('GET', '/settlements', E))).settlements;
    expect(mine.find((s: any) => s.orderId === test).isTest).toBe(true);
    expect(mine.find((s: any) => s.orderId === real).isTest).toBe(false);
  });

  it('서명이 틀린 웹훅은 403', async () => {
    expect((await webhook({ eventType: 'payout.changed', eventId: 'x', entityBody: { id: 'FPA_1' } }, { sign: false })).status).toBe(403);
  });

  it('지급 실패면 정산을 다시 지급 대상으로(사유), 그 사이 환불된 주문은 취소', async () => {
    const o1 = await payableSettlement();
    const o2 = await payableSettlement();
    await verifiedAccount();
    await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' });
    const { transitionOrder } = await import('../src/modules/orders/orderStates.js');
    await w.db.transaction((tx: any) => transitionOrder(tx, o2, 'refund_requested', { actor: 'admin', userId: null }));
    const tossId = [...f.payouts.keys()][0]!;
    Object.assign(f.payouts.get(tossId)!, { status: 'FAILED', error: { code: 'BANK', message: '계좌 오류' } });
    await webhook({ eventType: 'payout.changed', eventId: 'ev-f', entityBody: { id: tossId } });
    expect(await settlementStatus(o1)).toEqual({ status: 'payable', failure_reason: '지급 실패 — FAILED: 계좌 오류' });
    expect((await settlementStatus(o2)).status).toBe('cancelled');
    const list = await w.json(await w.call('GET', '/admin/payouts', 'w-admin'));
    expect(list.payouts[0]).toMatchObject({ status: 'failed', failureReason: 'FAILED: 계좌 오류' });
  });

  it('본인인증 전 · 계좌 없는 선생님은 건너뛰고 이유를 알려 준다', async () => {
    await payableSettlement();
    let out = await w.json(await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' }));
    expect(out.payouts).toEqual([]);
    expect(out.skipped[0]).toMatchObject({ amountKrw: 20000, reason: '정산 계좌 없음' });
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    out = await w.json(await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' }));
    expect(out.skipped[0].reason).toBe('계좌 확인 전(APPROVAL_REQUIRED)');
    expect(f.calls.some((c) => c.op === 'requestPayouts')).toBe(false);
  });

  it('토스가 지급을 거절하면 실패로 끝내고 정산을 돌려놓는다 · 연결 오류면 같은 멱등키로 다시 보낸다', async () => {
    const o1 = await payableSettlement();
    await verifiedAccount();
    f.failWith(new TossError(400, 'EXCEED_LIMIT', '주간 한도 초과'));
    let out = await w.json(await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' }));
    expect(out.errors[0].error).toBe('EXCEED_LIMIT: 주간 한도 초과');
    expect((await settlementStatus(o1)).status).toBe('payable');

    f.failWith(new Error('network down'));
    out = await w.json(await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' }));
    const id = out.payouts[0].id;
    expect(out.payouts[0].status).toBe('creating');
    expect((await settlementStatus(o1)).status).toBe('processing');
    f.failWith(null);
    const synced = await w.json(await w.call('POST', `/admin/payouts/${id}/sync`, 'w-admin'));
    expect(synced.payout.status).toBe('in_progress');
    const keys = f.calls.filter((c) => c.op === 'requestPayouts').map((c) => c.key);
    expect(keys.slice(-2)).toEqual([`payout-${id}`, `payout-${id}`]);
  });

  it('예약 지급일 검증 · 관리자만', async () => {
    expect((await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'SCHEDULED' })).status).toBe(400);
    expect((await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'SCHEDULED', payoutDate: '2020-01-01' })).status).toBe(400);
    expect((await w.call('POST', '/admin/payouts', E, { scheduleType: 'EXPRESS' })).status).toBe(403);
  });

  it('지급 진행 중에는 계좌를 바꿀 수 없다', async () => {
    await payableSettlement();
    await verifiedAccount();
    await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' });
    expect((await w.call('PUT', '/payout-account', E, ACCOUNT)).status).toBe(409);
  });

  it('예약 작업: 웹훅이 없는 승인 반려도 토스에 물어 반영한다', async () => {
    const o1 = await payableSettlement();
    await verifiedAccount();
    await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'SCHEDULED', payoutDate: '2099-01-10' });
    const tossId = [...f.payouts.keys()][0]!;
    f.payouts.get(tossId)!.status = 'APPROVAL_REJECTED';
    const run = () => w.call('POST', '/jobs/payouts', undefined, undefined, { 'x-jobs-token': 'j' });
    expect(await w.json(await run())).toEqual({ checked: 0, errors: 0 }); // 30분 전에는 건너뜀
    await w.db.query(`alter table payouts disable trigger payouts_updated_at`);
    await w.db.query(`update payouts set updated_at = now() - interval '1 hour'`);
    expect(await w.json(await run())).toEqual({ checked: 1, errors: 0 });
    expect((await settlementStatus(o1)).status).toBe('payable');
    const list = await w.json(await w.call('GET', '/admin/payouts', 'w-admin'));
    expect(list.payouts[0]).toMatchObject({ status: 'canceled', tossStatus: 'APPROVAL_REJECTED' });
  });
});
