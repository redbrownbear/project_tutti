import { critPricing } from '../orders/critPricing.js';
import { createHash, randomBytes } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { transitionOrder } from '../orders/orderStates.js';
import type { OrderStatus } from '../orders/orderStates.js';
import { getSetting } from '../../lib/settings.js';
import { postOrderToChat } from '../chat/service.js';
import { TossError } from './toss.js';
import type { TossClient, TossPayment } from './toss.js';

export type PaymentDeps = {
  toss: TossClient;
  /** 결제창(위젯)을 여는 공개 키. 클라이언트에 그대로 내려준다 */
  clientKey: string;
};

export type PaymentStatus = 'ready' | 'done' | 'canceled' | 'partial_canceled' | 'failed';

export type PreparedPayment = {
  paymentId: string;
  /** 토스에 넘길 주문번호. 우리 주문 id와 따로 둔다(결제 시도마다 다를 수 있게) */
  providerOrderId: string;
  amountKrw: number;
  orderName: string;
  customerKey: string;
  clientKey: string;
};

type PaymentRow = {
  id: string;
  order_id: string;
  provider_order_id: string;
  payment_key: string | null;
  amount_krw: string | number;
  canceled_krw: string | number;
  status: PaymentStatus;
};

const PAYMENT_COLS = 'id, order_id, provider_order_id, payment_key, amount_krw, canceled_krw, status';

/** 토스 주문번호: 영문 · 숫자 · -_ 6~64자 */
function newProviderOrderId(): string {
  return `ln_${randomBytes(15).toString('base64url')}`;
}

/**
 * 결제를 준비한다. 금액은 주문에 서버가 정해 둔 값만 쓴다. 결제 전 주문에 이미 준비된 결제가 있으면 그대로 돌려준다
 * (결제창을 다시 열어도 주문번호가 늘지 않게).
 */
/** 레슨 주문이면 시작 시각 전에만 결제를 받는다 */
async function assertLessonNotStarted(db: SqlExecutor, orderId: string): Promise<void> {
  const started = (
    await db.query<{ started: boolean }>(`select starts_at <= now() as started from lesson_bookings where order_id = $1`, [orderId])
  ).rows[0]?.started;
  if (started) throw new ApiError(409, 'lesson.already_started', '레슨 시작 시각이 지나 결제할 수 없어요. 주문을 취소하고 새 시간으로 다시 예약해 주세요.');
}

export async function preparePayment(
  db: Db,
  deps: PaymentDeps,
  buyerId: string,
  orderId: string,
): Promise<PreparedPayment> {
  return db.transaction(async (tx) => {
    const order = (
      await tx.query<{ buyer_id: string; status: OrderStatus; amount_krw: string | number; title: string; kind: string; has_sub: boolean; per_min: number | null }>(
        `select buyer_id, status, amount_krw, service_snapshot->>'title' as title, coalesce(service_snapshot->>'kind', 'crit') as kind,
                (service_snapshot->>'perMinuteKrw')::int as per_min,
                exists (select 1 from submissions s where s.order_id = orders.id) as has_sub
           from orders where id = $1 for update`,
        [orderId],
      )
    ).rows[0];
    if (!order || order.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    if (order.status !== 'pending_payment') {
      throw new ApiError(409, 'payment.not_payable', '결제할 수 있는 주문이 아니에요.');
    }
    await assertLessonNotStarted(tx, orderId);
    // 길이 가격이 켜져 있으면 코멘트는 영상을 먼저 내야 금액이 정해진다
    if (order.kind === 'crit' && !order.has_sub && (await critPricing(tx, order.per_min))) {
      throw new ApiError(409, 'payment.submission_required', '영상을 먼저 올려 주세요. 영상 길이로 금액이 정해져요.');
    }
    const amount = Number(order.amount_krw);
    if (amount <= 0) throw new ApiError(409, 'payment.zero_amount', '결제 금액이 없는 주문이에요.');

    let pay = (
      await tx.query<PaymentRow>(
        `select ${PAYMENT_COLS} from payments where order_id = $1 and status = 'ready' order by created_at desc limit 1`,
        [orderId],
      )
    ).rows[0];
    if (!pay || Number(pay.amount_krw) !== amount) {
      pay = (
        await tx.query<PaymentRow>(
          `insert into payments (order_id, provider, provider_order_id, amount_krw) values ($1, 'toss', $2, $3)
           returning ${PAYMENT_COLS}`,
          [orderId, newProviderOrderId(), amount],
        )
      ).rows[0]!;
    }
    return {
      paymentId: pay.id,
      providerOrderId: pay.provider_order_id,
      amountKrw: amount,
      orderName: (order.title ?? '레슨링크 주문').slice(0, 100),
      customerKey: buyerId,
      clientKey: deps.clientKey,
    };
  });
}

/** 정책 payment_test_mode가 켜져 있는지(테스트 기간에만 켠다) */
export async function paymentTestMode(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'payment_test_mode')) === true;
}

