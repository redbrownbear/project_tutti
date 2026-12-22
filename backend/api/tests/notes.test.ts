import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('코멘트 노트', () => {
  let w: World;
  const E = 'w-expert';
  const B = 'nt-buyer';
  const O = 'nt-other';
  let vocal: string;
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'ck' } });
    vocal = (await w.db.query<{ id: string }>(`select id from categories where slug = 'music-voice'`)).rows[0]!.id;
  });
  const pageFile = (uid = E) => w.upload(uid, { purpose: 'note_page', fileName: 'p.jpg', mimeType: 'image/jpeg' });

  /** 3쪽짜리 노트(맛보기 1쪽)를 만들어 검수 요청 · 승인까지 */
  async function onSale(): Promise<{ id: string; files: string[] }> {
    const res = await w.call('POST', '/notes', E, {
      categoryId: vocal,
      title: '울게 하소서',
      composer: '헨델',
      priceKrw: 15000,
      previewPages: [1],
      copyrightConfirmed: true,
    });
    expect(res.status).toBe(201);
    const id = (await w.json(res)).note.id as string;
    const files: string[] = [];
    for (const p of [1, 2, 3]) {
      const f = await pageFile();
      files.push(f);
      expect((await w.call('PUT', `/notes/${id}/pages/${p}`, E, { fileId: f })).status).toBe(200);
    }
    expect((await w.call('POST', `/notes/${id}/submit`, E)).status).toBe(200);
    // 검수 중에는 관리자만 모든 쪽을 본다(일반 회원은 404)
    const adminPages = await w.json(await w.call('GET', `/admin/notes/${id}/pages`, 'w-admin'));
    expect(adminPages.pages.map((x: { pageNo: number }) => x.pageNo)).toEqual([1, 2, 3]);
    expect(adminPages.pages.every((x: { url: string | null }) => typeof x.url === 'string')).toBe(true);
    expect((await w.call('GET', `/admin/notes/${id}/pages`, B)).status).toBe(403);
    expect((await w.call('POST', `/admin/notes/${id}/approve`, 'w-admin', {})).status).toBe(200);
    return { id, files };
  }

  it('검수 전에는 목록에 없고, 승인되면 판매 목록 · 상세에 나온다', async () => {
    const res = await w.call('POST', '/notes', E, { categoryId: vocal, title: '노트', priceKrw: 5000 });
    const id = (await w.json(res)).note.id;
    expect((await w.json(await w.call('GET', '/notes'))).notes).toEqual([]);
    expect((await w.call('GET', `/notes/${id}`)).status).toBe(404);
    const sale = await onSale();
    const list = (await w.json(await w.call('GET', `/notes?categoryId=${vocal}`))).notes;
    expect(list.map((n: any) => n.id)).toEqual([sale.id]);
    expect(list[0]).toMatchObject({ title: '울게 하소서', composer: '헨델', priceKrw: 15000, pageCount: 3, previewPages: [1] });
    expect((await w.call('GET', `/notes/${sale.id}`)).status).toBe(200);
  });

  it('검수 요청 조건: 저작권 확인 · 쪽 1개 이상. 한 쪽짜리도 되고, 맛보기는 늘 첫 쪽으로 만든다', async () => {
    const id = (await w.json(await w.call('POST', '/notes', E, { categoryId: vocal, title: 'x', priceKrw: 5000, previewPages: [2] }))).note.id;
    const submit = async () => (await w.json(await w.call('POST', `/notes/${id}/submit`, E))).error?.code;
    expect(await submit()).toBe('note.copyright_required');
    await w.call('PATCH', `/notes/${id}`, E, { copyrightConfirmed: true });
    expect(await submit()).toBe('note.no_pages');
    // 맛보기 구절은 1~4 · 1~6 · 1~8마디만
    expect((await w.call('PATCH', `/notes/${id}`, E, { previewBars: 16 })).status).toBe(400);
    expect((await w.json(await w.call('PATCH', `/notes/${id}`, E, { previewBars: 4 }))).note.previewBars).toBe(4);
    await w.call('PUT', `/notes/${id}/pages/1`, E, { fileId: await pageFile() });
    expect(await submit()).toBeUndefined();
    const mine = (await w.json(await w.call('GET', '/notes/mine', E))).notes.find((n: any) => n.id === id);
    expect(mine).toMatchObject({ status: 'pending', previewPages: [1], previewBars: 4, hasPreview: true });
    // 검수 중에는 고칠 수 없다(가격도)
    expect((await w.call('PATCH', `/notes/${id}`, E, { title: 'y' })).status).toBe(409);
    expect((await w.call('PATCH', `/notes/${id}`, E, { priceKrw: 6000 })).status).toBe(409);
  });

  it('판매 중 · 판매 멈춤에는 가격만 바꿀 수 있고, 판매 건수가 내 목록에 나온다', async () => {
    const { id } = await onSale();
    expect((await w.json(await w.call('PATCH', `/notes/${id}`, E, { priceKrw: 20000 }))).note.priceKrw).toBe(20000);
    expect((await w.call('PATCH', `/notes/${id}`, E, { priceKrw: 20500 })).status).toBe(400);
    const res = await w.call('PATCH', `/notes/${id}`, E, { priceKrw: 21000, title: '다른 곡' });
    expect(res.status).toBe(409);
    expect((await w.json(res)).error.message).toContain('가격만');
    await w.call('POST', `/notes/${id}/pause`, E);
    expect((await w.json(await w.call('PATCH', `/notes/${id}`, E, { priceKrw: 9000 }))).note).toMatchObject({ priceKrw: 9000, status: 'paused', title: '울게 하소서' });
    await w.call('POST', `/notes/${id}/resume`, E);
    const order = (await w.json(await w.call('POST', `/notes/${id}/purchase`, B, { agreed: true }))).order;
    expect(order.amountKrw).toBe(9000);
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: order.id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: 'pk_s', orderId: p.providerOrderId, amount: 9000 });
    expect((await w.json(await w.call('GET', '/notes/mine', E))).notes.find((n: any) => n.id === id).salesCount).toBe(1);
  });

  it('악보 쪽은 내용이 진짜 이미지일 때만 올라간다', async () => {
    // 이름 · 형식만 이미지인 글자 파일
    const fake = await w.call('POST', '/uploads/presign', E, { purpose: 'note_page', fileName: 'p.png', mimeType: 'image/png', sizeBytes: 20 });
    const { mediaId } = await w.json(fake);
    const path = (await w.db.query<{ storage_path: string }>('select storage_path from media_files where id = $1', [mediaId])).rows[0]!.storage_path;
    w.storage.put(path, 20, 'image/png', Buffer.from('this is not an image'));
    const done = await w.call('POST', '/uploads/complete', E, { mediaId });
    expect(done.status).toBe(400);
    expect((await w.json(done)).error.code).toBe('upload.not_image');
    expect(await w.storage.stat(path)).toBeNull();
    // 진짜 이미지는 크기까지 서버가 읽어 둔다
    const ok = await pageFile();
    expect((await w.db.query<{ width: number; height: number }>('select width, height from media_files where id = $1', [ok])).rows[0]).toEqual({ width: 600, height: 800 });
  });

  it('가격 범위 정책값(시안 5,000~50,000원)을 지킨다', async () => {
    expect(await w.json(await w.call('GET', '/policies/notes'))).toEqual({ priceRange: { min: 5000, max: 50000 }, priceUnitKrw: 1000 });
    expect((await w.call('POST', '/notes', E, { categoryId: vocal, title: 'x', priceKrw: 4000 })).status).toBe(400);
    expect((await w.call('POST', '/notes', E, { categoryId: vocal, title: 'x', priceKrw: 50000 })).status).toBe(201);
  });

  it('사기 전에는 맛보기 쪽만 열리고, 사면 바로 전부 열린다(정산 15%)', async () => {
    const { id, files } = await onSale();
    let r = await w.json(await w.call('GET', `/notes/${id}/pages`, B));
    expect(r.purchased).toBe(false);
    expect(r.pages.map((p: any) => [p.pageNo, p.locked])).toEqual([[1, false], [2, true], [3, true]]);
    expect(r.pages[1].mediaId).toBeNull();
    // 맛보기 쪽으로 받는 것은 원본이 아니라 서버가 만든 맛보기 이미지다. 원본은 첫 쪽도 못 받는다
    const pv = r.pages[0].mediaId as string;
    expect(pv).not.toBe(files[0]);
    expect((await w.call('GET', `/media/${pv}/access`, B)).status).toBe(200);
    expect((await w.call('GET', `/media/${files[0]}/access`, B)).status).toBe(404);
    expect((await w.call('GET', `/media/${files[1]}/access`, B)).status).toBe(404);
    // 맛보기 이미지: 위쪽(1~8마디 = 42%)은 원본 그대로 선명하고, 그 아래는 모자이크라 오선이 사라진다
    const pvPath = (await w.db.query<{ storage_path: string }>(`select storage_path from media_files where id = $1 and purpose = 'note_preview'`, [pv])).rows[0]!.storage_path;
    const { default: sharp } = await import('sharp');
    const img = sharp(await w.storage.read(pvPath));
    expect(await img.metadata()).toMatchObject({ format: 'jpeg', width: 600, height: 800 });
    // 가는 선(1.5px)이 남아 있으면 세로로 훑을 때 밝기 차이가 크다
    const contrast = async (top: number) => {
      const col = await sharp(await w.storage.read(pvPath)).extract({ left: 300, top, width: 1, height: 60 }).greyscale().raw().toBuffer();
      return Math.max(...col) - Math.min(...col);
    };
    expect(await contrast(80)).toBeGreaterThan(120); // 첫 단 오선(선명)
    expect(await contrast(540)).toBeLessThan(60); // 다섯째 단(모자이크)

    // 구매 안내(개인 연습용 · 환불)에 동의하지 않으면 주문이 생기지 않는다
    for (const body of [undefined, {}, { agreed: false }]) {
      const res = await w.call('POST', `/notes/${id}/purchase`, B, body);
      expect(res.status).toBe(400);
      expect((await w.json(res)).error.code).toBe('note.agree_required');
    }
    expect((await w.db.query('select 1 from orders where note_id = $1', [id])).rows).toHaveLength(0);
    const order = (await w.json(await w.call('POST', `/notes/${id}/purchase`, B, { agreed: true }))).order;
    expect(order).toMatchObject({ status: 'pending_payment', amountKrw: 15000, noteId: id, serviceId: null });
    expect((await w.db.query<{ a: string | null }>('select note_agreed_at::text as a from orders where id = $1', [order.id])).rows[0]!.a).toBeTruthy();
    // 결제창을 다시 열어도 같은 주문
    expect((await w.json(await w.call('POST', `/notes/${id}/purchase`, B, { agreed: true }))).order.id).toBe(order.id);
    // 결제 전에 값이 바뀌면 예전 주문은 닫고 지금 값으로 새 주문
    await w.db.query('update comment_notes set price_krw = 16000 where id = $1', [id]);
    const again = (await w.json(await w.call('POST', `/notes/${id}/purchase`, B, { agreed: true }))).order;
    expect(again).toMatchObject({ status: 'pending_payment', amountKrw: 16000 });
    expect(again.id).not.toBe(order.id);
    expect((await w.json(await w.call('GET', `/orders/${order.id}`, B))).order.status).toBe('cancelled');
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: again.id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: 'pk_n', orderId: p.providerOrderId, amount: 16000 });
    expect((await w.json(await w.call('GET', `/orders/${again.id}`, B))).order.status).toBe('completed');

    r = await w.json(await w.call('GET', `/notes/${id}/pages`, B));
    expect(r.purchased).toBe(true);
    expect(r.pages.every((p: any) => !p.locked && p.mediaId)).toBe(true);
    expect((await w.call('GET', `/media/${files[2]}/access`, B)).status).toBe(200);
    const mine = (await w.json(await w.call('GET', '/notes/purchased', B))).notes;
    expect(mine.map((n: any) => n.id)).toEqual([id]);
    expect(mine[0].purchase).toMatchObject({ orderId: again.id, amountKrw: 16000 });
    expect(mine[0].purchase.paidAt).toBeTruthy();
    expect((await w.call('POST', `/notes/${id}/purchase`, B, { agreed: true })).status).toBe(409);
    // 올린 선생님 알림함: 검수 통과 · 판매 알림
    const told = (await w.json(await w.call('GET', '/me/notifications', E))).notifications.map((n: any) => n.title);
    expect(told).toEqual(expect.arrayContaining(['악보가 판매됐어요', '악보가 검수를 통과해 판매를 시작했어요']));
    // 산 악보는 쪽 이미지를 묶은 PDF로 내려받는다. 처음 받은 시각이 구매 정보에 남고, 파일은 한 번만 만든다
    expect(mine[0].purchase.downloadedAt).toBeNull();
    const pdf = await w.json(await w.call('POST', `/notes/${id}/pdf`, B));
    expect(pdf).toMatchObject({ pageCount: 3 });
    const pdfPath = (await w.db.query<{ storage_path: string }>(`select m.storage_path from comment_notes n join media_files m on m.id = n.pdf_file_id where n.id = $1`, [id])).rows[0]!.storage_path;
    expect(pdf.url).toContain(pdfPath);
    const bytes = await w.storage.read(pdfPath);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const { PDFDocument } = await import('pdf-lib');
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3);
    expect((await w.json(await w.call('POST', `/notes/${id}/pdf`, B))).url).toContain(pdfPath);
    expect((await w.db.query(`select 1 from media_files where purpose = 'note_pdf'`)).rows).toHaveLength(1);
    expect((await w.json(await w.call('GET', '/notes/purchased', B))).notes[0].purchase.downloadedAt).toBeTruthy();
    // 올린 선생님도 받을 수 있고, 사지 않은 사람은 못 받는다
    expect((await w.call('POST', `/notes/${id}/pdf`, E)).status).toBe(200);
    expect((await w.call('POST', `/notes/${id}/pdf`, O)).status).toBe(404);
    // 다른 사람은 여전히 잠김
    expect((await w.call('GET', `/media/${files[2]}/access`, O)).status).toBe(404);

    const { settlements } = await w.json(await w.call('GET', '/settlements', E));
    expect(settlements[0]).toMatchObject({ productType: 'note', grossKrw: 16000, feeKrw: 2400, netKrw: 13600 });
  });

  it('판매 중지(관리자) · 잠시 멈춤(선생님) 뒤에는 목록에서 빠지지만 산 사람은 계속 본다', async () => {
    const { id } = await onSale();
    const order = (await w.json(await w.call('POST', `/notes/${id}/purchase`, B, { agreed: true }))).order;
    const p = (await w.json(await w.call('POST', '/payments/prepare', B, { orderId: order.id }))).payment;
    await w.call('POST', '/payments/confirm', B, { paymentKey: 'pk_n2', orderId: p.providerOrderId, amount: 15000 });

    expect((await w.call('POST', `/notes/${id}/pause`, E)).status).toBe(200);
    expect((await w.json(await w.call('GET', '/notes'))).notes).toEqual([]);
    expect((await w.call('POST', `/notes/${id}/resume`, E)).status).toBe(200);
    expect((await w.call('POST', `/admin/notes/${id}/suspend`, 'w-admin', { reason: '저작권 신고' })).status).toBe(200);
    expect((await w.json(await w.call('GET', '/notes'))).notes).toEqual([]);
    expect((await w.call('GET', `/notes/${id}/pages`, O)).status).toBe(404);
    expect((await w.json(await w.call('GET', `/notes/${id}/pages`, B))).purchased).toBe(true);
    // 선생님은 정지된 노트를 다시 열 수 없다
    expect((await w.call('POST', `/notes/${id}/resume`, E)).status).toBe(409);
  });

  it('반려는 사유와 함께, 반려된 노트는 고쳐서 다시 요청', async () => {
    const id = (await w.json(await w.call('POST', '/notes', E, { categoryId: vocal, title: 'x', priceKrw: 5000, copyrightConfirmed: true }))).note.id;
    await w.call('PUT', `/notes/${id}/pages/1`, E, { fileId: await pageFile() });
    await w.call('PUT', `/notes/${id}/pages/2`, E, { fileId: await pageFile() });
    await w.call('POST', `/notes/${id}/submit`, E);
    const rej = await w.call('POST', `/admin/notes/${id}/reject`, 'w-admin', { reason: '이미지가 흐려요' });
    expect((await w.json(rej)).note).toMatchObject({ status: 'rejected', reviewNote: '이미지가 흐려요' });
    // 올린 선생님 알림함에 검수 결과와 사유가 남는다
    const told = (await w.json(await w.call('GET', '/me/notifications', E))).notifications[0];
    expect(told.title).toContain('반려');
    expect(told.body).toContain('이미지가 흐려요');
    expect((await w.call('PUT', `/notes/${id}/pages/2`, E, { fileId: await pageFile() })).status).toBe(200);
    expect((await w.json(await w.call('POST', `/notes/${id}/submit`, E))).note.status).toBe('pending');
    expect((await w.json(await w.call('GET', '/notes/mine', E))).notes[0].status).toBe('pending');
  });

  it('남의 이미지 · 다른 용도 이미지는 쪽으로 못 넣는다, 내 노트는 못 산다', async () => {
    const id = (await w.json(await w.call('POST', '/notes', E, { categoryId: vocal, title: 'x', priceKrw: 5000 }))).note.id;
    expect((await w.call('PUT', `/notes/${id}/pages/1`, E, { fileId: await pageFile(B) })).status).toBe(404);
    const fb = await w.upload(E, { purpose: 'feedback_page', fileName: 'a.jpg', mimeType: 'image/jpeg' });
    expect((await w.call('PUT', `/notes/${id}/pages/1`, E, { fileId: fb })).status).toBe(404);
    const sale = await onSale();
    expect((await w.call('POST', `/notes/${sale.id}/purchase`, E, { agreed: true })).status).toBe(400);
  });
});
