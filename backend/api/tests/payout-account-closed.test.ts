import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('정산 계좌 등록 닫기(정책 payout_account_open)', () => {
  let w: World;
  const E = 'w-expert';
  const ACCOUNT = { bankCode: '004', accountNumber: '100012345678', holderName: '김선생' };
  const TAX = { incomeType: 'business', legalName: '김선생', consent: true };
  const setOpen = (v: boolean) => w.db.query(`update app_settings set value = $1 where key = 'payout_account_open'`, [String(v)]);
  const enc = async () => (await w.db.query<any>('select is_active, account_masked, account_number_enc from payout_accounts order by created_at, is_active')).rows;
  beforeEach(async () => {
    w = await makeWorld({ bankPayout: { accountKey: Buffer.alloc(32, 7) } });
  });

  it('닫혀 있으면 계좌 · 세무 정보를 받지 않고, 승인된 선생님은 계좌 없이도 메뉴가 열린다', async () => {
    await setOpen(false);
    for (const [path, body] of [['/payout-account', ACCOUNT], ['/settlements/tax-profile', TAX]] as const) {
      const res = await w.call('PUT', path, E, body);
      expect([path, res.status]).toEqual([path, 503]);
      expect(JSON.stringify(await res.json())).toContain('payout.account_closed');
    }
    expect(await enc()).toEqual([]);
    expect(await w.json(await w.call('GET', '/payout-account', E))).toMatchObject({ account: null, available: false });
    expect(await w.json(await w.call('GET', '/settlements/self', E))).toMatchObject({ enabled: true, registrationOpen: false, taxProfile: null });
    expect((await w.json(await w.call('GET', '/experts/profile', E))).setup).toMatchObject({ hasAccount: false, accountAvailable: false });
  });

  it('닫기 전에 등록한 계좌는 그대로 보이고, 다시 켜면 등록된다', async () => {
    expect((await w.call('PUT', '/payout-account', E, ACCOUNT)).status).toBe(200);
    await setOpen(false);
    expect(await w.json(await w.call('GET', '/payout-account', E))).toMatchObject({ account: { accountMasked: '****5678', canReceive: true }, available: false });
    await setOpen(true);
    expect((await w.json(await w.call('GET', '/experts/profile', E))).setup).toMatchObject({ hasAccount: true, accountAvailable: true });
    expect((await w.call('PUT', '/settlements/tax-profile', E, TAX)).status).toBe(200);
  });

  it('계좌를 바꾸면 이전 계좌번호 원문을, 탈퇴하면 계좌번호 · 연락처를 지운다', async () => {
    await w.call('PUT', '/payout-account', E, ACCOUNT);
    expect((await w.call('PUT', '/payout-account', E, { ...ACCOUNT, accountNumber: '200012349999' })).status).toBe(200);
    const rows = await enc();
    expect(rows.find((r: any) => r.account_masked === '****5678')).toMatchObject({ is_active: false, account_number_enc: null });
    expect(rows.find((r: any) => r.account_masked === '****9999').account_number_enc).toBeTruthy();
    await w.db.query(`update expert_profiles set contact_phone = '01012345678', contact_email = 'a@b.co'`);
    expect((await w.call('DELETE', '/me', E, {})).status).toBe(200);
    for (const r of await enc()) expect(r).toMatchObject({ is_active: false, account_number_enc: null });
    const p = (await w.db.query<any>(`select contact_phone, contact_email from expert_profiles where status = 'suspended'`)).rows;
    expect(p).toContainEqual({ contact_phone: null, contact_email: null });
  });
});
