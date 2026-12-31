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

  it('선생님 이름 옆 경력은 가입 때 적은 경력에서 자동으로 고른다: 재직 · 출강 → 입상 → 연주 활동(12.27 시안)', async () => {
    const id = await onSale('울게 하소서', '헨델', 15000);
    const line = async () => (await w.json(await w.call('GET', `/market/notes/${id}`))).note.expert.careerLine;
    const career = (c: object) => w.db.query(`update expert_profiles set career = $1 where user_id = $2`, [JSON.stringify(c), w.expertId]);
    // 경력을 안 적었으면 없다. 예전에 따로 적은 「대표 경력 한 줄」은 확인됐어도 쓰지 않는다
    await w.db.query(`update expert_profiles set career_line = '예전 한 줄', career_line_status = 'verified' where user_id = $1`, [w.expertId]);
    expect(await line()).toBeNull();
    await career({ performing: ['서울시향 단원', '○○ 트리오'] });
    expect(await line()).toBe('서울시향 단원');
    await career({ awards: [{ title: '부산음악콩쿠르 2위' }], performing: ['서울시향 단원'] });
    expect(await line()).toBe('부산음악콩쿠르 2위');
    await career({ teaching: [{ school: '한국예술종합학교', role: 'lecturer' }], awards: [{ title: '부산음악콩쿠르 2위' }] });
    expect(await line()).toBe('한국예술종합학교 출강');
    await career({ teaching: [{ school: '서울대학교', role: 'assoc' }, { school: '한국예술종합학교', role: 'lecturer' }] });
    expect(await line()).toBe('서울대학교 교수');
    // 익명으로 파는 선생님은 보여 주지 않는다
    await w.db.query(`update expert_profiles set anon_status = 'approved' where user_id = $1`, [w.expertId]);
    expect(await line()).toBeNull();
  });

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
    expect(list[2]).toMatchObject({ rank: null, hot: false, hotRank: null, rankChange: null });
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

  it('HOT은 탭(클래식 해석 · 편곡)마다 따로, 많이 팔린 순으로 정한 수까지 · 악보가 적은 탭은 절반까지(12.27 시안)', async () => {
    const hot = async (kind: string) =>
      ((await w.json(await w.call('GET', `/market/notes?kind=${kind}`))).notes as any[]).map((n) => [n.title, n.hot ? n.hotRank : null]);
    // 클래식 해석 5개: 구매 3 · 2 · 1 · 0 · 0, 편곡 2개: 구매 1 · 0
    const cl = [];
    for (const [i, t] of ['가', '나', '다', '라', '마'].entries()) cl.push(await onSale(t, '작곡가', 10000 + i * 1000));
    const ar = [await onSale('편곡 하나', '작곡가', 9000), await onSale('편곡 둘', '작곡가', 9000)];
    await w.db.query(`update comment_notes set kind = 'arrangement' where id = any($1)`, [ar]);
    let n = 0;
    for (const [id, times] of [[cl[0], 3], [cl[1], 2], [cl[2], 1], [ar[0], 1]] as [string, number][]) {
      for (let k = 0; k < times; k++) await buy(id, `hb${n++}`);
    }
    // 정책은 5위까지지만 한 번도 안 팔린 악보는 HOT이 아니다. 순위는 탭 안에서 1위부터
    expect(await hot('annotated')).toEqual([['가', 1], ['나', 2], ['다', 3], ['마', null], ['라', null]]);
    expect(await hot('arrangement')).toEqual([['편곡 하나', 1], ['편곡 둘', null]]);
    // 정한 수를 2로 줄이면 2위까지만
    await w.call('PUT', '/admin/settings/market_hot_count', 'w-admin', { value: 2, reason: '테스트' });
    expect(await hot('annotated')).toEqual([['가', 1], ['나', 2], ['다', null], ['마', null], ['라', null]]);
    // 악보가 적은 탭은 절반(올림)까지: 편곡 2개가 모두 팔려도 HOT은 하나
    await buy(ar[1]!, 'hbz');
    await buy(ar[1]!, 'hby');
    expect(await hot('arrangement')).toEqual([['편곡 둘', 1], ['편곡 하나', null]]);
  });

  it('목록의 악보 미리보기는 서버가 만든 맛보기 이미지로만 넘긴다(로그인 없이, 판매 중일 때만)', async () => {
    const id = await onSale('미리보기 곡', '작곡가', 12000);
    const res = await w.call('GET', `/market/notes/${id}/thumb`);
    expect(res.status).toBe(302);
    const { rows } = await w.db.query<{ preview: string; page: string }>(
      `select (select storage_path from media_files where id = n.preview_file_id) as preview,
              (select m.storage_path from comment_note_pages p join media_files m on m.id = p.file_id where p.note_id = n.id and p.page_no = 1) as page
         from comment_notes n where n.id = $1`,
      [id],
    );
    // 원본 쪽이 아니라 맛보기 이미지의 주소다
    expect(rows[0]!.preview).not.toBe(rows[0]!.page);
    expect(res.headers.get('location')).toContain(encodeURI(rows[0]!.preview).split('/').pop()!);
    // 판매를 멈추면 없다
    await w.db.query(`update comment_notes set status = 'paused' where id = $1`, [id]);
    expect((await w.call('GET', `/market/notes/${id}/thumb`)).status).toBe(404);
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
