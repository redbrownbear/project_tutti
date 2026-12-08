import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { transitionOrder } from './orderStates.js';
import type { OrderStatus } from './orderStates.js';

export type ServiceSnapshot = {
  serviceId: string;
  title: string;
  description: string | null;
  mediaType: string;
  priceKrw: number;
  category: { id: string; slug: string; name: string };
  expertDisplayName: string | null;
};

export type Order = {
  id: string;
  buyerId: string;
  expertId: string;
  serviceId: string;
  service: ServiceSnapshot;
  amountKrw: number;
  status: OrderStatus;
  paidAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
};

export type OrderDetail = Order & {
  myRole: 'buyer' | 'expert';
  history: { from: OrderStatus | null; to: OrderStatus; at: string; byMe: boolean; reason: string | null }[];
};

type OrderRow = {
  id: string;
  buyer_id: string;
  expert_id: string;
  service_id: string;
  service_snapshot: ServiceSnapshot;
  amount_krw: string | number;
  status: OrderStatus;
  paid_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
};

const SELECT = `
  select id, buyer_id, expert_id, service_id, service_snapshot, amount_krw, status,
         paid_at::text, completed_at::text, cancelled_at::text, created_at::text
    from orders`;

function toOrder(r: OrderRow): Order {
  return {
    id: r.id,
    buyerId: r.buyer_id,
    expertId: r.expert_id,
    serviceId: r.service_id,
    service: r.service_snapshot,
    amountKrw: Number(r.amount_krw),
    status: r.status,
    paidAt: r.paid_at,
    completedAt: r.completed_at,
    cancelledAt: r.cancelled_at,
    createdAt: r.created_at,
  };
}

/**
 * 주문을 만든다. 금액은 클라이언트가 보낸 값이 아니라 지금 서비스 가격으로 서버가 정하고,
 * 그때의 서비스 내용을 사본으로 남긴다. 결제 전(pending_payment) 상태로 시작한다.
 */
export async function createOrder(db: Db, buyerId: string, serviceId: string): Promise<Order> {
  const id = await db.transaction(async (tx) => {
    const svc = (
      await tx.query<{
        expert_id: string;
        title: string;
        description: string | null;
        media_type: string;
        price_krw: string | number;
        category_id: string;
        category_slug: string;
        category_name: string;
        display_name: string | null;
      }>(
        `select s.expert_id, s.title, s.description, s.media_type, s.price_krw,
                c.id as category_id, c.slug as category_slug, c.name as category_name, u.display_name
           from expert_services s
           join expert_profiles p on p.user_id = s.expert_id
           join users u on u.id = s.expert_id
           join categories c on c.id = s.category_id
          where s.id = $1 and s.status = 'active' and p.status = 'approved' and u.status = 'active'`,
        [serviceId],
      )
    ).rows[0];
    if (!svc) throw new ApiError(404, 'not_found', '주문할 수 있는 서비스가 아니에요.');
    if (svc.expert_id === buyerId) throw new ApiError(400, 'order.own_service', '내 서비스는 주문할 수 없어요.');

    const priceKrw = Number(svc.price_krw);
    const snapshot: ServiceSnapshot = {
      serviceId,
      title: svc.title,
      description: svc.description,
      mediaType: svc.media_type,
      priceKrw,
      category: { id: svc.category_id, slug: svc.category_slug, name: svc.category_name },
      expertDisplayName: svc.display_name,
    };
    const row = (
      await tx.query<{ id: string }>(
        `insert into orders (buyer_id, expert_id, service_id, service_snapshot, amount_krw)
         values ($1, $2, $3, $4, $5) returning id`,
        [buyerId, svc.expert_id, serviceId, JSON.stringify(snapshot), priceKrw],
      )
    ).rows[0]!;
    await tx.query(
      `insert into order_status_history (order_id, from_status, to_status, actor_id) values ($1, null, 'pending_payment', $2)`,
      [row.id, buyerId],
    );
    return row.id;
  });
  return (await getOrderRow(db, id))!;
}

async function getOrderRow(db: SqlExecutor, id: string): Promise<Order | null> {
  const row = (await db.query<OrderRow>(`${SELECT} where id = $1`, [id])).rows[0];
  return row ? toOrder(row) : null;
}

