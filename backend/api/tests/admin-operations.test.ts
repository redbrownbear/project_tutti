import { beforeEach, describe, expect, it } from 'vitest';
import { TossError } from '../src/modules/payments/toss.js';
import { fakeToss, makeWorld } from './fixtures.js';
import type { World } from './fixtures.js';

describe('관리자 회원 · 주문 · 결제', () => {
  let w: World;
  let t: ReturnType<typeof fakeToss>;
  beforeEach(async () => {
    t = fakeToss();
    w = await makeWorld({ payments: { toss: t.toss, clientKey: 'test_ck_x' } });
  });

  /** 결제까지 마친 주문(제출 대기) */
  async function paidOrder(buyer = 'buyer1', key = 'pk_1') {
    const orderId = (await w.json(await w.call('POST', '/orders', buyer, { serviceId: w.services.audio }))).order.id as string;
    const { providerOrderId } = (await w.json(await w.call('POST', '/payments/prepare', buyer, { orderId }))).payment;
    const res = await w.call('POST', '/payments/confirm', buyer, { paymentKey: key, orderId: providerOrderId, amount: 30000 });
    expect(res.status).toBe(200);
    return orderId;
  }

  it('관리자가 아니면 403', async () => {
    for (const p of ['/admin/users', '/admin/orders', '/admin/payments']) {
      expect((await w.call('GET', p, 'buyer1')).status).toBe(403);
    }
  });

  describe('회원', () => {
    it('이름 · 이메일 · id로 찾고, 역할 · 상태로 거른다', async () => {
      await w.userId('kakao:111');
      const buyerId = await w.userId('buyer1');
      await w.db.query(`update users set display_name = '홍길동', email = 'hong@example.com' where id = $1`, [buyerId]);
      await paidOrder();

      const byName = await w.json(await w.call('GET', '/admin/users?q=길동', 'w-admin'));
      expect(byName.users).toHaveLength(1);
      expect(byName.users[0]).toMatchObject({ id: buyerId, status: 'active', roles: ['user'], buyerOrders: 1 });
      const byMail = await w.json(await w.call('GET', '/admin/users?q=HONG@', 'w-admin'));
      expect(byMail.users.map((u: any) => u.id)).toEqual([buyerId]);
      const byId = await w.json(await w.call('GET', `/admin/users?q=${buyerId}`, 'w-admin'));
      expect(byId.users.map((u: any) => u.id)).toEqual([buyerId]);
      // % 는 글자 그대로 찾는다
      expect((await w.json(await w.call('GET', '/admin/users?q=%25', 'w-admin'))).users).toEqual([]);

      const experts = await w.json(await w.call('GET', '/admin/users?role=expert', 'w-admin'));
      expect(experts.users.map((u: any) => u.id)).toEqual([w.expertId]);
      expect(experts.users[0].expertStatus).toBe('approved');
      const all = await w.json(await w.call('GET', '/admin/users', 'w-admin'));
      expect(all.users.find((u: any) => u.provider === 'kakao')).toBeTruthy();
      // 회원 목록(학생 탭)은 관리자 계정을 뺀다
      const members = await w.json(await w.call('GET', '/admin/users?noAdmin=1', 'w-admin'));
      expect(all.users.some((u: any) => u.roles.includes('admin'))).toBe(true);
      expect(members.users.some((u: any) => u.roles.includes('admin'))).toBe(false);
      expect(members.users.length).toBe(all.users.filter((u: any) => !u.roles.includes('admin')).length);
      // 가입 방법으로 거르기: 카카오 / 그 밖(Google · 이메일)
      const kakao = await w.json(await w.call('GET', '/admin/users?provider=kakao', 'w-admin'));
      expect(kakao.users.length).toBeGreaterThan(0);
      expect(kakao.users.every((u: any) => u.provider === 'kakao')).toBe(true);
      const rest = await w.json(await w.call('GET', '/admin/users?provider=firebase', 'w-admin'));
      expect(rest.users.length).toBe(all.users.length - kakao.users.length);
      expect(rest.users.every((u: any) => u.provider === 'firebase')).toBe(true);

      for (const q of ['role=boss', 'status=gone', 'limit=0', 'cursor=bad']) {
        expect((await w.call('GET', `/admin/users?${q}`, 'w-admin')).status).toBe(400);
      }
    });

    it('커서로 다음 쪽을 읽는다', async () => {
      for (const u of ['p1', 'p2', 'p3']) await w.userId(u);
      const first = await w.json(await w.call('GET', '/admin/users?limit=2', 'w-admin'));
      expect(first.users).toHaveLength(2);
      const second = await w.json(await w.call('GET', `/admin/users?limit=2&cursor=${first.nextCursor}`, 'w-admin'));
      const ids = [...first.users, ...second.users].map((u: any) => u.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('상세에 최근 주문, 정지 · 해제와 기록', async () => {
      const buyerId = await w.userId('buyer1');
      const orderId = await paidOrder();
      const detail = await w.json(await w.call('GET', `/admin/users/${buyerId}`, 'w-admin'));
      expect(detail.user.recentOrders).toMatchObject([{ id: orderId, as: 'buyer', amountKrw: 30000 }]);
      expect((await w.call('GET', '/admin/users/not-a-uuid', 'w-admin')).status).toBe(404);

      expect((await w.call('POST', `/admin/users/${buyerId}/suspend`, 'w-admin', {})).status).toBe(400);
      const s = await w.call('POST', `/admin/users/${buyerId}/suspend`, 'w-admin', { reason: '결제 도용 의심' });
      expect(s.status).toBe(200);
      expect((await w.json(s)).user).toMatchObject({ status: 'suspended', statusLog: [{ action: 'user.suspend', reason: '결제 도용 의심' }] });
      // 정지된 회원은 바로 막힌다
      expect((await w.call('GET', '/auth/me', 'buyer1')).status).toBe(403);
      expect((await w.call('POST', `/admin/users/${buyerId}/suspend`, 'w-admin', { reason: '또' })).status).toBe(409);

      const a = await w.call('POST', `/admin/users/${buyerId}/activate`, 'w-admin', {});
      expect((await w.json(a)).user.status).toBe('active');
      expect((await w.call('GET', '/auth/me', 'buyer1')).status).toBe(200);
    });

    it('관리자 계정은 정지할 수 없다', async () => {
      const res = await w.call('POST', `/admin/users/${w.adminId}/suspend`, 'w-admin', { reason: 'x' });
      expect(res.status).toBe(409);
      expect((await w.json(res)).error.code).toBe('user.is_admin');
    });
  });

  describe('주문', () => {
    it('상품명 · 사람으로 찾고 상태 · 유형으로 거른다', async () => {
      const a = await paidOrder('buyer1', 'pk_a');
      const b = (await w.json(await w.call('POST', '/orders', 'buyer2', { serviceId: w.services.video }))).order.id;
      const list = await w.json(await w.call('GET', '/admin/orders', 'w-admin'));
      expect(list.orders.map((o: any) => o.id)).toEqual([b, a]);
      expect(list.orders[1]).toMatchObject({ kind: 'crit', title: 'audio 피드백', amountKrw: 30000, status: 'waiting_submission' });
      expect(list.orders[1].expert.displayName).toBe('김코치');

      expect((await w.json(await w.call('GET', '/admin/orders?q=video', 'w-admin'))).orders.map((o: any) => o.id)).toEqual([b]);
      expect((await w.json(await w.call('GET', '/admin/orders?q=김코치', 'w-admin'))).orders).toHaveLength(2);
      expect((await w.json(await w.call('GET', `/admin/orders?q=${a}`, 'w-admin'))).orders.map((o: any) => o.id)).toEqual([a]);
      expect(
        (await w.json(await w.call('GET', '/admin/orders?status=pending_payment', 'w-admin'))).orders.map((o: any) => o.id),
      ).toEqual([b]);
      expect((await w.json(await w.call('GET', '/admin/orders?kind=lesson', 'w-admin'))).orders).toEqual([]);
      // 마감 지난 코멘트: 접수 · 작성 중이고 due_at이 지난 주문만(대시보드 숫자와 같은 기준)
      expect((await w.json(await w.call('GET', '/admin/orders?overdue=1', 'w-admin'))).orders).toEqual([]);
      await w.db.query(`update orders set status = 'submitted', due_at = now() - interval '1 hour' where id = $1`, [a]);
      expect((await w.json(await w.call('GET', '/admin/orders?overdue=1', 'w-admin'))).orders.map((o: any) => o.id)).toEqual([a]);
      for (const q of ['status=shipped', 'kind=book', 'limit=99']) {
        expect((await w.call('GET', `/admin/orders?${q}`, 'w-admin')).status).toBe(400);
      }
    });

    it('상세: 상태 이력 · 결제', async () => {
      const id = await paidOrder();
      const { order } = await w.json(await w.call('GET', `/admin/orders/${id}`, 'w-admin'));
      expect(order.history.map((h: any) => h.to)).toEqual(['pending_payment', 'paid', 'waiting_submission']);
      expect(order.payments).toMatchObject([{ status: 'done', amountKrw: 30000, canceledKrw: 0 }]);
      expect(order.settlement).toBeNull();
      expect((await w.call('GET', '/admin/orders/00000000-0000-0000-0000-000000000000', 'w-admin')).status).toBe(404);
    });

    it('관리자 환불: 결제사 취소 · 환불 완료 · 작업 기록', async () => {
      const id = await paidOrder();
      expect((await w.call('POST', `/admin/orders/${id}/refund`, 'w-admin', {})).status).toBe(400);
      const res = await w.call('POST', `/admin/orders/${id}/refund`, 'w-admin', { reason: '수강생 요청' });
      expect(res.status).toBe(200);
      const body = await w.json(res);
      expect(body.status).toBe('refunded');
      expect(body.order.payments[0]).toMatchObject({ status: 'canceled', canceledKrw: 30000 });
      expect(body.order.history.find((h: any) => h.to === 'refund_requested')).toMatchObject({ reason: '수강생 요청' });
      const logs = await w.db.query(`select action from audit_logs where target_type = 'order' and target_id = $1`, [id]);
      expect(logs.rows).toEqual([{ action: 'order.refund' }]);
      // 이미 환불된 주문은 다시 못 한다
      expect((await w.call('POST', `/admin/orders/${id}/refund`, 'w-admin', { reason: '또' })).status).toBe(409);
    });

    it('결제 전 주문은 환불할 수 없고, 기록도 남지 않는다', async () => {
      const id = (await w.json(await w.call('POST', '/orders', 'buyer1', { serviceId: w.services.audio }))).order.id;
      expect((await w.call('POST', `/admin/orders/${id}/refund`, 'w-admin', { reason: 'x' })).status).toBe(409);
      expect((await w.db.query(`select 1 from audit_logs where target_id = $1`, [id])).rows).toEqual([]);
    });

    it('결제사 취소가 실패하면 환불 대기로 남고, 다시 시도할 수 있다', async () => {
      const id = await paidOrder();
      expect((await w.call('POST', `/admin/orders/${id}/retry-refund`, 'w-admin')).status).toBe(409);
      const orig = t.toss.cancel;
      t.toss.cancel = async () => {
        throw new TossError(500, 'PROVIDER_ERROR', '잠시 후');
      };
      const first = await w.json(await w.call('POST', `/admin/orders/${id}/refund`, 'w-admin', { reason: '분쟁' }));
      expect(first.status).toBe('refund_requested');
      const waiting = await w.json(await w.call('GET', '/admin/orders?status=refund_requested', 'w-admin'));
      expect(waiting.orders.map((o: any) => o.id)).toEqual([id]);
      t.toss.cancel = orig;
      const retry = await w.json(await w.call('POST', `/admin/orders/${id}/retry-refund`, 'w-admin'));
      expect(retry.status).toBe('refunded');
    });
  });

  describe('결제 내역', () => {
    it('최신 먼저, 상태로 거른다', async () => {
      const a = await paidOrder('buyer1', 'pk_a');
      const b = await paidOrder('buyer2', 'pk_b');
      await w.call('POST', `/admin/orders/${a}/refund`, 'w-admin', { reason: '환불' });
      const all = await w.json(await w.call('GET', '/admin/payments', 'w-admin'));
      expect(all.payments.map((p: any) => p.orderId)).toEqual([b, a]);
      expect(all.payments[0]).toMatchObject({ provider: 'toss', status: 'done', orderTitle: 'audio 피드백', orderStatus: 'waiting_submission' });
      const canceled = await w.json(await w.call('GET', '/admin/payments?status=canceled', 'w-admin'));
      expect(canceled.payments.map((p: any) => p.orderId)).toEqual([a]);
      expect((await w.call('GET', '/admin/payments?status=lost', 'w-admin')).status).toBe(400);
    });
  });
});
