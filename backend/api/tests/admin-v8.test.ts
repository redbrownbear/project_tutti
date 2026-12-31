// 어드민 v8 조회 API — 권한 · 필터 · 합계 · 개인정보(경로 · 주소 안 나감).
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('어드민 v8 조회', () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld({ payments: { toss: fakeToss().toss, clientKey: 'test_ck_x' } });
  });
  const get = async (path: string) => {
    const r = await w.call('GET', path, 'w-admin');
    expect(r.status, path).toBe(200);
    return w.json(r);
  };
  async function paidOrder(buyer = 'buyer1', key = 'pk_1') {
    const orderId = (await w.json(await w.call('POST', '/orders', buyer, { serviceId: w.services.audio }))).order.id as string;
    const { providerOrderId } = (await w.json(await w.call('POST', '/payments/prepare', buyer, { orderId }))).payment;
    expect((await w.call('POST', '/payments/confirm', buyer, { paymentKey: key, orderId: providerOrderId, amount: 30000 })).status).toBe(200);
    return orderId;
  }
  const settle = async (orderId: string, status: string, at = '2026-11-15T03:00:00Z', isTest = false) => {
    await w.db.query(`insert into fee_policies (rate_bp, fixed_krw) select 0, 10000 where not exists (select 1 from fee_policies)`);
    await w.db.query(
      `insert into settlements (order_id, expert_id, fee_policy_id, gross_krw, fee_krw, net_krw, status, confirmed_at, is_test)
       select id, expert_id, (select id from fee_policies limit 1), 30000, 10000, 20000, $2, $3, $4 from orders where id = $1`,
      [orderId, status, at, isTest],
    );
  };

  it('관리자가 아니면 모두 막는다', async () => {
    for (const p of ['/admin/settlement-batches', '/admin/settlement-batches/2026-11', '/admin/stats/summary?from=2026-11-01&to=2026-11-30', '/admin/media', `/admin/experts/${w.expertId}/summary`]) {
      expect((await w.call('GET', p, 'buyer1')).status, p).toBe(403);
      expect((await w.call('GET', p, 'w-expert')).status, p).not.toBe(200);
    }
  });

  it('주문: 진행 중 · 임박 · 마감 빠른 순 · 주문번호 앞 여덟 자리', async () => {
    const a = await paidOrder('buyer1', 'pk_1');
    const b = await paidOrder('buyer2', 'pk_2');
    await w.db.query(`update orders set status = 'in_review', review_started_at = now(), due_at = now() + interval '3 hours' where id = $1`, [b]);
    await w.db.query(`update orders set status = 'submitted', due_at = now() + interval '3 days' where id = $1`, [a]);
    const ids = async (q: string) => (await get(`/admin/orders?${q}`)).orders.map((o: any) => o.id);
    expect(await ids('view=active&sort=due')).toEqual([b, a]);
    expect(await ids('view=urgent')).toEqual([b]);
    expect(await ids(`q=${a.slice(0, 8).toUpperCase()}`)).toEqual([a]);
    expect(await ids('view=extended')).toEqual([]);
    const page = await get('/admin/orders?sort=due&limit=1');
    expect(page.orders[0].id).toBe(b);
    expect((await get(`/admin/orders?sort=due&limit=1&offset=${page.nextCursor}`)).orders[0].id).toBe(a);
    // 옛 주문처럼 제출 · 점수 · 정산이 없어도 빈 값으로 온다
    expect(page.orders[0]).toMatchObject({ request: null, rating: null, fix: null, settlement: null, completedBy: null });
    // 응답 없이 끝난 단계 · 선생님 서류 수 · 분야의 장르
    expect(page.orders[0]).toMatchObject({ expired: null, noComment: false });
    await w.db.query(`insert into expert_no_responses (order_id, expert_id, stage) select id, expert_id, 'accept' from orders where id = $1`, [a]);
    await w.db.query(`update orders set status = 'refunded' where id = $1`, [a]);
    expect((await get('/admin/orders?sort=due')).orders.find((o: any) => o.id === a).expired).toBe('accept');
    await w.db.query(`update orders set status = 'submitted' where id = $1`, [a]);
    expect((await get('/admin/experts?status=approved')).experts[0].documents).toEqual({ total: expect.any(Number), verified: expect.any(Number) });
    for (const q of ['view=nope', 'sort=x', 'genre=x', 'category=1']) expect((await w.call('GET', `/admin/orders?${q}`, 'w-admin')).status, q).toBe(400);
    const d = await get(`/admin/orders/${a}`);
    expect(d.order.files).toEqual([]);
    const dash = await get('/admin/dashboard');
    expect(dash).toMatchObject({ activeCrit: 2, urgent: 1, disputes: 0 });
    expect(dash.urgentOrders.map((o: any) => o.id)).toEqual([b]);
  });

  it('운영팀 확인 중: 답 기한 지남 · 이견 · 처리 전 신고, 이력에는 누가 했는지', async () => {
    const id = await paidOrder();
    await w.db.query(`update orders set status = 'feedback_completed', delivered_at = now() where id = $1`, [id]);
    const state = async () => (await get(`/admin/orders/${id}`)).order;
    expect((await state()).opsReview).toBeNull();
    await w.db.query(
      `insert into comment_fix_requests (order_id, buyer_id, expert_id, reason_code, respond_by) select id, buyer_id, expert_id, 'position', now() - interval '1 hour' from orders where id = $1`,
      [id],
    );
    expect((await state()).opsReview).toBe('late');
    expect((await get('/admin/payments')).payments.find((p: any) => p.orderId === id)?.opsReview).toBe('late');
    expect((await get('/admin/fix-requests')).fixRequests[0]).toHaveProperty('pieceTitle');
    expect((await get('/admin/orders?view=ops')).orders.map((o: any) => o.id)).toEqual([id]);
    await w.db.query(`update comment_fix_requests set status = 'escalated', escalated_by = 'buyer' where order_id = $1`, [id]);
    expect((await state()).opsReview).toBe('dispute');
    // 기존 「처리 마침」으로 풀린다
    const fixId = (await state()).fixRequest.id;
    expect((await w.call('POST', `/admin/fix-requests/${fixId}/close`, 'w-admin', { note: '확인함' })).status).toBeLessThan(300);
    expect((await state()).opsReview).toBeNull();
    await w.db.query(`update orders set issue_reported_at = now() where id = $1`, [id]);
    await w.db.query(`insert into reports (reporter_id, target_type, target_id, reason) select buyer_id, 'order', id, '문제' from orders where id = $1`, [id]);
    expect((await state()).opsReview).toBe('issue');
    await w.db.query(`insert into order_status_history (order_id, from_status, to_status, actor_id) select id, 'submitted', 'in_review', expert_id from orders where id = $1`, [id]);
    expect((await state()).history.at(-1).role).toBe('expert');
  });

  it('결제: 유형 · 검색, 결제 원문은 내보내지 않는다', async () => {
    const id = await paidOrder();
    await w.db.query(`update payments set raw = '{"PCD_PAY_CARDNAME":"신한","PCD_PAY_CARDNUM":"12345678****8821","secret":"no"}'`);
    const { payments } = await get('/admin/payments?kind=crit');
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ orderId: id, kind: 'crit', method: '신한 ****8821' });
    expect(JSON.stringify(payments)).not.toContain('12345678');
    expect(payments[0].raw).toBeUndefined();
    expect((await get('/admin/payments?kind=note')).payments).toEqual([]);
  });

  it('정산 묶음: 한국 시간 확정 월로 묶고 취소 · 테스트는 뺀다', async () => {
    const [a, b, c, d] = [await paidOrder('buyer1', 'k1'), await paidOrder('buyer1', 'k2'), await paidOrder('buyer1', 'k3'), await paidOrder('buyer1', 'k4')];
    await settle(a, 'payable');
    await settle(b, 'held', '2026-11-30T16:00:00Z'); // 한국 시간 12월 1일
    await settle(c, 'cancelled');
    await settle(d, 'payable', '2026-11-15T03:00:00Z', true);
    const { batches } = await get('/admin/settlement-batches');
    expect(batches.map((x: any) => [x.month, x.count, x.netKrw, x.held])).toEqual([['2026-12', 1, 20000, 1], ['2026-11', 1, 20000, 0]]);
    const nov = await get('/admin/settlement-batches/2026-11');
    expect(nov.experts).toHaveLength(1);
    expect(nov.experts[0]).toMatchObject({ id: w.expertId, count: 1, grossKrw: 30000, feeKrw: 10000, netKrw: 20000 });
    expect(nov.kinds).toEqual([{ kind: 'crit', count: 1, grossKrw: 30000, feeKrw: 10000 }]);
    expect((await w.call('GET', '/admin/settlement-batches/2026-13', 'w-admin')).status).toBe(400);
    expect((await get('/admin/settlements?status=held')).settlements[0]).toHaveProperty('expertName');
    const s = await get('/admin/stats/summary?from=2026-11-01&to=2026-11-30');
    expect(s).toMatchObject({ feeKrw: 10000, avgReplyDays: null, expiredRate: null, reorderRate: null });
    expect((await w.call('GET', '/admin/stats/summary?from=2026-12-01&to=2026-11-01', 'w-admin')).status).toBe(400);
  });

  it('파일 목록은 저장 경로를 내보내지 않는다', async () => {
    const owner = await w.userId('buyer1');
    await w.db.query(
      `insert into media_files (owner_id, purpose, storage_path, file_type, mime_type, file_size, status, uploaded_at, expires_at)
       values ($1, 'submission', 'secret/path.mp4', 'video', 'video/mp4', 1000, 'uploaded', now(), now() - interval '1 day')`,
      [owner],
    );
    const r = await get('/admin/media?kind=video&expired=1');
    expect(r.files).toHaveLength(1);
    expect(r.usage).toEqual([{ kind: 'video', count: 1, bytes: 1000 }]);
    expect(r.expired).toBe(1);
    expect(JSON.stringify(r)).not.toContain('secret/path');
    expect((await w.call('GET', '/admin/media?kind=toString', 'w-admin')).status).toBe(400);
  });

  it('회원 결제액 · 신고 묶음 · 선생님 요약', async () => {
    const orderId = await paidOrder();
    const uid = await w.userId('buyer1');
    const u = (await get(`/admin/users/${uid}`)).user;
    expect(u).toMatchObject({ paidKrw: 30000, birthYear: null, guardianConsentAt: null, refunds: [], inquiries: [] });
    await w.db.query(`insert into reports (reporter_id, target_type, target_id, reason) values ($1, 'order', $2, '이미지 누락'), ($1, 'expert', $3, '허위 경력')`, [uid, orderId, w.expertId]);
    const dispute = (await get('/admin/reports?group=active&scope=dispute')).reports;
    expect(dispute).toHaveLength(1);
    expect(dispute[0].order.id).toBe(orderId);
    expect((await get('/admin/reports?group=active&scope=student')).reports.map((r: any) => r.targetType)).toEqual(['expert']);
    expect((await get('/admin/reports?group=done')).reports).toEqual([]);
    expect((await get('/admin/reports')).reports).toHaveLength(2);
    const s = await get(`/admin/experts/${w.expertId}/summary`);
    expect(s.metrics).toMatchObject({ stars: null, reviews: 0, netKrw: 0 });
    expect(s.services.length).toBeGreaterThan(0);
    expect((await get('/admin/notes?status=pending')).totals).toMatchObject({ salesCount: 0, salesKrw: 0 });
  });
});