/** 구매자나 전문가 본인에게만 보인다. 남의 주문은 있는지도 알려 주지 않게 null. */
export async function getOrderFor(db: SqlExecutor, userId: string, id: string): Promise<OrderDetail | null> {
  const order = await getOrderRow(db, id);
  if (!order || (order.buyerId !== userId && order.expertId !== userId)) return null;
  const { rows } = await db.query<{
    from_status: OrderStatus | null;
    to_status: OrderStatus;
    created_at: string;
    actor_id: string | null;
    reason: string | null;
  }>(
    `select from_status, to_status, created_at::text, actor_id, reason
       from order_status_history where order_id = $1 order by id`,
    [id],
  );
  return {
    ...order,
    myRole: order.buyerId === userId ? 'buyer' : 'expert',
    history: rows.map((h) => ({
      from: h.from_status,
      to: h.to_status,
      at: h.created_at,
      byMe: h.actor_id === userId,
      reason: h.reason,
    })),
  };
}

/** 내 주문(구매자로 또는 전문가로). 최신 먼저, 커서로 넘긴다. */
export async function listOrdersFor(
  db: SqlExecutor,
  userId: string,
  opts: {
    role: 'buyer' | 'expert';
    status?: OrderStatus | undefined;
    limit: number;
    cursor?: { createdAt: string; id: string } | undefined;
  },
): Promise<{ orders: Order[]; nextCursor: { createdAt: string; id: string } | null }> {
  const params: unknown[] = [userId, opts.limit + 1];
  const where = [opts.role === 'buyer' ? 'buyer_id = $1' : 'expert_id = $1'];
  if (opts.status) {
    params.push(opts.status);
    where.push(`status = $${params.length}`);
  }
  if (opts.cursor) {
    params.push(opts.cursor.createdAt, opts.cursor.id);
    where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  const { rows } = await db.query<OrderRow>(
    `${SELECT} where ${where.join(' and ')} order by created_at desc, id desc limit $2`,
    params,
  );
  const page = rows.slice(0, opts.limit).map(toOrder);
  const last = page[page.length - 1];
  return {
    orders: page,
    nextCursor: rows.length > opts.limit && last ? { createdAt: last.createdAt, id: last.id } : null,
  };
}

/**
 * 구매자가 주문을 취소한다. 지금은 결제 전 주문만 — 결제 뒤 취소 · 환불 조건은 정책 미정이라
 * 전이표에 넣지 않았다.
 */
export async function cancelOrder(db: Db, buyerId: string, id: string, reason?: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    const owner = (await tx.query<{ buyer_id: string }>('select buyer_id from orders where id = $1', [id])).rows[0];
    if (!owner || owner.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    await transitionOrder(tx, id, 'cancelled', { actor: 'buyer', userId: buyerId, reason });
  });
  return (await getOrderFor(db, buyerId, id))!;
}

/** 전문가가 제출물 검토를 시작한다(submitted → in_review). 이때부터 코멘트를 쓸 수 있다. */
export async function startReview(db: Db, expertId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, expertId, 'expert');
    await transitionOrder(tx, id, 'in_review', { actor: 'expert', userId: expertId });
  });
  return (await getOrderFor(db, expertId, id))!;
}

/** 전문가가 피드백을 마친다(in_review → feedback_completed). 남긴 코멘트가 하나도 없으면 막는다. */
export async function finishReview(db: Db, expertId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, expertId, 'expert');
    const count = (
      await tx.query<{ n: number }>(
        `select count(*)::int as n from comments c join submissions s on s.id = c.submission_id
          where s.order_id = $1 and c.deleted_at is null`,
        [id],
      )
    ).rows[0]!.n;
    if (count === 0) throw new ApiError(409, 'review.no_comments', '피드백을 하나 이상 남긴 뒤 완료할 수 있어요.');
    await transitionOrder(tx, id, 'feedback_completed', { actor: 'expert', userId: expertId });
  });
  return (await getOrderFor(db, expertId, id))!;
}

/** 구매자가 피드백을 확인하고 주문을 끝낸다(feedback_completed → completed). 자동 완료는 정책 미정. */
export async function completeOrder(db: Db, buyerId: string, id: string): Promise<OrderDetail> {
  await db.transaction(async (tx) => {
    await requireParty(tx, id, buyerId, 'buyer');
    await transitionOrder(tx, id, 'completed', { actor: 'buyer', userId: buyerId });
  });
  return (await getOrderFor(db, buyerId, id))!;
}

async function requireParty(tx: SqlExecutor, orderId: string, userId: string, as: 'buyer' | 'expert') {
  const row = (
    await tx.query<{ buyer_id: string; expert_id: string }>('select buyer_id, expert_id from orders where id = $1', [
      orderId,
    ])
  ).rows[0];
  const ok = row && (as === 'buyer' ? row.buyer_id === userId : row.expert_id === userId);
  if (!ok) throw new ApiError(404, 'not_found', '주문이 없어요.');
}
