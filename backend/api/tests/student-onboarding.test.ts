import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 앱 v14 가입 질문(학생) · 이용 안내 한 번 보기 */
describe('학생 가입 질문 · 이용 안내', () => {
  let w: World;
  const U = 'onb-user';
  beforeEach(async () => {
    w = await makeWorld();
  });

  it('장르 · 악기 · 유형 · 유형별 레벨 · 방식 · 지역을 저장하고 가입 질문 완료를 표시한다', async () => {
    const piano = (await w.db.query<{ id: string }>(`select id from categories where slug like 'music-%' order by slug limit 1`)).rows[0]!.id;
    let me = (await w.json(await w.call('GET', '/me', U))).profile;
    expect(me.student.onboardedAt).toBeNull();
    expect(me.tutorial).toEqual({ student: null, teacher: null });
    const res = await w.call('PATCH', '/me', U, {
      genre: 'classical',
      categoryIds: [piano],
      goals: ['major', 'hadv'],
      levels: { major: '예고 입시', hadv: '연주회 준비' },
      methods: ['comment', 'offline'],
      region: '서울',
      onboarded: true,
    });
    expect(res.status).toBe(200);
    me = (await w.json(res)).profile;
    expect(me.student).toMatchObject({ genre: 'classical', goals: ['major', 'hadv'], levels: { major: '예고 입시' }, methods: ['comment', 'offline'], region: '서울' });
    expect(me.student.onboardedAt).not.toBeNull();
    expect((await w.call('PATCH', '/me', U, { methods: ['phone'] })).status).toBe(400);
  });

  it('이용 안내는 역할마다 처음 본 시각만 남는다', async () => {
    const a = (await w.json(await w.call('POST', '/me/tutorial', U, { role: 'student' }))).profile.tutorial;
    expect(a.student).not.toBeNull();
    expect(a.teacher).toBeNull();
    const b = (await w.json(await w.call('POST', '/me/tutorial', U, { role: 'student' }))).profile.tutorial;
    expect(b.student).toBe(a.student);
  });
});
