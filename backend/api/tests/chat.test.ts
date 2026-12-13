import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 앱 v14 채팅: 결제하면 대화방이 열리고, 선생님 결제 요청(레슨 · 코멘트 길이)으로 수강생이 결제한다 */
describe('채팅 · 결제 요청', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  const B = 'chat-buyer';
  const E = 'w-expert';
  let lessonService: string;

  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'ck' } });
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const res = await w.call('POST', '/expert-services', E, {
      categoryId: vocal,
      kind: 'lesson',
      title: '성악 1:1 레슨',
      mediaType: 'audio',
      priceKrw: 60000,
      lessonOptions: { offline: { priceKrw: 80000, location: '서초동' }, online: { priceKrw: 60000 }, durationMin: 60, weekdays: [0, 1, 2, 3, 4, 5, 6] },
    });
    lessonService = (await w.json(res)).service.id;
    await w.db.query(`delete from expert_availability`);
  });
  const pay = async (id: string) => {
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    const r = await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw });
    expect(r.status).toBe(200);
    return p.amountKrw as number;
  };
  const hourFromNow = (days: number) => {
    const d = new Date(Date.now() + days * 86_400_000);
    d.setUTCMinutes(0, 0, 0);
    return d.toISOString();
  };

  it('결제 전에는 대화방을 못 열고, 레슨 결제 뒤 주문 카드 · 확정 안내 · 메시지 · 안 읽은 수', async () => {
    const expertId = (await w.db.query<{ id: string }>(`select id from users where firebase_uid = $1`, [E])).rows[0]?.id;
    const res = await w.call('POST', '/orders', B, { serviceId: lessonService, lesson: { mode: 'online', startsAt: hourFromNow(5), lateAck: true } });
    const id = (await w.json(res)).order.id as string;
    const eid = expertId ?? (await w.db.query<{ expert_id: string }>('select expert_id from orders where id = $1', [id])).rows[0]!.expert_id;
    expect((await w.call('POST', '/chat/threads', B, { userId: eid })).status).toBe(409);
    await pay(id);
    const threads = (await w.json(await w.call('GET', '/chat/threads', B))).threads;
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ role: 'buyer', chip: 'awaiting_accept' });
    const tid = threads[0].id;
    await w.call('POST', `/orders/${id}/lesson/confirm`, E);
    const send = await w.call('POST', `/chat/threads/${tid}/messages`, E, { body: '악보 챙겨 오세요' });
    expect(send.status).toBe(201);
    const list = await w.json(await w.call('GET', `/chat/threads/${tid}/messages`, B));
    expect(list.messages.map((m: { kind: string }) => m.kind)).toEqual(['order', 'system', 'text']);
    expect(list.messages[0].order).toMatchObject({ id, status: 'scheduled', lesson: { mode: 'online' } });
    expect(list.messages[0].order.lesson.confirmedAt).not.toBeNull();
    expect(list.thread).toMatchObject({ chip: 'confirmed' });
    expect(list.thread.unread).toBeGreaterThanOrEqual(2);
    await w.call('POST', `/chat/threads/${tid}/read`, B);
    expect((await w.json(await w.call('GET', '/chat/threads', B))).threads[0].unread).toBe(0);
    // 남의 대화방은 없다
    expect((await w.call('GET', `/chat/threads/${tid}/messages`, 'someone-else')).status).toBe(404);
  });

  it('결제 요청: 레슨은 결제하면 바로 확정, 코멘트는 길이 금액 고정(영상으로 다시 매기지 않음)', async () => {
    const first = (await w.json(await w.call('POST', '/orders', B, { serviceId: lessonService, lesson: { mode: 'online', startsAt: hourFromNow(5), lateAck: true } }))).order.id;
    await pay(first);
    const tid = (await w.json(await w.call('GET', '/chat/threads', E))).threads[0].id;
    // 수강생은 결제 요청을 못 보낸다
    expect((await w.call('POST', `/chat/threads/${tid}/bills`, B, { kind: 'lesson', serviceId: lessonService, mode: 'offline', startsAt: hourFromNow(12) })).status).toBe(403);
    const lb = await w.json(await w.call('POST', `/chat/threads/${tid}/bills`, E, { kind: 'lesson', serviceId: lessonService, mode: 'offline', startsAt: hourFromNow(12) }));
    expect(lb.bill).toMatchObject({ kind: 'lesson', amountKrw: 80000, status: 'open' });
    expect((await w.json(await w.call('GET', '/chat/threads', B))).threads[0].chip).toBe('bill_open');
    const lo = (await w.json(await w.call('POST', `/chat/bills/${lb.bill.id}/order`, B))).order;
    expect(lo).toMatchObject({ status: 'pending_payment', amountKrw: 80000 });
    // 다시 눌러도 같은 주문
    expect((await w.json(await w.call('POST', `/chat/bills/${lb.bill.id}/order`, B))).order.id).toBe(lo.id);
    await pay(lo.id);
    const lesson = (await w.json(await w.call('GET', `/orders/${lo.id}`, B))).order;
    expect(lesson.status).toBe('scheduled');
    expect(lesson.lesson.confirmedAt).not.toBeNull();
    expect(lesson.lesson.freeCancelUntil).not.toBeNull();

    // 코멘트: 1분당 10,000원, 기준 4분 → 8분이면 +40,000
    await w.call('PATCH', `/expert-services/${w.services.video}`, E, { perMinuteKrw: 10000 });
    const base = (await w.db.query<{ p: string }>('select price_krw::text as p from expert_services where id = $1', [w.services.video])).rows[0]!.p;
    const cb = await w.json(await w.call('POST', `/chat/threads/${tid}/bills`, E, { kind: 'crit', serviceId: w.services.video, minutes: 8, piece: '쇼팽 발라드 1번' }));
    expect(cb.bill.amountKrw).toBe(Number(base) + 40000);
    const co = (await w.json(await w.call('POST', `/chat/bills/${cb.bill.id}/order`, B))).order;
    // 영상 없이 결제할 수 있다(길이로 금액을 정하지 않는다)
    expect(await pay(co.id)).toBe(Number(base) + 40000);
    expect((await w.json(await w.call('GET', `/orders/${co.id}`, B))).order.status).toBe('waiting_submission');
    // 결제된 요청은 취소 · 재주문 불가
    expect((await w.call('POST', `/chat/bills/${cb.bill.id}/cancel`, E)).status).toBe(409);
    expect((await w.call('POST', `/chat/bills/${cb.bill.id}/order`, B)).status).toBe(409);
    const kinds = (await w.json(await w.call('GET', `/chat/threads/${tid}/messages`, B))).messages.map((m: { kind: string }) => m.kind);
    expect(kinds).toEqual(['order', 'bill', 'system', 'bill', 'system']);
  });
  it('결제 요청을 동시에 두 번 눌러도 주문은 하나, 그 사이 상품 가격이 바뀌어도 요청 금액 그대로', async () => {
    const first = (await w.json(await w.call('POST', '/orders', B, { serviceId: lessonService, lesson: { mode: 'online', startsAt: hourFromNow(5), lateAck: true } }))).order.id;
    await pay(first);
    const tid = (await w.json(await w.call('GET', '/chat/threads', E))).threads[0].id;
    const lb = await w.json(await w.call('POST', `/chat/threads/${tid}/bills`, E, { kind: 'lesson', serviceId: lessonService, mode: 'online', startsAt: hourFromNow(12) }));
    await w.db.query(`update expert_services set lesson_options = jsonb_set(lesson_options, '{online,priceKrw}', '99000') where id = $1`, [lessonService]);
    const [a, b] = await Promise.all([
      w.call('POST', `/chat/bills/${lb.bill.id}/order`, B),
      w.call('POST', `/chat/bills/${lb.bill.id}/order`, B),
    ]);
    const oa = (await w.json(a)).order;
    const ob = (await w.json(b)).order;
    expect(oa.id).toBe(ob.id);
    expect(oa.amountKrw).toBe(60000);
    const n = (await w.db.query<{ n: number }>(`select count(*)::int as n from orders where chat_bill_id = $1`, [lb.bill.id])).rows[0]!.n;
    expect(n).toBe(1);
  });
});
