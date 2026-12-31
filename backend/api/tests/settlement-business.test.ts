import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const KEY = Buffer.alloc(32, 7);
const E = 'w-expert';
const A = 'w-admin';
const ACCOUNT = { bankCode: '004', accountNumber: '100012345678', holderName: '김선생', consent: true };
const BIZ = { type: 'INDIVIDUAL_BUSINESS', number: '220-81-62517', name: '소리음악교습소', owner: '김선생' };
const TAX = { incomeType: 'business', legalName: '김선생', consent: true };

describe('정산 계좌의 개인 · 사업자 구분과 정산 서류', () => {
  let w: World;
  let seq = 0;
  const set = (key: string, v: unknown) =>
    w.db.query(`insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(v)]);
  const code = async (r: Response) => [r.status, ((await r.json()) as any).error?.code];
  const self = async () => w.json(await w.call('GET', '/settlements/self', E));
  const account = async () => (await w.json(await w.call('GET', '/payout-account', E))).account;
  const create = async () => w.json(await w.call('POST', '/admin/bank-payouts', A));
  const file = (uid = E) => w.upload(uid, { purpose: 'verification', fileName: `doc${++seq}.pdf`, mimeType: 'application/pdf', sizeBytes: 1000 });
  async function payable(net = 20000) {
    const { order } = await w.json(await w.call('POST', '/orders', `sb-buyer-${++seq}`, { serviceId: w.services.audio }));
    await w.db.query(`insert into settlements (order_id, expert_id, gross_krw, fee_krw, net_krw, status, payable_at) select id, expert_id, 30000, $2, $3, 'payable', now() from orders where id = $1`, [order.id, 30000 - net, net]);
  }

  beforeEach(async () => {
    w = await makeWorld({ bankPayout: { accountKey: KEY } });
    await set('payout_account_open', true);
  });

  it('사업자로 계좌를 등록하면 사업자 정보가 함께 저장되고, 사업자 정보가 없거나 번호가 틀리면 막는다', async () => {
    expect(await code(await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'business' }))).toEqual([400, 'payout.company_required']);
    expect(await code(await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'business', business: { ...BIZ, number: '1234567890' } }))).toEqual([400, 'business.invalid_number']);
    expect((await w.db.query('select 1 from payout_accounts')).rows).toHaveLength(0);
    expect((await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'business', business: BIZ })).status).toBe(200);
    expect(await account()).toMatchObject({ businessType: 'INDIVIDUAL_BUSINESS', companyName: '소리음악교습소', businessNumber: '2208162517', representativeName: '김선생' });
    expect((await self()).taxpayerKind).toBe('business');
    // 개인으로 등록하면 개인(구분을 보내지 않는 예전 앱도 처음에는 개인)
    expect((await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'individual' })).status).toBe(200);
    expect(await account()).toMatchObject({ businessType: 'INDIVIDUAL', companyName: null, businessNumber: null });
    expect((await self()).taxpayerKind).toBe('individual');
  });

  it('계좌에서 고른 구분이 세무 정보에도 들어가고, 세무 정보에서 바꾸면 계좌도 같이 바뀐다', async () => {
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'business', business: { ...BIZ, type: 'CORPORATE' } });
    // 세무 정보는 구분 · 사업자 정보를 보내지 않아도 계좌의 값을 쓴다
    expect((await w.call('PUT', '/settlements/tax-profile', E, TAX)).status).toBe(200);
    expect((await self()).taxProfile).toMatchObject({ taxpayerKind: 'business', bizNumber: '2208162517', bizName: '소리음악교습소', bizType: 'CORPORATE', bizOwner: '김선생' });
    // 계좌를 개인으로 바꾸면 세무 정보도 개인
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'individual' });
    expect((await self()).taxProfile).toMatchObject({ taxpayerKind: 'individual', bizNumber: null, bizName: null, bizType: null, bizOwner: null });
    // 세무 정보에서 사업자로 바꾸면 계좌의 구분도 사업자
    expect((await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, taxpayerKind: 'business', bizNumber: BIZ.number, bizName: BIZ.name, bizOwner: '김선생' })).status).toBe(200);
    expect(await account()).toMatchObject({ businessType: 'INDIVIDUAL_BUSINESS', companyName: '소리음악교습소', businessNumber: '2208162517', representativeName: '김선생' });
    // 구분을 보내지 않고 계좌만 바꾸면(예전 앱) 사업자 그대로
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, accountNumber: '200012349999' });
    expect(await account()).toMatchObject({ businessType: 'INDIVIDUAL_BUSINESS', businessNumber: '2208162517', accountMasked: '****9999' });
    expect((await self()).taxProfile.taxpayerKind).toBe('business');
  });

  it('사업자로 바꾸면 등록해 둔 주민등록번호는 지운다', async () => {
    await set('tax_rrn_open', true);
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'individual' });
    expect((await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, taxpayerKind: 'individual', rrn: '900101-1234567' })).status).toBe(200);
    expect((await self()).taxProfile.rrnMasked).toBe('900101-*******');
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'business', business: BIZ });
    expect((await w.db.query<any>('select rrn_enc, rrn_masked from expert_tax_profiles')).rows[0]).toEqual({ rrn_enc: null, rrn_masked: null });
  });

  it('예금주가 대표자 이름이어도 사업자 지급이 만들어진다', async () => {
    await set('business_teacher_withholding', false);
    await payable();
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, holderName: '박대표', taxpayerKind: 'business', business: { ...BIZ, owner: '박대표' } });
    await w.call('PUT', '/settlements/tax-profile', E, { ...TAX, legalName: '소리음악교습소' });
    const { payouts, skipped } = await create();
    expect(skipped).toEqual([]);
    expect(payouts[0]).toMatchObject({ taxpayerKind: 'business', holderMatches: true, withholdingIncomeKrw: 0, amountKrw: 20000 });
  });

  it('구분에 따라 받는 서류가 다르고, 다시 올리면 새 서류가 확인을 기다린다', async () => {
    expect((await self()).documents).toEqual([{ type: 'bankbook', required: false, document: null }]);
    expect(await code(await w.call('POST', '/settlements/documents', E, { type: 'business_registration', fileId: await file() }))).toEqual([400, 'settlement_doc.not_applicable']);
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'business', business: BIZ });
    expect((await self()).documents.map((d: any) => d.type)).toEqual(['business_registration', 'bankbook']);
    // 남이 올린 파일 · 같은 파일 두 번은 안 된다
    expect(await code(await w.call('POST', '/settlements/documents', E, { type: 'bankbook', fileId: await file('sb-other') }))).toEqual([404, 'not_found']);
    const f1 = await file();
    expect((await w.call('POST', '/settlements/documents', E, { type: 'business_registration', fileId: f1 })).status).toBe(201);
    expect(await code(await w.call('POST', '/settlements/documents', E, { type: 'bankbook', fileId: f1 }))).toEqual([404, 'not_found']);
    expect((await w.call('POST', '/settlements/documents', E, { type: 'business_registration', fileId: await file() })).status).toBe(201);
    const slot = (await self()).documents[0];
    expect(slot).toMatchObject({ type: 'business_registration', document: { status: 'pending' } });
    expect((await w.db.query<any>(`select count(*)::int as n, count(*) filter (where is_current)::int as cur from settlement_documents`)).rows[0]).toEqual({ n: 2, cur: 1 });
    // 계좌 등록을 닫으면 서류도 받지 않는다
    await set('payout_account_open', false);
    expect(await code(await w.call('POST', '/settlements/documents', E, { type: 'bankbook', fileId: await file() }))).toEqual([503, 'payout.account_closed']);
  });

  it('운영팀이 서류를 열어 보고 확인 · 반려하면 선생님에게 알린다(관리자만)', async () => {
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'business', business: BIZ });
    const { document: d1 } = await w.json(await w.call('POST', '/settlements/documents', E, { type: 'business_registration', fileId: await file() }));
    const { document: d2 } = await w.json(await w.call('POST', '/settlements/documents', E, { type: 'bankbook', fileId: await file() }));
    expect((await w.call('GET', '/admin/settlement-documents', E)).status).toBe(403);
    const list = (await w.json(await w.call('GET', '/admin/settlement-documents', A))).documents;
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: d1.id, type: 'business_registration', taxpayerKind: 'business', bizNumber: '2208162517', bizName: '소리음악교습소', bizOwner: '김선생', holderName: '김선생' });
    expect((await w.json(await w.call('GET', `/admin/settlement-documents/${d1.id}/file`, A))).url).toEqual(expect.any(String));
    expect((await w.call('POST', `/admin/settlement-documents/${d1.id}/verify`, A)).status).toBe(200);
    expect(await code(await w.call('POST', `/admin/settlement-documents/${d1.id}/verify`, A))).toEqual([409, 'document.not_pending']);
    expect((await w.call('POST', `/admin/settlement-documents/${d2.id}/reject`, A, { reason: '글자가 잘 안 보여요' })).status).toBe(200);
    expect((await self()).documents).toMatchObject([{ document: { status: 'verified' } }, { document: { status: 'rejected', reviewNote: '글자가 잘 안 보여요' } }]);
    expect((await w.db.query<any>(`select title from notifications where title like '정산 서류%' order by title`)).rows.map((r) => r.title)).toEqual(['정산 서류를 다시 올려 주세요: 통장 사본', '정산 서류를 확인했어요: 사업자등록증']);
    expect((await w.json(await w.call('GET', '/admin/settlement-documents?status=verified', A))).documents).toHaveLength(1);
    expect((await w.call('GET', '/admin/settlement-documents?status=x', A)).status).toBe(400);
  });

  it('정책을 켜면 확인된 서류가 있어야 지급이 만들어진다(기본은 서류 없이도 지급)', async () => {
    await set('business_teacher_withholding', false);
    await payable();
    await w.call('PUT', '/payout-account', E, { ...ACCOUNT, taxpayerKind: 'business', business: BIZ });
    await w.call('PUT', '/settlements/tax-profile', E, TAX);
    await set('settlement_biz_doc_required', true);
    expect((await self()).documents).toMatchObject([{ type: 'business_registration', required: true }, { type: 'bankbook', required: false }]);
    expect((await create()).skipped[0].reason).toBe('확인된 정산 서류 없음(사업자등록증)');
    const { document: d } = await w.json(await w.call('POST', '/settlements/documents', E, { type: 'business_registration', fileId: await file() }));
    expect((await create()).skipped[0].reason).toContain('사업자등록증');
    await w.call('POST', `/admin/settlement-documents/${d.id}/verify`, A);
    expect((await create()).payouts).toHaveLength(1);
  });
});
