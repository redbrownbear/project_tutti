// 채팅 안 결제 요청서(선생님이 보내고 수강생이 결제하면 주문이 된다).
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';
import { getOrderRow, insertOrder } from '../orders/service.js';
import { transitionOrder } from '../orders/orderStates.js';
import type { Order } from '../orders/service.js';
import { billsById, insertMessage, threadFor } from './service.js';
import type { ChatBill } from './service.js';

export type BillInput =
  | { kind: 'lesson'; serviceId: string; mode: 'online' | 'offline'; startsAt: string }
  | { kind: 'crit'; serviceId: string; minutes: number; piece?: string | undefined };

/** 선생님 결제 요청. 금액은 서버가 상품에서 계산한다(레슨: 방식 가격, 코멘트: 기본가 + 기준 분을 넘은 분 × 1분당 금액). */
export async function createBill(db: Db, expertId: string, threadId: string, input: BillInput): Promise<ChatBill> {
  const billId = await db.transaction(async (tx) => {
    const t = await threadFor(tx, expertId, threadId);
    if (t.role !== 'expert') throw new ApiError(403, 'forbidden', '결제 요청은 선생님만 보낼 수 있어요.');
    const svc = (
      await tx.query<{ kind: string; price_krw: string; per_minute_krw: number | null; lesson_options: { online?: { priceKrw: number }; offline?: { priceKrw: number } } | null }>(
        `select kind, price_krw::text, per_minute_krw, lesson_options from expert_services where id = $1 and expert_id = $2 and status = 'active'`,
        [input.serviceId, expertId],
      )
    ).rows[0];
    if (!svc || svc.kind !== input.kind) throw new ApiError(404, 'not_found', '판매 중인 상품을 골라 주세요.');
    let amount: number;
    if (input.kind === 'lesson') {
      const opt = svc.lesson_options?.[input.mode];
      if (!opt) throw new ApiError(400, 'validation', '이 상품에 없는 레슨 방식이에요.');
      if (!(Date.parse(input.startsAt) > Date.now())) throw new ApiError(400, 'validation', '앞으로의 시간을 골라 주세요.');
      amount = opt.priceKrw;
    } else {
      const inc = await getSetting<number>(tx, 'crit_included_minutes');
      const extraMin = svc.per_minute_krw && typeof inc === 'number' ? Math.max(0, input.minutes - inc) : 0;
      amount = Number(svc.price_krw) + extraMin * (svc.per_minute_krw ?? 0);
    }
    const id = (
      await tx.query<{ id: string }>(
        `insert into chat_bills (thread_id, service_id, kind, mode, starts_at, minutes, piece, amount_krw) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [
          threadId,
          input.serviceId,
          input.kind,
          input.kind === 'lesson' ? input.mode : null,
          input.kind === 'lesson' ? input.startsAt : null,
          input.kind === 'crit' ? input.minutes : null,
          input.kind === 'crit' ? (input.piece ?? null) : null,
          amount,
        ],
      )
    ).rows[0]!.id;
    await insertMessage(tx, threadId, { senderId: expertId, kind: 'bill', billId: id });
    await notify(tx, t.buyer_id, { kind: 'order', title: '선생님이 결제 요청을 보냈어요', body: null, link: `#/chat/${threadId}` });
    return id;
  });
  return (await billsById(db, [billId])).get(billId)!;
}

export async function cancelBill(db: Db, expertId: string, billId: string): Promise<void> {
  const r = await db.query(
    `update chat_bills b set status = 'cancelled' from chat_threads t
      where b.id = $1 and t.id = b.thread_id and t.expert_id = $2 and b.status = 'open' and b.order_id is null returning b.id`,
    [billId, expertId],
  );
  if (!r.rows.length) throw new ApiError(409, 'chat.bill_closed', '취소할 수 있는 결제 요청이 아니에요.');
}

/**
 * 수강생이 결제 요청으로 주문을 만든다(결제 대기). 이미 만든 주문이 결제 전이면 그 주문을 돌려준다.
 * 결제 요청을 잠그고 한 트랜잭션에서 만들어, 두 번 눌러도 주문이 하나만 생긴다.
 * 금액은 선생님이 보낸 요청 금액 그대로(그 사이 상품 가격이 바뀌어도).
 * 레슨: 선생님이 정한 시간이라 확정된 예약으로, 코멘트: 정한 길이 금액 그대로(영상 길이로 다시 매기지 않는다).
 */
export async function orderFromBill(db: Db, buyerId: string, billId: string): Promise<Order> {
  const orderId = await db.transaction(async (tx) => {
    const b = (
      await tx.query<{ buyer_id: string; kind: 'lesson' | 'crit'; service_id: string; mode: 'online' | 'offline' | null; starts_at: string | null; minutes: number | null; piece: string | null; amount_krw: string; status: string; order_id: string | null; order_status: string | null }>(
        `select t.buyer_id, b.kind, b.service_id, b.mode, b.starts_at::text, b.minutes, b.piece, b.amount_krw::text, b.status, b.order_id,
                (select o.status from orders o where o.id = b.order_id) as order_status
           from chat_bills b join chat_threads t on t.id = b.thread_id where b.id = $1 for update of b`,
        [billId],
      )
    ).rows[0];
    if (!b || b.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '결제 요청이 없어요.');
    if (b.order_id && b.order_status === 'pending_payment') return b.order_id;
    if (b.status !== 'open') throw new ApiError(409, 'chat.bill_closed', '이미 결제했거나 취소된 결제 요청이에요.');
    const id = await insertOrder(
      tx,
      buyerId,
      b.service_id,
      b.kind === 'lesson' ? { mode: b.mode!, startsAt: new Date(b.starts_at!).toISOString(), lateAck: true } : undefined,
    );
    if (b.kind === 'lesson') {
      // 선생님이 정한 시간이라 확정. 무료 취소 기한 밖이면 '환불 불가 확인'은 지운다(일반 무료 취소 규칙 그대로)
      const hours = await getSetting<number>(tx, 'lesson_free_cancel_hours');
      await tx.query(
        `update lesson_bookings set confirmed_at = now(), respond_by = null,
            late_ack_at = case when $2::numeric is not null and starts_at - now() >= make_interval(secs => $2::numeric) then null else late_ack_at end
          where order_id = $1`,
        [id, typeof hours === 'number' ? Math.round(hours * 3600) : null],
      );
      // 먼저 결제가 꺼져 있어도(선생님 확정 → 결제) 이미 선생님이 정한 시간이니 바로 결제 대기로
      const st = (await tx.query<{ status: string }>('select status from orders where id = $1', [id])).rows[0]!.status;
      if (st === 'awaiting_confirmation') {
        await transitionOrder(tx, id, 'pending_payment', { actor: 'expert', userId: null, reason: '선생님 결제 요청' });
      }
    }
    // 요청 금액으로 고정. 코멘트는 1분당 금액을 빼 두어 결제 전 영상 길이 확인 · 재계산을 하지 않는다
    await tx.query(
      `update orders set amount_krw = $2, chat_bill_id = $5,
          service_snapshot = case when $6 = 'crit'
            then (service_snapshot - 'perMinuteKrw') || jsonb_build_object('chatBill', jsonb_build_object('minutes', $3::int, 'piece', $4::text))
            else service_snapshot end
        where id = $1`,
      [id, b.amount_krw, b.minutes, b.piece, billId, b.kind],
    );
    await tx.query('update chat_bills set order_id = $2 where id = $1', [billId, id]);
    return id;
  });
  return (await getOrderRow(db, orderId))!;
}
