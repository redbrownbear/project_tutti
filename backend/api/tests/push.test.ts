import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notify } from '../src/modules/notifications/notify.js';
import { dispatchPush, isNightKst } from '../src/modules/push/service.js';
import type { PushMessage, PushSender } from '../src/modules/push/service.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const JOBS = 'jobs-secret';
const DAY = new Date('2026-12-08T03:00:00Z'); // 한국 12시
const NIGHT = new Date('2026-12-08T14:00:00Z'); // 한국 23시

function fakeSender() {
  const sent: { tokens: string[]; m: PushMessage }[] = [];
  const dead = new Set<string>();
  let broken = false;
  const sender: PushSender = {
    async send(tokens, m) {
      if (broken) throw new Error('fcm down');
      sent.push({ tokens, m });
      const bad = tokens.filter((t) => dead.has(t));
      return { successCount: tokens.length - bad.length, failureCount: bad.length, deadTokens: bad };
    },
  };
  return { sender, sent, dead, breakIt: () => (broken = true) };
}

describe('푸시 알림', () => {
  let w: World;
  let f: ReturnType<typeof fakeSender>;
  let buyer: string;
  beforeEach(async () => {
    f = fakeSender();
    w = await makeWorld({ jobsToken: JOBS, push: f.sender });
    buyer = await w.userId('buyer1');
  });
  const tokenA = 'token-aaaaaaaaaa';
  const tokenB = 'token-bbbbbbbbbb';
  const say = (userId: string, title: string) => notify(w.db, userId, { kind: 'notice', title, body: '본문', link: '#/orders/x' });
  const state = async () =>
    (await w.db.query<{ title: string; push_state: string | null }>(`select title, push_state from notifications order by created_at, title`)).rows;

  it('토큰 등록 · 다른 계정으로 옮김 · 삭제, 입력 검사', async () => {
    expect((await w.call('POST', '/me/push-tokens', undefined, { token: tokenA, platform: 'web' })).status).toBe(401);
    expect((await w.call('POST', '/me/push-tokens', 'buyer1', { token: 'short', platform: 'web' })).status).toBe(400);
    expect((await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'pc' })).status).toBe(400);
    expect((await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'web' })).status).toBe(200);
    expect((await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'web' })).status).toBe(200); // 다시 해도 된다
    const other = await w.userId('buyer2');
    await w.call('POST', '/me/push-tokens', 'buyer2', { token: tokenA, platform: 'android' });
    const rows = (await w.db.query<{ user_id: string; platform: string }>(`select user_id, platform from push_tokens`)).rows;
    expect(rows).toEqual([{ user_id: other, platform: 'android' }]);
    // 남의 토큰은 못 지운다
    await w.call('DELETE', '/me/push-tokens', 'buyer1', { token: tokenA });
    expect((await w.db.query(`select 1 from push_tokens`)).rows).toHaveLength(1);
    await w.call('DELETE', '/me/push-tokens', 'buyer2', { token: tokenA });
    expect((await w.db.query(`select 1 from push_tokens`)).rows).toHaveLength(0);
  });

  it('알림함의 새 알림을 그 사람의 기기 전부로 한 번만 보낸다', async () => {
    await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'web' });
    await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenB, platform: 'ios' });
    await say(buyer, '첫 알림');
    const r = await dispatchPush(w.db, f.sender, DAY);
    expect(r).toMatchObject({ sent: 1, skipped: 0, failed: 0 });
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]!.tokens.sort()).toEqual([tokenA, tokenB]);
    expect(f.sent[0]!.m).toMatchObject({ kind: 'notice', title: '첫 알림', body: '본문', link: '#/orders/x' });
    await dispatchPush(w.db, f.sender, DAY);
    expect(f.sent).toHaveLength(1);
    expect(await state()).toEqual([{ title: '첫 알림', push_state: 'sent' }]);
  });

  it('기기가 없거나 푸시를 끈 사람은 건너뛰고, 지워진 토큰은 정리한다', async () => {
    await say(buyer, '기기 없음');
    expect((await dispatchPush(w.db, f.sender, DAY)).skipped).toBe(1);

    await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'web' });
    await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenB, platform: 'android' });
    f.dead.add(tokenB);
    await say(buyer, '하나는 죽은 토큰');
    const r = await dispatchPush(w.db, f.sender, DAY);
    expect(r).toMatchObject({ sent: 1, deadTokensRemoved: 1 });
    expect((await w.db.query<{ token: string }>(`select token from push_tokens`)).rows).toEqual([{ token: tokenA }]);

    await w.call('PUT', '/me/notification-settings', 'buyer1', { browser: false });
    await say(buyer, '푸시 끔');
    const before = f.sent.length;
    expect((await dispatchPush(w.db, f.sender, DAY)).skipped).toBe(1);
    expect(f.sent.length).toBe(before);
  });

  it('밤에는 야간 알림을 켠 사람에게만 보내고, 나머지는 아침에 보낸다', async () => {
    expect(isNightKst(DAY)).toBe(false);
    expect(isNightKst(NIGHT)).toBe(true);
    expect(isNightKst(new Date('2026-12-07T23:30:00Z'))).toBe(false); // 8시 30분
    const night = await w.userId('night-owl');
    await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'web' });
    await w.call('POST', '/me/push-tokens', 'night-owl', { token: tokenB, platform: 'web' });
    await w.call('PUT', '/me/notification-settings', 'night-owl', { night: true });
    await say(buyer, '낮 사람');
    await say(night, '밤 사람');
    const r = await dispatchPush(w.db, f.sender, NIGHT);
    expect(r).toMatchObject({ sent: 1, deferred: 1 });
    expect(f.sent.map((s) => s.m.title)).toEqual(['밤 사람']);
    await dispatchPush(w.db, f.sender, DAY);
    expect(f.sent.map((s) => s.m.title)).toEqual(['밤 사람', '낮 사람']);
  });

  it('하루 넘게 못 보낸 알림은 보내지 않고, 발송 오류는 failed로 남긴다', async () => {
    await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'web' });
    await say(buyer, '옛 알림');
    await w.db.query(`update notifications set created_at = now() - interval '25 hours'`);
    expect((await dispatchPush(w.db, f.sender, DAY)).skipped).toBe(1);
    f.breakIt();
    await say(buyer, '오류');
    expect((await dispatchPush(w.db, f.sender, DAY)).failed).toBe(1);
    expect((await state()).map((s) => s.push_state)).toEqual(['skipped', 'failed']);
  });

  it('주문 상태 알림도 푸시로 나간다 · 예약 작업 API는 토큰이 필요하다', async () => {
    await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'web' });
    await say(buyer, '알림');
    expect((await w.call('POST', '/jobs/push')).status).toBe(401);
    // 예약 작업 API는 지금 시각을 쓴다. 한국 밤(21~8시)에 돌리면 알림이 미뤄지므로 오늘 한국 12시로 고정한다
    const today = new Date();
    today.setUTCHours(3, 0, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(today);
    try {
      const res = await w.call('POST', '/jobs/push', undefined, undefined, { 'x-jobs-token': JOBS });
      expect(res.status).toBe(200);
      expect((await w.json(res)).sent).toBe(1);
    } finally {
      vi.useRealTimers();
    }
    const plain = await makeWorld({ jobsToken: JOBS });
    expect((await plain.call('POST', '/jobs/push', undefined, undefined, { 'x-jobs-token': JOBS })).status).toBe(503);
  });

  it('탈퇴하면 토큰이 지워진다', async () => {
    await w.call('POST', '/me/push-tokens', 'buyer1', { token: tokenA, platform: 'web' });
    expect((await w.call('DELETE', '/me', 'buyer1', {})).status).toBe(200);
    expect((await w.db.query(`select 1 from push_tokens`)).rows).toHaveLength(0);
  });
});
