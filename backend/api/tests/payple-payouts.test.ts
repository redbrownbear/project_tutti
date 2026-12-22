import { beforeEach, describe, expect, it } from 'vitest';
import { createPaypleHubClient, inTransferBlackout, transferStatus } from '../src/modules/payouts/payple.js';
import type { HubResult, PaypleHubClient } from '../src/modules/payouts/payple.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 가짜 페이플 정산지급대행: 대기 → 실행 → 결과(기본은 처리 중, complete()로 완료) */
function fakeHub(env: 'test' | 'live' = 'live') {
  const calls: { op: string; arg?: unknown }[] = [];
  const transfers = new Map<string, { group: string; amount: number; result: string; executed: boolean }>();
  let holder = '김선생';
  let requestReply: HubResult | null = null;
  const client: PaypleHubClient = {
    env,
    async inquireAccount(i) {
      calls.push({ op: 'inquire', arg: i });
      return { result: 'A0000', billing_tran_id: `bill-${i.accountNumber}`, account_holder_name: holder };
    },
    async requestTransfer(i) {
      calls.push({ op: 'request', arg: i });
      if (requestReply) return requestReply;
      transfers.set(i.distinctKey, transfers.get(i.distinctKey) ?? { group: 'G1', amount: i.amount, result: 'A0001', executed: false });
      return { result: 'A0000', group_key: 'G1', distinct_key: i.distinctKey, tran_amt: String(i.amount) };
    },
    async executeTransfer(i) {
      calls.push({ op: 'execute', arg: i });
      for (const t of transfers.values()) if (t.group === i.groupKey) t.executed = true;
      return { result: 'A0000', group_key: i.groupKey };
    },
    async getTransfer(key) {
      calls.push({ op: 'get', arg: key });
      const t = transfers.get(key);
      return t ? { result: t.result, distinct_key: key, api_tran_id: `api-${key}`, tran_amt: String(t.amount) } : { result: 'A0998' };
    },
  };
  return {
    client,
    calls,
    transfers,
    setHolder: (h: string) => (holder = h),
    replyRequest: (r: HubResult | null) => (requestReply = r),
    finish: (result = 'A0000') => {
      for (const t of transfers.values()) t.result = result;
    },
  };
}

const NOON = () => new Date('2026-12-20T03:00:00Z'); // 한국 12시
const NIGHT = () => new Date('2026-12-20T14:30:00Z'); // 한국 23:30

