import { beforeEach, describe, expect, it } from 'vitest';
import { createBoltaClient, sameHolder } from '../src/modules/payouts/accountHolder.js';
import type { HolderLookup } from '../src/modules/payouts/accountHolder.js';
import { createTestTransferClient } from '../src/modules/payouts/testTransfer.js';
import { exportSharedData, importSharedData } from '../src/modules/jobs/sharedData.js';
import { parseRrn, purgeRrn } from '../src/modules/settlements/rrn.js';
import { dueDate } from '../src/modules/settlements/taxReport.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const KEY = Buffer.alloc(32, 7);
const E = 'w-expert';
const A = 'w-admin';
const ACCOUNT = { bankCode: '004', accountNumber: '100012345678', holderName: '김선생', consent: true };
const TAX = { incomeType: 'business', legalName: '김선생', consent: true, taxpayerKind: 'individual' };
const RRN = '900101-1234567';

describe('주민등록번호 형식', () => {
  it('생년월일이 실제 날짜인지 보고, 뒷자리는 가린다', () => {
    const now = Date.parse('2026-12-22T00:00:00Z');
    expect(parseRrn(RRN, now)).toEqual({ digits: '9001011234567', masked: '900101-*******', foreigner: false });
    expect(parseRrn('010203 5123456', now)?.foreigner).toBe(true);
    for (const bad of ['900231-1234567', '901301-1234567', '270101-3234567', '900101-123456', 'abc', '']) expect([bad, parseRrn(bad, now)]).toEqual([bad, null]);
  });
});

