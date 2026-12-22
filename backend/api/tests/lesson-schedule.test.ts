import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';
import { kstAt, kstDate } from '../src/lib/kst.js';

// web v4 #16 #17 #18 #28 — 가능 시간 · 빈 시간 · 겹침 · 3일 규칙 · 취소 사유 · 시간 변경 · 선생님 사정 취소 · 하루 옮기기 · 자료
describe('레슨 일정', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  const B = 'sch-buyer';
  const B2 = 'sch-buyer2';
  const E = 'w-expert';
  const JOBS = 'j';
  let svc: string;
  let expertId: string;
  /** 오늘부터 n일 뒤 한국 날짜 */
  const day = (n: number) => kstDate(Date.now() + n * 86_400_000);
  const at = (n: number, hour: number) => kstAt(day(n), hour).toISOString();
  const wd = (n: number) => new Date(`${day(n)}T00:00:00Z`).getUTCDay();

  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'ck' }, jobsToken: JOBS });
    // 예전 흐름(선생님 확정 → 결제)을 보는 테스트. 먼저 결제 흐름은 lesson-pay-first.test.ts
    await w.db.query(`update app_settings set value = 'false' where key = 'lesson_pay_first'`);
    expertId = w.expertId;
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const res = await w.call('POST', '/expert-services', E, {
      categoryId: vocal,
      kind: 'lesson',
      title: '레슨 60분',
      mediaType: 'other',
      priceKrw: 60000,
      lessonOptions: { offline: { priceKrw: 80000, location: '연습실' }, online: { priceKrw: 60000 }, durationMin: 60, weekdays: [] },
    });
    expect(res.status).toBe(201);
    svc = (await w.json(res)).service.id;
  });

  const book = (uid: string, startsAt: string, extra: Record<string, unknown> = {}) =>
    w.call('POST', '/orders', uid, { serviceId: svc, lesson: { mode: 'online', startsAt, ...extra } });
  const order = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;
  async function scheduled(uid: string, startsAt: string, extra: Record<string, unknown> = {}) {
    const r = await book(uid, startsAt, extra);
    expect(r.status).toBe(201);
    const id = (await w.json(r)).order.id as string;
    expect((await w.call('POST', `/orders/${id}/lesson/confirm`, E)).status).toBe(200);
    const p = (await w.json(await w.call('POST', '/payments/prepare', uid, { orderId: id }))).payment;
    expect((await w.call('POST', '/payments/confirm', uid, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw })).status).toBe(200);
    return id;
  }
  const slots = async (from: string, to: string) =>
    (await w.json(await w.call('GET', `/experts/${expertId}/lesson-slots?from=${from}&to=${to}&mode=online&serviceId=${svc}`))).days as {
      date: string;
      slots: { startsAt: string; time: string }[];
    }[];

  it('가능 시간(매주 · 격주) − 쉬는 날 − 기간 밖 − 예약 − 내 레슨 = 빈 시간, 서버가 고른 칸을 검사한다', async () => {
    // 아직 정하지 않았으면 빈 칸 없음(configured=false) · 예전처럼 자유 시간 요청 가능
    const none = await w.json(await w.call('GET', `/experts/${expertId}/lesson-slots?from=${day(1)}&to=${day(2)}`));
    expect(none).toMatchObject({ timezone: 'Asia/Seoul', configured: false, days: [], policy: { freeCancelHours: 72, roomOpenBeforeMin: 5 } });
    // 수강생은 선생님 설정 API를 못 쓴다
    expect((await w.call('PUT', '/experts/profile/availability', B, { slots: [] })).status).toBe(403);

    const put = await w.call('PUT', '/experts/profile/availability', E, {
      slots: [
        { weekday: wd(10), hour: 19, cycle: 'weekly' },
        { weekday: wd(10), hour: 20, cycle: 'weekly' },
        { weekday: wd(11), hour: 10, cycle: 'biweekly' },
      ],
      offDays: [day(17)],
      lessonFrom: day(1),
      lessonUntil: day(30),
      biweeklyAnchor: day(11),
    });
    expect(put.status).toBe(200);
    const got = (await w.json(await w.call('GET', '/experts/profile/availability', E))).availability;
    expect(got.slots).toHaveLength(3);
    expect(got.offDays).toEqual([day(17)]);

    const days = await slots(day(10), day(25));
    const by = Object.fromEntries(days.map((d) => [d.date, d.slots.map((s) => s.time)]));
    expect(by[day(10)]).toEqual(['19:00', '20:00']);
    expect(by[day(11)]).toEqual(['10:00']); // 격주 기준 주
    expect(by[day(17)]).toEqual([]); // 쉬는 날
    expect(by[day(18)]).toEqual([]); // 격주: 다음 주는 닫힘
    expect(by[day(24)]).toEqual(['19:00', '20:00']);
    expect(by[day(25)]).toEqual(['10:00']);
    expect(days.find((d) => d.date === day(10))!.slots[0]!.startsAt).toBe(at(10, 19));
    // 기간 밖
    expect((await slots(day(31), day(40))).every((d) => d.slots.length === 0)).toBe(true);

    // 가능 시간 밖 · 칸 중간 시각은 막는다
    expect((await w.json(await book(B, at(10, 18)))).error.code).toBe('lesson.slot_unavailable');
    expect((await w.json(await book(B, kstAt(day(10), 19, 30).toISOString()))).error.code).toBe('lesson.slot_unavailable');
    // 예약하면 그 칸은 빠지고, 같은 칸 두 번째 예약은 막힌다(대면 · 온라인 같이 씀)
    expect((await book(B, at(10, 19))).status).toBe(201);
    expect((await slots(day(10), day(10)))[0]!.slots.map((s) => s.time)).toEqual(['20:00']);
    const dup = await w.call('POST', '/orders', B2, { serviceId: svc, lesson: { mode: 'offline', startsAt: at(10, 19) } });
    expect((await w.json(dup)).error.code).toBe('lesson.slot_unavailable');

    // 내 레슨(외부 일정)도 막는다. 선생님만 넣고 본다. 예약과 겹치는 내 레슨은 못 넣는다
    expect((await w.call('POST', '/experts/profile/busy-blocks', E, { startsAt: at(10, 19), endsAt: at(10, 20) })).status).toBe(409);
    const blk = await w.call('POST', '/experts/profile/busy-blocks', E, { startsAt: at(10, 20), endsAt: at(10, 21), label: '학원 레슨' });
    expect(blk.status).toBe(201);
    expect((await slots(day(10), day(10)))[0]!.slots).toEqual([]);
    const cal = await w.json(await w.call('GET', `/experts/profile/lesson-calendar?from=${day(9)}&to=${day(12)}`, E));
    expect(cal.lessons).toHaveLength(1);
    expect(cal.blocks).toMatchObject([{ label: '학원 레슨' }]);
    expect((await w.call('GET', `/experts/profile/lesson-calendar?from=${day(9)}&to=${day(12)}`, B)).status).toBe(403);
    await w.call('DELETE', `/experts/profile/busy-blocks/${(await w.json(blk)).block.id}`, E);
    expect((await slots(day(10), day(10)))[0]!.slots.map((s) => s.time)).toEqual(['20:00']);
    // 범위 검사
    expect((await w.call('GET', `/experts/${expertId}/lesson-slots?from=${day(1)}&to=${day(90)}`)).status).toBe(400);
  });

  it('가능 시간을 정하지 않은 선생님도 겹치는 예약은 막는다', async () => {
    expect((await book(B, at(10, 15))).status).toBe(201);
    expect((await w.json(await book(B2, kstAt(day(10), 15, 30).toISOString()))).error.code).toBe('lesson.slot_taken');
    expect((await book(B2, at(10, 16))).status).toBe(201);
  });

  it('무료 취소 기한(72시간) 안 시간은 환불 불가 확인이 있어야 받고, 확인 시각을 남긴다', async () => {
    const r = await book(B, at(2, 15));
    expect((await w.json(r)).error.code).toBe('lesson.late_ack_required');
    const ok = await book(B, at(2, 15), { lateAck: true });
    expect(ok.status).toBe(201);
    const o = await order((await w.json(ok)).order.id);
    expect(o.lesson.lateAckAt).not.toBeNull();
    // 환불 불가를 확인한 예약은 무료 취소 기한이 없다
    expect(o.lesson.freeCancelUntil).toBeNull();
    const far = await order((await w.json(await book(B, at(10, 15)))).order.id);
    expect(far.lesson.lateAckAt).toBeNull();
  });

  it('수강생 취소 사유(기타는 글 필수) · 기한 안이면 "지금은 취소할 수 없어요"', async () => {
    const id = await scheduled(B, at(10, 15));
    expect((await w.call('POST', `/orders/${id}/cancel`, B, { reasonCode: 'other' })).status).toBe(400);
    const res = await w.call('POST', `/orders/${id}/cancel`, B, { reasonCode: 'other_teacher' });
    const o = (await w.json(res)).order;
    expect(o.status).toBe('refunded');
    expect(o.lesson).toMatchObject({ cancelledBy: 'buyer', cancelReasonCode: 'other_teacher', cancelReasonText: null });
    expect(o.history.at(-2).reason).toBe('다른 선생님과 하기로 했어요');

    const late = await scheduled(B, at(2, 15), { lateAck: true });
    const r = await w.json(await w.call('POST', `/orders/${late}/cancel`, B, { reasonCode: 'schedule_changed' }));
    expect(r.error.code).toBe('lesson.cancel_closed');
    expect(r.error.message).toContain('무료로 취소할 수 없어요');
  });

  it('시간 변경: 수강생 부탁 → 선생님이 새 시간으로 받기, 선생님 제안 → 수강생 거절이면 그대로', async () => {
    const id = await scheduled(B, at(2, 15), { lateAck: true });
    // 선생님은 부탁 없이 시간을 정할 수 없고, 수강생은 자기 부탁에 답할 수 없다
    expect((await w.call('POST', `/orders/${id}/lesson/change-request/respond`, E, { accept: true })).status).toBe(404);
    const ask = await w.call('POST', `/orders/${id}/lesson/change-request`, B, { message: '그날 시험이 생겼어요' });
    expect(ask.status).toBe(200);
    expect((await w.json(ask)).order.lesson.changeRequests).toMatchObject([{ requestedBy: 'buyer', status: 'open', proposedStartsAt: null }]);
    const noti = await w.db.query<{ title: string }>(`select title from notifications where user_id = $1 order by created_at desc limit 1`, [expertId]);
    expect(noti.rows[0]!.title).toBe('수강생이 레슨 시간 변경을 부탁했어요');
    expect((await w.call('POST', `/orders/${id}/lesson/change-request/respond`, B, { accept: true })).status).toBe(409);
    expect((await w.call('POST', `/orders/${id}/lesson/change-request/respond`, E, { accept: true })).status).toBe(400);
    // 다른 예약과 겹치는 시간은 안 된다
    const other = await scheduled(B2, at(5, 15));
    expect((await w.json(await w.call('POST', `/orders/${id}/lesson/change-request/respond`, E, { accept: true, startsAt: at(5, 15) }))).error.code).toBe('lesson.slot_taken');
    const ok = await w.call('POST', `/orders/${id}/lesson/change-request/respond`, E, { accept: true, startsAt: at(6, 11) });
    expect(ok.status).toBe(200);
    const o = (await w.json(ok)).order;
    expect(Date.parse(o.lesson.startsAt)).toBe(Date.parse(at(6, 11)));
    expect(o.lesson.changeRequests[0]).toMatchObject({ status: 'accepted' });

    // 선생님 제안 → 수강생 거절: 원래 시간 그대로
    expect((await w.call('POST', `/orders/${other}/lesson/change-request`, E, {})).status).toBe(400);
    expect((await w.call('POST', `/orders/${other}/lesson/change-request`, E, { startsAt: at(7, 9) })).status).toBe(200);
    const d = await w.call('POST', `/orders/${other}/lesson/change-request/respond`, B2, { accept: false });
    expect((await w.json(d)).order.lesson).toMatchObject({ changeRequests: [{ requestedBy: 'expert', status: 'declined' }] });
    expect(Date.parse((await order(other, B2)).lesson.startsAt)).toBe(Date.parse(at(5, 15)));
    // 남의 예약은 없는 것처럼
    expect((await w.call('POST', `/orders/${other}/lesson/change-request`, B, {})).status).toBe(404);
  });

  it('확정 전 예약에서 선생님 제안을 수강생이 받으면 결제 대기로 넘어간다 · 선생님 변경 기한(정책값)', async () => {
    const r = await book(B, at(10, 15));
    const id = (await w.json(r)).order.id;
    await w.call('POST', `/orders/${id}/lesson/change-request`, E, { startsAt: at(10, 17), message: '두 시간 뒤는 어떠세요?' });
    const ok = await w.call('POST', `/orders/${id}/lesson/change-request/respond`, B, { accept: true });
    expect((await w.json(ok)).order).toMatchObject({ status: 'pending_payment' });

    await w.db.query(`insert into app_settings (key, value) values ('lesson_change_min_days_before', '5')`);
    const s = await scheduled(B2, at(3, 15), { lateAck: true });
    expect((await w.json(await w.call('POST', `/orders/${s}/lesson/change-request`, E, { startsAt: at(8, 15) }))).error.code).toBe('lesson.change_closed');
  });

  it('선생님 사정 취소(한 건 · 하루)는 전액 환불하고 수강생에게 알린다', async () => {
    const a = await scheduled(B, at(2, 10), { lateAck: true });
    const r = await w.call('POST', `/orders/${a}/lesson/expert-cancel`, E, { reason: '몸이 아파요' });
    expect((await w.json(r)).order).toMatchObject({ status: 'refunded', lesson: { cancelledBy: 'expert', cancelReasonCode: 'expert' } });
    expect((await w.call('POST', `/orders/${a}/lesson/expert-cancel`, B, { reason: 'x' })).status).toBe(404);

    const x = await scheduled(B, at(4, 10), { lateAck: false });
    const y = (await w.json(await book(B2, at(4, 14)))).order.id;
    const res = await w.call('POST', `/experts/profile/lesson-days/${day(4)}/cancel`, E, { reason: '연주 일정' });
    expect(await w.json(res)).toMatchObject({ cancelled: 2 });
    expect((await order(x)).status).toBe('refunded');
    expect((await order(y, B2)).status).toBe('cancelled');
    expect(t.calls.filter((c) => c.op === 'cancel')).toHaveLength(2);
    const n = await w.db.query(`select 1 from notifications where title like '선생님 사정으로%'`);
    expect(n.rows).toHaveLength(3);
    expect((await w.call('POST', `/experts/profile/lesson-days/${day(4)}/cancel`, E, { reason: 'x' })).status).toBe(404);
    // 관리자 목록: 취소 사유 · 누가
    const adm = await w.json(await w.call('GET', '/admin/lessons?filter=cancelled', 'w-admin'));
    expect(adm.lessons).toHaveLength(3);
    expect(adm.lessons.every((l: any) => l.cancelledBy === 'expert' && l.cancelReasonCode === 'expert')).toBe(true);
    expect((await w.call('GET', '/admin/lessons', E)).status).toBe(403);
  });

  it('하루 통째 옮기기: 같은 시각으로 제안, 겹치면 아무것도 안 보내고, 답이 없으면 취소 · 전액 환불', async () => {
    await w.db.query(`insert into app_settings (key, value) values ('lesson_change_response_hours', '48')`);
    const a = await scheduled(B, at(6, 10));
    const b = await scheduled(B2, at(6, 14));
    await w.call('POST', '/experts/profile/busy-blocks', E, { startsAt: at(8, 14), endsAt: at(8, 15) });
    expect((await w.json(await w.call('POST', `/experts/profile/lesson-days/${day(6)}/move`, E, { toDate: day(8) }))).error.code).toBe('lesson.slot_taken');
    expect((await order(a)).lesson.changeRequests).toEqual([]);
    const mv = await w.json(await w.call('POST', `/experts/profile/lesson-days/${day(6)}/move`, E, { toDate: day(9) }));
    expect(mv).toMatchObject({ proposed: 2 });
    const adm = await w.json(await w.call('GET', '/admin/lessons?filter=changes', 'w-admin'));
    expect(adm.lessons.map((l: any) => l.openChange?.requestedBy)).toEqual(['expert', 'expert']);
    // a는 받아들임, b는 답 없음
    await w.call('POST', `/orders/${a}/lesson/change-request/respond`, B, { accept: true });
    expect(Date.parse((await order(a)).lesson.startsAt)).toBe(Date.parse(at(9, 10)));
    await w.db.query(`update lesson_change_requests set respond_by = now() - interval '1 minute' where status = 'open'`);
    const job = await w.json(await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': JOBS }));
    expect(job).toMatchObject({ lessonChangesExpired: 1, lessonChangesRefunded: 1 });
    expect((await order(b, B2)).status).toBe('refunded');
    expect((await order(a)).status).toBe('scheduled');
  });

  it('레슨 가격은 1천 원 단위(정책값)', async () => {
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const body = (online: number) => ({
      categoryId: vocal,
      kind: 'lesson',
      title: 'x',
      mediaType: 'other',
      priceKrw: online,
      lessonOptions: { online: { priceKrw: online }, durationMin: 60, weekdays: [] },
    });
    expect((await w.json(await w.call('POST', '/expert-services', E, body(55500)))).error.code).toBe('lesson.price_unit');
    expect((await w.call('POST', '/expert-services', E, body(55000))).status).toBe(201);
  });

  it('QA H-6 · M-4 · M-6: 선생님 제안은 가능 시간 칸 · 정각만, 90분은 칸 끝을 넘지 않음, 제안 중 확정 막기', async () => {
    await w.call('PUT', '/experts/profile/availability', E, {
      slots: [
        { weekday: wd(10), hour: 19, cycle: 'weekly' },
        { weekday: wd(10), hour: 20, cycle: 'weekly' },
      ],
      offDays: [],
    });
    const id = (await w.json(await book(B, at(10, 19)))).order.id;
    // 가능 시간 밖 · 정각 아님
    expect((await w.call('POST', `/orders/${id}/lesson/change-request`, E, { startsAt: at(11, 3) })).status).toBe(409);
    const odd = new Date(Date.parse(at(10, 20)) + 7 * 60_000).toISOString();
    expect((await w.call('POST', `/orders/${id}/lesson/change-request`, E, { startsAt: odd })).status).toBe(400);
    expect((await w.call('POST', `/orders/${id}/lesson/change-request`, E, { startsAt: at(10, 20) })).status).toBe(200);
    // 답을 기다리는 중에는 확정 못 함
    const c = await w.call('POST', `/orders/${id}/lesson/confirm`, E);
    expect(c.status).toBe(409);
    expect((await w.json(c)).error.code).toBe('lesson.change_pending');

    // 90분이면 19시만(20시 시작은 21:30에 끝나 칸 밖)
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const long = (await w.json(await w.call('POST', '/expert-services', E, {
      categoryId: vocal, kind: 'lesson', title: '90분', mediaType: 'other', priceKrw: 90000,
      lessonOptions: { online: { priceKrw: 90000 }, durationMin: 90, weekdays: [] },
    }))).service.id;
    const d = (await w.json(await w.call('GET', `/experts/${expertId}/lesson-slots?from=${day(17)}&to=${day(17)}&mode=online&serviceId=${long}`))).days;
    expect(d[0].slots.map((x: any) => x.time)).toEqual(['19:00']);
  });
});