/**
 * 테스트 결제: 토스 결제창 없이 주문을 결제 완료로 옮긴다(정책 payment_test_mode가 켜져 있을 때만).
 * 확인은 실제 결제 준비와 같다(본인 주문 · 결제 전 · 레슨 시작 전 · 길이 가격이면 영상 먼저).
 * provider 'test'로 남기며, 이 주문은 정산(선생님 지급)을 만들지 않는다.
 */
export async function testPay(db: Db, buyerId: string, orderId: string): Promise<{ orderId: string; status: PaymentStatus }> {
  return db.transaction(async (tx) => {
    if (!(await paymentTestMode(tx))) throw new ApiError(403, 'payment.test_mode_off', '테스트 결제가 꺼져 있어요.');
    const order = (
      await tx.query<{ buyer_id: string; status: OrderStatus; amount_krw: string | number; kind: string; has_sub: boolean; per_min: number | null }>(
        `select buyer_id, status, amount_krw, coalesce(service_snapshot->>'kind', 'crit') as kind,
                (service_snapshot->>'perMinuteKrw')::int as per_min,
                exists (select 1 from submissions s where s.order_id = orders.id) as has_sub
           from orders where id = $1 for update`,
        [orderId],
      )
    ).rows[0];
    if (!order || order.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
    if (order.status !== 'pending_payment') throw new ApiError(409, 'payment.not_payable', '결제할 수 있는 주문이 아니에요.');
    await assertLessonNotStarted(tx, orderId);
    if (order.kind === 'crit' && !order.has_sub && (await critPricing(tx, order.per_min))) {
      throw new ApiError(409, 'payment.submission_required', '영상을 먼저 올려 주세요. 영상 길이로 금액이 정해져요.');
    }
    // 열어 둔 토스 결제는 쓰지 않는다
    await tx.query(`update payments set status = 'failed' where order_id = $1 and status = 'ready'`, [orderId]);
    await tx.query(
      `insert into payments (order_id, provider, provider_order_id, payment_key, amount_krw, status, approved_at, raw)
       values ($1, 'test', $2, $3, $4, 'done', now(), '{"test":true}')`,
      [orderId, newProviderOrderId(), `test_${randomBytes(12).toString('base64url')}`, Number(order.amount_krw)],
    );
    if (!(await markOrderPaid(tx, orderId))) throw new ApiError(409, 'payment.not_payable', '결제할 수 있는 주문이 아니에요.');
    return { orderId, status: 'done' as const };
  });
}

/**
 * 결제창에서 돌아온 값으로 결제를 승인한다. 금액은 서버에 준비해 둔 값과 같아야 하고,
 * 같은 결제를 두 번 승인해도(새로고침 · 웹훅과 겹침) 한 번만 반영된다.
 */
export async function confirmPayment(
  db: Db,
  deps: PaymentDeps,
  buyerId: string,
  input: { paymentKey: string; providerOrderId: string; amount: number },
): Promise<{ orderId: string; status: PaymentStatus }> {
  const pay = (
    await db.query<PaymentRow & { buyer_id: string }>(
      `select p.id, p.order_id, p.provider_order_id, p.payment_key, p.amount_krw, p.canceled_krw, p.status, o.buyer_id
         from payments p join orders o on o.id = p.order_id where p.provider_order_id = $1`,
      [input.providerOrderId],
    )
  ).rows[0];
  if (!pay || pay.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '결제 정보가 없어요.');
  if (pay.status === 'done') {
    if (pay.payment_key === input.paymentKey) return { orderId: pay.order_id, status: pay.status };
    throw new ApiError(409, 'payment.already_done', '이미 결제된 주문이에요.');
  }
  if (pay.status !== 'ready') throw new ApiError(409, 'payment.not_payable', '결제할 수 있는 상태가 아니에요.');
  if (input.amount !== Number(pay.amount_krw)) {
    throw new ApiError(400, 'payment.amount_mismatch', '결제 금액이 주문 금액과 달라요.');
  }

  // 결제창을 연 뒤 레슨 시작 시각이 지났으면 승인하지 않는다(카드 승인 전이라 청구되지 않는다)
  await assertLessonNotStarted(db, pay.order_id);
  let result: TossPayment;
  try {
    result = await deps.toss.confirm(
      { paymentKey: input.paymentKey, orderId: input.providerOrderId, amount: input.amount },
      `confirm-${pay.id}`,
    );
  } catch (err) {
    if (err instanceof TossError && err.code === 'ALREADY_PROCESSED_PAYMENT') {
      result = await deps.toss.get(input.paymentKey);
    } else if (err instanceof TossError && err.httpStatus < 500) {
      await db.query(`update payments set raw = $2 where id = $1 and status = 'ready'`, [
        pay.id,
        JSON.stringify({ lastError: { code: err.code, message: err.message } }),
      ]);
      throw new ApiError(402, 'payment.failed', err.message);
    } else {
      throw new ApiError(502, 'payment.provider_error', '결제사와 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
  }
  const status = await applyTossPayment(db, deps.toss, result);
  return { orderId: pay.order_id, status: status ?? pay.status };
}

/**
 * 토스에서 받은 결제 상태를 우리 DB에 반영한다(승인 응답 · 웹훅 모두 이 함수를 거친다).
 * 결제 행을 잠그고 처리해 동시에 와도 한 번만 반영된다. 반영할 결제가 없으면 null.
 * 승인됐는데 주문이 더는 결제를 받을 수 없거나 금액이 다르면 바로 전액 취소한다.
 */
export async function applyTossPayment(db: Db, toss: TossClient, p: TossPayment): Promise<PaymentStatus | null> {
  const outcome = await db.transaction(async (tx) => {
    const pay = (
      await tx.query<PaymentRow>(`select ${PAYMENT_COLS} from payments where provider_order_id = $1 for update`, [
        p.orderId,
      ])
    ).rows[0];
    if (!pay) return null;
    if (pay.payment_key && pay.payment_key !== p.paymentKey) return { status: pay.status, cancel: null };
    const raw = JSON.stringify(p);

    if (p.status === 'DONE') {
      if (pay.status !== 'ready') return { status: pay.status, cancel: null };
      await tx.query(
        `update payments set status = 'done', payment_key = $2, approved_at = $3, raw = $4 where id = $1`,
        [pay.id, p.paymentKey, p.approvedAt, raw],
      );
      if (p.totalAmount !== Number(pay.amount_krw)) {
        return { status: 'done' as const, cancel: { payId: pay.id, reason: '결제 금액 불일치' } };
      }
      const ok = await markOrderPaid(tx, pay.order_id);
      return ok
        ? { status: 'done' as const, cancel: null }
        : { status: 'done' as const, cancel: { payId: pay.id, reason: '결제할 수 없는 주문' } };
    }

    if (p.status === 'CANCELED' || p.status === 'PARTIAL_CANCELED') {
      const status: PaymentStatus = p.status === 'CANCELED' ? 'canceled' : 'partial_canceled';
      const canceled = Math.min(Number(pay.amount_krw), Math.max(0, p.totalAmount - p.balanceAmount));
      await tx.query(
        `update payments set status = $2, canceled_krw = greatest(canceled_krw, $3), payment_key = $4, raw = $5 where id = $1`,
        [pay.id, status, canceled, p.paymentKey, raw],
      );
      return { status, cancel: null };
    }

    if ((p.status === 'ABORTED' || p.status === 'EXPIRED') && pay.status === 'ready') {
      await tx.query(`update payments set status = 'failed', raw = $2 where id = $1`, [pay.id, raw]);
      return { status: 'failed' as const, cancel: null };
    }
    return { status: pay.status, cancel: null };
  });
  if (!outcome) return null;
  if (outcome.cancel) {
    const canceled = await toss.cancel(p.paymentKey, { cancelReason: outcome.cancel.reason }, `cancel-${outcome.cancel.payId}`);
    return applyTossPayment(db, toss, canceled);
  }
  return outcome.status;
}

/** 결제 전 주문이면 결제 완료 → 제출 대기(레슨은 예약 확정)로 옮긴다. 이미 취소 등으로 결제를 받을 수 없으면 false. */
async function markOrderPaid(tx: SqlExecutor, orderId: string): Promise<boolean> {
  const order = (
    await tx.query<{ status: OrderStatus; kind: string }>(
      `select status, coalesce(service_snapshot->>'kind', 'crit') as kind from orders where id = $1 for update`,
      [orderId],
    )
  ).rows[0];
  if (order?.status !== 'pending_payment') return false;
  await transitionOrder(tx, orderId, 'paid', { actor: 'system', userId: null, reason: '결제 승인' });
  // 레슨은 예약 확정, 코멘트 노트는 바로 제공(완료 — 이 순간 정산 확정), 크리틱은 제출 대기
  const next = order.kind === 'lesson' ? 'scheduled' : order.kind === 'note' ? 'completed' : 'waiting_submission';
  await transitionOrder(tx, orderId, next, { actor: 'system', userId: null });
  // 먼저 결제한 레슨(선생님 수락 전): 수락 기한을 잡는다. 기한 안에 답이 없으면 예약 작업이 전액 환불
  // 레슨 시작이 기한보다 빠르면 시작 시각이 곧 기한(시작 뒤에는 수락할 수 없다)
  if (next === 'scheduled') {
    const hours = await getSetting<number>(tx, 'lesson_accept_hours');
    if (typeof hours === 'number' && hours > 0) {
      await tx.query(
        `update lesson_bookings set respond_by = least(now() + make_interval(secs => $2), starts_at) where order_id = $1 and confirmed_at is null`,
        [orderId, Math.round(hours * 3600)],
      );
    }
  }
  // 채팅: 대화방을 열고 주문 카드(결제 요청이면 결제됨 안내)를 넣는다
  await postOrderToChat(tx, orderId);
  // 결제 전에 영상을 낸 코멘트는 바로 접수(이때부터 선생님이 보고 수락 기한이 잡힌다)
  if (next === 'waiting_submission') {
    const has = (await tx.query('select 1 from submissions where order_id = $1 limit 1', [orderId])).rows.length > 0;
    if (has) await transitionOrder(tx, orderId, 'submitted', { actor: 'system', userId: null, reason: '결제 전에 낸 영상' });
  }
  return true;
}

/**
 * 토스 웹훅. 본문은 믿지 않고 paymentKey로 토스에 다시 물어본 결제 상태만 반영한다
 * (결제 상태 웹훅에는 서명이 없다). 같은 알림이 여러 번 와도 한 번만 처리한다.
 */
export async function handleTossWebhook(db: Db, toss: TossClient, body: unknown): Promise<void> {
  const b = (body ?? {}) as { eventType?: unknown; createdAt?: unknown; data?: { paymentKey?: unknown; status?: unknown } };
  const eventType = typeof b.eventType === 'string' ? b.eventType : 'UNKNOWN';
  const paymentKey = typeof b.data?.paymentKey === 'string' ? b.data.paymentKey : null;
  const eventId = createHash('sha256')
    .update(`${eventType}|${String(b.createdAt)}|${paymentKey}|${String(b.data?.status)}`)
    .digest('hex');

  const inserted = (
    await db.query<{ id: string }>(
      `insert into payment_events (provider, event_id, event_type, payload) values ('toss', $1, $2, $3)
       on conflict (provider, event_id) do nothing returning id`,
      [eventId, eventType, JSON.stringify(body ?? {})],
    )
  ).rows[0];
  if (!inserted) {
    const prev = (
      await db.query<{ processed_at: string | null }>(
        `select processed_at::text from payment_events where provider = 'toss' and event_id = $1`,
        [eventId],
      )
    ).rows[0];
    if (prev?.processed_at) return; // 이미 처리한 알림
  }

  const finish = (error: string | null) =>
    db.query(
      `update payment_events set processed_at = case when $2::text is null then now() else null end, process_error = $2
        where provider = 'toss' and event_id = $1`,
      [eventId, error],
    );

  if (eventType !== 'PAYMENT_STATUS_CHANGED' || !paymentKey) {
    await finish(null);
    return;
  }
  try {
    const actual = await toss.get(paymentKey);
    await applyTossPayment(db, toss, actual);
    await finish(null);
  } catch (err) {
    await finish(err instanceof Error ? err.message.slice(0, 500) : 'error');
    throw err;
  }
}

export type RefundBy = { actor: 'buyer' | 'expert' | 'admin' | 'system'; userId: string | null; reason: string };

/**
 * 주문을 환불 대기(refund_requested)로 옮기고 결제사 취소를 시도한다. 결제사 취소가 실패하면 환불 대기로 남고,
 * 예약 작업(retryRefunds)이 다시 시도한다. check는 같은 트랜잭션에서 주문을 잠근 뒤 부르는 추가 확인.
 */
export async function refundOrder(
  db: Db,
  toss: TossClient | undefined,
  orderId: string,
  by: RefundBy,
  check?: (tx: SqlExecutor) => Promise<void>,
): Promise<OrderStatus> {
  await db.transaction(async (tx) => {
    await tx.query('select id from orders where id = $1 for update', [orderId]);
    await check?.(tx);
    await transitionOrder(tx, orderId, 'refund_requested', by);
  });
  return processRefund(db, toss, orderId, by.reason);
}

/** 환불 대기 주문의 결제를 결제사에서 전액 취소하고 refunded로 옮긴다. 취소하지 못하면 refund_requested 그대로. */
export async function processRefund(
  db: Db,
  toss: TossClient | undefined,
  orderId: string,
  reason: string,
): Promise<OrderStatus> {
  const order = (
    await db.query<{ status: OrderStatus; amount_krw: string | number }>(
      'select status, amount_krw from orders where id = $1',
      [orderId],
    )
  ).rows[0];
  if (order?.status !== 'refund_requested') return order?.status ?? 'refund_requested';

  const pay = (
    await db.query<PaymentRow>(
      `select ${PAYMENT_COLS} from payments
        where order_id = $1 and status in ('done', 'partial_canceled', 'canceled') and payment_key is not null
        order by approved_at desc nulls last limit 1`,
      [orderId],
    )
  ).rows[0];
  const isTest = pay ? (await db.query<{ provider: string }>('select provider from payments where id = $1', [pay.id])).rows[0]?.provider === 'test' : false;
  if (pay && isTest) {
    // 테스트 결제는 결제사가 없으니 바로 취소로 둔다
    await db.query(`update payments set status = 'canceled', canceled_krw = amount_krw where id = $1`, [pay.id]);
  } else if (pay && Number(pay.canceled_krw) < Number(pay.amount_krw)) {
    if (!toss) return 'refund_requested';
    try {
      const canceled = await toss.cancel(pay.payment_key!, { cancelReason: reason.slice(0, 200) }, `refund-${orderId}`);
      await applyTossPayment(db, toss, canceled);
    } catch (err) {
      console.error('refund failed', orderId, err);
      return 'refund_requested';
    }
  } else if (!pay && Number(order.amount_krw) > 0) {
    // 결제 기록이 없는데 금액이 있는 주문 — 관리자가 확인할 때까지 그대로 둔다
    return 'refund_requested';
  }
  await db.transaction((tx) =>
    transitionOrder(tx, orderId, 'refunded', { actor: 'system', userId: null, reason: '결제 취소 완료' }),
  );
  return 'refunded';
}
