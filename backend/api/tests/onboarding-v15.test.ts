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
    const made = await w.call('POST', '/experts/profile', U, { displayName: '윤서진', headline: '소리부터 해석까지', categoryIds: [cat], lessonGoals: ['major'], lessonModes: ['comment'] });
    expect(made.status, JSON.stringify(await w.json(made.clone()))).toBe(201);
    const c = await w.call('PUT', '/experts/profile/contact', U, { phone: '010-1234-5678', email: 'A@B.co' });
    expect((await w.json(c)).contact).toEqual({ phone: '01012345678', email: 'a@b.co', emailPublic: false });
    expect((await w.call('PUT', '/experts/profile/contact', U, { phone: '1234-5678', email: 'a@b.co' })).status).toBe(400);
    // 이메일 공개는 승인된 선생님 공개 화면에서만, 켰을 때만
    await w.call('PUT', '/experts/profile/contact', 'w-expert', { phone: '01011112222', email: 'kim@coach.kr' });
    expect((await w.json(await w.app.request(`/experts/${w.expertId}`))).expert.publicEmail).toBeNull();
    await w.call('PUT', '/experts/profile/contact', 'w-expert', { phone: '01011112222', email: 'kim@coach.kr', emailPublic: true });
    expect((await w.json(await w.app.request(`/experts/${w.expertId}`))).expert.publicEmail).toBe('kim@coach.kr');
    expect((await w.call('POST', '/experts/profile/submit', U)).status).toBe(200);
    expect((await w.json(await w.call('GET', '/experts/profile/onboarding', U))).draft).toBeNull();
    // 심사 중에는 임시저장 안 함
    expect((await w.call('PUT', '/experts/profile/onboarding/draft', U, { step: 1, data: {} })).status).toBe(409);
  });

  it('승인된 선생님은 시작 준비 상태(상품 · 정산 계좌)를 받는다', async () => {
    const got = await w.json(await w.call('GET', '/experts/profile', 'w-expert'));
    expect(got.setup).toEqual({ hasProduct: true, hasAccount: false, hasNote: expect.any(Boolean), accountAvailable: false });
    await w.db.query(`insert into payout_accounts (expert_id, bank_code, account_masked, holder_name) values ('${w.expertId}', '004', '***1234', '김')`);
    expect((await w.json(await w.call('GET', '/experts/profile', 'w-expert'))).setup.hasAccount).toBe(true);
    // 승인 전이면 setup 없음
    expect((await w.json(await w.call('GET', '/experts/profile', 'ob-none'))).setup).toBeUndefined();
  });

  it('프로필 사진: 내 profile 이미지만, 공개 주소는 승인된 선생님 · 이름 안 가렸을 때만', async () => {
    const photo = await w.upload('w-expert', { purpose: 'profile', fileName: 'me.jpg', mimeType: 'image/jpeg' });
    const other = await w.upload('ob-none', { purpose: 'profile', fileName: 'x.jpg', mimeType: 'image/jpeg' });
    expect((await w.call('PUT', '/experts/profile/photo', 'w-expert', { fileId: other })).status).toBe(400);
    expect((await w.json(await w.call('PUT', '/experts/profile/photo', 'w-expert', { fileId: photo }))).photoId).toBe(photo);
    expect((await w.json(await w.call('GET', '/experts/profile', 'w-expert'))).profile.photoId).toBe(photo);
    expect((await w.json(await w.app.request(`/experts/${w.expertId}`))).expert.photoId).toBe(photo);
    const res = await w.app.request(`/experts/${w.expertId}/photo`);
    expect(res.status).toBe(302);
    await w.db.query(`update expert_profiles set anon_status = 'approved' where user_id = $1`, [w.expertId]);
    expect((await w.app.request(`/experts/${w.expertId}/photo`)).status).toBe(404);
    expect((await w.json(await w.app.request(`/experts/${w.expertId}`))).expert.photoId).toBeNull();
    // 영상은 사진으로 못 올린다
    expect((await w.call('POST', '/uploads/presign', 'w-expert', { purpose: 'profile', fileName: 'a.mp4', mimeType: 'video/mp4', sizeBytes: 10 })).status).toBe(400);
  });

  it('랜딩에 내 사진: 기본은 동의 안 함, 켜고 끌 수 있고, 사진이 없거나 이름을 가리면 공개 화면에서 꺼진다', async () => {
    const pub = async () => (await w.json(await w.app.request(`/experts/${w.expertId}`))).expert;
    const own = async () => (await w.json(await w.call('GET', '/experts/profile', 'w-expert'))).profile;
    const photo = await w.upload('w-expert', { purpose: 'profile', fileName: 'me.jpg', mimeType: 'image/jpeg' });
    await w.call('PUT', '/experts/profile/photo', 'w-expert', { fileId: photo });
    expect((await own()).landingPhoto).toBe(false);
    expect(await pub()).toMatchObject({ photoId: photo, landingPhoto: false });
    expect((await w.call('PATCH', '/experts/profile', 'w-expert', { landingPhoto: true })).status).toBe(200);
    // 다른 항목만 고치면 동의는 그대로
    await w.call('PATCH', '/experts/profile', 'w-expert', { headline: '보컬 코치' });
    expect((await pub()).landingPhoto).toBe(true);
    const list = (await w.json(await w.app.request('/experts'))).experts.find((x: { id: string }) => x.id === w.expertId);
    expect(list.landingPhoto).toBe(true);
    const admin = (await w.json(await w.call('GET', '/admin/experts?status=approved', 'w-admin'))).experts.find((x: { id: string }) => x.id === w.expertId);
    expect(admin.onboarding.landingPhoto).toBe(true);
    await w.db.query(`update expert_profiles set anon_status = 'approved' where user_id = $1`, [w.expertId]);
    expect((await pub()).landingPhoto).toBe(false);
    await w.db.query(`update expert_profiles set anon_status = 'none' where user_id = $1`, [w.expertId]);
    await w.call('PATCH', '/experts/profile', 'w-expert', { landingPhoto: false });
    expect((await own()).landingPhoto).toBe(false);
    expect((await pub()).landingPhoto).toBe(false);
  });

  it('관리자 심사 목록에 가입 항목 · 연락처 · 시작 준비가 오고, 사진은 관리자만 본다', async () => {
    await w.call('PUT', '/experts/profile/contact', 'w-expert', { phone: '010-1234-5678', email: 't@x.co', emailPublic: false });
    const photo = await w.upload('w-expert', { purpose: 'profile', fileName: 'me.jpg', mimeType: 'image/jpeg' });
    await w.call('PUT', '/experts/profile/photo', 'w-expert', { fileId: photo });
    const { experts } = await w.json(await w.call('GET', '/admin/experts?status=approved', 'w-admin'));
    const me = experts.find((x: { id: string }) => x.id === w.expertId);
    expect(me.onboarding.contact).toEqual({ phone: '01012345678', email: 't@x.co', emailPublic: false });
    expect(me.onboarding.hasPhoto).toBe(true);
    expect(me.onboarding.setup.hasProduct).toBe(true);
    expect((await w.json(await w.call('GET', `/admin/experts/${w.expertId}/photo`, 'w-admin'))).url).toBeTruthy();
    expect((await w.call('GET', `/admin/experts/${w.expertId}/photo`, 'w-expert')).status).toBe(403);
  });

  it('로그인해야 하고, 형식이 틀리면 400', async () => {
    expect((await w.app.request('/experts/profile/onboarding')).status).toBe(401);
    expect((await w.call('PUT', '/experts/profile/onboarding/draft', 'ob-x', { step: 'a', data: {} })).status).toBe(400);
  });
});