describe('페이플 정산지급대행', () => {
  let w: World;
  let h: ReturnType<typeof fakeHub>;
  let now = NOON;
  const B = 'pp-buyer';
  const E = 'w-expert';
  const ACCOUNT = { businessType: 'INDIVIDUAL', bankCode: '004', accountNumber: '100012345678', holderName: '김선생', holderInfo: '900101' };

  beforeEach(async () => {
    h = fakeHub();
    now = NOON;
    w = await makeWorld({
      payments: { toss: fakeToss().toss, clientKey: 'ck' },
      paypleHub: { client: h.client, webhookUrl: 'https://api.example/payouts/payple/webhook', now: () => now() },
      jobsToken: 'j',
    });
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
  const settlement = async (orderId: string) =>
    (await w.db.query<{ status: string; paid_note: string | null }>('select status, paid_note from settlements where order_id = $1', [orderId])).rows[0]!;
  const payoutRow = async () => (await w.db.query<any>('select * from payouts order by created_at desc limit 1')).rows[0];
  const createPayout = () => w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' });
  const hook = (body: object) =>
    w.app.request('/payouts/payple/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('계좌 등록: 실명조회로 빌링키를 받고 계좌번호는 끝 4자리만 남긴다', async () => {
    const res = await w.call('PUT', '/payout-account', E, ACCOUNT);
    expect(res.status).toBe(200);
    expect((await w.json(res)).account).toMatchObject({ provider: 'payple', accountMasked: '****5678', status: 'VERIFIED', canReceive: true });
    expect(h.calls[0]).toEqual({
      op: 'inquire',
      arg: { bankCode: '004', accountNumber: '100012345678', holderInfoType: '0', holderInfo: '900101', subId: expect.any(String) },
    });
    const row = (await w.db.query<any>('select provider, payple_billing_tran_id, account_masked from payout_accounts where is_active')).rows[0];
    expect(row).toEqual({ provider: 'payple', payple_billing_tran_id: 'bill-100012345678', account_masked: '****5678' });
    const mine = await w.json(await w.call('GET', '/payout-account', E));
    expect(mine).toMatchObject({ provider: 'payple', available: true, account: { canReceive: true } });
  });

  it('예금주 이름이 다르면 거절, 법인은 사업자번호로 조회', async () => {
    h.setHolder('다른사람');
    const bad = await w.call('PUT', '/payout-account', E, ACCOUNT);
    expect(bad.status).toBe(400);
    expect((await w.json(bad)).error.code).toBe('payout.holder_mismatch');
    h.setHolder('주식회사 레슨');
    const corp = await w.call('PUT', '/payout-account', E, { ...ACCOUNT, businessType: 'CORPORATE', holderName: '(주)레슨', holderInfo: '1234567890' });
    expect(corp.status).toBe(200);
    expect((h.calls.at(-1)!.arg as any).holderInfoType).toBe('6');
    const short = await w.call('PUT', '/payout-account', E, { ...ACCOUNT, businessType: 'CORPORATE', holderInfo: '900101' });
    expect(short.status).toBe(400);
  });

  it('지급: 이체 대기 → 그룹 실행 → 웹훅(조회로 다시 확인) → 정산 지급 완료', async () => {
    const o1 = await payableSettlement();
    const o2 = await payableSettlement();
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    const res = await createPayout();
    expect(res.status).toBe(201);
    const body = await w.json(res);
    expect(body.errors).toEqual([]);
    expect(body.payouts).toHaveLength(1);
    expect(body.payouts[0]).toMatchObject({ provider: 'payple', status: 'in_progress', settlementCount: 2 });
    const p = await payoutRow();
    expect(p.payple_distinct_key).toBe(p.id.replace(/-/g, ''));
    const req = h.calls.find((c) => c.op === 'request')!.arg as any;
    expect(req).toMatchObject({ billingTranId: 'bill-100012345678', amount: Number(p.amount_krw), printContent: '레슨링크정산' });
    // 라이브는 웹훅 주소를 실행 요청에 넣지 않는다(파트너관리자에 등록)
    expect(h.calls.find((c) => c.op === 'execute')!.arg).toEqual({ groupKey: 'G1', billingTranId: 'ALL', type: 'NOW', webhookUrl: undefined });
    expect((await settlement(o1)).status).toBe('processing');

    // 처리 중 웹훅은 상태를 바꾸지 않는다
    expect((await hook({ result: 'A0001', distinct_key: p.payple_distinct_key })).status).toBe(200);
    expect((await payoutRow()).status).toBe('in_progress');
    // 본문이 성공이라 해도 조회 결과가 처리 중이면 그대로
    await hook({ result: 'A0000', distinct_key: p.payple_distinct_key, api_tran_id: 'x' });
    expect((await payoutRow()).status).toBe('in_progress');
    h.finish('A0000');
    await hook({ result: 'A0000', distinct_key: p.payple_distinct_key, api_tran_id: 'y' });
    expect(await payoutRow()).toMatchObject({ status: 'completed', payple_result: 'A0000', payple_api_tran_id: `api-${p.payple_distinct_key}` });
    expect(await settlement(o1)).toEqual({ status: 'paid', paid_note: '페이플 지급대행' });
    expect((await settlement(o2)).status).toBe('paid');
  });

  it('계좌 오류(A0009)면 실패, 정산은 다시 지급 대상, 계좌는 다시 확인해야 한다', async () => {
    const o1 = await payableSettlement();
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    await createPayout();
    const p = await payoutRow();
    h.finish('A0009');
    const sync = await w.call('POST', `/admin/payouts/${p.id}/sync`, 'w-admin');
    expect((await w.json(sync)).payout).toMatchObject({ status: 'failed' });
    expect((await settlement(o1)).status).toBe('payable');
    const acct = (await w.json(await w.call('GET', '/payout-account', E))).account;
    expect(acct).toMatchObject({ canReceive: false, status: 'REVERIFY_REQUIRED' });
    // 다시 지급하면 계좌 확인 필요로 건너뛴다
    const again = await w.json(await createPayout());
    expect(again.skipped[0]).toMatchObject({ reason: '정산 계좌 다시 확인 필요' });
  });

  it('대기 등록을 거절하면 실패로 끝내고 정산을 돌려놓는다', async () => {
    const o1 = await payableSettlement();
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    h.replyRequest({ result: 'A0010', message: '잔액 부족' });
    const body = await w.json(await createPayout());
    expect(body.errors[0].error).toContain('잔액 부족');
    expect((await payoutRow()).status).toBe('failed');
    expect((await settlement(o1)).status).toBe('payable');
  });

  it('23:00~01:00에는 지급을 만들지 않고, 실행 전 건은 예약 작업이 01시 이후 실행한다', async () => {
    await payableSettlement();
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    now = NIGHT;
    expect((await createPayout()).status).toBe(409);
    now = NOON;
    // 실행 직전에 끊겼다고 치고 requested로 남긴다
    h.replyRequest(null);
    await createPayout();
    const p = await payoutRow();
    await w.db.query(`update payouts set status = 'requested', checked_at = now() - interval '1 hour' where id = $1`, [p.id]);
    h.calls.length = 0;
    const jobs = await w.app.request('/jobs/payouts', { method: 'POST', headers: { 'x-jobs-token': 'j' } });
    expect(jobs.status).toBe(200);
    expect(h.calls.map((c) => c.op)).toEqual(['execute']);
    expect((await payoutRow()).status).toBe('in_progress');
  });

  it('예약 지급은 페이플에서 안 된다', async () => {
    const res = await w.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'SCHEDULED', payoutDate: '2099-01-01' });
    expect(res.status).toBe(400);
  });

  it('테스트 서버는 1,000원 고정 · 웹훅 주소를 실행에 넣는다 · 예금주 확인을 건너뛴다', async () => {
    const t = fakeHub('test');
    const tw = await makeWorld({
      payments: { toss: fakeToss().toss, clientKey: 'ck' },
      paypleHub: { client: t.client, webhookUrl: 'https://api.example/payouts/payple/webhook', now: NOON },
    });
    t.setHolder('김이플');
    expect((await tw.call('PUT', '/payout-account', E, ACCOUNT)).status).toBe(200);
    w = tw;
    await payableSettlement();
    await tw.call('POST', '/admin/payouts', 'w-admin', { scheduleType: 'EXPRESS' });
    expect((t.calls.find((c) => c.op === 'request')!.arg as any).amount).toBe(1000);
    expect((t.calls.find((c) => c.op === 'execute')!.arg as any).webhookUrl).toBe('https://api.example/payouts/payple/webhook');
  });
});

