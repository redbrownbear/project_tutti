import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 앱 v14 공개 설정 · 이름 가리기: 선생님 신청 → 관리자 승인/반려 → 공개 화면 "김OO" */
describe('이름 가리기', () => {
  let w: World;
  const E = 'w-expert';
  const A = 'w-admin';
  beforeEach(async () => {
    w = await makeWorld();
  });

  it('신청(사유 · 10자 이상 · 동의) → 반려(사유 필수) → 다시 신청 → 승인이면 공개 이름을 가리고 실명 검색에 안 나온다', async () => {
    expect((await w.call('POST', '/experts/profile/anonymity', E, { reason: 'safety', detail: '짧아요', agree: true })).status).toBe(400);
    expect((await w.call('POST', '/experts/profile/anonymity', E, { reason: 'safety', detail: '학교 겸직 규정으로 이름을 밝히기 어려워요', agree: false })).status).toBe(400);
    const file = await w.upload(E, { purpose: 'verification', fileName: 'rule.pdf', mimeType: 'application/pdf' });
    const req = await w.call('POST', '/experts/profile/anonymity', E, { reason: 'dual_job', detail: '학교 겸직 규정으로 이름을 밝히기 어려워요', fileId: file, agree: true });
    expect(req.status).toBe(201);
    expect((await w.json(req)).anonymity).toMatchObject({ status: 'pending', reason: 'dual_job', maskedName: '김OO' });
    expect((await w.call('POST', '/experts/profile/anonymity', E, { reason: 'other', detail: '한 번 더 신청해 볼게요 열 자', agree: true })).status).toBe(409);

    // 증빙 파일은 관리자만 본다
    expect((await w.call('GET', `/admin/experts/${w.expertId}/anonymity/file`, A)).status).toBe(200);
    expect((await w.call('GET', `/admin/experts/${w.expertId}/anonymity/file`, E)).status).toBe(403);
    const list = (await w.json(await w.call('GET', '/admin/anonymity-requests', A))).requests;
    expect(list).toHaveLength(1);
    expect((await w.call('POST', `/admin/experts/${w.expertId}/anonymity`, A, { approve: false })).status).toBe(400);
    expect((await w.json(await w.call('POST', `/admin/experts/${w.expertId}/anonymity`, A, { approve: false, note: '증빙이 흐려요' }))).anonymity.status).toBe('rejected');

    const vid = (await w.json(await w.call('POST', '/experts/profile/media', E, { url: 'https://youtu.be/dQw4w9WgXcQ', title: '소개' }))).media.id;
    await w.call('POST', `/admin/expert-media/${vid}/approve`, A, {});
    expect((await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`))).media).toHaveLength(1);
    await w.call('POST', '/experts/profile/anonymity', E, { reason: 'dual_job', detail: '학교 겸직 규정으로 이름을 밝히기 어려워요', agree: true });
    expect((await w.json(await w.call('POST', `/admin/experts/${w.expertId}/anonymity`, A, { approve: true }))).anonymity.status).toBe('approved');
    const pub = (await w.json(await w.call('GET', `/experts/${w.expertId}`))).expert;
    expect(pub).toMatchObject({ displayName: '김OO', anonymous: true });
    // 소개 영상(얼굴이 나올 수 있음)은 공개 경력에서 빠진다
    expect((await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`))).media).toEqual([]);
    const own = (await w.json(await w.call('GET', '/experts/profile', E))).profile;
    expect(own.displayName).toBe('김코치');
    const found = (await w.json(await w.call('GET', `/experts?q=${encodeURIComponent('김코치')}`))).experts;
    expect(found).toHaveLength(0);
    // 끄면 다시 실명
    await w.call('DELETE', '/experts/profile/anonymity', E);
    expect((await w.json(await w.call('GET', `/experts/${w.expertId}`))).expert.displayName).toBe('김코치');
    expect((await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`))).media).toHaveLength(1);
    // 남은 관리자 기록
    const logs = (await w.db.query<{ action: string }>(`select action from audit_logs where action like 'anonymity.%' order by created_at`)).rows;
    expect(logs.map((l) => l.action)).toEqual(['anonymity.reject', 'anonymity.approve']);
  });
});