describe('QA M-5', () => {
  it('레슨 시각이 지나도록 결제 안 된 예약은 주문 작업이 취소한다', async () => {
    const w = await makeWorld({ jobsToken: 'j' });
    // 예전 흐름(선생님 확정 → 결제)을 보는 테스트. 먼저 결제 흐름은 lesson-pay-first.test.ts
    await w.db.query(`update app_settings set value = 'false' where key = 'lesson_pay_first'`);
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const svc = (await w.json(await w.call('POST', '/expert-services', 'w-expert', {
      categoryId: vocal, kind: 'lesson', title: 'L', mediaType: 'other', priceKrw: 60000,
      lessonOptions: { online: { priceKrw: 60000 }, durationMin: 60, weekdays: [] },
    }))).service.id;
    const startsAt = kstAt(kstDate(Date.now() + 5 * 86_400_000), 15).toISOString();
    const id = (await w.json(await w.call('POST', '/orders', 'm5-buyer', { serviceId: svc, lesson: { mode: 'online', startsAt } }))).order.id;
    expect((await w.call('POST', `/orders/${id}/lesson/confirm`, 'w-expert')).status).toBe(200);
    await w.db.query(`update lesson_bookings set starts_at = now() - interval '1 hour' where order_id = $1`, [id]);
    await w.call('POST', '/jobs/orders', undefined, undefined, { 'x-jobs-token': 'j' });
    expect((await w.json(await w.call('GET', `/orders/${id}`, 'm5-buyer'))).order.status).toBe('cancelled');
  });
});

describe('QA H-7', () => {
  it('환불 정책 화면용 정책값을 로그인 없이 준다', async () => {
    const w = await makeWorld();
    // 예전 흐름(선생님 확정 → 결제)을 보는 테스트. 먼저 결제 흐름은 lesson-pay-first.test.ts
    await w.db.query(`update app_settings set value = 'false' where key = 'lesson_pay_first'`);
    const r = await w.call('GET', '/policies/refund');
    expect(r.status).toBe(200);
    expect(await w.json(r)).toMatchObject({ lessonFreeCancelHours: 72 });
  });
  it('소개 화면이 쓰는 코멘트 보완 요청 기간도 정책값 그대로 준다', async () => {
    const w = await makeWorld();
    await w.db.query(`update app_settings set value = '5' where key = 'comment_fix_request_days'`);
    expect(await w.json(await w.call('GET', '/policies/refund'))).toMatchObject({ commentFixRequestDays: 5 });
  });
});