describe('예금주 이름 비교 · 볼타 응답', () => {
  it('띄어쓰기 · 회사 표기 차이는 같은 이름, 다른 이름은 다르다', () => {
    expect(sameHolder('김 선생', '김선생')).toBe(true);
    expect(sameHolder('주식회사 소리', '(주)소리')).toBe(true);
    expect(sameHolder('Alexander Hamilton', 'ALEXANDERHAMI')).toBe(true);
    expect(sameHolder('김선생님', '김선생')).toBe(false);
    expect(sameHolder('김선생', '')).toBe(false);
  });
  it('계좌 문제와 은행 장애를 나눈다', async () => {
    const reqs: { url: string; init: RequestInit }[] = [];
    const with_ = (status: number, body: unknown) =>
      createBoltaClient('test_key', (async (url: string, init: RequestInit) => {
        reqs.push({ url, init });
        return new Response(body === null ? null : JSON.stringify(body), { status });
      }) as unknown as typeof fetch);
    expect(await with_(200, { bankCode: '088', accountNumber: '1000000001', holderName: '홍길동' }).lookup('088', '1000000001')).toEqual({ state: 'found', holderName: '홍길동' });
    expect(reqs[0]!.url).toBe('https://xapi.bolta.io/v1/bankAccountHolders:inquire');
    expect((reqs[0]!.init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('test_key:').toString('base64')}`);
    expect((await with_(400, { code: 'ACCOUNT_NOT_VERIFIED' }).lookup('088', '1')).state).toBe('not_found');
    for (const [s, b] of [[503, { code: 'BANK_UNAVAILABLE' }], [402, { code: 'PAYMENT_REQUIRED' }], [401, null], [200, {}]] as const)
      expect((await with_(s, b).lookup('088', '1')).state).toBe('unavailable');
    const down = createBoltaClient('k', (async () => { throw new Error('x'); }) as unknown as typeof fetch);
    expect((await down.lookup('088', '1')).state).toBe('unavailable');
  });
});

describe('계좌 · 주민등록번호 · 세금 신고', () => {
  let w: World;
  let reply: HolderLookup;
  let asked: string[];
  let seq = 0;
  const set = (key: string, v: unknown) =>
    w.db.query(`insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(v)]);
  const act = (id: string, a: string, body: object = {}) => w.call('POST', `/admin/bank-payouts/${id}/${a}`, A, body);
  const create = async () => w.json(await w.call('POST', '/admin/bank-payouts', A));
  const code = async (r: Response) => [r.status, ((await r.json()) as any).error?.code];
  const profile = async () => (await w.json(await w.call('GET', '/settlements/self', E))).taxProfile;
  async function payable(net = 20000) {
    const { order } = await w.json(await w.call('POST', '/orders', `pt-buyer-${++seq}`, { serviceId: w.services.audio }));
    await w.db.query(`insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw, status, payable_at) select id, expert_id, 30000, $2, $3, 'payable', now() from orders where id = $1`, [order.id, 30000 - net, net]);
  }
  async function pay(at?: string) {
    const { payouts } = await create();
    expect(payouts).toHaveLength(1);
    const id = payouts[0].id;
    for (const [a, b] of [['review', {}], ['approve', {}]] as const) expect((await act(id, a, b)).status).toBe(200);
    expect((await w.call('POST', '/admin/bank-payouts/export', A, { ids: [id] })).status).toBe(200);
    expect((await act(id, 'result', { result: 'success' })).status).toBe(200);
    if (at) await w.db.query('update payouts set completed_at = $2 where id = $1', [id, at]);
    return id;
  }

  beforeEach(async () => {
    reply = { state: 'found', holderName: '김선생' };
    asked = [];
    w = await makeWorld({
      bankPayout: { accountKey: KEY, accountHolder: { name: 'fake', lookup: async (_b, n) => (asked.push(n), reply) } },
      jobsToken: 'j',
    });
    await set('payout_account_open', true);
  });

  it('은행에 등록된 이름과 맞을 때만 계좌를 저장하고, 은행이 알려 준 이름은 드러내지 않는다', async () => {
    reply = { state: 'found', holderName: '박다른' };
    const res = await w.call('PUT', '/payout-account', E, ACCOUNT);
    const text = await res.text();
    expect([res.status, text.includes('payout.holder_mismatch'), text.includes('박다른')]).toEqual([400, true, false]);
    reply = { state: 'not_found' };
    expect(await code(await w.call('PUT', '/payout-account', E, ACCOUNT))).toEqual([400, 'payout.account_not_found']);
    reply = { state: 'unavailable', note: 'x' };
    expect(await code(await w.call('PUT', '/payout-account', E, ACCOUNT))).toEqual([503, 'payout.holder_check_unavailable']);
    expect((await w.db.query('select 1 from payout_accounts')).rows).toHaveLength(0);
    reply = { state: 'found', holderName: '김선생' };
    expect((await w.call('PUT', '/payout-account', E, ACCOUNT)).status).toBe(200);
    const row = (await w.db.query<any>('select holder_verified_at, holder_verified_by, consent_at from payout_accounts where is_active')).rows[0];
    expect(row).toMatchObject({ holder_verified_at: expect.anything(), holder_verified_by: 'fake', consent_at: expect.anything() });
    // 하루 5번까지만 은행에 묻는다(비용 · 남의 계좌 이름 알아내기)
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    expect(await code(await w.call('PUT', '/payout-account', E, ACCOUNT))).toEqual([429, 'payout.holder_check_limit']);
    expect(asked).toHaveLength(5);
  });

  it('계좌를 바꾸면 본인에게 알린다(처음 등록은 알리지 않음)', async () => {
    const notes = async () => (await w.db.query<any>(`select title, body from notifications where title like '정산 받을 계좌%'`)).rows;
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    expect(await notes()).toEqual([]);
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, accountNumber: '200012349999' });
    expect(await notes()).toEqual([{ title: '정산 받을 계좌가 바뀌었어요', body: expect.stringContaining('9999') }]);
  });

  it('예금주와 실명이 다르면 지급을 만들지 않고, 그 뒤에 실명이 바뀌어도 승인이 막힌다', async () => {
    await payable();
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, legalName: '이다른' });
    expect((await create()).skipped[0].reason).toContain('실명과 다름');
    await w.call('PUT', '/settlements/tax-profile', E, TAX);
    const p = (await create()).payouts[0];
    expect(p).toMatchObject({ holderMatches: true, holderVerifiedAt: expect.any(String) });
    await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, legalName: '이다른' });
    await act(p.id, 'review');
    expect(await code(await act(p.id, 'approve'))).toEqual([409, 'payout.holder_mismatch']);
  });

  it('은행 확인 전에 등록한 계좌는 승인할 때 확인한다', async () => {
    await payable();
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    await w.call('PUT', '/settlements/tax-profile', E, TAX);
    await w.db.query('update payout_accounts set holder_verified_at = null, holder_verified_by = null');
    const id = (await create()).payouts[0].id;
    await act(id, 'review');
    reply = { state: 'found', holderName: '박다른' };
    expect(await code(await act(id, 'approve'))).toEqual([400, 'payout.holder_mismatch']);
    reply = { state: 'found', holderName: '김선생' };
    const n = asked.length;
    expect((await act(id, 'approve')).status).toBe(200);
    expect(asked.length).toBe(n + 1);
    expect((await w.db.query<any>('select holder_verified_by from payout_accounts where is_active')).rows[0].holder_verified_by).toBe('fake');
  });

  it('주민등록번호는 정책을 켰을 때만 받고, 암호화해 두며, 켜져 있으면 있어야 지급된다', async () => {
    await payable();
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    expect(await code(await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, rrn: RRN }))).toEqual([503, 'tax.rrn_closed']);
    await set('tax_rrn_open', true);
    expect((await w.call('PUT', '/settlements/tax-profile', E, TAX)).status).toBe(200);
    expect((await create()).skipped[0].reason).toBe('주민등록번호 없음');
    expect(await code(await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, rrn: '900231-1234567' }))).toEqual([400, 'tax.invalid_rrn']);
    const res = await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, rrn: RRN });
    const text = await res.text();
    expect(text).toContain('900101-*******');
    expect(text).not.toContain('234567');
    const row = (await w.db.query<any>('select * from expert_tax_profiles')).rows[0];
    expect(JSON.stringify(row)).not.toContain('1234567');
    // 번호 없이 다시 저장하면(예전 앱 · 실명만 바꿈) 등록한 번호는 그대로
    const { taxpayerKind: _k, ...old } = TAX;
    await w.call('PUT', '/settlements/tax-profile', E, old);
    expect(await profile()).toMatchObject({ rrnMasked: '900101-*******', taxpayerKind: 'individual' });
    expect((await create()).payouts).toHaveLength(1);
  });

  it('사업자 선생님: 세금 처리 기준을 정해야 지급되고, 원천징수를 안 하면 세금 0원 · 주민등록번호는 지운다', async () => {
    await payable();
    await set('tax_rrn_open', true);
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, rrn: RRN });
    const biz = { ...TAX, taxpayerKind: 'business', bizNumber: '838-87-03738', bizName: '소리 스튜디오' };
    expect(await code(await w.call('PUT', '/settlements/tax-profile', E, { ...biz, bizNumber: '1234567890' }))).toEqual([400, 'business.invalid_number']);
    expect((await w.call('PUT', '/settlements/tax-profile', E, biz)).status).toBe(200);
    expect(await profile()).toMatchObject({ taxpayerKind: 'business', rrnMasked: null, bizNumber: '8388703738' });
    expect((await w.db.query<any>('select rrn_enc from expert_tax_profiles')).rows[0].rrn_enc).toBeNull();
    // 구분을 보내지 않는 예전 앱이 저장해도 사업자 정보는 그대로
    const { taxpayerKind: _k, ...old } = TAX;
    await w.call('PUT', '/settlements/tax-profile', E, old);
    expect(await profile()).toMatchObject({ taxpayerKind: 'business', bizName: '소리 스튜디오' });
    expect((await create()).skipped[0].reason).toContain('사업자');
    await set('business_teacher_withholding', false);
    expect((await create()).payouts[0]).toMatchObject({ amountKrw: 20000, withholdingIncomeKrw: 0, withholdingLocalKrw: 0, taxpayerKind: 'business' });
  });

  it('세금 신고 자료: 한국 시간 달로 모으고, 화면은 가리고, 파일에만 원문 · 감사 기록, 신고 완료 표시', async () => {
    await set('tax_rrn_open', true);
    await set('tax_business_code', 940909);
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, rrn: RRN });
    await payable();
    await pay('2026-11-30T15:00:00Z'); // 한국 시간 12월 1일 0시
    await payable();
    await pay('2026-12-31T14:59:00Z');
    await payable();
    await pay('2026-12-31T15:00:00Z'); // 1월
    const { report } = await w.json(await w.call('GET', '/admin/tax-reports/2026-12', A));
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({ legalName: '김선생', rrnMasked: '900101-*******', payoutCount: 2, paidKrw: 40000, incomeTaxKrw: 1200, localTaxKrw: 120, netKrw: 38680 });
    expect(report.totals).toEqual([{ incomeType: 'business', people: 1, paidKrw: 40000, incomeTaxKrw: 1200, localTaxKrw: 120 }]);
    expect(report.filings.map((f: any) => f.dueDate)).toEqual(['2027-01-10', '2027-01-10', '2027-01-31']);
    expect(JSON.stringify(report)).not.toContain('1234567');

    expect((await w.call('POST', '/admin/tax-reports/2026-12/export', A, {})).status).toBe(400);
    expect((await w.call('POST', '/admin/tax-reports/2026-12/export', E, { reason: 'x' })).status).toBe(403);
    expect((await w.call('GET', '/admin/tax-reports/2026-13', A)).status).toBe(400);
    expect((await w.call('POST', '/admin/tax-reports/2026-10/export', A, { reason: 'x' })).status).toBe(404);
    const f = await w.json(await w.call('POST', '/admin/tax-reports/2026-12/export', A, { reason: '12월 신고' }));
    expect(f.csv.split('\r\n')[1]).toBe('1,2026-12,사업소득,940909,김선생,900101-1234567,내국인,40000,3,1200,120,38680,');
    const log = (await w.db.query<any>(`select detail from audit_logs where action = 'tax_report.export'`)).rows;
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log)).not.toContain('1234567');

    const done = await w.json(await w.call('PUT', '/admin/tax-reports/2026-12/filings/withholding', A, { filed: true, note: '접수 1' }));
    expect(done.report.filings[0]).toMatchObject({ filedAt: expect.any(String), note: '접수 1' });
    const undo = await w.json(await w.call('PUT', '/admin/tax-reports/2026-12/filings/withholding', A, { filed: false }));
    expect(undo.report.filings[0].filedAt).toBeNull();
    const local = await w.json(await w.call('PUT', '/admin/tax-reports/2026-12/filings/local', A, { filed: true }));
    expect(local.report.filings.map((f: any) => [f.kind, !!f.filedAt])).toEqual([['withholding', false], ['local', true], ['statement', false]]);
    expect((await w.call('PUT', '/admin/tax-reports/2026-12/filings/etc', A, { filed: true })).status).toBe(400);
    expect(dueDate('2026-01', 'statement')).toBe('2026-02-28');

    // 신고 정보가 없는 선생님은 이름도 같이 준다
    expect(report).toMatchObject({ missingRrn: 0, missingRrnExperts: [] });
    await w.db.query('update expert_tax_profiles set rrn_enc = null, rrn_masked = null, is_foreigner = null, rrn_collected_at = null');
    const missing = (await w.json(await w.call('GET', '/admin/tax-reports/2026-12', A))).report;
    expect(missing).toMatchObject({ missingRrn: 1, missingRrnExperts: [{ id: w.expertId, name: '김선생' }] });
  });

  it('탈퇴: 지급한 적이 없으면 주민등록번호를 바로, 있으면 보관 기간 뒤에 지운다', async () => {
    const enc = async () => (await w.db.query<any>('select rrn_enc from expert_tax_profiles')).rows[0].rrn_enc;
    await set('tax_rrn_open', true);
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, rrn: RRN });
    await payable();
    const id = await pay();
    await w.db.query(`update orders set status = 'cancelled' where status not in ('cancelled')`);
    expect((await w.call('DELETE', '/me', E, {})).status).toBe(200);
    expect(await enc()).toBeTruthy();
    expect(await purgeRrn(w.db)).toBe(0);
    await w.db.query(`update payouts set completed_at = now() - interval '8 years' where id = $1`, [id]);
    expect((await w.json(await w.call('POST', '/jobs/files', undefined, undefined, { 'x-jobs-token': 'j' }))).rrnPurged).toBe(1);
    expect(await enc()).toBeNull();
  });
  it('탈퇴: 지급한 적이 없으면 바로 지운다', async () => {
    await set('tax_rrn_open', true);
    await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, rrn: RRN });
    expect((await w.call('DELETE', '/me', E, {})).status).toBe(200);
    expect((await w.db.query<any>('select rrn_enc, rrn_masked from expert_tax_profiles')).rows[0]).toEqual({ rrn_enc: null, rrn_masked: null });
  });

  it('공용 데이터 옮기기에 거래 · 송금 · 개인정보 스위치는 들어가지 않는다', async () => {
    await set('tax_rrn_open', true);
    await set('trade_open', true);
    const data = await exportSharedData(w.db);
    const keys = data.tables.app_settings!.map((r) => r.key);
    expect(keys).toContain('rrn_retention_years');
    for (const k of ['trade_open', 'tax_rrn_open', 'bank_auto_transfer_enabled', 'payout_account_open']) expect(keys).not.toContain(k);
    // 예전에 내보낸 파일에 들어 있어도 넣지 않는다
    await set('trade_open', false);
    await importSharedData(w.db, { ...data, tables: { app_settings: [{ key: 'trade_open', value: true }] } });
    expect((await w.db.query<any>(`select value from app_settings where key = 'trade_open'`)).rows[0].value).toBe(false);
  });
});

