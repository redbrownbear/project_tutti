import { describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';

describe('오픈 점검', () => {
  it('관리자만, 결제 키가 없으면 결제사 todo, 키 · 정책을 채우면 ok', async () => {
    const w = await makeWorld();
    expect((await w.call('GET', '/admin/launch-check', 'w-expert')).status).toBe(403);
    const by = async () => {
      const { checks } = await w.json(await w.call('GET', '/admin/launch-check', 'w-admin'));
      return Object.fromEntries(checks.map((c: { key: string }) => [c.key, c])) as Record<string, { status: string; detail: string }>;
    };
    let c = await by();
    expect(c['pay.provider']!.status).toBe('todo');
    expect(c['payout.provider']!.status).toBe('todo');
    expect(c['fee']!.status).toBe('ok');
    await w.db.query(`update app_settings set value = 'true' where key = 'payment_test_mode'`);
    c = await by();
    expect(c['policy.payment_test_mode']!.status).toBe('todo');
    await w.db.query(`delete from app_settings where key = 'order_accept_hours'`);
    c = await by();
    expect(c['policies']!.detail).toContain('order_accept_hours');
  });
});
