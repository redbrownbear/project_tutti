import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 앱 v14 선생님 가입 7단계 항목 · 홈 필터 시트(기본 무관) */
describe('선생님 프로필 v14 · 필터', () => {
  let w: World;
  const E = 'w-expert';
  beforeEach(async () => {
    w = await makeWorld();
    // 고친 경력 확인(career-edit-review.test.ts)은 여기서 보지 않는다
    await w.db.query(`update app_settings set value = 'false' where key = 'career_edit_review'`);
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
        extraEducation: [{ course: 'Artist Diploma', school: 'Royal Academy of Music' }, { course: '', school: '모차르테움' }],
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
    // 추가 학력(과정 · 학교): 공개 프로필에 보이고, 선생님 찾기에서 과정 · 학교 어느 쪽으로도 찾힌다. 학교 없이는 못 저장한다
    expect(pub.career.extraEducation).toEqual([{ course: 'Artist Diploma', school: 'Royal Academy of Music' }, { course: '', school: '모차르테움' }]);
    const found = async (q: string) => (await w.json(await w.call('GET', `/experts?q=${encodeURIComponent(q)}`))).experts.some((x: any) => x.id === me.id);
    expect([await found('royal academy'), await found('artist diploma'), await found('모차르테움'), await found('없는 학교')]).toEqual([true, true, true, false]);
    expect((await w.call('PATCH', '/experts/profile', E, { career: { extraEducation: [{ course: '마스터 클래스', school: ' ' }] } })).status).toBe(400);
    expect(pub.birthYear).toBeUndefined();
    // 대표 경력 한 줄은 운영팀 확인 전엔 공개 화면에 안 보인다(admin v7)
    expect(me.careerLineStatus).toBe('pending');
    expect(pub.careerLine).toBeNull();
    expect(pub.careerLineStatus).toBeUndefined();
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

  it('대표 경력 한 줄: 확인 대기 → 수정 요청(말 필수 · 알림) → 고치면 다시 대기 → 확인되면 카드 · 프로필 · 검색에 보인다', async () => {
    const A = 'w-admin';
    const id = (await w.json(await w.call('GET', '/experts/profile', E))).profile.id as string;
    await w.call('PATCH', '/experts/profile', E, { careerLine: '드라마 OST 편곡가' });
    const pending = (await w.json(await w.call('GET', '/admin/career-lines', A))).careerLines;
    expect(pending).toEqual([expect.objectContaining({ expertId: id, careerLine: '드라마 OST 편곡가', status: 'pending' })]);
    expect((await w.call('GET', '/admin/career-lines', E)).status).toBe(403);
    expect((await w.call('GET', '/admin/career-lines?status=bad', A)).status).toBe(400);
    expect((await w.call('POST', `/admin/experts/${id}/career-line`, A, { action: 'fix', careerLine: '드라마 OST 편곡가' })).status).toBe(400);
    // 그 사이 선생님이 바꾼 한 줄은 확인할 수 없다
    expect((await w.call('POST', `/admin/experts/${id}/career-line`, A, { action: 'verify', careerLine: '다른 한 줄' })).status).toBe(409);
    expect((await w.call('POST', `/admin/experts/${id}/career-line`, A, { action: 'fix', careerLine: '드라마 OST 편곡가', note: '크레디트를 올려 주세요' })).status).toBe(200);
    let me = (await w.json(await w.call('GET', '/experts/profile', E))).profile;
    expect(me).toMatchObject({ careerLineStatus: 'fix_requested', careerLineNote: '크레디트를 올려 주세요' });
    const n = (await w.db.query<{ title: string }>(`select title from notifications where user_id = $1 order by created_at desc limit 1`, [id])).rows[0];
    expect(n?.title).toContain('대표 경력');
    // 같은 값 저장은 상태 유지, 바꾸면 다시 확인 대기
    await w.call('PATCH', '/experts/profile', E, { careerLine: '드라마 OST 편곡가' });
    expect((await w.json(await w.call('GET', '/experts/profile', E))).profile.careerLineStatus).toBe('fix_requested');
    await w.call('PATCH', '/experts/profile', E, { careerLine: '서울시향 단원' });
    me = (await w.json(await w.call('GET', '/experts/profile', E))).profile;
    expect(me).toMatchObject({ careerLineStatus: 'pending', careerLineNote: null });
    expect(await list(`q=${encodeURIComponent('서울시향')}`)).toHaveLength(0);
    expect((await w.call('POST', `/admin/experts/${id}/career-line`, A, { action: 'verify', careerLine: '서울시향 단원' })).status).toBe(200);
    expect((await w.json(await w.call('GET', `/experts/${id}`))).expert.careerLine).toBe('서울시향 단원');
    expect((await list(`q=${encodeURIComponent('서울시향')}`)).map((e) => e.id)).toEqual([id]);
    expect((await w.json(await w.call('GET', '/admin/career-lines?status=verified', A))).careerLines).toHaveLength(1);
    // 지우면 상태도 없음
    await w.call('PATCH', '/experts/profile', E, { careerLine: null });
    expect((await w.json(await w.call('GET', '/experts/profile', E))).profile.careerLineStatus).toBe('none');
    const logs = (await w.db.query<{ action: string }>(`select action from audit_logs where action like 'career_line.%' order by created_at`)).rows;
    expect(logs.map((l) => l.action)).toEqual(['career_line.fix_request', 'career_line.verify']);
  });
});
