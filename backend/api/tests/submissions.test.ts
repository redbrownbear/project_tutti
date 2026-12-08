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

    // 구매자와 전문가는 보고, 다른 사람은 못 본다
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

  it('only the buyer, only after payment', async () => {
    const orderId = await w.orderReady('s-buyer');
    const mediaId = await w.upload('w-expert');
    expect((await w.call('POST', `/orders/${orderId}/submissions`, 'w-expert', { mediaId })).status).toBe(404);

    const unpaid = (
      await w.json(await w.call('POST', '/orders', 's-buyer', { serviceId: w.services.audio }))
    ).order.id as string;
    const res = await w.call('POST', `/orders/${unpaid}/submissions`, 's-buyer', { mediaId: await w.upload('s-buyer') });
    expect(res.status).toBe(409);
    expect(await orderStatus(unpaid)).toBe('pending_payment');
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
