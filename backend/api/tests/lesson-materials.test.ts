import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';
import { kstAt, kstDate } from '../src/modules/lessons/schedule.js';

// web v4 #18 — 레슨 미리 볼 자료(악보 · 영상 · 메모 · 유튜브) · 레슨 화면의 지난 코멘트
describe('레슨 미리 볼 자료', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  const B = 'mat-buyer';
  const B2 = 'mat-buyer2';
  const E = 'w-expert';
  let svc: string;
  const at = (n: number, hour: number) => kstAt(kstDate(Date.now() + n * 86_400_000), hour).toISOString();

  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'ck' } });
    const vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const res = await w.call('POST', '/expert-services', E, {
      categoryId: vocal,
      kind: 'lesson',
      title: '레슨 60분',
      mediaType: 'other',
      priceKrw: 60000,
      lessonOptions: { online: { priceKrw: 60000 }, durationMin: 60, weekdays: [] },
    });
    svc = (await w.json(res)).service.id;
  });

  async function scheduled(uid: string, startsAt: string) {
    const r = await w.call('POST', '/orders', uid, { serviceId: svc, lesson: { mode: 'online', startsAt } });
    expect(r.status).toBe(201);
    const id = (await w.json(r)).order.id as string;
    await w.call('POST', `/orders/${id}/lesson/confirm`, E);
    const p = (await w.json(await w.call('POST', '/payments/prepare', uid, { orderId: id }))).payment;
    await w.call('POST', '/payments/confirm', uid, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw });
    return id;
  }

  it('미리 볼 자료: 악보 · 메모 · 유튜브, 둘 다 보고 올린 사람만 지운다 · 지난 코멘트 목록', async () => {
    const id = await scheduled(B, at(10, 15));
    const file = await w.upload(B, { purpose: 'lesson_material', fileName: 'score.pdf', mimeType: 'application/pdf' });
    const add = (uid: string, body: unknown) => w.call('POST', `/orders/${id}/lesson/materials`, uid, body);
    expect((await add(B, { kind: 'score', fileId: file, title: '1악장' })).status).toBe(201);
    expect((await add(B, { kind: 'youtube', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' })).status).toBe(201);
    expect((await add(B, { kind: 'youtube', youtubeUrl: 'https://example.com/x' })).status).toBe(400);
    expect((await add(E, { kind: 'memo', memo: '스케일부터 해 와요' })).status).toBe(201);
    // 남의 파일 · 다른 용도 파일은 못 붙인다
    expect((await add(E, { kind: 'score', fileId: file })).status).toBe(400);
    expect((await add(B2, { kind: 'memo', memo: 'x' })).status).toBe(404);
    const list = (await w.json(await w.call('GET', `/orders/${id}/lesson/materials`, E))).materials;
    expect(list.map((m: any) => m.kind)).toEqual(['score', 'youtube', 'memo']);
    expect(list[0]).toMatchObject({ byRole: 'buyer', mine: false, fileType: 'document' });
    // 선생님도 파일을 본다
    expect((await w.call('GET', `/media/${file}/access`, E)).status).toBe(200);
    expect((await w.call('GET', `/media/${file}/access`, B2)).status).toBe(404);
    expect((await w.call('DELETE', `/orders/${id}/lesson/materials/${list[0].id}`, E)).status).toBe(404);
    expect((await w.call('DELETE', `/orders/${id}/lesson/materials/${list[0].id}`, B)).status).toBe(200);
    // 레슨이 시작하면 더 못 바꾼다
    await w.db.query(`update lesson_bookings set starts_at = now() - interval '1 minute' where order_id = $1`, [id]);
    expect((await add(B, { kind: 'memo', memo: 'x' })).status).toBe(409);

    // 지난 코멘트: 이 학생이 이 선생님에게 받은 도착한 코멘트
    const crit = await w.orderReady(B);
    await w.db.query(`update orders set delivered_at = now(), status = 'feedback_completed' where id = $1`, [crit]);
    await w.orderReady(B2);
    const past = (await w.json(await w.call('GET', `/orders/${id}/lesson/past-feedback`, E))).items;
    expect(past.map((p: any) => p.orderId)).toEqual([crit]);
  });
});
