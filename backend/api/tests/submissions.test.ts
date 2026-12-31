import { beforeAll, describe, expect, it } from 'vitest';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

let w: World;

beforeAll(async () => {
  w = await makeWorld();
});

async function orderStatus(orderId: string) {
  return (await w.db.query<{ status: string }>('select status from orders where id = $1', [orderId])).rows[0]!.status;
}

describe('submitting', () => {
  it('buyer submits an uploaded file and the order becomes submitted', async () => {
    const orderId = await w.orderReady('s-buyer');
    const mediaId = await w.upload('s-buyer');
    const res = await w.call('POST', `/orders/${orderId}/submissions`, 's-buyer', { mediaId, note: '2절이 어려워요' });
    expect(res.status).toBe(201);
    const { submission } = await w.json(res);
    expect(submission).toMatchObject({
      orderId,
      seq: 1,
      note: '2절이 어려워요',
      media: { id: mediaId, fileType: 'audio', expired: false },
      order: { status: 'submitted', myRole: 'buyer' },
    });
    expect(await orderStatus(orderId)).toBe('submitted');
    const history = await w.db.query<{ to_status: string }>(
      'select to_status from order_status_history where order_id = $1 order by id',
      [orderId],
    );
    expect(history.rows.map((r) => r.to_status).at(-1)).toBe('submitted');

    // 선생님은 수락하기 전에는 자료를 못 본다(목록은 비고, 제출물 · 파일은 404)
    expect((await w.call('GET', `/submissions/${submission.id}`, 'w-expert')).status).toBe(404);
    expect((await w.json(await w.call('GET', `/orders/${orderId}/submissions`, 'w-expert'))).submissions).toEqual([]);
    expect((await w.call('GET', `/media/${mediaId}/access`, 'w-expert')).status).toBe(404);
    expect((await w.call('POST', `/orders/${orderId}/review/start`, 'w-expert')).status).toBe(200);

    // 구매자와 (수락한) 전문가는 보고, 다른 사람은 못 본다
    expect((await w.call('GET', `/submissions/${submission.id}`, 's-buyer')).status).toBe(200);
    const asExpert = await w.json(await w.call('GET', `/submissions/${submission.id}`, 'w-expert'));
    expect(asExpert.submission.order.myRole).toBe('expert');
    expect((await w.call('GET', `/submissions/${submission.id}`, 's-stranger')).status).toBe(404);
    const list = await w.json(await w.call('GET', `/orders/${orderId}/submissions`, 'w-expert'));
    expect(list.submissions).toHaveLength(1);
    expect((await w.call('GET', `/orders/${orderId}/submissions`, 's-stranger')).status).toBe(404);

    // 전문가도 제출 파일을 볼 수 있다
    expect((await w.call('GET', `/media/${mediaId}/access`, 'w-expert')).status).toBe(200);
    expect((await w.call('GET', `/media/${mediaId}/access`, 's-stranger')).status).toBe(404);
  });

  it('cannot submit twice while the policy on re-submission is open', async () => {
    const orderId = await w.orderReady('s-buyer');
    await w.call('POST', `/orders/${orderId}/submissions`, 's-buyer', { mediaId: await w.upload('s-buyer') });
    const res = await w.call('POST', `/orders/${orderId}/submissions`, 's-buyer', { mediaId: await w.upload('s-buyer') });
    expect(res.status).toBe(409);
  });

  it('only the buyer; before payment it is held (no status change) until paid', async () => {
    const orderId = await w.orderReady('s-buyer');
    const mediaId = await w.upload('w-expert');
    expect((await w.call('POST', `/orders/${orderId}/submissions`, 'w-expert', { mediaId })).status).toBe(404);

    const unpaid = (
      await w.json(await w.call('POST', '/orders', 's-buyer', { serviceId: w.services.audio }))
    ).order.id as string;
    const res = await w.call('POST', `/orders/${unpaid}/submissions`, 's-buyer', { mediaId: await w.upload('s-buyer') });
    expect(res.status).toBe(201);
    expect(await orderStatus(unpaid)).toBe('pending_payment');
    await w.call('POST', `/orders/${unpaid}/cancel`, 's-buyer', {});
    const late = await w.call('POST', `/orders/${unpaid}/submissions`, 's-buyer', { mediaId: await w.upload('s-buyer') });
    expect(late.status).toBe(409);
  });

  it('the file must be mine, uploaded, unused and of the service type', async () => {
    const orderId = await w.orderReady('s-buyer');
    const call = (mediaId: string) => w.call('POST', `/orders/${orderId}/submissions`, 's-buyer', { mediaId });

    // 남의 파일
    expect((await call(await w.upload('s-other'))).status).toBe(404);
    // 올리기가 안 끝난 파일
    const pending = await w.json(
      await w.call('POST', '/uploads/presign', 's-buyer', {
        purpose: 'submission',
        fileName: 'a.mp3',
        mimeType: 'audio/mpeg',
        sizeBytes: 10,
      }),
    );
    expect((await call(pending.mediaId)).status).toBe(409);
    // 만료된 파일
    const old = await w.upload('s-buyer');
    await w.db.query(`update media_files set expires_at = now() - interval '1 second' where id = $1`, [old]);
    expect((await call(old)).status).toBe(409);
    // 음성 피드백용 파일
    expect((await call(await w.upload('s-buyer', { purpose: 'voice_feedback' }))).status).toBe(404);
    // 다른 형식(오디오 서비스에 이미지)
    const image = await w.upload('s-buyer', { fileName: 'a.png', mimeType: 'image/png' });
    const res = await call(image);
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('submission.media_type_mismatch');
    expect(await orderStatus(orderId)).toBe('waiting_submission');

    // 이미 다른 주문에 낸 파일
    const used = await w.upload('s-buyer');
    const other = await w.orderReady('s-buyer');
    expect((await w.call('POST', `/orders/${other}/submissions`, 's-buyer', { mediaId: used })).status).toBe(201);
    expect((await call(used)).status).toBe(409);
  });

  it('marks expired media in the submission view', async () => {
    const orderId = await w.orderReady('s-buyer', 'image');
    const mediaId = await w.upload('s-buyer', { fileName: 'cut.png', mimeType: 'image/png' });
    const { submission } = await w.json(
      await w.call('POST', `/orders/${orderId}/submissions`, 's-buyer', { mediaId }),
    );
    await w.db.query(`update media_files set expires_at = now() - interval '1 second' where id = $1`, [mediaId]);
    const view = await w.json(await w.call('GET', `/submissions/${submission.id}`, 's-buyer'));
    expect(view.submission.media.expired).toBe(true);
    expect((await w.call('GET', `/media/${mediaId}/access`, 's-buyer')).status).toBe(410);
  });
});

