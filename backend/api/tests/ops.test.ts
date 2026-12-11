import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('오픈 알림 · 일정 · 관리자 운영 메뉴', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld();
  });

  it('오픈 예정 분야에만 알림 신청(번호 정리 · 중복은 하나로)', async () => {
    const soon = (await w.db.query<{ id: string }>(`insert into categories (slug, name, is_open) values ('t-soon', '테스트 오픈예정', false) returning id`)).rows[0]!.id;
    const open = (await w.db.query<{ id: string }>(`select id from categories where is_open and is_active limit 1`)).rows[0]!.id;
    expect((await w.call('POST', `/categories/${soon}/notify-open`, undefined, { phone: '01012345678' })).status).toBe(401);
    expect((await w.call('POST', `/categories/${soon}/notify-open`, 'buyer1', { phone: '010-1234-5678' })).status).toBe(201);
    expect((await w.call('POST', `/categories/${soon}/notify-open`, 'buyer1', { phone: '01012345678' })).status).toBe(201);
    expect((await w.call('POST', `/categories/${soon}/notify-open`, 'buyer1', { phone: '0212345678' })).status).toBe(400);
    expect((await w.call('POST', `/categories/${open}/notify-open`, 'buyer1', { phone: '01012345678' })).status).toBe(409);
    const wl = await w.json(await w.call('GET', `/admin/categories/${soon}/waitlist`, 'w-admin'));
    expect(wl.waitlist).toEqual([expect.objectContaining({ phone: '01012345678' })]);
    const cats = await w.json(await w.call('GET', '/admin/categories', 'w-admin'));
    expect(cats.categories.find((c: any) => c.id === soon)).toMatchObject({ isOpen: false, waitlistCount: 1 });
  });

  it('관리자가 일정을 올리면 공개 목록에 보이고, 내 목표 일정으로 담는다', async () => {
    const y = new Date().getFullYear() + 1;
    const r = await w.call('POST', '/admin/schedules', 'w-admin', { kind: 'competition', title: '동아음악콩쿠르', startsOn: `${y}-03-01`, endsOn: `${y}-03-05`, url: 'https://example.com' });
    expect(r.status).toBe(201);
    const { id } = await w.json(r);
    await w.call('POST', '/admin/schedules', 'w-admin', { kind: 'admission', title: '지난 입시', startsOn: '2020-01-01' });
    expect((await w.call('POST', '/admin/schedules', 'w-admin', { kind: 'x', title: 'a', startsOn: `${y}-01-01` })).status).toBe(400);
    const pub = await w.json(await w.call('GET', '/schedules'));
    expect(pub.schedules.map((s: any) => s.title)).toEqual(['동아음악콩쿠르']);
    expect((await w.call('PUT', `/me/schedules/${id}`, 'buyer1')).status).toBe(200);
    expect((await w.json(await w.call('GET', '/me/schedules', 'buyer1'))).schedules).toHaveLength(1);
    await w.call('PATCH', `/admin/schedules/${id}`, 'w-admin', { isActive: false });
    expect((await w.json(await w.call('GET', '/schedules'))).schedules).toHaveLength(0);
    expect((await w.json(await w.call('GET', '/admin/schedules', 'w-admin'))).schedules).toHaveLength(2);
    expect((await w.call('PUT', `/me/schedules/${id}`, 'buyer1')).status).toBe(404);
    // QA M-11: 끝이 시작보다 빠르면 500이 아니라 400
    expect((await w.call('POST', '/admin/schedules', 'w-admin', { kind: 'competition', title: 'x', startsOn: `${y}-03-10`, endsOn: `${y}-03-01` })).status).toBe(400);
    expect((await w.call('PATCH', `/admin/schedules/${id}`, 'w-admin', { endsOn: `${y}-02-01` })).status).toBe(400);
  });

  it('대시보드 · 통계 · 운영 기록 · 분야 관리 · 파일 삭제 실패', async () => {
    await w.orderReady('buyer1');
    const d = await w.json(await w.call('GET', '/admin/dashboard', 'w-admin'));
    expect(d).toMatchObject({ ordersToday: 1, pendingExperts: 0, deleteFailed: 0 });
    expect((await w.call('GET', '/admin/dashboard', 'buyer1')).status).toBe(403);

    const s = await w.json(await w.call('GET', '/admin/stats', 'w-admin'));
    expect(s.days).toHaveLength(30);
    expect(s.days.at(-1).orders).toBe(1);
    expect((await w.call('GET', '/admin/stats?from=2026-1-1', 'w-admin')).status).toBe(400);

    const c = await w.call('POST', '/admin/categories', 'w-admin', { slug: 'drama', name: '연기', isOpen: false });
    expect(c.status).toBe(201);
    const { id } = await w.json(c);
    expect((await w.call('POST', '/admin/categories', 'w-admin', { slug: 'drama', name: '또' })).status).toBe(409);
    expect((await w.call('PATCH', `/admin/categories/${id}`, 'w-admin', { isOpen: true, sortOrder: 9 })).status).toBe(200);
    const logs = await w.json(await w.call('GET', '/admin/audit-logs?action=category', 'w-admin'));
    expect(logs.logs.map((l: any) => l.action)).toEqual(['category.update', 'category.create']);
    // QA L-20: 가운데 일부 · 대소문자 무시
    expect((await w.json(await w.call('GET', '/admin/audit-logs?action=EGORY.UPD', 'w-admin'))).logs.map((l: any) => l.action)).toEqual(['category.update']);

    const m = await w.upload('buyer1');
    await w.db.query(`update media_files set status = 'delete_failed', delete_attempts = 5, last_delete_error = 'boom', expires_at = now() where id = $1`, [m]);
    const f = await w.json(await w.call('GET', '/admin/media/deletion-failures', 'w-admin'));
    expect(f.files).toEqual([expect.objectContaining({ id: m, attempts: 5, lastError: 'boom' })]);
    expect((await w.call('POST', `/admin/media/${m}/retry-delete`, 'w-admin', {})).status).toBe(200);
    expect((await w.db.query<{ delete_attempts: number }>('select delete_attempts from media_files where id = $1', [m])).rows[0]!.delete_attempts).toBe(0);
    expect((await w.call('POST', `/admin/media/${m}/retry-delete`, 'w-admin', {})).status).toBe(200);
  });
});
