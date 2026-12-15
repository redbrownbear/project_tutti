import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';
import { setYoutubeLengthFetcher } from '../src/lib/youtube.js';
import { syncMeasuredDuration } from '../src/worker/jobs.js';

/** 코멘트 영상 길이 가격(2026-12-10 회의): 결제 전에 영상을 올리고, 길이로 금액을 정한 뒤 결제 → 바로 접수 */
describe('코멘트 영상 길이 가격', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  const B = 'len-buyer';
  const E = 'w-expert';

  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'ck' } });
    // 이 파일은 '영상 먼저 → 결제' 흐름을 본다(시드는 2026-12-15부터 바로 결제)
    await w.db.query(`update app_settings set value = 'true' where key = 'crit_upload_before_pay'`);
  });
  // 선생님이 상품마다 1분당 금액을 정한다(기준 4분은 정책 시드)
  const pricingOn = async () => {
    for (const k of ['audio', 'video'] as const) {
      const r = await w.call('PATCH', `/expert-services/${w.services[k]}`, E, { perMinuteKrw: 10000 });
      expect(r.status).toBe(200);
    }
  };
  const newOrder = async () => (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.audio }))).order.id as string;
  const fileOf = async (sec: number | null) => {
    const id = await w.upload(B);
    await w.db.query('update media_files set duration_ms = $2 where id = $1', [id, sec === null ? null : sec * 1000]);
    return id;
  };
  const order = async (id: string, uid = B) => (await w.json(await w.call('GET', `/orders/${id}`, uid))).order;
  const pay = async (id: string) => {
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    const r = await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}_${p.amountKrw}`, orderId: p.providerOrderId, amount: p.amountKrw });
    expect(r.status).toBe(200);
    return p.amountKrw as number;
  };

  it('crit_upload_before_pay=false면 영상 없이 기본가로 바로 결제하고, 결제 뒤에 영상을 낸다(길이 추가 없음)', async () => {
    await pricingOn();
    await w.db.query(`update app_settings set value = 'false' where key = 'crit_upload_before_pay'`);
    const id = await newOrder();
    expect((await order(id)).service.payBeforeUpload).toBe(true);
    expect(await pay(id)).toBe(30000);
    expect((await order(id)).status).toBe('waiting_submission');
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await fileOf(600) })).status).toBe(201);
    expect(await order(id)).toMatchObject({ status: 'submitted', amountKrw: 30000 });
    // 정책을 다시 켜도 이미 만든 주문은 그대로, 새 주문은 영상 먼저
    await w.db.query(`update app_settings set value = 'true' where key = 'crit_upload_before_pay'`);
    const id2 = await newOrder();
    expect((await order(id2)).service.payBeforeUpload).toBeUndefined();
    expect((await w.call('POST', '/payments/prepare', B, { orderId: id2 })).status).toBe(409);
  });

  it('정책이 켜지면 영상을 먼저 내야 결제할 수 있고, 기준 분을 넘은 만큼(시작한 분 단위) 더해진다', async () => {
    await pricingOn();
    const id = await newOrder();
    const pre = await w.call('POST', '/payments/prepare', B, { orderId: id });
    expect(pre.status).toBe(409);
    expect((await w.json(pre)).error.code).toBe('payment.submission_required');

    // 4분 이하: 기본가 그대로
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await fileOf(200) })).status).toBe(201);
    let o = await order(id);
    expect(o).toMatchObject({ status: 'pending_payment', amountKrw: 30000 });
    expect(o.service.length).toMatchObject({ includedMin: 4, perMinKrw: 10000, durationSec: 200, extraMin: 0, extraKrw: 0 });

    // 다시 내면 바꾼다: 6분 1초 → 7분으로 세어 3분 추가
    expect((await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await fileOf(361) })).status).toBe(201);
    o = await order(id);
    expect(o.amountKrw).toBe(60000);
    expect(o.service.length).toMatchObject({ extraMin: 3, extraKrw: 30000 });
    expect((await w.json(await w.call('GET', `/orders/${id}/submissions`, B))).submissions).toHaveLength(1);

    // 선생님은 결제 전에는 목록에서도, 영상도 못 본다
    const list = (await w.json(await w.call('GET', '/orders?role=expert', E))).orders.map((x: any) => x.id);
    expect(list).not.toContain(id);
    expect((await w.json(await w.call('GET', `/orders/${id}/submissions`, E))).submissions).toEqual([]);

    // 결제하면 바로 접수(수락 기한이 잡힌다). 선생님은 수락한 뒤에 영상을 본다
    expect(await pay(id)).toBe(60000);
    o = await order(id);
    expect(o.status).toBe('submitted');
    expect(o.dueAt).not.toBeNull();
    expect((await w.json(await w.call('GET', `/orders/${id}/submissions`, E))).submissions).toEqual([]);
    expect((await w.call('POST', `/orders/${id}/review/start`, E)).status).toBe(200);
    const subs = (await w.json(await w.call('GET', `/orders/${id}/submissions`, E))).submissions;
    expect(subs).toHaveLength(1);
    expect((await w.call('GET', `/submissions/${subs[0].id}`, E)).status).toBe(200);
  });

  it('길이를 모르는 파일은 받지 않고, 유튜브는 길이를 함께 낸다', async () => {
    await pricingOn();
    const id = await newOrder();
    const r = await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await fileOf(null) });
    expect(r.status).toBe(400);
    expect((await w.json(r)).error.code).toBe('submission.duration_required');

    const v = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.video }))).order.id;
    const yt = 'https://youtu.be/dQw4w9WgXcQ';
    expect((await w.call('POST', `/orders/${v}/submissions`, B, { youtubeUrl: yt })).status).toBe(400);
    expect((await w.call('POST', `/orders/${v}/submissions`, B, { youtubeUrl: yt, youtubeDurationSec: 301 })).status).toBe(201);
    expect((await order(v)).amountKrw).toBe(50000);
  });

  it('결제창을 연 뒤 영상을 바꾸면 그 결제창은 닫히고 새 금액으로 다시 연다', async () => {
    await pricingOn();
    const id = await newOrder();
    await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await fileOf(60) });
    const first = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    expect(first.amountKrw).toBe(30000);
    await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await fileOf(330) });
    const old = await w.call('POST', '/payments/confirm', B, { paymentKey: 'pk_old', orderId: first.providerOrderId, amount: 30000 });
    expect(old.status).toBe(409);
    const second = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    expect(second.amountKrw).toBe(50000);
  });

  it('1분당 금액은 영상 · 녹음 코멘트에만, 비우면(null) 곡당 단일가', async () => {
    expect((await w.call('PATCH', `/expert-services/${w.services.image}`, E, { perMinuteKrw: 1000 })).status).toBe(400);
    await pricingOn();
    const r = await w.call('PATCH', `/expert-services/${w.services.audio}`, E, { perMinuteKrw: null });
    expect((await w.json(r)).service.perMinuteKrw).toBeNull();
    const id = await newOrder();
    await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await fileOf(900) });
    expect((await order(id)).amountKrw).toBe(30000);
  });

  it('상품에 1분당 금액이 없으면 예전처럼 결제 뒤 올려도 되고, 결제 전에 올리면 기본가로 바로 접수된다', async () => {
    const a = await newOrder();
    await pay(a);
    expect((await order(a)).status).toBe('waiting_submission');
    const b = await newOrder();
    await w.call('POST', `/orders/${b}/submissions`, B, { mediaId: await fileOf(900) });
    expect((await order(b)).amountKrw).toBe(30000);
    await pay(b);
    expect((await order(b)).status).toBe('submitted');
  });

  it('QA H-4 · H-5: 유튜브 길이 상한, 서버가 읽은 실제 길이 우선', async () => {
    await pricingOn();
    const yt = 'https://youtu.be/dQw4w9WgXcQ';
    const v = (await w.json(await w.call('POST', '/orders', B, { serviceId: w.services.video }))).order.id;
    const r = await w.call('POST', `/orders/${v}/submissions`, B, { youtubeUrl: yt, youtubeDurationSec: 5401 });
    expect(r.status).toBe(400);
    expect((await w.json(r)).error.code).toBe('upload.too_long');

    setYoutubeLengthFetcher(async () => 1200);
    try {
      expect((await w.call('POST', `/orders/${v}/submissions`, B, { youtubeUrl: yt, youtubeDurationSec: 240 })).status).toBe(201);
      expect((await order(v)).service.length).toMatchObject({ durationSec: 1200 });
    } finally {
      setYoutubeLengthFetcher(null);
    }
  });

  it('QA H-5: 작업기가 잰 실제 길이로 결제 전 금액을 다시 정한다', async () => {
    await pricingOn();
    const id = await newOrder();
    const media = await fileOf(200);
    await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: media });
    expect((await order(id)).amountKrw).toBe(30000);
    await syncMeasuredDuration(w.db as any, media, 361_000);
    expect((await order(id)).amountKrw).toBe(60000);
  });
});
