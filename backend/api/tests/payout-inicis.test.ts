import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';
import { seedCbcEncrypt } from '../src/lib/seed.js';
import { createInicisIdentityClient } from '../src/modules/payouts/inicis.js';

// 가짜 이니시스: 결과 조회에 SEED로 잠근 이름을 돌려준다. 키 · iv는 시험용으로 지어낸 값
const E = 'w-expert';
const IV = 'local-seed-iv-16';
const TOKEN = Buffer.from('0123456789abcdef');
const lock = (s: string) => seedCbcEncrypt(TOKEN, Buffer.from(IV), Buffer.from(s)).toString('base64');
const ACCOUNT = { bankCode: '004', accountNumber: '100012345678', holderName: '김선생', consent: true, taxpayerKind: 'individual' };

describe('정산 계좌 본인인증 — KG이니시스 통합인증', () => {
  let w: World;
  let asked: { url: string; body: any }[];
  let reply: (mTxId: string) => Record<string, unknown>;
  let mTxId: string;

  const fakeFetch = (async (url: URL, init: RequestInit) => {
    asked.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(reply(mTxId)), { status: 200 });
  }) as unknown as typeof fetch;

  const start = async (uid = E) => {
    const s = (await w.json(await w.call('POST', '/settlements/identity/start', uid))).start;
    mTxId = s.fields.mTxId;
    return s;
  };
  const back = (over: Record<string, string> = {}, id = mTxId) =>
    w.app.request(`/settlements/identity/return/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://sa.inicis.com' },
      body: new URLSearchParams({ resultCode: '0000', resultMsg: '%EC%84%B1%EA%B3%B5', authRequestUrl: 'https://kssa.inicis.com/request', txId: 'TX1', token: TOKEN.toString('base64'), ...over }).toString(),
    });
  const mine = async (uid = E) => w.json(await w.call('GET', '/settlements/identity', uid));
  const why = async () => (await w.db.query<{ result: string }>('select result from identity_requests where id = $1', [mTxId])).rows[0]!.result;

  beforeEach(async () => {
    asked = [];
    reply = (id) => ({ resultCode: '0000', resultMsg: 'ok', txId: 'TX1', mTxId: id, svcCd: '01', providerDevCd: 'PASS', userName: lock('김선생'), userPhone: lock('01000000000'), userBirthday: lock('19850302'), userCi: lock('ci') });
    const identity = createInicisIdentityClient({ mid: 'TESTMID001', apiKey: 'test-api-key', seedIv: IV, returnUrl: 'https://api.test/settlements/identity/return' }, fakeFetch);
    w = await makeWorld({ bankPayout: { accountKey: Buffer.alloc(32, 7), identity, webBaseUrl: 'https://web.test' } });
    await w.db.query(`update app_settings set value = 'true' where key in ('payout_account_open', 'payout_identity_required')`);
  });

  it('창에 넘길 값은 규격대로이고 키는 나가지 않는다', async () => {
    const s = await start();
    expect(s).toMatchObject({ provider: 'inicis', url: 'https://sa.inicis.com/auth' });
    expect(s.fields.mTxId).toMatch(/^[0-9a-f]{20}$/);
    expect(s.fields).toEqual({
      mid: 'TESTMID001',
      reqSvcCd: '01',
      mTxId,
      authHash: createHash('sha256').update(`TESTMID001${mTxId}test-api-key`).digest('hex'),
      flgFixedUser: 'N',
      reservedMsg: 'isUseToken=Y',
      successUrl: `https://api.test/settlements/identity/return/${mTxId}`,
      failUrl: `https://api.test/settlements/identity/return/${mTxId}`,
    });
    expect(JSON.stringify(s)).not.toContain('test-api-key');
    expect(await mine()).toMatchObject({ provider: 'inicis', identity: null, window: 'waiting' });
  });

  it('인증하면 이름이 남아 그 이름의 계좌를 등록할 수 있고, 결과는 한 번만 받는다', async () => {
    await start();
    const r = await back();
    expect(r.status).toBe(200);
    const page = await r.text();
    expect(page).toContain('본인인증을 마쳤어요');
    expect(page).not.toContain('김선생');
    expect(page).toContain('https://web.test/pro/settle');
    expect(asked).toEqual([{ url: 'https://kssa.inicis.com/request', body: { mid: 'TESTMID001', txId: 'TX1' } }]);
    expect(await mine()).toMatchObject({ identity: { name: '김선생' }, window: 'done' });
    // 전화번호 · CI는 남기지 않는다
    const row = (await w.db.query<Record<string, unknown>>('select *, birth_date::text as birth from identity_verifications')).rows[0]!;
    expect(row).toMatchObject({ provider: 'inicis', birth: '1985-03-02', provider_tx: 'TX1' });
    expect(JSON.stringify(row)).not.toContain('01000000000');
    // 같은 결과를 다시 보내도 받지 않는다
    expect(await (await back()).text()).toContain('마치지 못했어요');
    expect((await w.db.query('select 1 from identity_verifications')).rows).toHaveLength(1);
    expect((await w.call('PUT', '/payout-account', E, ACCOUNT)).status).toBe(200);
    expect((await mine()).identity).toBeNull();
  });

  it('화면이 이름을 적어 보내는 길은 막혀 있다', async () => {
    await start();
    const r = await w.call('POST', '/settlements/identity/complete', E, { name: '김선생', resultCode: '0000' });
    expect([r.status, (await w.json(r)).error.code]).toEqual([400, 'identity.use_window']);
    expect((await mine()).identity).toBeNull();
  });

  it('취소 · 가짜 주소 · 다른 거래 · 풀리지 않는 이름은 인증되지 않고 이유가 남는다', async () => {
    const fails = async (over: Record<string, string>, reason: RegExp) => {
      await start();
      expect(await (await back(over)).text()).toContain('마치지 못했어요');
      expect(await why()).toMatch(reason);
      expect(await mine()).toMatchObject({ identity: null, window: 'failed' });
    };
    await fails({ resultCode: '9001' }, /9001/);
    for (const authRequestUrl of ['https://evil.test/request', 'http://kssa.inicis.com/request', 'https://kssa.inicis.com.evil.test/', 'https://kssa.inicis.com@evil.test/', '']) await fails({ authRequestUrl }, /주소/);
    expect(asked).toHaveLength(0);
    const good = reply;
    reply = (id) => ({ ...good(id), resultCode: '9999' });
    await fails({}, /조회 9999/);
    reply = () => good('다른거래');
    await fails({}, /거래 번호/);
    reply = good;
    await fails({ token: Buffer.from('ffffffffffffffff').toString('base64') }, /풀지 못함/);
    await fails({ token: '' }, /풀지 못함/);
    expect((await w.db.query('select 1 from identity_verifications')).rows).toHaveLength(0);
  });

  it('모르는 거래 번호 · 15분이 지난 창은 받지 않는다', async () => {
    expect(await (await back({}, 'a'.repeat(20))).text()).toContain('마치지 못했어요');
    await start();
    await w.db.query(`update identity_requests set created_at = now() - interval '16 minutes'`);
    expect(await (await back()).text()).toContain('마치지 못했어요');
    expect(asked).toHaveLength(0);
  });

  it('설정이 틀리면 만들 때 알린다', () => {
    const cfg = { mid: 'M', apiKey: 'k', seedIv: IV, returnUrl: 'https://api.test/r' };
    expect(() => createInicisIdentityClient({ ...cfg, seedIv: 'short' })).toThrow(/SEED_IV/);
    expect(() => createInicisIdentityClient({ ...cfg, returnUrl: `https://api.test/${'x'.repeat(120)}` })).toThrow(/RETURN_URL/);
  });
});
