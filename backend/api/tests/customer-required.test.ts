import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

// 12.27 시안: 가입 때 고객정보는 「나중에 하기」로 미룰 수 있고, 고객정보 없이는 코멘트 신청 · 악보 구매를 받지 않는다(0102)
describe('고객정보가 있어야 주문(정책 customer_info_required)', () => {
  let w: World;
  const B = 'cr-buyer';
  const NOTE = '/notes/00000000-0000-4000-8000-000000000000/purchase';
  const customer = { joinedBy: 'self', birthDate: '1990-05-05', phone: '010-1234-5678', email: 'b@example.com' };
  beforeEach(async () => {
    w = await makeWorld();
    await w.db.query(`update app_settings set value = 'true' where key = 'customer_info_required'`);
  });

  it('고객정보 없이 가입 질문만 마칠 수 있지만, 코멘트 신청 · 악보 구매는 409로 막는다', async () => {
    expect((await w.call('PATCH', '/me', B, { goals: [], methods: ['comment'], onboarded: true })).status).toBe(200);
    const me = (await w.json(await w.call('GET', '/me', B))).profile;
    expect(me.student.onboardedAt).toBeTruthy();
    expect(me.customer.complete).toBe(false);
    for (const [path, body] of [['/orders', { serviceId: w.services.audio }], [NOTE, { agreed: true }]] as const) {
      const res = await w.call('POST', path, B, body);
      expect([path, res.status]).toEqual([path, 409]);
      expect((await w.json(res)).error.code).toBe('user.customer_required');
    }
    expect((await w.db.query<{ n: number }>('select count(*)::int as n from orders')).rows[0]!.n).toBe(0);
  });

  it('고객정보를 적으면 하던 신청 · 구매가 된다', async () => {
    expect((await w.call('PATCH', '/me', B, { customer })).status).toBe(200);
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio })).status).toBe(201);
    // 악보는 없는 것이라 404까지 간다(고객정보에서 막히지 않는다)
    expect((await w.call('POST', NOTE, B, { agreed: true })).status).toBe(404);
  });

  it('만 14세 미만은 보호자가 적고 동의해야 고객정보가 채워진다', async () => {
    const year = new Date().getFullYear();
    const child = { ...customer, birthDate: `${year - 10}-01-01` };
    expect((await w.call('PATCH', '/me', B, { customer: child })).status).toBe(400);
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio })).status).toBe(409);
    expect((await w.call('PATCH', '/me', B, { customer: { ...child, joinedBy: 'guardian', guardianName: '김보호', guardianConsent: true } })).status).toBe(200);
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio })).status).toBe(201);
  });

  it('예전에 태어난 해만 확인한 회원: 만 14세가 넘었으면 받고, 아닐 수 있으면 막는다', async () => {
    const year = new Date().getFullYear();
    expect((await w.call('PUT', '/me/age', B, { birthYear: year - 30 })).status).toBe(200);
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio })).status).toBe(201);
    expect((await w.call('PUT', '/me/age', 'cr-young', { birthYear: year - 14, guardianConsent: true })).status).toBe(200);
    expect((await w.call('POST', '/orders', 'cr-young', { serviceId: w.services.audio })).status).toBe(409);
  });

  it('받기 시작하는 때 전에는 고객정보 · 영어 이름 · 닉네임 · 배우고 싶은 음악을 저장하지 않는다', async () => {
    const from = (ms: number) => w.db.query(`update app_settings set value = $1 where key = 'customer_info_from'`, [JSON.stringify(new Date(Date.now() + ms).toISOString())]);
    const extra = { englishName: 'Kim', nickname: '콩', musicStyle: { music: ['재즈'], wants: [], other: '' } };
    await from(3600_000);
    const res = await w.call('PATCH', '/me', B, { customer });
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.code).toBe('user.customer_not_open');
    expect((await w.call('PATCH', '/me', B, { displayName: '김학생', ...extra, onboarded: true })).status).toBe(200);
    let me = (await w.json(await w.call('GET', '/me', B))).profile;
    expect(me).toMatchObject({ displayName: '김학생', englishName: null, nickname: null, customer: { open: false, complete: false, birthDate: null, phone: null } });
    expect(me.student.musicStyle).toBeNull();
    await from(-1000);
    expect((await w.call('PATCH', '/me', B, { customer, ...extra })).status).toBe(200);
    me = (await w.json(await w.call('GET', '/me', B))).profile;
    expect(me).toMatchObject({ englishName: 'Kim', nickname: '콩', customer: { open: true, complete: true } });
  });

  it('정책을 끄면 확인하지 않는다', async () => {
    await w.db.query(`update app_settings set value = 'false' where key = 'customer_info_required'`);
    expect((await w.call('POST', '/orders', B, { serviceId: w.services.audio })).status).toBe(201);
  });
});
