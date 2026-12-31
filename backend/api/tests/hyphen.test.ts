import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHyphenClient, hyphenFromEnv } from '../src/modules/payouts/hyphen.js';
import type { HyphenConfig } from '../src/modules/payouts/hyphen.js';
import { kstDate } from '../src/lib/kst.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const CFG: HyphenConfig = { env: 'live', userId: 'shop', hkey: 'H', ekey: 'E', msalt: 'M', kscode: 'KS', compCode: 'C1', bankCode: '088', account: '56200000000001' };
const E = 'w-expert';
const A = 'w-admin';

/** 가짜 하이픈 서버. 답을 정해 두고 받은 요청을 모은다 */
function fakeHyphen() {
  const h = {
    calls: [] as { path: string; headers: Record<string, string>; body: Record<string, string> }[],
    send: { successYn: 'Y', replyCode: '0000' } as object | Error | number,
    look: { successYn: 'Y', amount: 19340 } as object | Error | number,
    fetch: vi.fn(async (url: any, init: any) => {
      const path = new URL(url).pathname;
      h.calls.push({ path, headers: init.headers, body: JSON.parse(init.body) });
      const a = path === '/hb0081000749' ? h.look : h.send;
      if (a instanceof Error) throw a;
      return typeof a === 'number' ? new Response('bad gateway', { status: a }) : new Response(JSON.stringify(a));
    }) as unknown as typeof fetch,
    sends: () => h.calls.filter((c) => c.path !== '/hb0081000749'),
  };
  return h;
}

