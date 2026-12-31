import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('선생님 경력 · 인증 서류 · 소개 영상 · 학교 · 검색 필터', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld();
  });
  const school = async (name: string) =>
    (await w.json(await w.call('POST', '/admin/schools', 'w-admin', { name, shortName: name.slice(0, 2) }))).school.id as string;

  it('서류는 관리자가 확인해야 공개되고 "경력 확인됨"이 붙는다', async () => {
    const file = await w.upload('w-expert', { purpose: 'verification', fileName: 'deg.png', mimeType: 'image/png' });
    // 남의 파일 · 다른 용도 파일은 못 쓴다
    const other = await w.upload('buyer1', { purpose: 'verification', fileName: 'x.png', mimeType: 'image/png' });
    expect((await w.call('POST', '/experts/profile/documents', 'w-expert', { kind: 'education', title: '서울대 졸업', fileId: other })).status).toBe(404);
    const d = await w.call('POST', '/experts/profile/documents', 'w-expert', { kind: 'education', title: '서울대 음대 졸업', fileId: file });
    expect(d.status).toBe(201);
    const doc = (await w.json(d)).document;
    expect(doc.status).toBe('pending');
    expect((await w.call('POST', '/experts/profile/documents', 'w-expert', { kind: 'award', title: '또', fileId: file })).status).toBe(404);

    let pub = await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`));
    expect(pub).toMatchObject({ verified: false, credentials: [] });

    const list = await w.json(await w.call('GET', '/admin/expert-documents', 'w-admin'));
    expect(list.documents).toHaveLength(1);
    expect((await w.call('GET', `/admin/expert-documents/${doc.id}/file`, 'w-admin')).status).toBe(200);
    expect((await w.call('GET', '/admin/expert-documents', 'buyer1')).status).toBe(403);
    expect((await w.call('POST', `/admin/expert-documents/${doc.id}/verify`, 'w-admin', {})).status).toBe(200);
    expect((await w.call('POST', `/admin/expert-documents/${doc.id}/verify`, 'w-admin', {})).status).toBe(409);

    pub = await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`));
    expect(pub).toMatchObject({ verified: true, credentials: [{ kind: 'education' }] });
    expect(JSON.stringify(pub.credentials)).not.toContain('서울대 음대 졸업');
    expect((await w.json(await w.call('GET', `/experts/${w.expertId}`))).expert.verified).toBe(true);
    const n = await w.json(await w.call('GET', '/me/notifications', 'w-expert'));
    expect(n.notifications[0].title).toContain('경력 서류를 확인했어요');
    const logs = await w.db.query<{ action: string }>(`select action from audit_logs where target_type = 'expert_document'`);
    expect(logs.rows.map((r) => r.action)).toEqual(['expert_document.open', 'expert_document.verify']);
  });

  it('소개 영상은 유튜브 주소만, 승인된 것만 공개', async () => {
    expect((await w.call('POST', '/experts/profile/media', 'w-expert', { url: 'https://vimeo.com/123456' })).status).toBe(400);
    const m = await w.json(await w.call('POST', '/experts/profile/media', 'w-expert', { url: 'https://youtu.be/abcdEFG123', title: '쇼팽 발라드' }));
    const m2 = await w.json(await w.call('POST', '/experts/profile/media', 'w-expert', { url: 'https://www.youtube.com/watch?v=zzzzzz111' }));
    await w.call('POST', `/admin/expert-media/${m.media.id}/approve`, 'w-admin', {});
    expect((await w.call('POST', `/admin/expert-media/${m2.media.id}/reject`, 'w-admin', {})).status).toBe(400);
    await w.call('POST', `/admin/expert-media/${m2.media.id}/reject`, 'w-admin', { reason: '연주 영상이 아니에요' });
    const pub = await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`));
    expect(pub.media).toEqual([{ id: m.media.id, url: 'https://youtu.be/abcdEFG123', title: '쇼팽 발라드' }]);
    const own = await w.json(await w.call('GET', '/experts/profile/credentials', 'w-expert'));
    expect(own.media.map((x: any) => x.status)).toEqual(['approved', 'rejected']);
    expect((await w.call('DELETE', `/experts/profile/media/${m.media.id}`, 'buyer1')).status).toBe(404);
    expect((await w.call('DELETE', `/experts/profile/media/${m.media.id}`, 'w-expert')).status).toBe(200);
  });

  it('학교 · 나이대 · 교수 형태로 거르고 정렬한다', async () => {
    await w.db.query(`update app_settings set value = 'false' where key = 'career_edit_review'`);
    const snu = await school('서울대학교');
    const kn = await school('한국예술종합학교');
    expect((await w.call('POST', '/admin/schools', 'w-admin', { name: '서울대학교' })).status).toBe(409);
    expect((await w.json(await w.call('GET', '/schools?q=서울'))).schools.map((s: any) => s.name)).toEqual(['서울대학교']);
    await w.call('PATCH', `/admin/schools/${kn}`, 'w-admin', { isActive: false });
    expect((await w.json(await w.call('GET', '/schools'))).schools).toHaveLength(1);
    expect((await w.call('PUT', '/experts/profile/schools', 'w-expert', { schools: [{ schoolId: kn, relation: 'alumni' }] })).status).toBe(400);

    const r = await w.call('PUT', '/experts/profile/schools', 'w-expert', { schools: [{ schoolId: snu, relation: 'alumni', detail: '학사' }, { schoolId: snu, relation: 'teaching', detail: '강사' }] });
    expect((await w.json(r)).schools).toHaveLength(2);
    const y = new Date().getFullYear();
    await w.call('PATCH', '/experts/profile/details', 'w-expert', { birthYear: y - 35, gender: 'female', professorType: 'lecturer' });

    const q = async (qs: string) => (await w.json(await w.call('GET', `/experts?${qs}`))).experts.length;
    expect(await q(`schoolId=${snu}`)).toBe(1);
    expect(await q(`schoolId=${snu}&relation=teaching`)).toBe(1);
    expect(await q(`schoolId=${kn}`)).toBe(0);
    expect(await q('ageBand=30')).toBe(1);
    expect(await q('ageBand=40')).toBe(0);
    // 수업하는 나이(웹 v15 필터)
    await w.call('PATCH', '/experts/profile', 'w-expert', { teachAges: ['teen', 'univ'] });
    expect(await q('teachAge=univ')).toBe(1);
    expect(await q('teachAge=kid')).toBe(0);
    expect((await w.call('GET', '/experts?teachAge=baby')).status).toBe(400);
    expect(await q('gender=male')).toBe(0);
    expect(await q('professor=1&gender=female')).toBe(1);
    expect(await q('q=김코')).toBe(1);
    expect(await q('q=없는이름')).toBe(0);
    expect(await q('verified=1')).toBe(0);
    expect(await q('sort=rating')).toBe(1);
    expect(await q('sort=price')).toBe(1);
    expect((await w.call('GET', '/experts?ageBand=33')).status).toBe(400);
    expect((await w.call('GET', '/experts?sort=rank')).status).toBe(400);

    const pub = await w.json(await w.call('GET', `/experts/${w.expertId}/credentials`));
    expect(pub).toMatchObject({ ageBand: '30대', gender: 'female', professorType: 'lecturer' });
    expect(pub.schools.map((s: any) => s.relation)).toEqual(['alumni', 'teaching']);
  });
});

describe('QA H-3', () => {
  it('미래 출생연도는 막는다', async () => {
    const w = await makeWorld();
    const res = await w.call('PATCH', '/experts/profile/details', 'w-expert', { birthYear: new Date().getFullYear() + 2 });
    expect(res.status).toBe(400);
  });

  it('QA L-4: 같은 유튜브 영상은 주소 모양이 달라도 한 번만', async () => {
    const w = await makeWorld();
    expect((await w.call('POST', '/experts/profile/media', 'w-expert', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })).status).toBe(201);
    expect((await w.call('POST', '/experts/profile/media', 'w-expert', { url: 'https://youtu.be/dQw4w9WgXcQ' })).status).toBe(409);
  });
});
