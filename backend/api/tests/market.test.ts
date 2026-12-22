import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 앱 v14 악보마켓: 검색 · 정렬 · HOT 순위 · 지난주 대비 변동 · NEW · 상세(같은 곡 다른 해석 · 선생님 · 리뷰) */
describe('악보마켓', () => {
  let w: World;
  const E = 'w-expert';
  let vocal: string;
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
    vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
  });

  async function onSale(title: string, composer: string, priceKrw: number): Promise<string> {
    const id = (await w.json(await w.call('POST', '/notes', E, { categoryId: vocal, title, composer, priceKrw, previewPages: [1], copyrightConfirmed: true }))).note.id;
    for (const pg of [1, 2]) {
      const f = await w.upload(E, { purpose: 'note_page', fileName: 'p.jpg', mimeType: 'image/jpeg' });
      await w.call('PUT', `/notes/${id}/pages/${pg}`, E, { fileId: f });
    }
    const sub = await w.call('POST', `/notes/${id}/submit`, E);
    if (sub.status !== 200) throw new Error(`submit ${await sub.text()}`);
    const ap = await w.call('POST', `/admin/notes/${id}/approve`, 'w-admin', {});
    if (ap.status !== 200) throw new Error(`approve ${await ap.text()}`);
    return id;
  }
  async function buy(id: string, uid: string, daysAgo = 0) {
    const res = await w.json(await w.call('POST', `/notes/${id}/purchase`, uid, { agreed: true }));
    if (!res.order) throw new Error(JSON.stringify(res));
    const order = res.order;
    const p = (await w.json(await w.call('POST', '/payments/prepare', uid, { orderId: order.id }))).payment;
    await w.call('POST', '/payments/confirm', uid, { paymentKey: `pk_${order.id}`, orderId: p.providerOrderId, amount: p.amountKrw });
    if (daysAgo) await w.db.query(`update orders set created_at = now() - make_interval(days => $2) where id = $1`, [order.id, daysAgo]);
  }

  it('지난 7일 구매로 순위 · HOT, 그 전 주와 비교한 변동, 검색 · 정렬, 상세', async () => {
    const a = await onSale('울게 하소서', '헨델', 15000);
    const b = await onSale('울게 하소서', '헨델', 20000);
    const c = await onSale('아베 마리아', '슈베르트', 10000);
    // 지난주: c 2건(1위), a 1건(2위) → 이번 주: a 2건(1위), c 1건(2위)
    await buy(c, 'm1', 10);
    await buy(c, 'm2', 10);
    await buy(a, 'm3', 10);
    await buy(a, 'm4');
    await buy(a, 'm5');
    await buy(c, 'm6');
    await w.call('PUT', `/notes/${a}/market`, E, { tagline: '숨 쉬는 자리까지 표시했어요', includes: ['호흡', '프레이징'] });
    const list = (await w.json(await w.call('GET', '/market/notes'))).notes as any[];
    expect(list.map((n) => n.id)).toEqual([a, c, b]);
    expect(list[0]).toMatchObject({ rank: 1, hot: true, rankChange: 1, purchaseCount: 3, tagline: '숨 쉬는 자리까지 표시했어요', includes: ['호흡', '프레이징'], isNew: true });
    expect(list[1]).toMatchObject({ rank: 2, rankChange: -1 });
    expect(list[2]).toMatchObject({ rank: null, hot: false, rankChange: null });
    expect(list[0].expert.displayName).toBe('김코치');

    const price = (await w.json(await w.call('GET', '/market/notes?sort=price'))).notes.map((n: any) => n.id);
    expect(price).toEqual([c, a, b]);
    const q = (await w.json(await w.call('GET', `/market/notes?q=${encodeURIComponent('헨델 김코치')}`))).notes.map((n: any) => n.id).sort();
    expect(q).toEqual([a, b].sort());
    // 띄어쓰기 무시(웹 v15): "울게하소서" · "아베 마 리아"
    expect((await w.json(await w.call('GET', `/market/notes?q=${encodeURIComponent('울게하소서')}`))).notes.map((n: any) => n.id).sort()).toEqual([a, b].sort());
    expect((await w.json(await w.call('GET', `/market/notes?q=${encodeURIComponent('아베마리아')}`))).notes.map((n: any) => n.id)).toEqual([c]);
    expect((await w.call('GET', '/market/notes?sort=cheap')).status).toBe(400);

    const d = await w.json(await w.call('GET', `/market/notes/${a}`));
    expect(d.samePiece.map((n: any) => n.id)).toEqual([b]);
    expect(d.teacher).toMatchObject({ noteCount: 3, totalPurchases: 6 });
    expect(d.teacher.otherNotes).toHaveLength(2);
    expect(d.reviews).toEqual([]);
    // 남의 노트 문구는 못 고친다
    expect((await w.call('PUT', `/notes/${a}/market`, 'm1', { tagline: 'x' })).status).toBe(404);
  });

  it('관리자 악보 상세의 최근 구매', async () => {
    const a = await onSale('최근 구매 곡', '작곡가', 12000);
    await buy(a, 'pb1');
    await buy(a, 'pb2');
    const { purchases } = await w.json(await w.call('GET', `/admin/notes/${a}/purchases`, 'w-admin'));
    expect(purchases).toHaveLength(2);
    expect(purchases[0].amountKrw).toBe(12000);
    expect(purchases[0].paidAt).toBeTruthy();
    expect(purchases[0].agreedAt).toBeTruthy();
    expect((await w.call('GET', `/admin/notes/${a}/purchases`, 'w-expert')).status).toBe(403);
  });
});
