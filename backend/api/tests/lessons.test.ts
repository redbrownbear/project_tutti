import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('1:1 레슨', () => {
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
    // 예전 흐름(선생님 확정 → 결제)을 보는 테스트. 먼저 결제 흐름은 lesson-pay-first.test.ts
    await w.db.query(`update app_settings set value = 'false' where key = 'lesson_pay_first'`);
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const res = await w.call('POST', '/expert-services', E, {
      categoryId: vocal,
      kind: 'lesson',
      title: '성악 1:1 레슨',
      mediaType: 'audio',
      priceKrw: 60000,
      lessonOptions: {
        offline: { priceKrw: 80000, location: '서초동 연습실' },
        online: { priceKrw: 60000 },
        durationMin: 60,
        weekdays: [1, 3, 5],
        timeNote: '저녁 7시 이후',
      },
    });
    expect(res.status).toBe(201);
    lessonService = (await w.json(res)).service.id;
  });

  const setSetting = (key: string, value: unknown) =>
    w.db.query(`insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [
      key,
      JSON.stringify(value),
    ]);
  async function request(mode: 'offline' | 'online' = 'offline', startsAt = inHours(96)) {
    const res = await w.call('POST', '/orders', B, { serviceId: lessonService, lesson: { mode, startsAt, note: '입시곡 봐 주세요', lateAck: true } });
    expect(res.status).toBe(201);
    return (await w.json(res)).order.id as string;
  }
  const order = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;
  async function pay(orderId: string) {
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId }))).payment;
    const r = await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${orderId}`, orderId: p.providerOrderId, amount: p.amountKrw });
    expect(r.status).toBe(200);
    return p;
  }

  it('레슨 상품은 설정이 꼭 필요하고, 다른 상품에는 못 넣는다', async () => {
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const base = { categoryId: vocal, title: 'x', mediaType: 'audio', priceKrw: 1 };
    expect((await w.call('POST', '/expert-services', E, { ...base, kind: 'lesson' })).status).toBe(400);
    // 레슨은 받는 자료 종류를 따지지 않는다(웹은 'other'로 보낸다)
    const other = await w.call('POST', '/expert-services', E, {
      ...base,
      kind: 'lesson',
      mediaType: 'other',
      lessonOptions: { durationMin: 30, weekdays: [1], online: { priceKrw: 10000 } },
    });
    expect(other.status).toBe(201);
    expect(
      (await w.call('POST', '/expert-services', E, { ...base, lessonOptions: { online: { priceKrw: 1 }, durationMin: 60, weekdays: [] } }))
        .status,
    ).toBe(400);
    expect(
      (await w.call('POST', '/expert-services', E, { ...base, kind: 'lesson', lessonOptions: { durationMin: 60, weekdays: [] } })).status,
    ).toBe(400);
  });

  it('예약 요청 → 확정 → 결제(방식별 가격) → 예약 확정 → 완료 처리 → 정산(15%)', async () => {
    const id = await request('offline');
    let o = await order(id);
    expect(o).toMatchObject({ status: 'awaiting_confirmation', amountKrw: 80000 });
    expect(o.service.kind).toBe('lesson');
    expect(o.lesson).toMatchObject({ mode: 'offline', location: '서초동 연습실', durationMin: 60, buyerNote: '입시곡 봐 주세요' });
    // 확정 전에는 결제할 수 없다
    expect((await w.call('POST', '/payments/prepare', B, { orderId: id })).status).toBe(409);
    // 수강생은 확정할 수 없다
    expect((await w.call('POST', `/orders/${id}/lesson/confirm`, B)).status).toBe(404);

    expect((await w.call('POST', `/orders/${id}/lesson/confirm`, E)).status).toBe(200);
    expect((await order(id)).status).toBe('pending_payment');
    const p = await pay(id);
    expect(p.amountKrw).toBe(80000);
    expect((await order(id)).status).toBe('scheduled');

    // 시작 전에는 완료할 수 없다
    expect((await w.json(await w.call('POST', `/orders/${id}/lesson/complete`, E))).error.code).toBe('lesson.not_started');
    await w.db.query(`update lesson_bookings set starts_at = now() - interval '2 hours' where order_id = $1`, [id]);
    expect((await w.call('POST', `/orders/${id}/lesson/complete`, E)).status).toBe(200);
    o = await order(id);
    expect(o.status).toBe('completed');
    expect(o.lesson.completedAt).not.toBeNull();
    const { settlements } = await w.json(await w.call('GET', '/settlements', E));
    expect(settlements[0]).toMatchObject({ orderId: id, productType: 'lesson', grossKrw: 80000, feeKrw: 12000, netKrw: 68000 });
  });

  it('열지 않은 방식 · 지난 시각 · 예약 정보 없이 주문은 막는다', async () => {
    await w.db.query(`update expert_services set lesson_options = lesson_options - 'online' where id = $1`, [lessonService]);
    const bad = (body: unknown) => w.call('POST', '/orders', B, body);
    expect((await bad({ serviceId: lessonService, lesson: { mode: 'online', startsAt: inHours(10) } })).status).toBe(400);
    expect((await bad({ serviceId: lessonService, lesson: { mode: 'offline', startsAt: inHours(-1) } })).status).toBe(400);
    expect((await bad({ serviceId: lessonService })).status).toBe(400);
    expect((await bad({ serviceId: w.services.audio, lesson: { mode: 'offline', startsAt: inHours(10) } })).status).toBe(400);
  });

  it('거절은 사유와 함께 취소, 수강생은 확정 전 철회 가능', async () => {
    const a = await request();
    expect((await w.call('POST', `/orders/${a}/lesson/reject`, E, { reason: '그 시간은 어려워요' })).status).toBe(200);
    expect(await order(a)).toMatchObject({ status: 'cancelled', lesson: { rejectReason: '그 시간은 어려워요' } });
    const b = await request();
    expect((await w.json(await w.call('POST', `/orders/${b}/cancel`, B, {}))).order.status).toBe('cancelled');
  });

  it('답변 기한(정책값)이 지나면 예약 작업이 취소한다', async () => {
    await setSetting('lesson_response_hours', 24);
    const id = await request();
    expect((await order(id)).lesson.respondBy).not.toBeNull();
    await w.db.query(`update lesson_bookings set respond_by = now() - interval '1 minute' where order_id = $1`, [id]);
    const r = await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS });
    expect(await w.json(r)).toMatchObject({ lessonRequestsExpired: 1 });
    expect((await order(id)).status).toBe('cancelled');
  });

  it('확정된 레슨 취소: 정책값 없으면 막고, 있으면 기한 안에서만 전액 환불', async () => {
    // 기한 밖에서 예약(환불 불가 확인 없이)
    await setSetting('lesson_free_cancel_hours', 24);
    const id = await request('online', inHours(48));
    await w.call('POST', `/orders/${id}/lesson/confirm`, E);
    await pay(id);
    await w.db.query(`delete from app_settings where key = 'lesson_free_cancel_hours'`);
    expect((await w.json(await w.call('POST', `/orders/${id}/cancel`, B, {}))).error.code).toBe('lesson.cancel_closed');
    await setSetting('lesson_free_cancel_hours', 72);
    expect((await w.call('POST', `/orders/${id}/cancel`, B, {})).status).toBe(409);
    await setSetting('lesson_free_cancel_hours', 24);
    const res = await w.call('POST', `/orders/${id}/cancel`, B, {});
    expect((await w.json(res)).order.status).toBe('refunded');
    expect(t.calls.filter((c) => c.op === 'cancel')).toHaveLength(1);
  });

  it('환불 불가를 확인하고 늦게 예약한 레슨은 시간을 옮겨도 무료 취소가 안 된다', async () => {
    await setSetting('lesson_free_cancel_hours', 72);
    const id = await request('online', inHours(48));
    await w.call('POST', `/orders/${id}/lesson/confirm`, E);
    await pay(id);
    await w.db.query(`update lesson_bookings set starts_at = now() + interval '10 days' where order_id = $1`, [id]);
    expect((await order(id)).lesson.freeCancelUntil).toBeNull();
    const r = await w.json(await w.call('POST', `/orders/${id}/cancel`, B, {}));
    expect(r.error.code).toBe('lesson.cancel_closed');
  });

  it('레슨 시작 시각이 지나면 확정 · 결제를 받지 않는다', async () => {
    const id = await request('online', inHours(48));
    await w.db.query(`update lesson_bookings set starts_at = now() - interval '1 minute' where order_id = $1`, [id]);
    expect((await w.json(await w.call('POST', `/orders/${id}/lesson/confirm`, E))).error.code).toBe('lesson.already_started');
    const id2 = await request('online', inHours(50));
    await w.call('POST', `/orders/${id2}/lesson/confirm`, E);
    await w.db.query(`update lesson_bookings set starts_at = now() - interval '1 minute' where order_id = $1`, [id2]);
    expect((await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id2 }))).error.code).toBe('lesson.already_started');
  });

  it('코멘트 노트는 서비스가 아니라 노트 등록으로만 올린다', async () => {
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const res = await w.call('POST', '/expert-services', E, { categoryId: vocal, kind: 'note', title: '노트', mediaType: 'document', priceKrw: 5000 });
    expect(res.status).toBe(400);
  });
});
