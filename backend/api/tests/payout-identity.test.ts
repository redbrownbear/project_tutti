import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';
import { createTestIdentityClient } from '../src/modules/payouts/identity.js';

const KEY = Buffer.alloc(32, 7);
const E = 'w-expert';
const ACCOUNT = { bankCode: '004', accountNumber: '100012345678', holderName: '김선생', consent: true };
const BIZ = { type: 'INDIVIDUAL_BUSINESS', number: '220-81-62517', name: '소리음악교습소', owner: '김대표' };

// 12.27 시안 7: 정산 계좌는 본인인증(PASS) → 은행 · 계좌번호 순. 예금주는 인증한 이름(사업자는 대표자), 바꿀 때마다 다시 인증
describe('정산 계좌 본인인증(정책 payout_identity_required)', () => {
  let w: World;
  const set = (key: string, v: unknown) => w.db.query(`update app_settings set value = $2 where key = $1`, [key, JSON.stringify(v)]);
  const code = async (r: Response) => [r.status, ((await r.json()) as any).error?.code];
  const verify = (name: string, uid = E) => w.call('POST', '/settlements/identity/complete', uid, { name });
  const save = (body: object = { ...ACCOUNT, taxpayerKind: 'individual' }) => w.call('PUT', '/payout-account', E, body);

  beforeEach(async () => {
    w = await makeWorld({ bankPayout: { accountKey: KEY, identity: createTestIdentityClient() } });
    await set('payout_account_open', true);
  });

  it('정책이 꺼져 있으면 인증 없이 등록된다(지금 기본값)', async () => {
    expect((await w.json(await w.call('GET', '/settlements/self', E))).identityRequired).toBe(false);
    expect((await save()).status).toBe(200);
  });

  it('켜면 인증 없이는 막고, 인증한 이름과 예금주가 같아야 하며, 계좌를 바꿀 때마다 다시 인증한다', async () => {
    await set('payout_identity_required', true);
    expect(await w.json(await w.call('GET', '/settlements/identity', E))).toEqual({ required: true, available: true, provider: 'test', identity: null, window: null });
    expect(await code(await save())).toEqual([400, 'payout.identity_required']);
    expect((await w.json(await w.call('POST', '/settlements/identity/start', E))).start).toMatchObject({ provider: 'test' });
    expect(await code(await verify(''))).toEqual([400, 'identity.failed']);
    // 다른 사람 이름으로 인증하면 등록할 수 없다. 인증은 남아 있어 예금주를 고쳐 다시 낼 수 있다
    expect((await verify('박다른')).status).toBe(201);
    expect(await code(await save())).toEqual([400, 'payout.identity_mismatch']);
    expect((await w.db.query('select 1 from payout_accounts')).rows).toHaveLength(0);
    expect((await save({ ...ACCOUNT, holderName: '박 다른', taxpayerKind: 'individual' })).status).toBe(200);
    // 한 번 쓴 인증은 다시 못 쓴다
    expect((await w.json(await w.call('GET', '/settlements/identity', E))).identity).toBeNull();
    expect(await code(await save())).toEqual([400, 'payout.identity_required']);
    // 다른 사람이 한 인증은 내 것이 아니다
    expect((await verify('김선생', 'w-buyer')).status).toBe(201);
    expect(await code(await save())).toEqual([400, 'payout.identity_required']);
    expect((await verify('김선생')).status).toBe(201);
    expect((await save()).status).toBe(200);
  });

  it('사업자는 대표자가 인증한다(예금주는 상호여도 된다)', async () => {
    await set('payout_identity_required', true);
    const biz = { ...ACCOUNT, holderName: '소리음악교습소', taxpayerKind: 'business', business: BIZ };
    await verify('김선생');
    expect(await code(await save(biz))).toEqual([400, 'payout.identity_mismatch']);
    await verify('김대표');
    expect((await save(biz)).status).toBe(200);
  });

  it('인증한 지 30분이 지나면 다시 해야 한다', async () => {
    await set('payout_identity_required', true);
    await verify('김선생');
    await w.db.query(`update identity_verifications set verified_at = now() - interval '31 minutes'`);
    expect(await code(await save())).toEqual([400, 'payout.identity_required']);
  });

  it('인증 업체가 연결되지 않은 환경은 시작할 수 없다(503)', async () => {
    const plain = await makeWorld({ bankPayout: { accountKey: KEY } });
    await plain.db.query(`update app_settings set value = 'true' where key in ('payout_account_open', 'payout_identity_required')`);
    expect(await code(await plain.call('POST', '/settlements/identity/start', E))).toEqual([503, 'identity.unavailable']);
    expect((await plain.json(await plain.call('GET', '/settlements/identity', E))).available).toBe(false);
  });
});
