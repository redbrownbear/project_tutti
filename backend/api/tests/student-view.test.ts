import { beforeEach, describe, expect, it } from 'vitest';
import { hiddenSchools, resolveStudentView, visibleCareer } from '../src/modules/experts/studentView.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const CAREER = {
  degree: 'dr' as const,
  education: [
    { level: 'hs' as const, school: '서울예고', status: 'graduated' as const },
    { level: 'un' as const, school: '서울대학교', status: 'graduated' as const },
    { level: 'ms' as const, school: '줄리아드', status: 'graduated' as const },
  ],
  extraEducation: [{ course: 'Artist Diploma', school: 'Royal Academy of Music' }],
  teaching: [{ school: '예원학교', role: 'lecturer' as const }, { school: '한양대', role: 'full' as const }],
  awards: [{ title: '동아음악콩쿠르 1위' }, { title: '쇼팽 콩쿠르 3위', intl: true }],
  performing: ['서울시향 협연'],
  judging: ['예고 입시 심사'],
};

/** 「학생 화면 넘겨 보며 고르기」(웹 시안 v17) */
describe('학생 화면에 보일 항목 고르기', () => {
  let w: World;
  const E = 'w-expert';
  beforeEach(async () => {
    w = await makeWorld();
    // 고친 경력 확인(career-edit-review.test.ts)은 여기서 보지 않는다
    await w.db.query(`update app_settings set value = 'false' where key = 'career_edit_review'`);
    expect((await w.call('PATCH', '/experts/profile', E, { englishName: 'Seojin Yoon', bio: '자기소개예요', career: CAREER })).status).toBe(200);
  });
  const patch = (studentView: unknown) => w.call('PATCH', '/experts/profile', E, { studentView });
  const pub = async () => (await w.json(await w.call('GET', `/experts/${w.expertId}`))).expert;
  const names = (xs: any[]) => xs.map((x) => x.school ?? x.text);

  it('안 고르면 교수 · 국제 콩쿠르 · 최종 학력이 먼저 나오고, 고른 값은 본인에게만 준다', async () => {
    const x = await pub();
    expect(names(x.cardItems)).toEqual(['한양대', '줄리아드', '쇼팽 콩쿠르 3위']);
    expect(names(x.heroItems)).toEqual(['한양대', '줄리아드', '쇼팽 콩쿠르 3위', '서울시향 협연']);
    expect(x.career).toMatchObject(CAREER);
    expect(x.englishName).toBe('Seojin Yoon');
    expect(x.studentView).toBeUndefined();
    const list = (await w.json(await w.call('GET', '/experts'))).experts.find((e: any) => e.id === w.expertId);
    expect(names(list.cardItems)).toEqual(['한양대', '줄리아드', '쇼팽 콩쿠르 3위']);
  });

  it('고른 것만 카드 · 상세에 나오고, 뺀 것은 공개 응답 어디에도 없다', async () => {
    const view = { card: ['pf:서울시향 협연'], chips: ['aw:동아음악콩쿠르 1위', 'ed:un'], en: false, off: ['ed:hs', 'ex:Artist Diploma|Royal Academy of Music', 'af:예원학교', 'jd:예고 입시 심사', 'intro'] };
    const res = await patch(view);
    expect(res.status).toBe(200);
    expect((await w.json(res)).profile.studentView).toEqual(view);
    const x = await pub();
    expect(names(x.cardItems)).toEqual(['서울시향 협연']);
    expect(names(x.heroItems)).toEqual(['서울대학교', '동아음악콩쿠르 1위']);
    expect(x.englishName).toBeNull();
    expect(x.bio).toBeNull();
    expect(x.career.degree).toBe('dr');
    expect(JSON.stringify(x)).not.toMatch(/서울예고|Royal Academy|예원학교|입시 심사/);
    // 내 프로필에는 그대로 남아 있다(보일지만 정한다)
    const me = (await w.json(await w.call('GET', '/experts/profile', E))).profile;
    expect(me.career).toMatchObject(CAREER);
    // 다른 칸만 고쳐도 고른 값은 그대로, null이면 기본값으로 돌아간다
    await w.call('PATCH', '/experts/profile', E, { headline: '한 줄' });
    expect((await pub()).englishName).toBeNull();
    await patch(null);
    expect((await pub()).englishName).toBe('Seojin Yoon');
  });

  it('뺀 학교 · 소개 영상은 공개 경력 정보에서도 빠진다', async () => {
    const [snu, yewon] = await Promise.all(
      [['서울대학교', '서울대'], ['예원학교', '예원']].map(async ([name, short]) => {
        const old = (await w.db.query<{ id: string }>('select id from schools where name = $1', [name])).rows[0];
        return old?.id ?? (await w.db.query<{ id: string }>(`insert into schools (name, short_name, region) values ($1, $2, 'domestic') returning id`, [name, short])).rows[0]!.id;
      }),
    );
    await w.db.query(`insert into expert_schools (expert_id, school_id, relation) values ($1, $2, 'alumni'), ($1, $3, 'teaching')`, [w.expertId, snu, yewon]);
    await w.db.query(`insert into expert_media (expert_id, url, title, status) values ($1, 'https://youtu.be/dQw4w9WgXcQ', '소개', 'approved')`, [w.expertId]);
    const creds = async () => w.json(await w.call('GET', `/experts/${w.expertId}/credentials`));
    const before = await creds();
    expect(before.schools.map((s: any) => s.name).sort()).toEqual(['서울대학교', '예원학교']);
    expect(before.media).toHaveLength(1);
    expect((await pub()).teachingSchool).toBe('예원학교');
    await patch({ off: ['ed:un', 'af:예원학교', 'yt'] });
    expect(await creds()).toMatchObject({ schools: [], media: [] });
    expect((await pub()).teachingSchool).toBeNull();
  });

  it('악보마켓 이름 옆: 고른 하나, 「넣지 않기」, 고른 것을 지웠으면 기본값', async () => {
    const cat = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const n = (await w.db.query<{ id: string }>(`insert into comment_notes (expert_id, category_id, title, price_krw, status) values ($1, $2, '울게 하소서', 10000, 'on_sale') returning id`, [w.expertId, cat])).rows[0]!.id;
    const line = async () => (await w.json(await w.call('GET', `/market/notes/${n}`))).note.expert.careerLine;
    expect(await line()).toBe('한양대 교수');
    await patch({ mk: 'ed:ms' });
    expect(await line()).toBe('줄리아드 석사');
    await patch({ mk: '-' });
    expect(await line()).toBeNull();
    await patch({ mk: 'aw:없앤 콩쿠르' });
    expect(await line()).toBe('한양대 교수');
  });

  it('카드 3개 · 이름 아래 4개를 넘기면 받지 않는다', async () => {
    expect((await patch({ card: ['a', 'b', 'c', 'd'] })).status).toBe(400);
    expect((await patch({ chips: ['a', 'b', 'c', 'd', 'e'] })).status).toBe(400);
    expect((await patch({ other: true })).status).toBe(400);
  });

  it('가입 화면 미리보기(apps/web/js/student-view.js)와 서버가 같은 것을 고른다', async () => {
    const file = new URL('../../../apps/web/js/student-view.js', import.meta.url).href;
    const web = await import(/* @vite-ignore */ file);
    const careers = [CAREER, {}, { awards: CAREER.awards }, { ...CAREER, judging: [], performing: [], extraEducation: [] }, { performing: ['가', '가', '나'], management: '소속사' }];
    const views = [null, { card: [] }, { card: ['ed:hs', 'af:예원학교'], chips: ['jd:예고 입시 심사', 'af:한양대'], mk: '-' }, { mk: 'pf:서울시향 협연', off: ['ed:ms', 'af:한양대', 'pf:소속사', 'aw:동아음악콩쿠르 1위'] }];
    for (const c of careers)
      for (const v of views) {
        const a = resolveStudentView(c, v);
        const b = web.resolveView(c, v);
        const item = (id: string) => b.by.get(id)?.item ?? null;
        expect({ card: b.card.map(item), chips: b.chips.map(item), mk: item(b.mk) }).toEqual(a);
        const seen = (x: any) => ['education', 'extraEducation', 'teaching', 'awards', 'performing', 'judging'].map((k) => x?.[k] ?? []).concat(x?.management ?? null);
        expect(seen(web.visibleCareer(c, v))).toEqual(seen(visibleCareer(c, v)));
        expect(web.hiddenNames(c, v)).toEqual(hiddenSchools(c, v));
      }
    // 지운 경력은 고른 값에서 빠지고, 하나도 안 남으면 기본값으로 돌아간다
    expect(web.cleanView(CAREER, { card: ['aw:없음'], chips: ['ed:un', 'aw:없음'], off: ['yt', 'pf:없음'], mk: 'aw:없음' })).toEqual({ chips: ['ed:un'], off: ['yt'] });
    expect(web.cleanView(CAREER, { card: [], en: true })).toEqual({ card: [] });
    expect(web.cleanView(CAREER, {})).toBeNull();
  });
});
