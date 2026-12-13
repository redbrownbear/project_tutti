import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 앱 v14 선생님 가입 7단계 항목 · 홈 필터 시트(기본 무관) */
describe('선생님 프로필 v14 · 필터', () => {
  let w: World;
  const E = 'w-expert';
  beforeEach(async () => {
    w = await makeWorld();
  });
  const list = async (qs: string) => (await w.json(await w.call('GET', `/experts?${qs}`))).experts as { id: string }[];

  it('가입 항목을 저장하고 공개 프로필에 보인다(태어난 해는 숨김)', async () => {
    const res = await w.call('PATCH', '/experts/profile', E, {
      englishName: 'Kim Coach',
      gender: 'female',
      birthYear: 1985,
      lessonGoals: ['major', 'hadv'],
      lessonLevels: { major: ['입시 준비'], hadv: ['연주회 준비'] },
      teachAges: ['univ', 'senior'],
      lessonModes: ['comment', 'online'],
      careerLine: '서울대 음대 교수',
      specialties: ['입시', '음악 해석'],
      teachingStyle: '한 곡을 깊게 봐요',
      career: {
        degree: 'dr',
        education: [{ level: 'un', school: '서울대학교', major: '피아노' }, { level: 'dr', school: '줄리아드', status: 'graduated' }],
        teaching: [{ school: '서울대학교', role: 'full' }],
        awards: [{ title: '쇼팽 콩쿠르 2위', intl: true }],
        judging: ['서울 청소년 콩쿠르 심사'],
        performing: [],
      },
    });
    expect(res.status).toBe(200);
    const me = (await w.json(res)).profile;
    expect(me).toMatchObject({ englishName: 'Kim Coach', careerLine: '서울대 음대 교수', birthYear: 1985, lessonModes: ['comment', 'online'] });
    const pub = (await w.json(await w.call('GET', `/experts/${me.id}`))).expert;
    expect(pub.career.awards[0]).toMatchObject({ intl: true });
    expect(pub.birthYear).toBeUndefined();
    // 길이 · 개수 제한
    expect((await w.call('PATCH', '/experts/profile', E, { careerLine: '열여섯 글자를 넘기는 대표 경력 한 줄' })).status).toBe(400);
    expect((await w.call('PATCH', '/experts/profile', E, { specialties: ['입시', '콩쿠르', '기초', '테크닉', '초견', '반주'] })).status).toBe(400);
  });

  it('필터: 학위 이상 · 경력 · 방식 · 가격 · 대상, 검색은 띄어 쓴 말 모두(학교 · 수상 포함)', async () => {
    const id = (await w.json(await w.call('GET', '/experts/profile', E))).profile.id as string;
    await w.call('PATCH', '/experts/profile', E, {
      lessonGoals: ['hadv'],
      career: { degree: 'ms', teaching: [{ school: '예원학교', role: 'arts_school' }], awards: [{ title: '롱티보 콩쿠르 입상', intl: true }], judging: [], performing: ['KBS 교향악단'] },
    });
    const has = async (qs: string) => (await list(qs)).some((e) => e.id === id);
    expect(await has('degree=un')).toBe(true);
    expect(await has('degree=ms')).toBe(true);
    expect(await has('degree=dr')).toBe(false);
    expect(await has('career=teaching,performer')).toBe(true);
    expect(await has('career=professor')).toBe(false);
    expect(await has('career=judge')).toBe(false);
    expect(await has('method=comment')).toBe(true);
    expect(await has('method=offline')).toBe(false);
    expect(await has('priceMax=30000')).toBe(true);
    expect(await has('priceMin=40000')).toBe(false);
    expect(await has('goal=hadv')).toBe(true);
    expect(await has(`q=${encodeURIComponent('롱티보 예원')}`)).toBe(true);
    expect(await has(`q=${encodeURIComponent('롱티보 서울대')}`)).toBe(false);
    expect((await w.call('GET', '/experts?career=boss')).status).toBe(400);
  });
});
