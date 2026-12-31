import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('관리자 정책값', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld();
  });

  it('목록은 정해진 키만, 값이 없으면 null', async () => {
    const { settings } = await w.json(await w.call('GET', '/admin/settings', 'w-admin'));
    const byKey = Object.fromEntries(settings.map((s: any) => [s.key, s.value]));
    expect(byKey.order_feedback_deadline_hours).toBe(120);
    expect(byKey.lesson_free_cancel_hours).toBe(72);
    expect(byKey.lesson_change_response_hours).toBeNull();
    expect(byKey.upload_limits).toBeUndefined();
    expect((await w.call('GET', '/admin/settings', 'w-expert')).status).toBe(403);
  });

  it('값을 넣고 · 고치고 · 지우면 감사 로그가 남고, 틀린 값 · 모르는 키는 막는다', async () => {
    await w.db.query(`delete from app_settings where key = 'lesson_free_cancel_hours'`);
    expect((await w.call('PUT', '/admin/settings/lesson_free_cancel_hours', 'w-admin', { value: 24, reason: '테스트' })).status).toBe(200);
    expect((await w.call('PUT', '/admin/settings/lesson_free_cancel_hours', 'w-admin', { value: -1, reason: '테스트' })).status).toBe(400);
    expect((await w.call('PUT', '/admin/settings/note_price_range', 'w-admin', { value: { min: 9, max: 1 }, reason: '테스트' })).status).toBe(400);
    expect((await w.call('PUT', '/admin/settings/note_price_range', 'w-admin', { value: { min: 5000, max: 50000 }, reason: '테스트' })).status).toBe(200);
    expect((await w.call('PUT', '/admin/settings/upload_limits', 'w-admin', { value: {}, reason: '테스트' })).status).toBe(404);
    expect((await w.call('PUT', '/admin/settings/order_auto_confirm_days', 'w-admin', { value: null, reason: '테스트' })).status).toBe(200);
    const rows = await w.db.query<any>(`select key, value from app_settings where key in ('lesson_free_cancel_hours','order_auto_confirm_days') order by key`);
    expect(rows.rows).toEqual([{ key: 'lesson_free_cancel_hours', value: 24 }]);
    const logs = await w.db.query<any>(`select target_id, detail from audit_logs where action = 'setting.update' order by id`);
    expect(logs.rows.map((r: any) => r.target_id)).toEqual(['lesson_free_cancel_hours', 'note_price_range', 'order_auto_confirm_days']);
    expect(logs.rows[2].detail).toEqual({ before: 7, after: null, reason: '테스트' });
  });
});