describe('페이플 정산지급대행 클라이언트', () => {
  it('요청마다 토큰을 받아 Bearer로 보낸다', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const client = createPaypleHubClient(
      { env: 'test', cstId: 'c', custKey: 'k' },
      {
        fetch: (async (url: string, init: RequestInit) => {
          seen.push({ url, init });
          if (url.endsWith('/oauth/token')) return new Response(JSON.stringify({ result: 'T0000', access_token: 'tok' }));
          return new Response(JSON.stringify({ result: 'A0000' }));
        }) as unknown as typeof fetch,
      },
    );
    await client.getTransfer('dk');
    expect(seen.map((s) => s.url)).toEqual(['https://demohub.payple.kr/oauth/token', 'https://demohub.payple.kr/transfer/result']);
    expect(JSON.parse(String(seen[0]!.init.body)).code).toMatch(/^[0-9a-f]{10}$/);
    expect((seen[1]!.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(String(seen[1]!.init.body))).toEqual({ cst_id: 'c', custKey: 'k', distinct_key: 'dk' });
  });

  it('결과 코드 · 실행 불가 시간', () => {
    expect(transferStatus('A0000')).toBe('completed');
    expect(transferStatus('A0009')).toBe('failed');
    expect(transferStatus('A0001')).toBe('pending');
    expect(transferStatus('A0998')).toBe('pending');
    expect(inTransferBlackout(NIGHT())).toBe(true);
    expect(inTransferBlackout(new Date('2026-12-20T15:59:00Z'))).toBe(true); // 00:59
    expect(inTransferBlackout(new Date('2026-12-20T16:00:00Z'))).toBe(false); // 01:00
    expect(inTransferBlackout(NOON())).toBe(false);
  });
});
