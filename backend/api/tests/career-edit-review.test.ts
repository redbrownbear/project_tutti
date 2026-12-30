import { beforeEach, describe, expect, it } from 'vitest';
import { sameCareer } from '../src/modules/experts/careerReview.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const OLD = { degree: 'ms', education: [{ level: 'ms', school: '줄리아드' }], teaching: [{ school: '예원학교', role: 'lecturer' }], awards: [{ title: '동아음악콩쿠르 1위' }], performing: ['서울시향 협연'] };
const NEW = { ...OLD, degree: 'dr', education: [{ level: 'ms', school: '줄리아드' }, { level: 'dr', school: '쾰른 음대' }] };

/** 승인된 뒤 고친 학력 · 경력은 운영팀이 확인할 때까지 예전 내용이 보인다(웹 시안 v17 「내 정보 수정」) */
describe('고친 학력 · 경력 확인', () => {
  let w: World;
  const E = 'w-expert';
  const A = 'w-admin';
  beforeEach(async () => {
    w = await makeWorld();
    await w.db.query('update expert_profiles set career = $2 where user_id = $1', [w.expertId, JSON.stringify(OLD)]);
  });
  const patch = async (body: object) => {
    const res = await w.call('PATCH', '/experts/profile', E, body);
    expect(res.status).toBe(200);
    return (await w.json(res)).profile;
  };
  const pub = async () => (await w.json(await w.call('GET', `/experts/${w.expertId}`))).expert;
  const mine = async () => (await w.json(await w.call('GET', '/experts/profile', E))).profile;
  const edits = async (q = '') => (await w.json(await w.call('GET', `/admin/career-edits${q}`, A))).edits;
  const review = (body: object, uid = A) => w.call('POST', `/admin/experts/${w.expertId}/career-edit`, uid, body);
  const notes = async () => (await w.db.query<{ title: string; body: string }>('select title, body from notifications where user_id = $1 order by created_at', [w.expertId])).rows;

  it('확인 전에는 예전 내용이 보이고, 확인하면 바뀐다', async () => {
    const p = await patch({ career: NEW, studentView: { card: ['ed:dr'], chips: ['ed:dr'] }, headline: '새 한 줄' });
    expect(p.career).toMatchObject(NEW);
    expect(p.careerReview).toMatchObject({ status: 'pending', note: null });
    expect((await pub()).career).toMatchObject(OLD);
    expect((await pub()).headline).toBe('새 한 줄');
    expect(JSON.stringify(await pub())).not.toMatch(/쾰른|careerReview/);
    expect((await w.json(await w.call('GET', '/admin/dashboard', A))).pendingCareerEdits).toBe(1);

    const [x] = await edits();
    expect(x).toMatchObject({ expertId: w.expertId, before: OLD, after: NEW });
    expect((await review({ approve: true, requestedAt: '2020-01-01T00:00:00Z' })).status).toBe(409);
    expect((await review({ approve: true, requestedAt: x.requestedAt }, E)).status).toBe(403);
    expect((await review({ approve: true, requestedAt: x.requestedAt })).status).toBe(200);
    const after = await pub();
    expect(after.career).toMatchObject(NEW);
    expect(after.heroItems).toHaveLength(1);
    expect((await mine()).careerReview).toBeNull();
    expect(await edits()).toEqual([]);
    expect((await notes()).at(-1)!.title).toBe('고친 학력 · 경력이 학생 화면에 보여요');
    expect((await review({ approve: true, requestedAt: x.requestedAt })).status).toBe(404);
  });

  it('되돌려 보내면 사유가 가고, 지금 내용은 그대로 · 다시 고치면 다시 기다린다', async () => {
    await patch({ career: NEW });
    const [x] = await edits();
    expect((await review({ approve: false, requestedAt: x.requestedAt })).status).toBe(400);
    expect((await review({ approve: false, requestedAt: x.requestedAt, note: '학위 증명서를 알아볼 수 없어요' })).status).toBe(200);
    expect((await mine()).careerReview).toMatchObject({ status: 'returned', note: '학위 증명서를 알아볼 수 없어요' });
    expect((await mine()).career).toMatchObject(NEW);
    expect((await pub()).career).toMatchObject(OLD);
    expect(await edits()).toEqual([]);
    expect(await edits(`?expertId=${w.expertId}`)).toHaveLength(1);
    expect((await notes()).at(-1)!.body).toBe('학위 증명서를 알아볼 수 없어요');
    expect((await patch({ career: NEW })).careerReview.status).toBe('pending');
    // 예전 내용으로 되돌리면 확인할 것이 없어진다
    expect((await patch({ career: OLD })).careerReview).toBeNull();
    expect(await edits()).toEqual([]);
  });

  it('내용이 그대로면(빈 칸 차이) 바로 저장하고, 보일 것 고르기는 확인된 항목만 바로 적용한다', async () => {
    expect((await patch({ career: { ...OLD, judging: [], extraEducation: [], management: null }, studentView: { off: ['af:예원학교'] } })).careerReview).toBeNull();
    expect((await pub()).career.teaching).toEqual([]);
    await patch({ career: NEW });
    const view = { card: ['ed:dr', 'aw:동아음악콩쿠르 1위'], chips: ['ed:dr'], off: ['pf:서울시향 협연'] };
    expect((await patch({ studentView: view })).studentView).toEqual(view);
    const x = await pub();
    expect(x.cardItems).toEqual([{ k: 'aw', text: '동아음악콩쿠르 1위' }]);
    expect(x.heroItems.length).toBeGreaterThan(0);
    expect(x.career.performing).toEqual([]);
    expect(JSON.stringify(x)).not.toContain('쾰른');
  });

  it('정책을 끄면 바로 보이고, 승인 전 선생님은 기다리지 않는다', async () => {
    await w.db.query(`update app_settings set value = 'false' where key = 'career_edit_review'`);
    expect((await patch({ career: NEW })).careerReview).toBeNull();
    expect((await pub()).career).toMatchObject(NEW);
    await w.db.query(`update app_settings set value = 'true' where key = 'career_edit_review'`);
    await w.db.query(`update expert_profiles set status = 'rejected' where user_id = $1`, [w.expertId]);
    expect((await patch({ career: OLD })).careerReview).toBeNull();
  });

  it('이번에 낸 증빙을 함께 보여 주고, 학교 · 교수 형태를 바로 고치는 길은 막는다', async () => {
    const doc = async (title: string, status: string, reviewed: string | null) => {
      const f = (await w.db.query<{ id: string }>(`insert into media_files (owner_id, purpose, status, storage_path, file_type, mime_type, file_size) values ($1, 'verification', 'uploaded', $2, 'document', 'application/pdf', 10) returning id`, [w.expertId, title])).rows[0]!.id;
      await w.db.query('insert into expert_documents (expert_id, kind, title, file_id, status, reviewed_at) values ($1, $2, $3, $4, $5, $6)', [w.expertId, 'education', title, f, status, reviewed]);
    };
    await doc('예전에 확인한 졸업 증명서', 'verified', '2020-01-01T00:00:00Z');
    await patch({ career: NEW });
    expect((await edits())[0].documents).toEqual([]);
    await doc('박사 학위 증명서', 'pending', null);
    expect((await edits())[0].documents).toMatchObject([{ kind: 'education', title: '박사 학위 증명서', status: 'pending' }]);

    expect((await w.call('PUT', '/experts/profile/schools', E, { schools: [] })).status).toBe(409);
    expect((await w.call('PATCH', '/experts/profile/details', E, { professorType: 'professor' })).status).toBe(409);
    expect((await w.call('PATCH', '/experts/profile/details', E, { birthYear: 1980 })).status).toBe(200);
  });

  it('같은 내용인지 견주기', () => {
    expect(sameCareer(null, {})).toBe(true);
    expect(sameCareer({ awards: [{ title: 'a', intl: false }] }, { awards: [{ title: 'a' }], performing: [] })).toBe(true);
    expect(sameCareer({ performing: ['a'], management: 'b' }, { performing: ['a', 'b'], management: null })).toBe(true);
    expect(sameCareer({ performing: ['a', 'b'] }, { performing: ['b', 'a'] })).toBe(false);
  });
});
