import { beforeAll, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

let w: World;

beforeAll(async () => {
  w = await makeWorld();
});

/** 주문 → 제출 → (검토 시작). 제출물 id와 주문 id. */
async function submitted(kind: 'audio' | 'image' | 'document' = 'audio', opts: { start?: boolean } = {}) {
  const orderId = await w.orderReady('c-buyer', kind);
  const file =
    kind === 'image'
      ? { fileName: 'a.png', mimeType: 'image/png' }
      : kind === 'document'
        ? { fileName: 'a.pdf', mimeType: 'application/pdf' }
        : { fileName: 'a.mp3', mimeType: 'audio/mpeg' };
  const mediaId = await w.upload('c-buyer', file);
  if (kind === 'audio') await w.db.query('update media_files set duration_ms = 180000 where id = $1', [mediaId]);
  const { submission } = await w.json(await w.call('POST', `/orders/${orderId}/submissions`, 'c-buyer', { mediaId }));
  if (opts.start !== false) {
    expect((await w.call('POST', `/orders/${orderId}/review/start`, 'w-expert')).status).toBe(200);
  }
  return { orderId, submissionId: submission.id as string, mediaId };
}

const post = (submissionId: string, body: Record<string, unknown>, uid = 'w-expert') =>
  w.call('POST', `/submissions/${submissionId}/comments`, uid, body);

describe('review flow', () => {
  it('runs submitted → in_review → feedback_completed → completed', async () => {
    const { orderId, submissionId } = await submitted('audio', { start: false });
    // 검토 시작 전에는 코멘트를 못 쓴다
    expect((await post(submissionId, { targetType: 'general', body: '좋아요' })).status).toBe(409);
    // 구매자는 검토를 시작할 수 없다
    expect((await w.call('POST', `/orders/${orderId}/review/start`, 'c-buyer')).status).toBe(404);
    expect((await w.call('POST', `/orders/${orderId}/review/start`, 'w-expert')).status).toBe(200);
    // 코멘트 없이 완료할 수 없다
    const empty = await w.call('POST', `/orders/${orderId}/review/finish`, 'w-expert');
    expect(empty.status).toBe(409);
    expect((await w.json(empty)).error.code).toBe('review.no_comments');

    expect((await post(submissionId, { targetType: 'time', atMs: 1000, body: '여기 음정' })).status).toBe(201);
    const fin = await w.call('POST', `/orders/${orderId}/review/finish`, 'w-expert');
    expect(fin.status).toBe(200);
    expect((await w.json(fin)).order.status).toBe('feedback_completed');
    // 완료 뒤에는 고칠 수 없다(수정 요청 정책 미정)
    expect((await post(submissionId, { targetType: 'general', body: '추가' })).status).toBe(409);
    // 완료 확인은 구매자만
    expect((await w.call('POST', `/orders/${orderId}/complete`, 'w-expert')).status).toBe(404);
    const done = await w.call('POST', `/orders/${orderId}/complete`, 'c-buyer');
    expect(done.status).toBe(200);
    const order = (await w.json(done)).order;
    expect(order.status).toBe('completed');
    expect(order.completedAt).not.toBeNull();
    expect(order.history.map((h: { to: string }) => h.to).slice(-4)).toEqual([
      'submitted',
      'in_review',
      'feedback_completed',
      'completed',
    ]);
  });
});

describe('writing comments', () => {
  it('time comments on audio, sorted by time, visible to buyer only after delivery', async () => {
    const { orderId, submissionId } = await submitted('audio');
    expect((await post(submissionId, { targetType: 'time', atMs: 5000, endMs: 9000, body: '호흡' })).status).toBe(201);
    expect((await post(submissionId, { targetType: 'time', atMs: 1000, body: '도입' })).status).toBe(201);
    expect((await post(submissionId, { targetType: 'general', body: '전체적으로 좋아요' })).status).toBe(201);
    // 작성 중(임시 저장)에는 수강생에게 안 보인다
    const draft = await w.call('GET', `/submissions/${submissionId}/comments`, 'c-buyer');
    expect((await w.json(draft)).comments).toEqual([]);
    expect((await w.call('POST', `/orders/${orderId}/review/finish`, 'w-expert')).status).toBe(200);
    const res = await w.call('GET', `/submissions/${submissionId}/comments`, 'c-buyer');
    expect(res.status).toBe(200);
    const { comments } = await w.json(res);
    expect(comments.map((c: { body: string }) => c.body)).toEqual(['도입', '호흡', '전체적으로 좋아요']);
    expect(comments[1]).toMatchObject({ targetType: 'time', atMs: 5000, endMs: 9000, positionX: null });
    expect((await w.call('GET', `/submissions/${submissionId}/comments`, 'c-stranger')).status).toBe(404);
  });

  it('validates time ranges against the file', async () => {
    const { submissionId } = await submitted('audio');
    expect((await post(submissionId, { targetType: 'time', body: 'x' })).status).toBe(400);
    expect((await post(submissionId, { targetType: 'time', atMs: 5000, endMs: 4000, body: 'x' })).status).toBe(400);
    expect((await post(submissionId, { targetType: 'time', atMs: 180001, body: 'x' })).status).toBe(400);
    expect((await post(submissionId, { targetType: 'time', atMs: 1, positionX: 0.5, body: 'x' })).status).toBe(400);
    const res = await post(submissionId, { targetType: 'position', positionX: 0.5, positionY: 0.5, body: 'x' });
    expect((await w.json(res)).error.code).toBe('comment.target_mismatch');
  });

  it('position comments on images only, normalized 0..1', async () => {
    const { submissionId } = await submitted('image');
    expect((await post(submissionId, { targetType: 'position', positionX: 0.2, positionY: 0.8, body: '선' })).status).toBe(
      201,
    );
    expect((await post(submissionId, { targetType: 'position', positionX: 1.2, positionY: 0.8, body: 'x' })).status).toBe(
      400,
    );
    expect((await post(submissionId, { targetType: 'position', positionX: 0.2, body: 'x' })).status).toBe(400);
    expect((await post(submissionId, { targetType: 'time', atMs: 0, body: 'x' })).status).toBe(400);
  });

  it('documents take general comments only', async () => {
    const { submissionId } = await submitted('document');
    expect((await post(submissionId, { targetType: 'general', body: '구성이 좋아요' })).status).toBe(201);
    expect((await post(submissionId, { targetType: 'position', positionX: 0, positionY: 0, body: 'x' })).status).toBe(
      400,
    );
  });

  it('needs text or voice, and only the order expert writes', async () => {
    const { submissionId } = await submitted('audio');
    expect((await post(submissionId, { targetType: 'general' })).status).toBe(400);
    expect((await post(submissionId, { targetType: 'general', body: '   ' })).status).toBe(400);
    expect((await post(submissionId, { targetType: 'general', body: 'x' }, 'c-buyer')).status).toBe(404);
    expect((await post(submissionId, { targetType: 'general', body: 'x' }, 'c-stranger')).status).toBe(404);
  });
});

describe('voice feedback', () => {
  it('attaches the expert own uploaded voice file, playable by the buyer after delivery', async () => {
    const { orderId, submissionId } = await submitted('audio');
    const voice = await w.upload('w-expert', { purpose: 'voice_feedback', fileName: 'v.m4a', mimeType: 'audio/mp4' });
    const res = await post(submissionId, { targetType: 'time', atMs: 2000, voiceFileId: voice });
    expect(res.status).toBe(201);
    expect((await w.json(res)).comment.voice).toMatchObject({ mediaId: voice });
    expect((await w.call('GET', `/media/${voice}/access`, 'c-buyer')).status).toBe(404);
    expect((await w.call('GET', `/media/${voice}/access`, 'w-expert')).status).toBe(200);
    // 같은 음성은 다른 코멘트에 또 못 붙인다
    const dup = await post(submissionId, { targetType: 'general', voiceFileId: voice });
    expect((await w.json(dup)).error.code).toBe('comment.voice_used');
    await w.call('POST', `/orders/${orderId}/review/finish`, 'w-expert');
    expect((await w.call('GET', `/media/${voice}/access`, 'c-buyer')).status).toBe(200);
    expect((await w.call('GET', `/media/${voice}/access`, 'c-stranger')).status).toBe(404);
  });

  it('rejects voice files that are not the expert own voice uploads', async () => {
    const { submissionId } = await submitted('audio');
    const buyerVoice = await w.upload('c-buyer', { purpose: 'voice_feedback' });
    expect((await post(submissionId, { targetType: 'general', voiceFileId: buyerVoice })).status).toBe(404);
    const plain = await w.upload('w-expert');
    expect((await post(submissionId, { targetType: 'general', voiceFileId: plain })).status).toBe(404);
  });
});

describe('editing and deleting', () => {
  it('author edits within the same target type, then deletes', async () => {
    const { submissionId } = await submitted('audio');
    const { comment } = await w.json(await post(submissionId, { targetType: 'time', atMs: 1000, body: '처음' }));
    const patched = await w.call('PATCH', `/comments/${comment.id}`, 'w-expert', { atMs: 1500, body: '고침' });
    expect(patched.status).toBe(200);
    expect((await w.json(patched)).comment).toMatchObject({ atMs: 1500, body: '고침' });
    // 유형을 바꾸는 필드 · 빈 내용은 거부
    expect((await w.call('PATCH', `/comments/${comment.id}`, 'w-expert', { positionX: 0.1 })).status).toBe(400);
    expect((await w.call('PATCH', `/comments/${comment.id}`, 'w-expert', { body: null })).status).toBe(400);
    expect((await w.call('PATCH', `/comments/${comment.id}`, 'w-expert', { targetType: 'general' })).status).toBe(400);
    // 다른 사람은 못 고친다
    expect((await w.call('PATCH', `/comments/${comment.id}`, 'c-buyer', { body: 'x' })).status).toBe(404);
    expect((await w.call('DELETE', `/comments/${comment.id}`, 'c-buyer')).status).toBe(404);

    // 음성으로 바꾸고 글을 지울 수 있다
    const voice = await w.upload('w-expert', { purpose: 'voice_feedback' });
    const withVoice = await w.call('PATCH', `/comments/${comment.id}`, 'w-expert', { voiceFileId: voice, body: null });
    expect(withVoice.status).toBe(200);
    expect((await w.json(withVoice)).comment).toMatchObject({ body: null, voice: { mediaId: voice } });

    expect((await w.call('DELETE', `/comments/${comment.id}`, 'w-expert')).status).toBe(204);
    expect((await w.call('PATCH', `/comments/${comment.id}`, 'w-expert', { body: 'x' })).status).toBe(404);
    const { comments } = await w.json(await w.call('GET', `/submissions/${submissionId}/comments`, 'c-buyer'));
    expect(comments).toHaveLength(0);
    const row = (await w.db.query<any>('select deleted_at from comments where id = $1', [comment.id])).rows[0];
    expect(row.deleted_at).not.toBeNull();
  });
});
