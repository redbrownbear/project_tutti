import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('선생님 사전 등록', () => {
  let w: World;
  const ADMIN = 'w-admin';
  let vocal: string;
  beforeEach(async () => {
    w = await makeWorld();
    vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
  });

  const apply = async (uid: string) => {
    const { profile } = await w.json(await w.call('POST', '/experts/profile', uid, { displayName: uid, headline: '소개', categoryIds: [vocal], lessonGoals: ['hobby'], lessonModes: ['comment'] }));
    expect((await w.call('POST', '/experts/profile/submit', uid)).status).toBe(200);
    return profile.id as string;
  };
  const setOpen = (value: boolean | null) => w.call('PUT', '/admin/settings/teacher_preregistration_open', ADMIN, { value, reason: '테스트' });

  it('사전 등록 받는 중(기본 켬)에 낸 심사 신청은 사전 등록으로 표시된다', async () => {
    const before = await w.json(await w.call('GET', '/experts/profile', 'pre-1'));
    expect(before).toMatchObject({ profile: null, preregistrationOpen: true });
    const id = await apply('pre-1');
    const own = await w.json(await w.call('GET', '/experts/profile', 'pre-1'));
    expect(own.profile.preregistered).toBe(true);
    const { experts } = await w.json(await w.call('GET', '/admin/experts?status=pending', ADMIN));
    const x = experts.find((e: any) => e.id === id);
    expect(x.preregistered).toBe(true);
    expect(x.preregisteredAt).toBeTruthy();
  });

  it('출시 뒤(정책 끔 · 없음)에 낸 신청은 표시하지 않는다 · 이미 표시된 선생님은 반려 뒤 다시 내도 그대로', async () => {
    const early = await apply('pre-early');
    expect((await setOpen(false)).status).toBe(200);
    expect((await w.json(await w.call('GET', '/experts/profile', 'pre-early'))).preregistrationOpen).toBe(false);
    const late = await apply('pre-late');
    await setOpen(null);
    const later = await apply('pre-later');
    const { experts } = await w.json(await w.call('GET', '/admin/experts?status=pending', ADMIN));
    const flag = (id: string) => experts.find((e: any) => e.id === id).preregistered;
    expect([flag(early), flag(late), flag(later)]).toEqual([true, false, false]);

    await w.call('POST', `/admin/experts/${early}/reject`, ADMIN, { reason: '보완' });
    expect((await w.call('POST', '/experts/profile/submit', 'pre-early')).status).toBe(200);
    expect((await w.json(await w.call('GET', '/experts/profile', 'pre-early'))).profile.preregistered).toBe(true);
  });

  it('관리자 목록: 사전 등록만 걸러 보기', async () => {
    const early = await apply('pre-a');
    await setOpen(false);
    await apply('pre-b');
    const only = await w.json(await w.call('GET', '/admin/experts?status=pending&preregistered=1', ADMIN));
    expect(only.experts.map((e: any) => e.id)).toEqual([early]);
    // 기존 선생님(w-expert)도 픽스처에서 정책이 켜진 채 신청했으므로 사전 등록
    const approved = await w.json(await w.call('GET', '/admin/experts?status=approved&preregistered=1', ADMIN));
    expect(approved.experts.map((e: any) => e.id)).toEqual([w.expertId]);
    expect((await w.call('GET', '/admin/experts?preregistered=yes', ADMIN)).status).toBe(400);
  });

  it('정책값은 켬 · 끔만 받는다', async () => {
    expect((await w.call('PUT', '/admin/settings/teacher_preregistration_open', ADMIN, { value: 1, reason: '테스트' })).status).toBe(400);
    const { settings } = await w.json(await w.call('GET', '/admin/settings', ADMIN));
    expect(settings.find((s: any) => s.key === 'teacher_preregistration_open').value).toBe(true);
  });
});
