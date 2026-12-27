import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

/** 필기 피드백: 쪽별 이미지(공통 코멘트 + 첨부 + 쪽 번호) · 평점 · 한줄평 */
describe('필기 피드백', () => {
  let w: World;
  const B = 'fp-buyer';
  const E = 'w-expert';
  beforeEach(async () => {
    w = await makeWorld();
  });

  async function reviewing() {
    const orderId = await w.orderReady(B, 'image');
    const mediaId = await w.upload(B, { fileName: 'score.png', mimeType: 'image/png' });
    const { submission } = await w.json(await w.call('POST', `/orders/${orderId}/submissions`, B, { mediaId }));
    expect((await w.call('POST', `/orders/${orderId}/review/start`, E)).status).toBe(200);
    return { orderId, submissionId: submission.id as string };
  }
  const page = (uid = E) => w.upload(uid, { purpose: 'feedback_page', fileName: 'p.jpg', mimeType: 'image/jpeg' });
  const post = (sid: string, body: Record<string, unknown>) => w.call('POST', `/submissions/${sid}/comments`, E, body);

  it('쪽별 이미지를 올리고, 쪽 순서로 보이며, 수강생은 도착 뒤에만 본다', async () => {
    const { orderId, submissionId } = await reviewing();
    const p2 = await page();
    const p1 = await page();
    expect((await post(submissionId, { targetType: 'general', attachmentFileId: p2, pageNo: 2 })).status).toBe(201);
    const r1 = await post(submissionId, { targetType: 'general', attachmentFileId: p1, pageNo: 1, body: '셋째 마디 호흡' });
    expect(r1.status).toBe(201);
    expect((await w.json(r1)).comment).toMatchObject({ pageNo: 1, attachment: { mediaId: p1 }, body: '셋째 마디 호흡' });

    // 작성 중: 수강생은 목록 · 이미지 모두 못 본다
    expect((await w.json(await w.call('GET', `/submissions/${submissionId}/comments`, B))).comments).toEqual([]);
    expect((await w.call('GET', `/media/${p1}/access`, B)).status).toBe(404);
    expect((await w.call('GET', `/submissions/${submissionId}/note.pdf`, B)).status).toBe(404);

    expect((await w.call('POST', `/orders/${orderId}/review/finish`, E)).status).toBe(200);
    const { comments } = await w.json(await w.call('GET', `/submissions/${submissionId}/comments`, B));
    expect(comments.map((c: any) => c.pageNo)).toEqual([1, 2]);
    expect((await w.call('GET', `/media/${p1}/access`, B)).status).toBe(200);

    // 코멘트 노트 PDF: 쪽 이미지를 묶어 파일로 받는다(학생 · 선생님만)
    const pdf = await w.call('GET', `/submissions/${submissionId}/note.pdf`, B);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toContain('attachment');
    const { PDFDocument } = await import('pdf-lib');
    expect((await PDFDocument.load(new Uint8Array(await pdf.arrayBuffer()))).getPageCount()).toBe(2);
    expect((await w.call('GET', `/submissions/${submissionId}/note.pdf`, E)).status).toBe(200);
    expect((await w.call('GET', `/submissions/${submissionId}/note.pdf`, 'fp-other')).status).toBe(404);
  });

  it('같은 쪽 번호 · 같은 이미지 두 번 · 남의 이미지 · 다른 용도 파일은 막는다', async () => {
    const { submissionId } = await reviewing();
    const p = await page();
    expect((await post(submissionId, { targetType: 'general', attachmentFileId: p, pageNo: 1 })).status).toBe(201);
    const dupPage = await post(submissionId, { targetType: 'general', attachmentFileId: await page(), pageNo: 1 });
    expect((await w.json(dupPage)).error.code).toBe('comment.page_taken');
    const dupFile = await post(submissionId, { targetType: 'general', attachmentFileId: p, pageNo: 3 });
    expect((await w.json(dupFile)).error.code).toBe('comment.attachment_used');
    expect((await post(submissionId, { targetType: 'general', attachmentFileId: await page(B), pageNo: 4 })).status).toBe(404);
    const notPage = await w.upload(E, { fileName: 'x.png', mimeType: 'image/png' });
    expect((await post(submissionId, { targetType: 'general', attachmentFileId: notPage })).status).toBe(404);
    // 쪽 번호만 · 위치 코멘트에 첨부는 안 됨
    expect((await post(submissionId, { targetType: 'general', pageNo: 5, body: 'x' })).status).toBe(400);
    const pos = await post(submissionId, { targetType: 'position', positionX: 0.1, positionY: 0.1, attachmentFileId: await page() });
    expect(pos.status).toBe(400);
  });

  it('필기 이미지 용도로는 이미지만 올릴 수 있다', async () => {
    const res = await w.call('POST', '/uploads/presign', E, {
      purpose: 'feedback_page',
      fileName: 'a.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
    });
    expect(res.status).toBe(400);
  });

  it('쪽 이미지를 바꾸고 쪽 번호를 옮긴 뒤 지우면 그 쪽 번호를 다시 쓸 수 있다', async () => {
    const { submissionId } = await reviewing();
    const { comment } = await w.json(await post(submissionId, { targetType: 'general', attachmentFileId: await page(), pageNo: 1 }));
    const newer = await page();
    const patched = await w.call('PATCH', `/comments/${comment.id}`, E, { attachmentFileId: newer, pageNo: 2 });
    expect(patched.status).toBe(200);
    expect((await w.json(patched)).comment).toMatchObject({ pageNo: 2, attachment: { mediaId: newer } });
    expect((await w.call('DELETE', `/comments/${comment.id}`, E)).status).toBe(204);
    expect((await post(submissionId, { targetType: 'general', attachmentFileId: await page(), pageNo: 2 })).status).toBe(201);
  });

  it('평점 · 한줄평: 정책 범위 · 단위 · 길이, 작성 중에만, 수강생은 도착 뒤에만', async () => {
    const { orderId, submissionId } = await reviewing();
    const put = (body: unknown, uid = E) => w.call('PUT', `/orders/${orderId}/feedback`, uid, body);
    expect((await put({ rating: 8.3 })).status).toBe(400);
    expect((await put({ rating: 10.5 })).status).toBe(400);
    expect((await put({ headline: '가'.repeat(41) })).status).toBe(400);
    expect((await put({ rating: 8 }, B)).status).toBe(404);
    const ok = await put({ rating: 8.5, headline: '  프레이징이 좋아졌어요  ' });
    expect(ok.status).toBe(200);
    expect((await w.json(ok)).feedback).toMatchObject({ rating: 8.5, headline: '프레이징이 좋아졌어요' });
    // 한쪽만 고치면 나머지는 그대로
    expect((await w.json(await put({ rating: 9 }))).feedback).toMatchObject({ rating: 9, headline: '프레이징이 좋아졌어요' });
    expect((await w.json(await put({ headline: null }))).feedback).toMatchObject({ rating: 9, headline: null });
    // 항목 점수(앱 v14): 0~100 정수, 모르는 항목은 거부, 다른 값은 그대로
    expect((await put({ scores: { accuracy: 101 } })).status).toBe(400);
    expect((await put({ scores: { luck: 50 } })).status).toBe(400);
    expect((await w.json(await put({ scores: { accuracy: 88, interpretation: 92 } }))).feedback).toMatchObject({
      rating: 9,
      scores: { accuracy: 88, interpretation: 92 },
    });
    expect((await w.json(await put({ rating: 9 }))).feedback.scores).toEqual({ accuracy: 88, interpretation: 92 });

    expect((await w.json(await w.call('GET', `/orders/${orderId}`, B))).order.feedback).toBeNull();
    expect((await w.json(await w.call('GET', `/orders/${orderId}`, E))).order.feedback).toMatchObject({ rating: 9 });

    await post(submissionId, { targetType: 'general', attachmentFileId: await page(), pageNo: 1 });
    await w.call('POST', `/orders/${orderId}/review/finish`, E);
    expect((await w.json(await w.call('GET', `/orders/${orderId}`, B))).order.feedback).toMatchObject({ rating: 9 });
    expect((await put({ rating: 1 })).status).toBe(409);
  });

  it('평점 정책값이 없으면 평점을 받지 않는다', async () => {
    const { orderId } = await reviewing();
    await w.db.query(`delete from app_settings where key = 'feedback_rating'`);
    const res = await w.call('PUT', `/orders/${orderId}/feedback`, E, { rating: 5 });
    expect((await w.json(res)).error.code).toBe('feedback.rating_disabled');
  });
});
