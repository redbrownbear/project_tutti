import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 웹 v17 시안과 대조해 넣은 것(2026-12-30): 녹음만 올리기 · 파일 이름과 쪽수 · 영수증 · 신고 사유 · 산 사람과 리뷰의 가린 이름 */
describe('웹 v17 대조', () => {
  let w: World;
  const B = 'gap-buyer';
  const E = 'w-expert';
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
    await w.call('PATCH', '/me', B, { displayName: '김하윤' });
  });

  async function paid(serviceId: string): Promise<string> {
    const id = (await w.json(await w.call('POST', '/orders', B, { serviceId }))).order.id;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: id }))).payment;
    expect((await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${id}`, orderId: p.providerOrderId, amount: p.amountKrw })).status).toBe(200);
    return id;
  }
  const score = () => w.upload(B, { fileName: '김하윤_비창.pdf', mimeType: 'application/pdf', pageCount: 4 });

  it('영상 코멘트에 녹음 파일로도 낸다. 파일 이름은 학생에게만, 쪽수는 선생님에게도', async () => {
    const id = await paid(w.services.video!);
    const res = await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: await w.upload(B), scoreMediaId: await score(), pieceTitle: '비창', wantScores: false });
    expect(res.status).toBe(201);
    const mine = (await w.json(await w.call('GET', `/orders/${id}/submissions`, B))).submissions[0];
    expect(mine.media.fileType).toBe('audio');
    expect(mine.score).toMatchObject({ fileName: '김하윤_비창.pdf', pageCount: 4 });
    expect(mine.media.fileName).toBeTruthy();
    expect((await w.call('POST', `/orders/${id}/review/start`, E, {})).status).toBe(200);
    const text = await (await w.call('GET', `/orders/${id}/submissions`, E)).text();
    expect(text).not.toContain('김하윤');
    expect(JSON.parse(text).submissions[0].score.pageCount).toBe(4);
    // 내 파일에도 이름이 보이고, 지우면 이름도 지운다
    const f = (await w.json(await w.call('GET', '/me/files', B))).files.find((x: any) => x.fileType === 'document');
    expect(f.fileName).toBe('김하윤_비창.pdf');
    await w.db.query(`update media_files set status = 'deleted', deleted_at = now() where id = $1`, [f.id]);
    expect((await w.db.query<{ file_name: string | null }>('select file_name from media_files where id = $1', [f.id])).rows[0]!.file_name).toBeNull();
  });

  it('녹음 코멘트에는 여전히 영상을 낼 수 없다', async () => {
    const id = await paid(w.services.audio!);
    const video = await w.upload(B, { fileName: 'v.mp4', mimeType: 'video/mp4' });
    const res = await w.call('POST', `/orders/${id}/submissions`, B, { mediaId: video, scoreMediaId: await score(), pieceTitle: '비창', wantScores: false });
    expect((await w.json(res)).error.code).toBe('submission.media_type_mismatch');
  });

  it('영수증 주소는 결제사가 준 https 주소만 준다', async () => {
    const id = await paid(w.services.audio!);
    const url = async () => (await w.json(await w.call('GET', '/me/payments', B))).payments[0].receiptUrl;
    const raw = (v: object) => w.db.query('update payments set raw = $2 where order_id = $1', [id, JSON.stringify(v)]);
    await raw({});
    expect(await url()).toBeNull();
    await raw({ receipt: { url: 'https://receipt.example/1' } });
    expect(await url()).toBe('https://receipt.example/1');
    await raw({ PCD_PAY_CARDRECEIPT: 'https://receipt.example/2' });
    expect(await url()).toBe('https://receipt.example/2');
    await raw({ receipt: { url: 'javascript:alert(1)' } });
    expect(await url()).toBeNull();
  });

  it('신고 사유는 학생에게만 보인다', async () => {
    const id = await paid(w.services.audio!);
    await w.db.query(`update orders set status = 'feedback_completed', delivered_at = now() where id = $1`, [id]);
    expect((await w.call('POST', `/orders/${id}/report-issue`, B, { reason: '다른 곡에 대한 코멘트예요' })).status).toBe(200);
    expect((await w.json(await w.call('GET', `/orders/${id}`, B))).order.issueReason).toBe('다른 곡에 대한 코멘트예요');
    expect((await w.json(await w.call('GET', `/orders/${id}`, E))).order.issueReason).toBeNull();
    expect(await (await w.call('GET', '/orders?role=expert', E)).text()).not.toContain('다른 곡에 대한');
  });

  it('악보마켓: 선생님은 산 사람의 가린 이름을, 모두는 리뷰 쓴 사람의 성만 본다', async () => {
    const cat = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
    const note = (await w.json(await w.call('POST', '/notes', E, { categoryId: cat, title: '비창', composer: '베토벤', priceKrw: 15000, previewPages: [1], copyrightConfirmed: true }))).note.id;
    await w.call('PUT', `/notes/${note}/pages/1`, E, { fileId: await w.upload(E, { purpose: 'note_page', fileName: 'p.jpg', mimeType: 'image/jpeg' }) });
    await w.call('POST', `/notes/${note}/submit`, E);
    expect((await w.call('POST', `/admin/notes/${note}/approve`, 'w-admin', {})).status).toBe(200);
    const o = (await w.json(await w.call('POST', `/notes/${note}/purchase`, B, { agreed: true }))).order;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: o.id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: `pk_${o.id}`, orderId: p.providerOrderId, amount: p.amountKrw });
    const sold = (await w.json(await w.call('GET', '/orders?role=expert&kind=note', E))).orders[0];
    expect(sold).toMatchObject({ studentName: '김*윤', expectedNetKrw: null });
    await w.db.query(
      `insert into reviews (order_id, buyer_id, expert_id, stars, body) select id, buyer_id, expert_id, 5, '좋아요' from orders where id = $1`,
      [o.id],
    );
    const text = await (await w.call('GET', `/market/notes/${note}`)).text();
    expect(JSON.parse(text).reviews[0].author).toBe('김**');
    expect(text).not.toContain('김하윤');
  });
});