describe('하이픈 송금', () => {
  let w: World;
  let h: ReturnType<typeof fakeHyphen>;
  let seq = 0;
  const deps = { accountKey: Buffer.alloc(32, 7), transfer: undefined as any };
  const today = () => kstDate(Date.now());
  const act = (id: string, a: string) => w.call('POST', `/admin/bank-payouts/${id}/${a}`, A, {});
  const row = async (id: string) => (await w.db.query<any>('select status, transfer_provider, failure_reason from payouts where id = $1', [id])).rows[0];
  const sync = async () => w.json(await w.call('POST', '/jobs/payouts', undefined, undefined, { 'x-jobs-token': 'j' }));

  beforeEach(async () => {
    h = fakeHyphen();
    w = await makeWorld({ bankPayout: deps, jobsToken: 'j' });
    deps.transfer = createHyphenClient(CFG, w.db, h.fetch);
    await w.db.query(`update app_settings set value = 'true' where key = 'bank_auto_transfer_enabled'`);
    await w.call('PUT', '/payout-account', E, { bankCode: '004', accountNumber: '100012345678', holderName: '김선생' });
    await w.call('PUT', '/settlements/tax-profile', E, { incomeType: 'business', legalName: '김선생', consent: true });
  });

  /** 실수령 20,000(이체 19,340)짜리 지급을 만들어 승인까지 */
  async function approved(): Promise<string> {
    const { order } = await w.json(await w.call('POST', '/orders', `hy-buyer-${++seq}`, { serviceId: w.services.audio }));
    await w.db.query(
      `insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw, status, payable_at) select id, expert_id, 30000, 10000, 20000, 'payable', now() from orders where id = $1`,
      [order.id],
    );
    const id = (await w.json(await w.call('POST', '/admin/bank-payouts', A))).payouts[0].id;
    await act(id, 'review');
    expect((await act(id, 'approve')).status).toBe(200);
    return id;
  }

  it('규격대로 보내고 일련번호를 000000부터 매긴다. 성공(Y)이면 지급 완료', async () => {
    const id = await approved();
    expect(h.calls).toEqual([
      {
        path: '/hb0081000748',
        headers: { 'content-type': 'application/json', 'user-id': 'shop', Hkey: 'H' },
        body: {
          ekey: 'E', msalt: 'M', kscode: 'KS', compCode: 'C1', bankCode: '088', outAccount: '56200000000001',
          seqNo: '000000', amount: '19340', inBankCode: '004', inAccount: '100012345678', inPrintContent: '레슨링크정산',
        },
      },
    ]);
    expect(await row(id)).toMatchObject({ status: 'completed', transfer_provider: 'hyphen' });
    await approved();
    expect(h.sends().map((c) => c.body.seqNo)).toEqual(['000000', '000001']);
  });

  it('일련번호는 날마다 처음부터. 같은 지급은 두 번 보내지 않는다', async () => {
    const id = await approved();
    await w.db.query(`update hyphen_transfers set send_date = send_date - 1, seq_no = 41`);
    await approved();
    expect(h.sends()[1]!.body.seqNo).toBe('000000');
    await expect(deps.transfer.send({ transferId: id, bankCode: '004', accountNumber: '1', holderName: '', amountKrw: 1, memo: '' })).rejects.toThrow('이미');
    expect(h.sends()).toHaveLength(2);
  });

  it.each([
    ['시간 초과', new Error('timeout')],
    ['HTTP 502', 502],
    ['N 전문 실패', { successYn: 'N', replyCode: '9999', replyMessage: '확인 필요' }],
    ['KS05 중복', { successYn: 'N', replyCode: 'KS05' }],
    ['KS99 처리 중', { successYn: 'N', replyCode: 'KS99' }],
    ['W 시간 초과', { successYn: 'W' }],
    ['R 재시도 필요', { successYn: 'R' }],
    ['모르는 모양', { hello: 1 }],
  ])('%s은 결과 모름으로 묶고 다시 보내지 않는다. 조회로 성공이 확인되면 완료', async (_n, reply) => {
    h.send = reply;
    h.look = { successYn: 'N', replyCode: '9999' };
    const id = await approved();
    expect((await row(id)).status).toBe('unknown');
    await sync();
    expect((await row(id)).status).toBe('unknown');
    expect((await w.json(await w.call('POST', '/admin/bank-payouts', A))).payouts).toEqual([]);
    h.look = { successYn: 'Y', amount: 19340 };
    await sync();
    expect((await row(id)).status).toBe('completed');
    expect(h.calls.at(-1)).toMatchObject({ path: '/hb0081000749', body: { proc_code: '1', oriSeqNo: '000000', inquiryDate: today().replaceAll('-', '') } });
    expect(h.sends()).toHaveLength(1);
  });

  it('조회 금액이 우리 금액과 다르면 성공으로 받지 않는다', async () => {
    h.send = new Error('timeout');
    h.look = { successYn: 'Y', amount: 100 };
    const id = await approved();
    await sync();
    expect((await row(id)).status).toBe('unknown');
  });

  it('돈이 나가지 않은 것이 확인된 코드만 실패로 처리해 다시 지급 대상으로 돌린다', async () => {
    deps.transfer = createHyphenClient({ ...CFG, failCodes: new Set(['0412']) }, w.db, h.fetch);
    h.send = { successYn: 'N', replyCode: '0412', replyMessage: '계좌 없음' };
    const id = await approved();
    expect((await row(id)).status).toBe('failed');
    h.send = { successYn: 'Y' };
    const again = await approvedAgain();
    expect(again).not.toBe(id);
    expect(h.sends().map((c) => c.body.seqNo)).toEqual(['000000', '000001']);
  });

  it('송금 전에 거절된 코드(잔액 부족 KS11)는 실패. 조회가 거절된 코드(KS19)는 송금 실패로 보지 않는다', async () => {
    h.send = { successYn: 'N', replyCode: 'KS11', replyMessage: '잔액부족' };
    const id = await approved();
    expect(await row(id)).toMatchObject({ status: 'failed', failure_reason: expect.stringContaining('KS11') });
    h.send = new Error('timeout');
    h.look = { successYn: 'N', replyCode: 'KS19' };
    const next = await approvedAgain();
    await sync();
    expect((await row(next)).status).toBe('unknown');
  });
  async function approvedAgain(): Promise<string> {
    const id = (await w.json(await w.call('POST', '/admin/bank-payouts', A))).payouts[0].id;
    await act(id, 'review');
    await act(id, 'approve');
    return id;
  }

  it('환경 변수: 하나라도 비면 연결하지 않고, DEV는 테스트용 주소만 · LIVE는 실제 송금만 통한다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const base: Record<string, string> = {
      HYPHEN_USER_ID: 'u', HYPHEN_HKEY: 'h', HYPHEN_EKEY: 'e', HYPHEN_MSALT: 'm', HYPHEN_KSCODE: 'k', HYPHEN_COMP_CODE: 'c', HYPHEN_BANK_CODE: '088', HYPHEN_ACCOUNT: '1-2',
    };
    const make = (extra: Record<string, string>) => hyphenFromEnv((k) => ({ ...base, ...extra })[k], w.db, h.fetch);
    expect(make({})).toBeUndefined();
    expect(make({ HYPHEN_ENV: 'live', DEV_ACCESS: '1' })).toBeUndefined();
    expect(make({ HYPHEN_ENV: 'test' })).toBeUndefined();
    expect(make({ HYPHEN_ENV: 'live', HYPHEN_MSALT: '' })).toBeUndefined();
    expect(make({ HYPHEN_ENV: 'live' })?.name).toBe('hyphen');
    deps.transfer = make({ HYPHEN_ENV: 'test', DEV_ACCESS: '1' });
    expect(deps.transfer.name).toBe('hyphen-test');
    await approved();
    expect(h.calls[0]).toMatchObject({ path: '/hb0082000748', headers: { 'hyphen-gustation': 'Y' }, body: { outAccount: '12' } });
  });
});
