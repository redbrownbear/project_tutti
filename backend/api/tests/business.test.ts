import { describe, expect, it } from 'vitest';
import { validBusinessNumber } from '../src/modules/experts/business.js';
import { makeWorld } from './fixtures.js';

// 토스페이먼츠 입점 조건(2026-12-16): 사업자등록증이 있는 선생님만 심사 신청 · 승인
describe('선생님 사업자 정보', () => {
  it('사업자등록번호 검증 숫자를 확인한다', () => {
    expect(validBusinessNumber('838-87-03738')).toBe(true); // 주식회사 마켓마일
    expect(validBusinessNumber('8388703738')).toBe(true);
    expect(validBusinessNumber('8388703739')).toBe(false);
    expect(validBusinessNumber('123')).toBe(false);
  });

  it('정책이 켜져 있으면 사업자 정보 없이는 심사 신청 · 승인이 막히고, 넣으면 된다', async () => {
    const w = await makeWorld();
    await w.db.query(`update app_settings set value = 'true' where key = 'teacher_business_required'`);
    const uid = 'biz-t1';
    const cat = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const created = await w.call('POST', '/experts/profile', uid, { displayName: '사업자선생님', headline: '사업자 선생님 소개', categoryIds: [cat], lessonGoals: ['major'], lessonModes: ['comment'] });
    expect(created.status).toBe(201);
    const expertId = (await w.json(created)).profile.id as string;

    const noBiz = await w.call('POST', '/experts/profile/submit', uid);
    expect(noBiz.status).toBe(400);
    expect((await w.json(noBiz)).error.code).toBe('expert.business_required');

    const fileId = await w.upload(uid, { purpose: 'verification', fileName: 'biz.pdf', mimeType: 'application/pdf', sizeBytes: 1000 });
    const bad = await w.call('PUT', '/experts/profile/business', uid, { number: '838-87-03739', name: '레슨상점', owner: '홍길동', fileId });
    expect(bad.status).toBe(400);
    // 남의 파일은 못 쓴다
    const other = await w.upload('biz-other', { purpose: 'verification', fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1000 });
    expect((await w.call('PUT', '/experts/profile/business', uid, { number: '838-87-03738', name: '레슨상점', owner: '홍길동', fileId: other })).status).toBe(400);

    const ok = await w.call('PUT', '/experts/profile/business', uid, { number: '838-87-03738', name: '레슨상점', owner: '홍길동', fileId });
    expect(ok.status).toBe(200);
    expect((await w.json(ok)).business).toMatchObject({ number: '8388703738', name: '레슨상점', owner: '홍길동', fileId, verifiedAt: null });
    expect((await w.json(await w.call('GET', '/experts/profile', uid))).profile.business.number).toBe('8388703738');

    expect((await w.call('POST', '/experts/profile/submit', uid)).status).toBe(200);
    // 검토 중에는 못 고친다
    expect((await w.call('PUT', '/experts/profile/business', uid, { number: '8388703738', name: '바꿈', owner: '홍길동', fileId })).status).toBe(409);

    const list = await w.json(await w.call('GET', '/admin/experts?status=pending', 'w-admin'));
    expect(list.experts.find((e: { id: string }) => e.id === expertId).business.name).toBe('레슨상점');
    const file = await w.call('GET', `/admin/experts/${expertId}/business/file`, 'w-admin');
    expect(file.status).toBe(200);
    // 선생님 본인은 관리자 주소로 못 본다
    expect((await w.call('GET', `/admin/experts/${expertId}/business/file`, uid)).status).toBe(403);

    expect((await w.call('POST', `/admin/experts/${expertId}/approve`, 'w-admin', {})).status).toBe(200);
    const after = (await w.json(await w.call('GET', '/experts/profile', uid))).profile;
    expect(after.status).toBe('approved');
    expect(after.business.verifiedAt).not.toBeNull();
    // 승인 뒤에는 고객센터로
    expect((await w.call('PUT', '/experts/profile/business', uid, { number: '8388703738', name: '바꿈', owner: '홍길동', fileId })).status).toBe(409);
  });

  it('사업자 정보 없이 검토 중이 된 선생님(정책을 켜기 전 신청)은 승인할 수 없다', async () => {
    const w = await makeWorld();
    const uid = 'biz-t2';
    const cat = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const expertId = (await w.json(await w.call('POST', '/experts/profile', uid, { displayName: '예전신청', headline: '예전 신청 소개', categoryIds: [cat], lessonGoals: ['major'], lessonModes: ['comment'] }))).profile.id;
    expect((await w.call('POST', '/experts/profile/submit', uid)).status).toBe(200);
    await w.db.query(`update app_settings set value = 'true' where key = 'teacher_business_required'`);
    const res = await w.call('POST', `/admin/experts/${expertId}/approve`, 'w-admin', {});
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('expert.business_required');
    // 반려는 된다
    expect((await w.call('POST', `/admin/experts/${expertId}/reject`, 'w-admin', { reason: '사업자등록증을 올려 주세요.' })).status).toBe(200);
  });
});
