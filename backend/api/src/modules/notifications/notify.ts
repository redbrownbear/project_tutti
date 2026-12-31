// 알림함에 넣는 알림. 주문 상태가 바뀔 때(transitionOrder) 같은 트랜잭션에서 남긴다 — 상태 변경이 되돌려지면 알림도 없다.
// 푸시(push/service.ts)와 알림톡 · 문자(texts/service.ts)는 예약 작업 /jobs/push가 이 표를 읽어 보낸다.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { OrderStatus } from '../orders/orderStates.js';
import type { TextEvent } from '../texts/events.js';

/** event가 있으면 알림톡 · 문자로도 보낸다(texts/events.ts) */
type Msg = { to: 'buyer' | 'expert'; title: string; event?: TextEvent; /** 결제 · 환불 알림(알림함의 「결제」 이름표) */ pay?: true };

const RESUBMITTED: Msg = { to: 'expert', title: '학생이 보완한 자료를 다시 보냈어요', event: 'order_resubmitted' };

/** 상태 → 누구에게 무슨 알림. from이 필요한 경우만 함수로. */
function messagesFor(from: OrderStatus, to: OrderStatus, o: { kind: string; pendingAccept: boolean; won: string; teacher: string | null }): Msg[] {
  const { kind, pendingAccept, won, teacher } = o;
  const lesson = kind === 'lesson';
  switch (to) {
    case 'paid':
      // 악보마켓: 결제되면 바로 판매가 끝나므로 올린 선생님에게도 알린다
      return kind === 'note'
        ? [
            { to: 'buyer', title: `${won} 결제가 완료됐어요`, pay: true },
            { to: 'expert', title: '악보가 판매됐어요', event: 'note_sold' },
          ]
        : [{ to: 'buyer', title: `${won} 결제가 완료됐어요`, pay: true }];
    case 'pending_payment':
      return from === 'awaiting_confirmation' ? [{ to: 'buyer', title: '선생님이 레슨 예약을 수락했어요. 결제해 주세요' }] : [];
    case 'scheduled':
      // 먼저 결제한 레슨(예약 요청에서 바로 결제)은 선생님 수락을 기다린다
      return from === 'paid' && kind === 'lesson' && pendingAccept
        ? [
            { to: 'buyer', title: '결제가 완료됐어요. 선생님의 수락을 기다리고 있어요' },
            { to: 'expert', title: '새 레슨 요청이 왔어요. 확정하거나 다른 시간을 제안해 주세요' },
          ]
        : [
            { to: 'buyer', title: '레슨이 확정됐어요' },
            { to: 'expert', title: '레슨 결제가 완료돼 예약이 확정됐어요' },
          ];
    // 수락한 뒤 자료를 다시 요청한 주문은 접수가 아니라 작성 중으로 돌아간다
    case 'in_review':
      return from === 'revision_requested' ? [RESUBMITTED] : [];
    case 'submitted':
      return from === 'revision_requested'
        ? [RESUBMITTED]
        : [{ to: 'expert', title: '새 코멘트 요청이 접수됐어요', event: 'order_new' }];
    case 'revision_requested':
      return [{ to: 'buyer', title: '선생님이 자료 보완을 요청했어요', event: 'materials_requested' }];
    case 'feedback_completed':
      return [{ to: 'buyer', title: teacher ? `${teacher} 선생님의 코멘트 노트가 도착했어요` : '코멘트 노트가 도착했어요', event: 'comment_arrived' }];
    case 'completed':
      if (lesson) return [{ to: 'buyer', title: '레슨이 완료 처리됐어요' }];
      if (kind === 'note') return [];
      // 자료 보완 요청에 학생이 기한 안에 다시 올리지 않음 → 코멘트 없이 정산 확정
      if (from === 'revision_requested')
        return [
          { to: 'buyer', title: '자료를 기한 안에 다시 올리지 않아 코멘트 없이 주문이 마무리됐어요' },
          { to: 'expert', title: '학생이 자료를 다시 올리지 않아 코멘트 없이 정산이 확정됐어요' },
        ];
      return [{ to: 'expert', title: '학생이 코멘트를 확인해 정산이 확정됐어요' }];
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
      return [{ to: 'buyer', title: '환불이 완료됐어요', event: 'refunded', pay: true }];
    default:
      return [];
  }
}

export async function notifyOrderTransition(tx: SqlExecutor, orderId: string, from: OrderStatus, to: OrderStatus) {
  const o = (
    await tx.query<{ buyer_id: string; expert_id: string; title: string | null; kind: string | null; amount_krw: string; teacher: string | null; piece: string | null; pending_accept: boolean }>(
      `select buyer_id, expert_id, service_snapshot->>'title' as title, service_snapshot->>'kind' as kind, amount_krw,
              service_snapshot->>'expertDisplayName' as teacher,
              (select nullif(concat_ws(' ', s.composer, s.piece_title), '') from submissions s where s.order_id = orders.id order by s.seq desc limit 1) as piece,
              exists (select 1 from lesson_bookings b where b.order_id = orders.id and b.confirmed_at is null) as pending_accept
         from orders where id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!o) return;
  const won = `${Number(o.amount_krw).toLocaleString('ko-KR')}원`;
  for (const m of messagesFor(from, to, { kind: o.kind ?? 'crit', pendingAccept: o.pending_accept, won, teacher: o.teacher })) {
    const buyer = m.to === 'buyer';
    await tx.query(`insert into notifications (user_id, kind, title, body, link, event) values ($1, $2, $3, $4, $5, $6)`, [
      buyer ? o.buyer_id : o.expert_id,
      m.pay ? 'pay' : 'order',
      m.title,
      // 학생에게는 신청한 곡, 선생님에게는 상품 이름(곡은 수락한 뒤에 본다)
      (buyer && o.piece) || o.title,
      `#/orders/${orderId}`,
      m.event ?? null,
    ]);
  }
}

/** 관리자 공지 등 한 사람에게 보내는 알림 */
export async function notify(tx: SqlExecutor, userId: string, n: { kind: 'order' | 'notice' | 'pay'; title: string; body?: string | null; link?: string | null; event?: TextEvent }) {
  await tx.query(`insert into notifications (user_id, kind, title, body, link, event) values ($1, $2, $3, $4, $5, $6)`, [
    userId,
    n.kind,
    n.title,
    n.body ?? null,
    n.link ?? null,
    n.event ?? null,
  ]);
}
