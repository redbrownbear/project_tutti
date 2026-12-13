import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('1:1 레슨 — 먼저 결제 → 선생님 수락(0058)', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  const B = 'ls-buyer';
  const E = 'w-expert';
  const JOBS = 'j';
  let lessonService: string;
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'ck' }, jobsToken: JOBS });
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const res = await w.call('POST', '/expert-services', E, {
      categoryId: vocal,
      kind: 'lesson',
      title: '성악 1:1 레슨',
      mediaType: 'audio',
      priceKrw: 60000,
      lessonOptions: { offline: { priceKrw: 80000, location: '서초동 연습실' }, online: { priceKrw: 60000 }, durationMin: 60, weekdays: [1, 3, 5] },
    });
    lessonService = (await w.json(res)).service.id;
  });

  const order = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;
  async function requestAndPay(mode: 'offline' | 'online' = 'online', startsAt = inHours(96)) {
    const res = await w.call('POST', '/orders', B, { serviceId: lessonService, lesson: { mode, startsAt, lateAck: true } });
    expect(res.status).toBe(201);
    const id = (await w.json(res)).order.id as string;
    expect((await order(id)).status).toBe('pending_payment');
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    const r = await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw });
    expect(r.status).toBe(200);
    return id;
  }

  it('예약 요청은 바로 결제 → 수락 대기(기한 3일) → 선생님 확정하기', async () => {
    const id = await requestAndPay('online');
    let o = await order(id);
    expect(o).toMatchObject({ status: 'scheduled', amountKrw: 60000 });
    expect(o.lesson.confirmedAt).toBeNull();
    const due = Date.parse(o.lesson.respondBy) - Date.now();
    expect(due).toBeGreaterThan(71 * 3600_000);
    expect(due).toBeLessThan(73 * 3600_000);
    const notes = (await w.db.query<{ title: string }>(`select title from notifications where title like '%수락%' or title like '%새 레슨 요청%'`)).rows;
    expect(notes.map((n) => n.title).sort()).toEqual(['결제가 완료됐어요. 선생님의 수락을 기다리고 있어요', '새 레슨 요청이 왔어요. 확정하거나 다른 시간을 제안해 주세요']);
    expect((await w.call('POST', `/orders/${id}/lesson/confirm`, E)).status).toBe(200);
    o = await order(id);
    expect(o.status).toBe('scheduled');
    expect(o.lesson.confirmedAt).not.toBeNull();
    expect(o.lesson.respondBy).toBeNull();
  });

  it('수락 전 거절 · 수락 기한 지남은 전액 환불, 수락 전 수강생 취소는 언제든 무료', async () => {
    const a = await requestAndPay();
    const rej = await w.call('POST', `/orders/${a}/lesson/reject`, E, { reason: '그 주는 해외 공연이에요' });
    expect(rej.status).toBe(200);
    expect((await order(a)).status).toBe('refunded');

    const b = await requestAndPay('online', inHours(30));
    await w.db.query(`update lesson_bookings set respond_by = now() - interval '1 minute' where order_id = $1`, [b]);
    const r = await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS });
    expect(await w.json(r)).toMatchObject({ lessonsAutoRefunded: 1 });
    expect((await order(b)).status).toBe('refunded');

    // 무료 취소 기한(정책값) 안이어도 수락 전이면 취소된다
    const c = await requestAndPay('online', inHours(10));
    const cancel = await w.call('POST', `/orders/${c}/cancel`, B, {});
    expect((await w.json(cancel)).order.status).toBe('refunded');
    expect(t.calls.filter((x) => x.op === 'cancel')).toHaveLength(3);
  });

  it('수락 전 선생님이 다른 시간을 제안하면, 수강생이 받는 순간 그 시간으로 확정', async () => {
    const id = await requestAndPay('online', inHours(96));
    // 정각 · 가능 시간 칸 안(월 · 수 · 금)
    const startsAt = (await w.db.query<{ t: string }>(
      `select (date_trunc('hour', now() + interval '8 days'))::text as t`,
    )).rows[0]!.t;
    await w.db.query(`delete from expert_availability where expert_id = (select expert_id from orders where id = $1)`, [id]);
    const prop = await w.call('POST', `/orders/${id}/lesson/change-request`, E, { startsAt: new Date(startsAt).toISOString() });
    if (prop.status !== 201 && prop.status !== 200) throw new Error(JSON.stringify(await w.json(prop)));
    expect((await w.call('POST', `/orders/${id}/lesson/confirm`, E)).status).toBe(409);
    const acc = await w.call('POST', `/orders/${id}/lesson/change-request/respond`, B, { accept: true });
    expect(acc.status).toBe(200);
    const o = await order(id);
    expect(o.lesson.confirmedAt).not.toBeNull();
    expect(Date.parse(o.lesson.startsAt)).toBe(Date.parse(startsAt));
  });
  it('수락 기한은 레슨 시작을 넘지 않고, 시작이 지나도록 답이 없으면 환불 · 무응답 기록', async () => {
    const start = inHours(10);
    const id = await requestAndPay('online', start);
    const o = await order(id);
    expect(Date.parse(o.lesson.respondBy)).toBe(Date.parse(start));

    // 확정 전에는 화상 방도 열리지 않는다
    await w.db.query(`update app_settings set value = 'false' where key = 'lesson_room_test_mode'`);
    const room = await w.call('POST', `/orders/${id}/lesson/room`, B);
    expect(room.status).toBe(409);
    expect((await w.json(room)).error.code).toBe('lesson.not_confirmed');

    // 시작이 지났는데 수락하지 않은 레슨: 완료 처리(정산) 불가, 예약 작업이 환불
    await w.db.query(`update lesson_bookings set starts_at = now() - interval '5 minutes', respond_by = now() + interval '1 hour' where order_id = $1`, [id]);
    const done = await w.call('POST', `/orders/${id}/lesson/complete`, E);
    expect(done.status).toBe(409);
    expect((await w.json(done)).error.code).toBe('lesson.not_confirmed');
    const r = await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS });
    expect(await w.json(r)).toMatchObject({ lessonsAutoRefunded: 1 });
    expect((await order(id)).status).toBe('refunded');
    const nr = await w.db.query(`select stage from expert_no_responses where order_id = $1`, [id]);
    expect(nr.rows).toEqual([{ stage: 'accept' }]);
    expect((await w.db.query(`select 1 from settlements where order_id = $1`, [id])).rows).toHaveLength(0);
  });
  it('결제창을 닫고 떠난 예약은 잡아 두는 시간(lesson_unpaid_hold_minutes)이 지나면 취소돼 칸이 풀린다', async () => {
    const startsAt = inHours(96);
    const res = await w.call('POST', '/orders', B, { serviceId: lessonService, lesson: { mode: 'online', startsAt, lateAck: true } });
    const id = (await w.json(res)).order.id as string;
    const job = async () => w.json(await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS }));
    expect(await job()).toMatchObject({ lessonRequestsExpired: 0 });
    await w.db.query(`update orders set created_at = now() - interval '31 minutes' where id = $1`, [id]);
    expect(await job()).toMatchObject({ lessonRequestsExpired: 1 });
    expect((await order(id)).status).toBe('cancelled');
    // 같은 시간에 다시 예약할 수 있다
    const again = await w.call('POST', '/orders', 'ls-buyer2', { serviceId: lessonService, lesson: { mode: 'online', startsAt, lateAck: true } });
    expect(again.status).toBe(201);
  });
});
