import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

const LK = { url: 'wss://test.livekit.cloud', apiKey: 'APIkey', apiSecret: 'secret-xyz' };

function decode(token: string) {
  const [h, p, s] = token.split('.');
  const sig = createHmac('sha256', LK.apiSecret).update(`${h}.${p}`).digest('base64url');
  return { valid: sig === s, header: JSON.parse(Buffer.from(h!, 'base64url').toString()), payload: JSON.parse(Buffer.from(p!, 'base64url').toString()) };
}

describe('화상 레슨 입장(LiveKit)', () => {
  let w: World;
  const B = 'vd-buyer';
  const E = 'w-expert';
  const OTHER = 'vd-other';
  let svc: string;
  const inMin = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

  async function setup(liveKit: typeof LK | null = LK) {
    const t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'ck' }, ...(liveKit ? { liveKit } : {}) });
    // 예전 흐름(선생님 확정 → 결제)을 보는 테스트. 먼저 결제 흐름은 lesson-pay-first.test.ts
    await w.db.query(`update app_settings set value = 'false' where key = 'lesson_pay_first'`);
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const res = await w.call('POST', '/expert-services', E, {
      categoryId: vocal,
      kind: 'lesson',
      title: '보컬 화상 레슨',
      mediaType: 'audio',
      priceKrw: 50000,
      lessonOptions: { offline: { priceKrw: 70000, location: '연습실' }, online: { priceKrw: 50000 }, durationMin: 60, weekdays: [0, 1, 2, 3, 4, 5, 6] },
    });
    svc = (await w.json(res)).service.id;
  }
  beforeEach(async () => {
    await setup();
    // 정책값(관리자 정책)은 마이그레이션이 넣지 않는다 — 테스트에서 넣는다
    await setPolicy(10, 30);
    await w.db.query(`delete from app_settings where key = 'lesson_room_test_mode'`);
  });
  const setPolicy = (before: number, after: number) =>
    w.db.query(
      `insert into app_settings (key, value) values ('lesson_room_open_before_min', $1), ('lesson_room_close_after_min', $2)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify(before), JSON.stringify(after)],
    );

  // 같은 시간 예약은 겹침 검사에 막히므로 부를 때마다 2시간씩 뒤로. 무료 취소 기한 안이라 환불 불가 확인을 함께 보낸다
  let nth = 0;
  async function booked(mode: 'online' | 'offline' = 'online') {
    const res = await w.call('POST', '/orders', B, { serviceId: svc, lesson: { mode, startsAt: inMin(60 * 24 + 120 * nth++), lateAck: true } });
    const id = (await w.json(res)).order.id as string;
    await w.call('POST', `/orders/${id}/lesson/confirm`, E);
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw });
    return id;
  }
  const startIn = (id: string, min: number) =>
    w.db.query(`update lesson_bookings set starts_at = now() + make_interval(mins => $2) where order_id = $1`, [id, min]);
  const join = (id: string, uid: string) => w.call('POST', `/orders/${id}/lesson/room`, uid);

  it('예약 레슨 상세에 입장 가능 시간(정책값 예: 10분 전 ~ 끝나고 30분)', async () => {
    const id = await booked();
    const o = (await w.json(await w.call('GET', `/orders/${id}`, B))).order;
    expect(o.status).toBe('scheduled');
    const start = Date.parse(o.lesson.startsAt);
    expect(Date.parse(o.lesson.room.opensAt)).toBe(start - 10 * 60_000);
    expect(Date.parse(o.lesson.room.closesAt)).toBe(start + 90 * 60_000);
    const off = await booked('offline');
    expect((await w.json(await w.call('GET', `/orders/${off}`, B))).order.lesson.room).toBeNull();
  });

  it('입장 시간 안이면 수강생 · 선생님 모두 같은 방 토큰을 받는다', async () => {
    const id = await booked();
    await startIn(id, 5);
    const a = await w.json(await join(id, B));
    const b = await w.json(await join(id, E));
    expect(a.url).toBe(LK.url);
    expect(a.room).toBe(`lesson-${id}`);
    expect(b.room).toBe(a.room);
    const ta = decode(a.token);
    expect(ta.valid).toBe(true);
    expect(ta.header.alg).toBe('HS256');
    expect(ta.payload).toMatchObject({ iss: LK.apiKey, sub: a.identity, video: { room: a.room, roomJoin: true, canPublish: true } });
    expect(ta.payload.video.roomRecord).toBeUndefined();
    expect(ta.payload.exp).toBeGreaterThan(ta.payload.nbf);
    expect(decode(b.token).payload.sub).not.toBe(ta.payload.sub);
  });

  it('녹화 · 녹음 버튼은 정책값으로 끌 수 있다(값이 없거나 켬이면 보인다)', async () => {
    const id = await booked();
    await startIn(id, 5);
    expect((await w.json(await join(id, B))).recording).toBe(true);
    await w.db.query(`insert into app_settings (key, value) values ('lesson_recording_enabled', 'false') on conflict (key) do update set value = excluded.value`);
    expect((await w.json(await join(id, B))).recording).toBe(false);
    expect((await w.json(await join(id, E))).recording).toBe(false);
    await w.db.query(`delete from app_settings where key = 'lesson_recording_enabled'`);
    expect((await w.json(await join(id, B))).recording).toBe(true);
  });

  it('남의 주문 · 이른 입장 · 지난 레슨 · 오프라인 · 결제 전은 막는다', async () => {
    const id = await booked();
    expect((await join(id, OTHER)).status).toBe(404);
    expect((await w.json(await join(id, B))).error.code).toBe('lesson.room_not_open');
    await startIn(id, -91); // 레슨 60분 + 마감 정책값 30분이 지난 뒤
    expect((await w.json(await join(id, B))).error.code).toBe('lesson.room_closed');

    const off = await booked('offline');
    await startIn(off, 0);
    expect((await w.json(await join(off, B))).error.code).toBe('lesson.not_online');

    const res = await w.call('POST', '/orders', B, { serviceId: svc, lesson: { mode: 'online', startsAt: inMin(60), lateAck: true } });
    const unpaid = (await w.json(res)).order.id as string;
    await startIn(unpaid, 0);
    expect((await w.json(await join(unpaid, B))).error.code).toBe('lesson.room_closed');
  });

  it('시간 안내: 시작 · 예정 끝 · 기술적 상한을 주고, 레슨 끝에 닫지 않는다(2026-12-10 회의)', async () => {
    const id = await booked();
    await startIn(id, 5);
    const j = await w.json(await join(id, B));
    const start = Date.parse((await w.json(await w.call('GET', `/orders/${id}`, B))).order.lesson.startsAt);
    expect(Date.parse(j.limit.lessonStartsAt)).toBe(start);
    expect(Date.parse(j.limit.lessonEndsAt)).toBe(start + 60 * 60_000);
    expect(Date.parse(j.limit.closesAt)).toBe(start + 90 * 60_000);
    expect(decode(j.token).payload.exp * 1000).toBeGreaterThanOrEqual(start + 90 * 60_000 - 1000);
    // 예정 시간이 지나도(조금 넘기는 건 선생님 몫) 다시 들어갈 수 있다
    await startIn(id, -75);
    expect((await join(id, B)).status).toBe(200);
    // 마감 정책값이 없어도 레슨 끝에 닫지 않는다 — 넉넉한 기본 상한(레슨 길이 + 120분)
    await w.db.query(`delete from app_settings where key = 'lesson_room_close_after_min'`);
    await startIn(id, -61);
    const k = await w.json(await join(id, B));
    expect(Date.parse(k.limit.closesAt) - Date.parse(k.limit.lessonStartsAt)).toBe(180 * 60_000);
    const o = (await w.json(await w.call('GET', `/orders/${id}`, B))).order;
    expect(Date.parse(o.lesson.room.closesAt) - Date.parse(o.lesson.startsAt)).toBe(180 * 60_000);
    // 상한이 지나면 새로 들어갈 수는 없다
    await startIn(id, -181);
    expect((await w.json(await join(id, B))).error.code).toBe('lesson.room_closed');
  });

  it('테스트 모드 시간 안내: 처음 들어간 때부터 세고, 상한이 지난 뒤 다시 들어가면 다시 센다', async () => {
    await w.db.query(`insert into app_settings (key, value) values ('lesson_room_test_mode', 'true')`);
    await w.db.query(`delete from app_settings where key = 'lesson_room_close_after_min'`);
    const res = await w.call('POST', '/orders', B, { serviceId: svc, lesson: { mode: 'online', startsAt: inMin(60 * 24 * 3 + 7), lateAck: true } });
    const id = (await w.json(res)).order.id as string;
    const before = Date.now();
    const a = await w.json(await join(id, B));
    const end = Date.parse(a.limit.lessonEndsAt);
    expect(end).toBeGreaterThanOrEqual(before + 60 * 60_000 - 1000);
    expect(end).toBeLessThanOrEqual(Date.now() + 60 * 60_000 + 1000);
    expect(Date.parse(a.limit.lessonStartsAt)).toBe(end - 60 * 60_000);
    expect(Date.parse(a.limit.closesAt)).toBe(end + 120 * 60_000);
    // 선생님은 같은 시각을 받는다
    expect((await w.json(await join(id, E))).limit.lessonStartsAt).toBe(a.limit.lessonStartsAt);
    // 예정 시간을 조금 넘겨 다시 들어가도 같은 시작 시각(경과 시간이 이어진다)
    await w.db.query(`update lesson_bookings set room_started_at = now() - interval '70 minutes' where order_id = $1`, [id]);
    const b = await w.json(await join(id, B));
    expect(Date.parse(b.limit.lessonStartsAt)).toBeLessThan(Date.now() - 69 * 60_000);
    // 상한(레슨 길이 + 120분)이 지나고 다시 들어가면 새로 센다
    await w.db.query(`update lesson_bookings set room_started_at = now() - interval '181 minutes' where order_id = $1`, [id]);
    const c = await w.json(await join(id, B));
    expect(Date.parse(c.limit.lessonEndsAt)).toBeGreaterThan(Date.now() + 59 * 60_000);
  });

  it('레슨을 완료하면 더 들어갈 수 없다 · 정책값을 지우면 시작 전에도 언제든', async () => {
    const id = await booked();
    await w.db.query(`delete from app_settings where key in ('lesson_room_open_before_min', 'lesson_room_close_after_min')`);
    expect((await join(id, B)).status).toBe(200);
    await startIn(id, -61);
    await w.call('POST', `/orders/${id}/lesson/complete`, E);
    expect((await w.json(await join(id, B))).error.code).toBe('lesson.room_closed');
  });

  it('테스트 모드: 신청만 하면(확정 · 결제 전) 시간과 상관없이 둘 다 입장(대면 예약도), 취소는 막는다', async () => {
    await w.db.query(`insert into app_settings (key, value) values ('lesson_room_test_mode', 'true')`);
    const res = await w.call('POST', '/orders', B, { serviceId: svc, lesson: { mode: 'online', startsAt: inMin(60 * 24 * 3 + 9), lateAck: true } });
    const id = (await w.json(res)).order.id as string;
    const o = (await w.json(await w.call('GET', `/orders/${id}`, E))).order;
    expect(o.status).toBe('awaiting_confirmation');
    expect(o.lesson.room.testMode).toBe(true);
    expect((await join(id, B)).status).toBe(200);
    expect((await join(id, E)).status).toBe(200);
    expect((await join(id, OTHER)).status).toBe(404);
    await w.call('POST', `/orders/${id}/cancel`, B, {});
    expect((await w.json(await join(id, B))).error.code).toBe('lesson.room_closed');
    const off = (await w.json(await w.call('POST', '/orders', B, { serviceId: svc, lesson: { mode: 'offline', startsAt: inMin(60 * 5), lateAck: true } }))).order.id;
    expect((await join(off, B)).status).toBe(200);
    expect((await w.json(await w.call('GET', `/orders/${off}`, B))).order.lesson.room.testMode).toBe(true);
  });

  it('녹화는 서버에 저장하지 않는다: 토큰에 녹화 · 방 관리 권한이 없고, 녹화 파일을 올릴 곳도 없다', async () => {
    const id = await booked();
    await startIn(id, 0);
    for (const uid of [B, E]) {
      const v = decode((await w.json(await join(id, uid))).token).payload.video;
      expect(v.roomRecord).toBeUndefined();
      expect(v.roomAdmin).toBeUndefined();
    }
    const res = await w.call('POST', '/uploads/presign', B, { purpose: 'lesson_recording', fileName: 'rec.mp4', mimeType: 'video/mp4', sizeBytes: 1000 });
    expect(res.status).toBe(400);
  });

  it('LiveKit 키가 없으면 503 준비 중', async () => {
    await setup(null);
    const id = await booked();
    await startIn(id, 0);
    expect((await w.json(await join(id, B))).error.code).toBe('video.unavailable');
  });
});
