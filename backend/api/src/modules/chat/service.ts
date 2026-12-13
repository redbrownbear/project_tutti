// 채팅(앱 v14 채팅 탭): 수강생 ↔ 선생님 1:1 대화방.
//  - 결제한 주문이 생기면 대화방이 열리고 주문 카드가 메시지로 들어간다(레슨: 수락 대기 → 확정 · 시간 변경 제안).
//  - 선생님은 결제 요청(다음 레슨 1회 · 코멘트 길이)을 보내고, 수강생은 그 요청으로 주문을 만들어 결제한다.
//    레슨 결제 요청은 선생님이 시간을 정해 보낸 것이라 결제하면 바로 확정이다.
//  - 4회 묶음 결제는 아직 없다(한 번 결제로 여러 레슨 · 부분 환불 규칙이 정해지지 않음).
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../me/notify.js';
import { getOrderRow, insertOrder } from '../orders/service.js';
import { transitionOrder } from '../orders/orderStates.js';
import type { Order } from '../orders/service.js';

export type ChatRole = 'buyer' | 'expert';

export type ChatThread = {
  id: string;
  role: ChatRole;
  other: { id: string; displayName: string | null };
  lastMessage: { kind: string; body: string | null; createdAt: string } | null;
  lastMessageAt: string;
  unread: number;
  /** 목록 칩: 가장 최근 레슨/코멘트 주문 상태 · 열린 결제 요청 */
  chip: 'awaiting_accept' | 'change_proposed' | 'confirmed' | 'bill_open' | null;
};

export type ChatOrderCard = {
  id: string;
  kind: string;
  title: string | null;
  status: string;
  amountKrw: number;
  lesson: {
    mode: string;
    startsAt: string;
    durationMin: number;
    confirmedAt: string | null;
    respondBy: string | null;
    openChange: { requestedBy: 'buyer' | 'expert'; proposedStartsAt: string | null; message: string | null } | null;
  } | null;
};

export type ChatBill = {
  id: string;
  kind: 'lesson' | 'crit';
  serviceId: string;
  serviceTitle: string;
  mode: 'online' | 'offline' | null;
  startsAt: string | null;
  minutes: number | null;
  piece: string | null;
  amountKrw: number;
  status: 'open' | 'paid' | 'cancelled';
  orderId: string | null;
};

export type ChatMessage = {
  id: string;
  senderId: string | null;
  kind: 'text' | 'order' | 'bill' | 'system';
  body: string | null;
  createdAt: string;
  order: ChatOrderCard | null;
  bill: ChatBill | null;
};

type ThreadRow = { id: string; buyer_id: string; expert_id: string };

async function threadFor(db: SqlExecutor, userId: string, threadId: string): Promise<ThreadRow & { role: ChatRole }> {
  const t = (await db.query<ThreadRow>('select id, buyer_id, expert_id from chat_threads where id = $1', [threadId])).rows[0];
  if (!t || (t.buyer_id !== userId && t.expert_id !== userId)) throw new ApiError(404, 'not_found', '대화방이 없어요.');
  return { ...t, role: t.buyer_id === userId ? 'buyer' : 'expert' };
}

/** 두 사람의 대화방(없으면 만든다). */
export async function ensureThread(tx: SqlExecutor, buyerId: string, expertId: string): Promise<string> {
  const r = await tx.query<{ id: string }>(
    `insert into chat_threads (buyer_id, expert_id) values ($1, $2)
     on conflict (buyer_id, expert_id) do update set buyer_id = excluded.buyer_id returning id`,
    [buyerId, expertId],
  );
  return r.rows[0]!.id;
}

async function insertMessage(
  tx: SqlExecutor,
  threadId: string,
  m: { senderId: string | null; kind: ChatMessage['kind']; body?: string | null; orderId?: string | null; billId?: string | null },
): Promise<string> {
  const id = (
    await tx.query<{ id: string }>(
      `insert into chat_messages (thread_id, sender_id, kind, body, order_id, bill_id) values ($1, $2, $3, $4, $5, $6) returning id`,
      [threadId, m.senderId, m.kind, m.body ?? null, m.orderId ?? null, m.billId ?? null],
    )
  ).rows[0]!.id;
  // 보낸 사람은 읽은 것으로
  await tx.query(
    `update chat_threads set last_message_at = now(),
        buyer_read_at = case when buyer_id = $2 then now() else buyer_read_at end,
        expert_read_at = case when expert_id = $2 then now() else expert_read_at end
      where id = $1`,
    [threadId, m.senderId],
  );
  return id;
}

