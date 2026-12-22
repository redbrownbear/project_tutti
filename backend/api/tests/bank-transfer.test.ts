import { beforeEach, describe, expect, it } from 'vitest';
import type { TransferRequest, TransferResult } from '../src/modules/payouts/bankTransfer.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 가짜 은행: 답을 정해 두고, 받은 이체 요청을 모은다 */
function fakeBank() {
  const sent: TransferRequest[] = [];
  const bank = {
    sent,
    reply: { state: 'success', bankRef: 'B1' } as TransferResult | Error,
    found: { state: 'pending' } as TransferResult | Error,
    client: {
      name: 'fake',
      send: async (r: TransferRequest) => {
        sent.push(r);
        if (bank.reply instanceof Error) throw bank.reply;
        return bank.reply;
      },
      lookup: async () => {
        if (bank.found instanceof Error) throw bank.found;
        return bank.found;
      },
    },
  };
  return bank;
}

describe('자동 송금(승인 → 이체 → 결과 반영)', () => {
  let w: World;
  let bank: ReturnType<typeof fakeBank>;
  let seq = 0;
  const E = 'w-expert';
  const A = 'w-admin';
  const act = (id: string, a: string, body: object = {}, uid = A) => w.call('POST', `/admin/bank-payouts/${id}/${a}`, uid, body);
  const auto = (on: boolean) => w.db.query(`update app_settings set value = $1 where key = 'bank_auto_transfer_enabled'`, [String(on)]);
  const status = async (id: string) => (await w.db.query<any>('select status, transfer_provider from payouts where id = $1', [id])).rows[0];
  const settled = async (id: string) => (await w.db.query<any>('select status from settlements where payout_id = $1', [id])).rows.map((r: any) => r.status);
  const sync = async () => w.json(await w.call('POST', '/jobs/payouts', undefined, undefined, { 'x-jobs-token': 'j' }));

  beforeEach(async () => {
    bank = fakeBank();
    w = await makeWorld({ bankPayout: { accountKey: Buffer.alloc(32, 7), transfer: bank.client }, jobsToken: 'j' });
    await auto(true);
    await w.call('PUT', '/payout-account', E, { bankCode: '004', accountNumber: '100012345678', holderName: '김선생' });
    await w.call('PUT', '/settlements/tax-profile', E, { incomeType: 'business', legalName: '김선생', consent: true });
  });

  /** 지급 대상 정산(실수령 20,000)을 넣고 묶어서 검토까지 */
  async function reviewing(): Promise<string> {
    const { order } = await w.json(await w.call('POST', '/orders', `bt-buyer-${++seq}`, { serviceId: w.services.audio }));
    await w.db.query(
      `insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw, status, payable_at)
       select id, expert_id, 30000, 10000, 20000, 'payable', now() from orders where id = $1`,
      [order.id],
    );
    const { payouts } = await w.json(await w.call('POST', '/admin/bank-payouts', A));
    expect(payouts).toHaveLength(1);
    expect((await act(payouts[0].id, 'review')).status).toBe(200);
    return payouts[0].id;
  }

  it('승인하면 원천세를 뺀 금액을 한 번만 보내고, 성공하면 정산이 지급 완료된다', async () => {
    expect((await w.json(await w.call('GET', '/admin/bank-payouts', A))).autoTransfer).toBe(true);
    const id = await reviewing();
    expect((await act(id, 'approve', {}, E)).status).toBe(403);
    expect(bank.sent).toHaveLength(0);
    // 동시에 두 번 눌러도 한 번만 나간다
    const res = await Promise.all([act(id, 'approve'), act(id, 'approve')]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(bank.sent).toEqual([
      { transferId: id, bankCode: '004', accountNumber: '100012345678', holderName: '김선생', amountKrw: 19340, memo: '레슨링크정산' },
    ]);
    expect(await status(id)).toEqual({ status: 'completed', transfer_provider: 'fake' });
    expect(await settled(id)).toEqual(['paid']);
    expect((await act(id, 'send')).status).toBe(409);
    expect(bank.sent).toHaveLength(1);
  });

  it('접수만 되면 기다렸다가 예약 작업이 결과를 넣는다 · 기다리는 동안 손으로 결과를 못 넣는다', async () => {
    bank.reply = { state: 'pending' };
    const id = await reviewing();
    expect((await w.json(await act(id, 'approve'))).payout).toMatchObject({ status: 'processing', transferProvider: 'fake' });
    expect((await act(id, 'result', { result: 'failed' })).status).toBe(409);
    expect(await sync()).toEqual({ checked: 1, errors: 0 });
    expect((await status(id)).status).toBe('processing');
    // 정책을 꺼도 이미 보낸 건은 확인한다
    await auto(false);
    bank.found = { state: 'success', bankRef: 'B2' };
    await sync();
    expect((await status(id)).status).toBe('completed');
    expect(await sync()).toEqual({ checked: 0, errors: 0 });
    expect(bank.sent).toHaveLength(1);
  });

  it('응답을 못 받으면 결과 모름으로 묶어 두고 다시 보내지 않는다. 조회로 확인되면 반영', async () => {
    bank.reply = new Error('timeout');
    const id = await reviewing();
    expect((await w.json(await act(id, 'approve'))).payout.status).toBe('unknown');
    expect((await w.json(await w.call('POST', '/admin/bank-payouts', A))).payouts).toEqual([]);
    bank.found = { state: 'not_found' };
    await sync();
    expect((await status(id)).status).toBe('unknown');
    bank.found = new Error('down');
    expect(await sync()).toEqual({ checked: 1, errors: 1 });
    expect(bank.sent).toHaveLength(1);
    bank.found = { state: 'failed', note: '계좌 해지' };
    await sync();
    expect((await status(id)).status).toBe('failed');
    // 실패가 확인된 뒤에만 다시 지급 대상
    expect((await w.json(await w.call('POST', '/admin/bank-payouts', A))).payouts).toHaveLength(1);
  });

  it('오래 처리 중이면 결과 모름으로 바꿔 관리자가 확인한다', async () => {
    bank.reply = { state: 'pending' };
    const id = await reviewing();
    await act(id, 'approve');
    await w.db.query('alter table payouts disable trigger payouts_updated_at');
    await w.db.query(`update payouts set updated_at = now() - interval '31 minutes' where id = $1`, [id]);
    await sync();
    expect((await status(id)).status).toBe('unknown');
    expect((await act(id, 'result', { result: 'success', bankRef: '은행 확인' })).status).toBe(200);
    expect(await settled(id)).toEqual(['paid']);
  });

  it('정책이 꺼져 있으면 승인만 하고 돈을 보내지 않는다. 켠 뒤에 따로 보낼 수 있다', async () => {
    await auto(false);
    const id = await reviewing();
    expect((await w.json(await act(id, 'approve'))).payout.status).toBe('approved');
    expect((await act(id, 'send')).status).toBe(503);
    expect(bank.sent).toHaveLength(0);
    await auto(true);
    expect((await w.json(await act(id, 'send'))).payout.status).toBe('completed');
    expect(bank.sent).toHaveLength(1);
  });
});