describe('score attachment (악보)', () => {
  const pdf = { fileName: 'score.pdf', mimeType: 'application/pdf' };

  it('submits a performance with a score; the expert can open the score', async () => {
    const orderId = await w.orderReady('sc-buyer');
    const mediaId = await w.upload('sc-buyer');
    const scoreMediaId = await w.upload('sc-buyer', pdf);
    const res = await w.call('POST', `/orders/${orderId}/submissions`, 'sc-buyer', { mediaId, scoreMediaId });
    expect(res.status).toBe(201);
    const { submission } = await w.json(res);
    expect(submission.media).toMatchObject({ id: mediaId, fileType: 'audio' });
    expect(submission.score).toMatchObject({ id: scoreMediaId, fileType: 'document', expired: false, fileSize: 1000 });
    expect((await w.call('GET', `/media/${scoreMediaId}/access`, 'w-expert')).status).toBe(404);
    expect((await w.call('POST', `/orders/${orderId}/review/start`, 'w-expert')).status).toBe(200);
    const asExpert = await w.json(await w.call('GET', `/submissions/${submission.id}`, 'w-expert'));
    expect(asExpert.submission.score.id).toBe(scoreMediaId);
    expect((await w.call('GET', `/media/${scoreMediaId}/access`, 'w-expert')).status).toBe(200);
    expect((await w.call('GET', `/media/${scoreMediaId}/access`, 'sc-stranger')).status).toBe(404);
  });

  it('score is optional and shows as null', async () => {
    const orderId = await w.orderReady('sc-buyer');
    const res = await w.call('POST', `/orders/${orderId}/submissions`, 'sc-buyer', { mediaId: await w.upload('sc-buyer') });
    expect(res.status).toBe(201);
    expect((await w.json(res)).submission.score).toBeNull();
  });

  it('rejects a score that is not PDF or image, the same file twice, or an already used file', async () => {
    const orderId = await w.orderReady('sc-buyer');
    const mediaId = await w.upload('sc-buyer');
    const audioScore = await w.upload('sc-buyer');
    let res = await w.call('POST', `/orders/${orderId}/submissions`, 'sc-buyer', { mediaId, scoreMediaId: audioScore });
    expect(res.status).toBe(400);
    expect((await w.json(res)).error.code).toBe('submission.score_type_mismatch');
    res = await w.call('POST', `/orders/${orderId}/submissions`, 'sc-buyer', { mediaId, scoreMediaId: mediaId });
    expect(res.status).toBe(400);

    const scoreMediaId = await w.upload('sc-buyer', { fileName: 'p1.jpg', mimeType: 'image/jpeg' });
    expect(
      (await w.call('POST', `/orders/${orderId}/submissions`, 'sc-buyer', { mediaId, scoreMediaId })).status,
    ).toBe(201);
    const other = await w.orderReady('sc-buyer');
    res = await w.call('POST', `/orders/${other}/submissions`, 'sc-buyer', {
      mediaId: await w.upload('sc-buyer'),
      scoreMediaId,
    });
    expect(res.status).toBe(409);
    expect(await orderStatus(other)).toBe('waiting_submission');
  });
});

