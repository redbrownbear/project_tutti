// 알림함에 넣는 알림. 주문 상태가 바뀔 때(transitionOrder) 같은 트랜잭션에서 남긴다 — 상태 변경이 되돌려지면 알림도 없다.
// 브라우저 푸시 · 알림톡 발송은 아직 없다(설정만 저장). 발송을 붙일 때 이 표를 읽는다.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { OrderStatus } from '../orders/orderStates.js';

type Msg = { to: 'buyer' | 'expert'; title: string };

/** 상태 → 누구에게 무슨 알림. from이 필요한 경우만 함수로. */
function messagesFor(from: OrderStatus, to: OrderStatus, kind: string): Msg[] {
  const lesson = kind === 'lesson';
  switch (to) {
    case 'paid':
      return [{ to: 'buyer', title: '결제가 완료됐어요' }];
    case 'pending_payment':
      return from === 'awaiting_confirmation' ? [{ to: 'buyer', title: '선생님이 레슨 예약을 수락했어요. 결제해 주세요' }] : [];
    case 'scheduled':
      return [
        { to: 'buyer', title: '레슨이 확정됐어요' },
        { to: 'expert', title: '레슨 결제가 완료돼 예약이 확정됐어요' },
      ];
    case 'submitted':
      return [{ to: 'expert', title: from === 'revision_requested' ? '수강생이 보완한 자료를 다시 보냈어요' : '새 코멘트 요청이 접수됐어요' }];
    case 'revision_requested':
      return [{ to: 'buyer', title: '선생님이 자료 보완을 요청했어요' }];
    case 'feedback_completed':
      return [{ to: 'buyer', title: '코멘트가 도착했어요' }];
    case 'completed':
      return lesson ? [{ to: 'buyer', title: '레슨이 완료 처리됐어요' }] : kind === 'note' ? [] : [{ to: 'expert', title: '수강생이 코멘트를 확정했어요' }];
    case 'cancelled':
      return from === 'awaiting_confirmation'
        ? [
            { to: 'buyer', title: '레슨 예약이 취소됐어요' },
            { to: 'expert', title: '레슨 예약 요청이 취소됐어요' },
          ]
        : [];
    case 'refund_requested':
      return [{ to: 'expert', title: '주문이 환불 처리됐어요' }];
    case 'refunded':
      return [{ to: 'buyer', title: '환불이 완료됐어요' }];
    default:
      return [];
  }
}

export async function notifyOrderTransition(tx: SqlExecutor, orderId: string, from: OrderStatus, to: OrderStatus) {
  const o = (
    await tx.query<{ buyer_id: string; expert_id: string; title: string | null; kind: string | null }>(
      `select buyer_id, expert_id, service_snapshot->>'title' as title, service_snapshot->>'kind' as kind from orders where id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!o) return;
  for (const m of messagesFor(from, to, o.kind ?? 'crit')) {
    await tx.query(`insert into notifications (user_id, kind, title, body, link) values ($1, 'order', $2, $3, $4)`, [
      m.to === 'buyer' ? o.buyer_id : o.expert_id,
      m.title,
      o.title,
      `#/orders/${orderId}`,
    ]);
  }
}

/** 관리자 공지 등 한 사람에게 보내는 알림 */
export async function notify(tx: SqlExecutor, userId: string, n: { kind: 'order' | 'notice'; title: string; body?: string | null; link?: string | null }) {
  await tx.query(`insert into notifications (user_id, kind, title, body, link) values ($1, $2, $3, $4, $5)`, [
    userId,
    n.kind,
    n.title,
    n.body ?? null,
    n.link ?? null,
  ]);
}