describe('연습용 송금(DEV)', () => {
  it('승인하면 송금 중이 되고, 결과 확인을 누르면 완료된다', async () => {
    const w = await makeWorld({ bankPayout: { accountKey: KEY, transfer: createTestTransferClient() } });
    await w.db.query(`update app_settings set value = 'true' where key in ('bank_auto_transfer_enabled', 'payout_account_open')`);
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    await w.call('PUT', '/settlements/tax-profile', E, TAX);
    const { order } = await w.json(await w.call('POST', '/orders', 'tt-buyer', { serviceId: w.services.audio }));
    await w.db.query(`insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw, status, payable_at) select id, expert_id, 30000, 10000, 20000, 'payable', now() from orders where id = $1`, [order.id]);
    const id = (await w.json(await w.call('POST', '/admin/bank-payouts', A))).payouts[0].id;
    await w.call('POST', `/admin/bank-payouts/${id}/review`, A, {});
    expect((await w.json(await w.call('POST', `/admin/bank-payouts/${id}/approve`, A, {}))).payout.status).toBe('processing');
    expect(await w.json(await w.call('POST', '/admin/bank-payouts/sync', A, {}))).toEqual({ checked: 1, errors: 0 });
    const list = await w.json(await w.call('GET', '/admin/bank-payouts', A));
    expect(list).toMatchObject({ autoTransfer: true, transferProvider: 'test', payouts: [{ status: 'completed', transferProvider: 'test' }] });
  });
});