describe('앱 v14 신청 5단계 항목', () => {
  it('익명은 이름만 가린다(얼굴 확인을 따로 받지 않는다). 곡 정보 · 목적 · 점수 받기를 함께 저장한다', async () => {
    const orderId = await w.orderReady('v14-buyer');
    const mediaId = await w.upload('v14-buyer');
    const base = { mediaId, composer: '쇼팽', pieceTitle: '발라드 1번', movement: '코다', purpose: 'competition' };
    expect((await w.call('POST', `/orders/${orderId}/submissions`, 'v14-buyer', { ...base, purpose: 'fun' })).status).toBe(400);
    const res = await w.call('POST', `/orders/${orderId}/submissions`, 'v14-buyer', { ...base, anonymous: true, faceConfirmed: true, wantScores: false });
    expect(res.status).toBe(201);
    const { submission } = await w.json(res);
    expect(submission).toMatchObject({
      anonymous: true,
      wantScores: false,
      piece: { composer: '쇼팽', title: '발라드 1번', movement: '코다', purpose: 'competition' },
    });
    expect(submission.faceConfirmedAt).not.toBeNull();
    // 익명으로 신청해도 얼굴 모자이크를 하지 않은 영상은 '얼굴을 가린 영상'이 아니다
    expect(submission.media.faceBlur).toBe(false);
  });

  it('서버가 얼굴을 가린 영상은 끝까지 보고 확인했다는 값이 있어야 낼 수 있다(익명과 따로, 12.27 시안)', async () => {
    await w.db.query(`update app_settings set value = 'true' where key = 'face_blur_auto_enabled'`);
    const policy = await w.json(await w.call('GET', '/policies/upload'));
    expect(policy.faceBlurAuto).toBe(true);
    // 받는 파일 형식도 함께 알려 준다(설정값 upload_limits 그대로) — 화면의 파일 고르기 창이 이것만 보여 준다
    expect(policy.types.video).toEqual({ mimeTypes: ['video/mp4', 'video/quicktime'], extensions: ['mp4', 'mov'] });
    const orderId = await w.orderReady('mz-buyer', 'video');
    const pre = await w.json(
      await w.call('POST', '/uploads/presign', 'mz-buyer', { purpose: 'submission', fileName: 'p.mp4', mimeType: 'video/mp4', sizeBytes: 10, faceBlur: true }),
    );
    // 처리기가 얼굴을 가리고 끝낸 것으로 둔다
    await w.db.query(`update media_files set status = 'uploaded', uploaded_at = now(), duration_ms = 60000 where id = $1`, [pre.mediaId]);
    const no = await w.call('POST', `/orders/${orderId}/submissions`, 'mz-buyer', { mediaId: pre.mediaId, anonymous: false });
    expect(no.status).toBe(400);
    expect((await w.json(no)).error.code).toBe('submission.face_confirm_required');
    const ok = await w.call('POST', `/orders/${orderId}/submissions`, 'mz-buyer', { mediaId: pre.mediaId, anonymous: false, faceConfirmed: true });
    expect(ok.status).toBe(201);
    expect((await w.json(ok)).submission).toMatchObject({ anonymous: false });
    await w.db.query(`update app_settings set value = 'false' where key = 'face_blur_auto_enabled'`);
    expect((await w.json(await w.call('GET', '/policies/upload'))).faceBlurAuto).toBe(false);
  });
});