/** 결제가 끝난 주문: 대화방을 열고 주문 카드를 넣는다(코멘트 노트 구매는 제외). */
export async function postOrderToChat(tx: SqlExecutor, orderId: string): Promise<void> {
  const o = (
    await tx.query<{ buyer_id: string; expert_id: string; kind: string | null; chat_bill_id: string | null }>(
      `select buyer_id, expert_id, service_snapshot->>'kind' as kind, chat_bill_id from orders where id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!o || o.kind === 'note' || o.buyer_id === o.expert_id) return;
  const threadId = await ensureThread(tx, o.buyer_id, o.expert_id);
  if (o.chat_bill_id) {
    await tx.query(`update chat_bills set status = 'paid' where id = $1`, [o.chat_bill_id]);
    await insertMessage(tx, threadId, { senderId: null, kind: 'system', body: '결제 요청이 결제됐어요.', orderId });
    return;
  }
  await insertMessage(tx, threadId, { senderId: null, kind: 'order', orderId });
}

/** 주문에 딸린 안내(레슨 확정 · 시간 변경 제안 등). 대화방이 없으면 아무것도 안 한다. */
export async function postOrderSystemMessage(tx: SqlExecutor, orderId: string, body: string): Promise<void> {
  const t = (
    await tx.query<{ id: string }>(
      `select t.id from chat_threads t join orders o on o.buyer_id = t.buyer_id and o.expert_id = t.expert_id where o.id = $1`,
      [orderId],
    )
  ).rows[0];
  if (t) await insertMessage(tx, t.id, { senderId: null, kind: 'system', body, orderId });
}

/** 내 대화방 목록(threadId를 주면 그 방 하나만) */
export async function listThreads(db: SqlExecutor, userId: string, threadId?: string): Promise<ChatThread[]> {
  const rows = (
    await db.query<{
      id: string;
      buyer_id: string;
      expert_id: string;
      other_name: string | null;
      last_message_at: string;
      last_kind: string | null;
      last_body: string | null;
      last_at: string | null;
      unread: number;
      chip: ChatThread['chip'];
    }>(
      `select t.id, t.buyer_id, t.expert_id, u.display_name as other_name, t.last_message_at::text,
              lm.kind as last_kind, lm.body as last_body, lm.created_at::text as last_at,
              (select count(*) from chat_messages m where m.thread_id = t.id and m.sender_id is distinct from $1
                 and m.created_at > coalesce(case when t.buyer_id = $1 then t.buyer_read_at else t.expert_read_at end, '-infinity'))::int as unread,
              case
                when exists (select 1 from chat_bills b where b.thread_id = t.id and b.status = 'open') then 'bill_open'
                when exists (select 1 from orders o join lesson_bookings lb on lb.order_id = o.id
                              join lesson_change_requests r on r.order_id = o.id and r.status = 'open'
                             where o.buyer_id = t.buyer_id and o.expert_id = t.expert_id and o.status = 'scheduled') then 'change_proposed'
                when exists (select 1 from orders o join lesson_bookings lb on lb.order_id = o.id
                             where o.buyer_id = t.buyer_id and o.expert_id = t.expert_id and o.status = 'scheduled' and lb.confirmed_at is null) then 'awaiting_accept'
                when exists (select 1 from orders o join lesson_bookings lb on lb.order_id = o.id
                             where o.buyer_id = t.buyer_id and o.expert_id = t.expert_id and o.status = 'scheduled' and lb.starts_at > now()) then 'confirmed'
              end as chip
         from chat_threads t
         join users u on u.id = case when t.buyer_id = $1 then t.expert_id else t.buyer_id end
         left join lateral (select kind, body, created_at from chat_messages m where m.thread_id = t.id order by created_at desc limit 1) lm on true
        where (t.buyer_id = $1 or t.expert_id = $1) and ($2::uuid is null or t.id = $2)
        order by t.last_message_at desc limit 200`,
      [userId, threadId ?? null],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    role: r.buyer_id === userId ? 'buyer' : 'expert',
    other: { id: r.buyer_id === userId ? r.expert_id : r.buyer_id, displayName: r.other_name },
    lastMessage: r.last_kind ? { kind: r.last_kind, body: r.last_body, createdAt: r.last_at! } : null,
    lastMessageAt: r.last_message_at,
    unread: r.unread,
    chip: r.chip,
  }));
}

/** 내 결제 주문이 있는 상대와 대화방을 연다(주문 없이는 못 연다 — 결제 뒤에 열리는 채팅). */
export async function openThread(db: Db, userId: string, otherId: string): Promise<string> {
  const pair = (
    await db.query<{ buyer_id: string; expert_id: string }>(
      `select buyer_id, expert_id from orders
        where ((buyer_id = $1 and expert_id = $2) or (buyer_id = $2 and expert_id = $1))
          and status not in ('awaiting_confirmation', 'pending_payment', 'cancelled')
          and coalesce(service_snapshot->>'kind', 'crit') <> 'note'
        order by created_at desc limit 1`,
      [userId, otherId],
    )
  ).rows[0];
  if (!pair) throw new ApiError(409, 'chat.no_order', '결제한 레슨이나 코멘트가 있어야 대화할 수 있어요.');
  return ensureThread(db, pair.buyer_id, pair.expert_id);
}

export async function listMessages(db: Db, userId: string, threadId: string, after?: string): Promise<{ thread: ChatThread; messages: ChatMessage[] }> {
  await threadFor(db, userId, threadId);
  const rows = (
    await db.query<{
      id: string;
      sender_id: string | null;
      kind: ChatMessage['kind'];
      body: string | null;
      created_at: string;
      order_id: string | null;
      bill_id: string | null;
    }>(
      `select id, sender_id, kind, body, created_at::text, order_id, bill_id from chat_messages
        where thread_id = $1 and ($2::timestamptz is null or created_at > $2) order by created_at, id limit 500`,
      [threadId, after ?? null],
    )
  ).rows;
  const orderIds = [...new Set(rows.filter((r) => r.kind === 'order' && r.order_id).map((r) => r.order_id!))];
  const billIds = [...new Set(rows.map((r) => r.bill_id).filter((x): x is string => !!x))];
  const orders = await orderCards(db, orderIds);
  const bills = await billsById(db, billIds);
  const thread = (await listThreads(db, userId, threadId))[0]!;
  return {
    thread,
    messages: rows.map((r) => ({
      id: r.id,
      senderId: r.sender_id,
      kind: r.kind,
      body: r.body,
      createdAt: r.created_at,
      order: r.kind === 'order' && r.order_id ? (orders.get(r.order_id) ?? null) : null,
      bill: r.bill_id ? (bills.get(r.bill_id) ?? null) : null,
    })),
  };
}

async function orderCards(db: SqlExecutor, ids: string[]): Promise<Map<string, ChatOrderCard>> {
  if (!ids.length) return new Map();
  const rows = (
    await db.query<{
      id: string;
      kind: string;
      title: string | null;
      status: string;
      amount_krw: string;
      mode: string | null;
      starts_at: string | null;
      duration_min: number | null;
      confirmed_at: string | null;
      respond_by: string | null;
      ch_by: 'buyer' | 'expert' | null;
      ch_to: string | null;
      ch_msg: string | null;
    }>(
      `select o.id, coalesce(o.service_snapshot->>'kind', 'crit') as kind, o.service_snapshot->>'title' as title, o.status, o.amount_krw::text,
              b.mode, b.starts_at::text, b.duration_min, b.confirmed_at::text, b.respond_by::text,
              r.requested_by as ch_by, r.proposed_starts_at::text as ch_to, r.message as ch_msg
         from orders o
         left join lesson_bookings b on b.order_id = o.id
         left join lesson_change_requests r on r.order_id = o.id and r.status = 'open'
        where o.id = any($1::uuid[])`,
      [ids],
    )
  ).rows;
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        kind: r.kind,
        title: r.title,
        status: r.status,
        amountKrw: Number(r.amount_krw),
        lesson: r.mode
          ? {
              mode: r.mode,
              startsAt: r.starts_at!,
              durationMin: r.duration_min!,
              confirmedAt: r.confirmed_at,
              respondBy: r.respond_by,
              openChange: r.ch_by ? { requestedBy: r.ch_by, proposedStartsAt: r.ch_to, message: r.ch_msg } : null,
            }
          : null,
      },
    ]),
  );
}

async function billsById(db: SqlExecutor, ids: string[]): Promise<Map<string, ChatBill>> {
  if (!ids.length) return new Map();
  const rows = (
    await db.query<{
      id: string;
      kind: 'lesson' | 'crit';
      service_id: string;
      service_title: string;
      mode: 'online' | 'offline' | null;
      starts_at: string | null;
      minutes: number | null;
      piece: string | null;
      amount_krw: string;
      status: ChatBill['status'];
      order_id: string | null;
    }>(
      `select b.id, b.kind, b.service_id, s.title as service_title, b.mode, b.starts_at::text, b.minutes, b.piece, b.amount_krw::text, b.status, b.order_id
         from chat_bills b join expert_services s on s.id = b.service_id where b.id = any($1::uuid[])`,
      [ids],
    )
  ).rows;
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        kind: r.kind,
        serviceId: r.service_id,
        serviceTitle: r.service_title,
        mode: r.mode,
        startsAt: r.starts_at,
        minutes: r.minutes,
        piece: r.piece,
        amountKrw: Number(r.amount_krw),
        status: r.status,
        orderId: r.order_id,
      },
    ]),
  );
}

export async function sendText(db: Db, userId: string, threadId: string, body: string): Promise<void> {
  await db.transaction(async (tx) => {
    const t = await threadFor(tx, userId, threadId);
    await insertMessage(tx, threadId, { senderId: userId, kind: 'text', body });
    const to = t.role === 'buyer' ? t.expert_id : t.buyer_id;
    await notify(tx, to, { kind: 'order', title: '새 메시지가 왔어요', body: body.slice(0, 60), link: `#/chat/${threadId}` });
  });
}

export async function markRead(db: Db, userId: string, threadId: string): Promise<void> {
  const t = await threadFor(db, userId, threadId);
  await db.query(`update chat_threads set ${t.role === 'buyer' ? 'buyer_read_at' : 'expert_read_at'} = now() where id = $1`, [threadId]);
}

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
