import { beforeEach, describe, expect, it } from 'vitest';
import { transitionOrder } from '../src/modules/orders/orderStates.js';
import { makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('리뷰 · 추가 질문', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld();
  });

  /** 코멘트 도착까지 옮긴 주문 */
  async function delivered(buyer = 'buyer1') {
    const id = await w.orderReady(buyer);
    const buyerId = await w.userId(buyer);
    await w.db.transaction(async (tx) => {
      await transitionOrder(tx, id, 'submitted', { actor: 'buyer', userId: buyerId });
      await transitionOrder(tx, id, 'in_review', { actor: 'expert', userId: w.expertId });
      await transitionOrder(tx, id, 'feedback_completed', { actor: 'expert', userId: w.expertId });
    });
    return id;
  }

  it('리뷰는 확정 뒤 한 번, 공개 목록 · 평균에 반영', async () => {
    const id = await delivered();
    expect((await w.call('POST', `/orders/${id}/review`, 'buyer1', { stars: 5 })).status).toBe(409);
    await w.call('POST', `/orders/${id}/complete`, 'buyer1', {});
    expect((await w.call('POST', `/orders/${id}/review`, 'buyer2', { stars: 5 })).status).toBe(404);
    expect((await w.call('POST', `/orders/${id}/review`, 'buyer1', { stars: 6 })).status).toBe(400);
    await w.db.query(`update users set display_name = '홍길동' where firebase_uid = 'buyer1'`);
    const r = await w.call('POST', `/orders/${id}/review`, 'buyer1', { stars: 4, tags: ['꼼꼼해요'], body: '좋았어요' });
    expect(r.status).toBe(201);
    expect((await w.call('POST', `/orders/${id}/review`, 'buyer1', { stars: 5 })).status).toBe(409);

    const id2 = await delivered('buyer2');
    await w.call('POST', `/orders/${id2}/complete`, 'buyer2', {});
    await w.call('POST', `/orders/${id2}/review`, 'buyer2', { stars: 5 });

    const pub = await w.json(await w.call('GET', `/experts/${w.expertId}/reviews`));
    expect(pub.summary).toEqual({ averageStars: 4.5, reviewCount: 2, completedCount: 2 });
    expect(pub.reviews.find((x: any) => x.orderId === id)).toMatchObject({ stars: 4, tags: ['꼼꼼해요'], body: '좋았어요', author: '홍**' });
    const order = await w.json(await w.call('GET', `/orders/${id}`, 'buyer1'));
    expect(order.order.review).toMatchObject({ stars: 4 });
    const n = await w.json(await w.call('GET', '/me/notifications', 'w-expert'));
    expect(n.notifications.map((x: any) => x.title)).toContain('새 리뷰가 달렸어요');

    // QA L-2: 관리자 숨김 → 공개 목록 · 평균에서 빠짐
    const list = await w.json(await w.call('GET', '/admin/reviews', 'w-admin'));
    const target = list.reviews.find((x: any) => x.orderId === id);
    expect((await w.call('PATCH', `/admin/reviews/${target.id}`, 'buyer1', { isHidden: true })).status).toBe(403);
    expect((await w.call('PATCH', `/admin/reviews/${target.id}`, 'w-admin', { isHidden: true })).status).toBe(400);
    expect((await w.call('PATCH', `/admin/reviews/${target.id}`, 'w-admin', { isHidden: true, reason: '욕설 · 인신공격' })).status).toBe(200);
    expect((await w.json(await w.call('GET', `/experts/${w.expertId}/reviews`))).summary).toMatchObject({ averageStars: 5, reviewCount: 1 });
  });

  it('추가 질문: 도착 뒤 한 번, 선생님 답변(필기 이미지)과 수강생 보기', async () => {
    const ready = await w.orderReady('buyer1');
    expect((await w.call('POST', `/orders/${ready}/question`, 'buyer1', { question: '?' })).status).toBe(409);
    const id = await delivered();
    expect((await w.call('POST', `/orders/${id}/question`, 'buyer1', { question: '2마디 운지는요?' })).status).toBe(201);
    expect((await w.call('POST', `/orders/${id}/question`, 'buyer1', { question: '또' })).status).toBe(409);
    expect((await w.call('POST', `/orders/${id}/question/answer`, 'buyer1', { answer: 'x' })).status).toBe(404);
    const img = await w.upload('w-expert', { purpose: 'feedback_page', fileName: 'p.png', mimeType: 'image/png' });
    const a = await w.call('POST', `/orders/${id}/question/answer`, 'w-expert', { answer: '2-4-1로', fileId: img });
    expect(a.status).toBe(200);
    expect((await w.json(a)).question).toMatchObject({ question: '2마디 운지는요?', answer: '2-4-1로', answerFileId: img });
    expect((await w.call('POST', `/orders/${id}/question/answer`, 'w-expert', { answer: '또' })).status).toBe(409);
    expect((await w.call('GET', `/media/${img}/access`, 'buyer1')).status).toBe(200);
    expect((await w.call('GET', `/media/${img}/access`, 'buyer2')).status).toBe(404);
  });

  it('추가 질문 기간(정책값)이 지나면 막고, 정책값이 없으면 기한 없이 받는다', async () => {
    const id = await delivered();
    await w.db.query(`update orders set delivered_at = now() - interval '8 days' where id = $1`, [id]);
    await w.db.query(`insert into app_settings (key, value) values ('order_followup_days', '7')`);
    expect((await w.call('POST', `/orders/${id}/question`, 'buyer1', { question: '늦었나요' })).status).toBe(409);
    await w.db.query(`delete from app_settings where key = 'order_followup_days'`);
    expect((await w.call('POST', `/orders/${id}/question`, 'buyer1', { question: '늦었나요' })).status).toBe(201);
  });
});
