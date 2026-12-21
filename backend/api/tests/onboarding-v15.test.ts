import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('선생님 가입 v15 — 연락처 · 임시저장', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld();
  });

  it('프로필 전에도 임시저장, 다시 들어오면 그대로, 심사 신청하면 지운다', async () => {
    const U = 'ob-new';
    expect(await w.json(await w.call('GET', '/experts/profile/onboarding', U))).toEqual({ contact: null, draft: null });
    const saved = await w.call('PUT', '/experts/profile/onboarding/draft', U, { step: 2, data: { dn: '윤서진' } });
    expect(saved.status).toBe(200);
    const got = await w.json(await w.call('GET', '/experts/profile/onboarding', U));
    expect(got.draft).toMatchObject({ step: 2, data: { dn: '윤서진' }, savedAt: expect.any(String) });
    // 연락처는 프로필이 있어야
    expect((await w.call('PUT', '/experts/profile/contact', U, { phone: '010-1234-5678', email: 'a@b.co' })).status).toBe(404);
    const cat = (await w.db.query<any>(`select id from categories where slug = 'music-piano'`)).rows[0].id;
    const made = await w.call('POST', '/experts/profile', U, { displayName: '윤서진', categoryIds: [cat], lessonGoals: ['major'], lessonModes: ['comment'] });
    expect(made.status, JSON.stringify(await w.json(made.clone()))).toBe(201);
    const c = await w.call('PUT', '/experts/profile/contact', U, { phone: '010-1234-5678', email: 'A@B.co' });
    expect((await w.json(c)).contact).toEqual({ phone: '01012345678', email: 'a@b.co', emailPublic: false });
    expect((await w.call('PUT', '/experts/profile/contact', U, { phone: '1234-5678', email: 'a@b.co' })).status).toBe(400);
    expect((await w.call('POST', '/experts/profile/submit', U)).status).toBe(200);
    expect((await w.json(await w.call('GET', '/experts/profile/onboarding', U))).draft).toBeNull();
    // 심사 중에는 임시저장 안 함
    expect((await w.call('PUT', '/experts/profile/onboarding/draft', U, { step: 1, data: {} })).status).toBe(409);
  });

  it('로그인해야 하고, 형식이 틀리면 400', async () => {
    expect((await w.app.request('/experts/profile/onboarding')).status).toBe(401);
    expect((await w.call('PUT', '/experts/profile/onboarding/draft', 'ob-x', { step: 'a', data: {} })).status).toBe(400);
  });
});
