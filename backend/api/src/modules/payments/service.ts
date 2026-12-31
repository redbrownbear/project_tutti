import { assertTradeOpen } from '../../lib/trade.js';
import { createHash, randomBytes } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { PUBLIC_WHERE } from '../experts/service.js';
import { assertCustomerInfo } from '../me/customer.js';
import { transitionOrder } from '../orders/orderStates.js';
import type { OrderStatus } from '../orders/orderStates.js';
import { getSetting } from '../../lib/settings.js';
import { orderKindSql } from '../../lib/sql.js';
import { postOrderToChat } from '../chat/service.js';
import { TossError } from './toss.js';
import type { TossClient, TossPayment } from './toss.js';
import { kstCompactDate, payGoodsName, paypleScriptUrl, paypleTimeToIso } from './payple.js';
import type { PaypleClient, PaypleFields, PaypleTx } from './payple.js';

export type PaymentProvider = 'toss' | 'payple';

export type PaymentDeps = {
  /** 토스페이먼츠(예전 결제 · 환불용으로 남겨 둔다) */
  toss?: TossClient | undefined;
  /** 토스 결제창(위젯)을 여는 공개 키 */
  clientKey?: string | undefined;
  /**
   * 페이플. resultUrl = 결제창이 인증 결과를 POST하는 이 API의 절대 주소(/payments/payple/result),
   * webBaseUrl = 결과를 받은 뒤 돌려보낼 웹 주소(돌아갈 출처를 못 믿을 때 쓴다)
   */
  payple?: { client: PaypleClient; resultUrl: string; webBaseUrl: string } | undefined;
  /** 새 결제에 쓸 결제사. 없으면 페이플이 있으면 페이플, 아니면 토스 */
  provider?: PaymentProvider | undefined;
};

export function activeProvider(deps: PaymentDeps): PaymentProvider {
  return deps.provider ?? (deps.payple ? 'payple' : 'toss');
}

export type PaymentStatus = 'ready' | 'done' | 'canceled' | 'partial_canceled' | 'failed';

export type PreparedPayment = {
  paymentId: string;
  /** 토스에 넘길 주문번호. 우리 주문 id와 따로 둔다(결제 시도마다 다를 수 있게) */
  providerOrderId: string;
  amountKrw: number;
  orderName: string;
  customerKey: string;
  provider: PaymentProvider;
  /** 결제창 공개 키(토스 clientKey 또는 페이플 clientKey) */
  clientKey: string;
  /** 페이플만: 결제창 스크립트 · 인증 결과를 받을 주소 · 상품명(허용 문자만) */
  payple?: { scriptUrl: string; resultUrl: string; goods: string } | undefined;
};

type PaymentRow = {
  id: string;
  order_id: string;
  provider_order_id: string;
  payment_key: string | null;
  amount_krw: string | number;
  canceled_krw: string | number;
  status: PaymentStatus;
  provider: string;
  approved_at: string | null;
};

const PAYMENT_COLS =
  'id, order_id, provider, provider_order_id, payment_key, amount_krw, canceled_krw, status, approved_at::text as approved_at';

/** 토스 주문번호: 영문 · 숫자 · -_ 6~64자 */
function newProviderOrderId(): string {
  return `ln_${randomBytes(15).toString('base64url')}`;
}

/** 레슨 주문이면 시작 시각 전에만 결제를 받는다 */
async function assertLessonNotStarted(db: SqlExecutor, orderId: string): Promise<void> {
  const started = (
    await db.query<{ started: boolean }>(`select starts_at <= now() as started from lesson_bookings where order_id = $1`, [orderId])
  ).rows[0]?.started;
  if (started) throw new ApiError(409, 'lesson.already_started', '레슨 시작 시각이 지나 결제할 수 없어요. 주문을 취소하고 새 시간으로 다시 예약해 주세요.');
}

/**
 * 주문을 만든 뒤 결제하기까지 바뀐 것을 본다: 선생님 활동 중 · 상품(분야)이나 악보가 아직 판매 중 · 낸 파일이 남아 있음.
 * 영상 없이 결제하는 코멘트 신청은 낸 파일이 없어 그대로 지나간다.
 */
async function assertStillOrderable(tx: SqlExecutor, orderId: string): Promise<void> {
  const row = (
    await tx.query<{ orderable: boolean; files_ok: boolean }>(
      `select (${PUBLIC_WHERE})
              and (o.service_id is null or exists (
                select 1 from expert_services s join categories c on c.id = s.category_id
                 where s.id = o.service_id and s.status = 'active' and c.is_active and c.is_open))
              and (o.note_id is null or exists (select 1 from comment_notes n where n.id = o.note_id and n.status = 'on_sale')) as orderable,
              not exists (
                select 1 from (select media_file_id, score_file_id from submissions where order_id = o.id order by seq desc limit 1) s
                  join media_files m on m.id in (s.media_file_id, s.score_file_id)
                 where m.status <> 'uploaded' or m.expires_at <= now()) as files_ok
         from orders o join expert_profiles p on p.user_id = o.expert_id join users u on u.id = p.user_id
        where o.id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!row?.orderable) throw new ApiError(409, 'payment.not_orderable', '지금은 신청을 받지 않는 상품이에요. 주문을 취소하고 다른 상품을 골라 주세요.');
  if (!row.files_ok) throw new ApiError(409, 'submission.media_not_ready', '낸 파일의 보관 기간이 지났거나 지워졌어요. 파일을 다시 올린 뒤 결제해 주세요.');
}

/**
 * 결제(실제 · 테스트) 전에 주문을 잠그고 결제할 수 있는지 본다:
 * 본인 주문 · 결제 전 · 레슨이면 시작 전 · 금액 있음 · 아직 판매 중 · 파일 있음 · 고객정보 있음.
 * 결제창을 열 때와 카드 승인 직전에 같은 확인을 한다.
 */
async function lockPayableOrder(tx: SqlExecutor, buyerId: string, orderId: string): Promise<{ amount: number; title: string | null }> {
  await assertTradeOpen(tx);
  const order = (
    await tx.query<{ buyer_id: string; status: OrderStatus; amount_krw: string | number; title: string | null }>(
      `select buyer_id, status, amount_krw, service_snapshot->>'title' as title
         from orders where id = $1 for update`,
      [orderId],
    )
  ).rows[0];
  if (!order || order.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '주문이 없어요.');
  if (order.status !== 'pending_payment') throw new ApiError(409, 'payment.not_payable', '결제할 수 있는 주문이 아니에요.');
  await assertLessonNotStarted(tx, orderId);
  // 코멘트를 영상 없이 결제하면 기본 금액(주문 금액)을 받는다 — 길이 추가는 결제 전에 낸 영상에만 붙는다(2026-12-15 사용자)
  const amount = Number(order.amount_krw);
  if (amount <= 0) throw new ApiError(409, 'payment.zero_amount', '결제 금액이 없는 주문이에요.');
  await assertStillOrderable(tx, orderId);
  await assertCustomerInfo(tx, buyerId);
  return { amount, title: order.title };
}

/**
 * 카드 승인 직전 확인. 결제창을 연 뒤 바뀐 것이 있으면 승인하지 않는다(승인 전이라 청구되지 않는다).
 * 같은 승인이 거의 동시에 두 번 와서 그 사이 결제가 끝났으면 false(이미 끝남).
 */
async function assertPayableNow(db: Db, buyerId: string, pay: { id: string; order_id: string; amount_krw: string | number }): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.query('select 1 from orders where id = $1 for update', [pay.order_id]);
    const now = (await tx.query<{ status: PaymentStatus }>('select status from payments where id = $1', [pay.id])).rows[0];
    if (now?.status === 'done') return false;
    const { amount } = await lockPayableOrder(tx, buyerId, pay.order_id);
    if (amount !== Number(pay.amount_krw)) throw new ApiError(409, 'payment.amount_changed', '주문 금액이 바뀌었어요. 주문 화면에서 다시 결제해 주세요.');
    return true;
  });
}

/**
 * 결제를 준비한다. 금액은 주문에 서버가 정해 둔 값만 쓴다. 결제 전 주문에 이미 준비된 결제가 있으면 그대로 돌려준다
 * (결제창을 다시 열어도 주문번호가 늘지 않게).
 */
export async function preparePayment(
  db: Db,
  deps: PaymentDeps,
  buyerId: string,
  orderId: string,
): Promise<PreparedPayment> {
  const provider = activeProvider(deps);
  const clientKey = provider === 'payple' ? deps.payple?.client.clientKey : deps.toss ? deps.clientKey : undefined;
  if (!clientKey) throw new ApiError(503, 'payment.unavailable', '결제 준비 중이에요.');
  return db.transaction(async (tx) => {
    const { amount, title } = await lockPayableOrder(tx, buyerId, orderId);
    let pay = (
      await tx.query<PaymentRow>(
        `select ${PAYMENT_COLS} from payments where order_id = $1 and status = 'ready' order by created_at desc limit 1`,
        [orderId],
      )
    ).rows[0];
    if (!pay || Number(pay.amount_krw) !== amount || pay.provider !== provider) {
      pay = (
        await tx.query<PaymentRow>(
          `insert into payments (order_id, provider, provider_order_id, amount_krw) values ($1, $2, $3, $4)
           returning ${PAYMENT_COLS}`,
          [orderId, provider, newProviderOrderId(), amount],
        )
      ).rows[0]!;
    }
    const orderName = (title ?? '레슨링크 주문').slice(0, 100);
    return {
      paymentId: pay.id,
      providerOrderId: pay.provider_order_id,
      amountKrw: amount,
      orderName,
      customerKey: buyerId,
      provider,
      clientKey,
      ...(provider === 'payple' && deps.payple
        ? {
            payple: {
              scriptUrl: paypleScriptUrl(deps.payple.client.env),
              resultUrl: deps.payple.resultUrl,
              goods: payGoodsName(orderName),
            },
          }
        : {}),
    };
  });
}

/** 정책 payment_test_mode가 켜져 있는지(테스트 기간에만 켠다) */
export async function paymentTestMode(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'payment_test_mode')) === true;
}

/**
 * 테스트 결제: 토스 결제창 없이 주문을 결제 완료로 옮긴다(정책 payment_test_mode가 켜져 있을 때만).
 * 확인은 실제 결제 준비와 같다(lockPayableOrder). provider 'test'로 남기며, 정산은 만들되
 * settlements.is_test로 표시해 토스 지급 · 추천 보상 · 지급 합계에서 뺀다.
 */
export async function testPay(db: Db, buyerId: string, orderId: string): Promise<{ orderId: string; status: PaymentStatus }> {
  return db.transaction(async (tx) => {
    if (!(await paymentTestMode(tx))) throw new ApiError(403, 'payment.test_mode_off', '테스트 결제가 꺼져 있어요.');
    const { amount } = await lockPayableOrder(tx, buyerId, orderId);
    // 열어 둔 토스 결제는 쓰지 않는다
    await tx.query(`update payments set status = 'failed' where order_id = $1 and status = 'ready'`, [orderId]);
    await tx.query(
      `insert into payments (order_id, provider, provider_order_id, payment_key, amount_krw, status, approved_at, raw)
       values ($1, 'test', $2, $3, $4, 'done', now(), '{"test":true}')`,
      [orderId, newProviderOrderId(), `test_${randomBytes(12).toString('base64url')}`, amount],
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
  const toss = deps.toss;
  if (!toss) throw new ApiError(503, 'payment.unavailable', '결제 준비 중이에요.');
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

  if (!(await assertPayableNow(db, buyerId, pay))) return { orderId: pay.order_id, status: 'done' };
  let result: TossPayment;
  try {
    result = await toss.confirm(
      { paymentKey: input.paymentKey, orderId: input.providerOrderId, amount: input.amount },
      `confirm-${pay.id}`,
    );
  } catch (err) {
    if (err instanceof TossError && err.code === 'ALREADY_PROCESSED_PAYMENT') {
      result = await toss.get(input.paymentKey);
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
  const status = await applyTossPayment(db, toss, result);
  return { orderId: pay.order_id, status: status ?? pay.status };
}

/** 결제사 응답을 우리 말로 옮긴 결제 상태(토스 · 페이플 공통) */
export type ProviderPayment = {
  providerOrderId: string;
  paymentKey: string;
  state: 'done' | 'canceled' | 'partial_canceled' | 'failed' | 'other';
  /** 원결제 금액 */
  totalAmount: number;
  /** 지금까지 취소된 금액 */
  canceledAmount: number;
  approvedAt: string | null;
  raw: unknown;
};

function fromToss(p: TossPayment): ProviderPayment {
  const state =
    p.status === 'DONE'
      ? 'done'
      : p.status === 'CANCELED'
        ? 'canceled'
        : p.status === 'PARTIAL_CANCELED'
          ? 'partial_canceled'
          : p.status === 'ABORTED' || p.status === 'EXPIRED'
            ? 'failed'
            : 'other';
  return {
    providerOrderId: p.orderId,
    paymentKey: p.paymentKey,
    state,
    totalAmount: p.totalAmount,
    canceledAmount: Math.max(0, p.totalAmount - p.balanceAmount),
    approvedAt: p.approvedAt,
    raw: p,
  };
}

/**
 * 결제사에서 받은 결제 상태를 우리 DB에 반영한다(승인 응답 · 웹훅 모두 이 함수를 거친다).
 * 결제 행을 잠그고 처리해 동시에 와도 한 번만 반영된다. 반영할 결제가 없으면 null.
 * 승인됐는데 주문이 더는 결제를 받을 수 없거나 금액이 다르면 바로 전액 취소한다(cancelAll).
 */
async function applyProviderPayment(
  db: Db,
  p: ProviderPayment,
  cancelAll: (pay: PaymentRow, reason: string) => Promise<ProviderPayment>,
): Promise<PaymentStatus | null> {
  const outcome = await db.transaction(async (tx) => {
    const pay = (
      await tx.query<PaymentRow>(`select ${PAYMENT_COLS} from payments where provider_order_id = $1 for update`, [
        p.providerOrderId,
      ])
    ).rows[0];
    if (!pay) return null;
    if (pay.payment_key && pay.payment_key !== p.paymentKey) return { status: pay.status, cancel: null };
    const raw = JSON.stringify(p.raw);

    if (p.state === 'done') {
      if (pay.status !== 'ready') return { status: pay.status, cancel: null };
      const done = (
        await tx.query<PaymentRow>(
          `update payments set status = 'done', payment_key = $2, approved_at = coalesce($3::timestamptz, now()), raw = $4
            where id = $1 returning ${PAYMENT_COLS}`,
          [pay.id, p.paymentKey, p.approvedAt, raw],
        )
      ).rows[0]!;
      if (p.totalAmount !== Number(pay.amount_krw)) {
        return { status: 'done' as const, cancel: { pay: done, reason: '결제 금액 불일치' } };
      }
      const ok = await markOrderPaid(tx, pay.order_id);
      return ok
        ? { status: 'done' as const, cancel: null }
        : { status: 'done' as const, cancel: { pay: done, reason: '결제할 수 없는 주문' } };
    }

    if (p.state === 'canceled' || p.state === 'partial_canceled') {
      const canceled = Math.min(Number(pay.amount_krw), Math.max(0, p.canceledAmount));
      await tx.query(
        // 취소 응답에는 카드 이름이 없다 — 승인 때 받은 값 위에 덮어써서 결제 수단 표시가 환불 뒤에도 남게 한다
        `update payments set status = $2, canceled_krw = greatest(canceled_krw, $3), payment_key = $4,
                raw = case when jsonb_typeof(raw) = 'object' and jsonb_typeof($5::jsonb) = 'object' then raw || $5::jsonb else $5::jsonb end
          where id = $1`,
        [pay.id, p.state, canceled, p.paymentKey, raw],
      );
      return { status: p.state, cancel: null };
    }

    if (p.state === 'failed' && pay.status === 'ready') {
      await tx.query(`update payments set status = 'failed', raw = $2 where id = $1`, [pay.id, raw]);
      return { status: 'failed' as const, cancel: null };
    }
    return { status: pay.status, cancel: null };
  });
  if (!outcome) return null;
  if (outcome.cancel) {
    const canceled = await cancelAll(outcome.cancel.pay, outcome.cancel.reason);
    return applyProviderPayment(db, canceled, cancelAll);
  }
  return outcome.status;
}

/** 토스 결제 상태 반영(승인 응답 · 웹훅) */
export function applyTossPayment(db: Db, toss: TossClient, p: TossPayment): Promise<PaymentStatus | null> {
  return applyProviderPayment(db, fromToss(p), async (pay, reason) =>
    fromToss(await toss.cancel(p.paymentKey, { cancelReason: reason }, `cancel-${pay.id}`)),
  );
}

// ───────────── 페이플 ─────────────

/** 페이플 결제의 원거래 결제일(YYYYMMDD, 한국 날짜). 취소 · 조회에 쓴다 */
function paypleDate(pay: PaymentRow): string {
  return kstCompactDate(pay.approved_at ? new Date(pay.approved_at) : new Date());
}

/** 페이플에 남은 금액(amount)을 취소하고 취소 뒤 상태를 돌려준다 */
async function paypleCancel(client: PaypleClient, pay: PaymentRow, amount: number): Promise<ProviderPayment> {
  const r = await client.cancel({ oid: pay.provider_order_id, payDate: paypleDate(pay), amount });
  const total = Number(pay.amount_krw);
  const canceled = Math.min(total, Number(pay.canceled_krw) + Number(r.PCD_REFUND_TOTAL ?? amount));
  return {
    providerOrderId: pay.provider_order_id,
    paymentKey: pay.payment_key ?? pay.provider_order_id,
    state: canceled >= total ? 'canceled' : 'partial_canceled',
    totalAmount: total,
    canceledAmount: canceled,
    approvedAt: pay.approved_at,
    raw: r,
  };
}

function paypleCancelAll(client: PaypleClient) {
  return (pay: PaymentRow) => paypleCancel(client, pay, Number(pay.amount_krw) - Number(pay.canceled_krw));
}

/** 다건 조회 결과(현재 상태) → 결제 상태 */
function fromPaypleTx(t: PaypleTx, paymentKey: string): ProviderPayment {
  const state = t.state === '결제완료' ? 'done' : t.state === '승인취소완료' ? 'canceled' : t.state === '부분승인취소완료' ? 'partial_canceled' : 'other';
  return {
    providerOrderId: t.oid,
    paymentKey,
    state,
    totalAmount: t.amount,
    canceledAmount: Math.max(0, t.amount - t.balance),
    approvedAt: paypleTimeToIso(t.payTime),
    raw: t.raw,
  };
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export type PaypleResult = { orderId: string | null; ok: boolean; message: string | null };

/**
 * 페이플 결제창이 PCD_RST_URL로 보낸 인증 결과를 받아 승인한다. 로그인 없이 오므로(결제창이 바로 POST)
 * 본문은 주문번호 · 금액 확인에만 쓰고, 실제 승인은 페이플 승인 API의 응답으로만 반영한다.
 * 같은 결과가 두 번 와도(새로고침) 이미 결제됐으면 그대로 성공.
 */
export async function handlePaypleResult(db: Db, deps: PaymentDeps, body: Record<string, unknown>): Promise<PaypleResult> {
  const client = deps.payple?.client;
  const oid = str(body.PCD_PAY_OID);
  const pay = oid
    ? (await db.query<PaymentRow>(`select ${PAYMENT_COLS} from payments where provider_order_id = $1 and provider = 'payple'`, [oid])).rows[0]
    : undefined;
  if (!pay) return { orderId: null, ok: false, message: '결제 정보가 없어요.' };
  const fail = (message: string): PaypleResult => ({ orderId: pay.order_id, ok: false, message });

  const rst = str(body.PCD_PAY_RST);
  if (rst === 'close') return fail('결제를 취소했어요.');
  if (rst !== 'success') return fail(str(body.PCD_PAY_MSG) || '결제하지 못했어요.');
  if (pay.status === 'done') return { orderId: pay.order_id, ok: true, message: null };
  if (pay.status !== 'ready') return fail('결제할 수 있는 상태가 아니에요.');
  if (!client) return fail('결제 준비 중이에요.');
  // 승인 전에 금액 확인 — 다르면 승인하지 않는다(카드 승인 전이라 청구되지 않는다)
  if (Number(str(body.PCD_PAY_TOTAL)) !== Number(pay.amount_krw)) return fail('결제 금액이 주문 금액과 달라요.');
  try {
    const buyer = (await db.query<{ buyer_id: string }>('select buyer_id from orders where id = $1', [pay.order_id])).rows[0]!.buyer_id;
    if (!(await assertPayableNow(db, buyer, pay))) return { orderId: pay.order_id, ok: true, message: null };
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    return fail(err.message);
  }

  let r: PaypleFields;
  try {
    r = await client.confirm({ authKey: str(body.PCD_AUTH_KEY), reqKey: str(body.PCD_PAY_REQKEY), cofUrl: str(body.PCD_PAY_COFURL) || undefined });
  } catch (err) {
    console.error('payple confirm failed', oid, err);
    // 승인 여부를 모른다 — 웹훅 · 결과조회가 바로잡는다
    return fail('결제사와 연결하지 못했어요. 잠시 후 주문 화면에서 결제 상태를 확인해 주세요.');
  }
  if (r.PCD_PAY_RST !== 'success') {
    // 원인을 찾을 수 있게 코드 · 메시지 · 승인 주소(키 없음)만 남긴다
    console.error('payple confirm rejected', oid, r.PCD_PAY_CODE, r.PCD_PAY_MSG, str(body.PCD_PAY_COFURL) || '(no cofurl)', str(body.PCD_PAY_TYPE));
    await db.query(`update payments set raw = $2 where id = $1 and status = 'ready'`, [
      pay.id,
      JSON.stringify({ lastError: { code: r.PCD_PAY_CODE ?? null, message: r.PCD_PAY_MSG ?? null } }),
    ]);
    return fail(str(r.PCD_PAY_MSG) || '결제하지 못했어요.');
  }
  if (str(r.PCD_PAY_OID) !== oid) {
    console.error('payple confirm oid mismatch', oid, r.PCD_PAY_OID);
    return fail('결제 확인에 실패했어요. 고객센터로 문의해 주세요.');
  }
  const status = await applyProviderPayment(
    db,
    {
      providerOrderId: oid,
      paymentKey: str(r.PCD_PAY_CARDTRADENUM) || str(r.PCD_PAY_REQKEY) || oid,
      state: 'done',
      totalAmount: Number(str(r.PCD_PAY_TOTAL)),
      canceledAmount: 0,
      approvedAt: paypleTimeToIso(r.PCD_PAY_TIME),
      raw: r,
    },
    paypleCancelAll(client),
  );
  // 승인됐지만 금액이 다르거나 그사이 주문이 취소돼 바로 취소한 경우
  if (status !== 'done') return fail('결제를 반영하지 못해 취소했어요.');
  return { orderId: pay.order_id, ok: true, message: null };
}

/**
 * 페이플 결제 웹훅(결제 완료 · 취소 완료). 서명이 없으므로 본문은 믿지 않고 주문번호로 페이플에 다시 물어본
 * 현재 상태만 반영한다. 같은 알림이 여러 번 와도 한 번만 처리한다.
 */
export async function handlePaypleWebhook(db: Db, client: PaypleClient, body: Record<string, unknown>): Promise<void> {
  const type = str(body.PCD_WEBHOOK_TYPE) || 'UNKNOWN';
  const oid = str(body.PCD_PAY_OID);
  const eventId = createHash('sha256')
    .update([type, oid, str(body.PCD_PAY_CODE), str(body.PCD_PAY_TIME), str(body.PCD_REFUND_TOTAL), str(body.PCD_PAY_CARDTRADENUM)].join('|'))
    .digest('hex');
  const finish = await recordEvent(db, 'payple', eventId, type, body);
  if (!finish) return;
  if ((type !== 'PAYMENT' && type !== 'REFUND') || !oid) return void (await finish(null));
  try {
    const pay = (
      await db.query<PaymentRow>(`select ${PAYMENT_COLS} from payments where provider_order_id = $1 and provider = 'payple'`, [oid])
    ).rows[0];
    if (!pay) return void (await finish(null));
    const payTime = str(body.PCD_PAY_TIME).replace(/\D/g, '');
    const payDate = pay.approved_at ? paypleDate(pay) : payTime.length >= 8 ? payTime.slice(0, 8) : kstCompactDate(new Date());
    const tx = await client.find({ oid, payDate });
    if (!tx) return void (await finish('결제사 조회에 없음'));
    await applyProviderPayment(db, fromPaypleTx(tx, pay.payment_key ?? tx.tradeNum ?? oid), paypleCancelAll(client));
    await finish(null);
  } catch (err) {
    await finish(err instanceof Error ? err.message.slice(0, 500) : 'error');
    throw err;
  }
}

/**
 * 웹훅 알림을 남긴다. 이미 처리한 알림이면 null, 아니면 처리 결과를 적는 함수를 돌려준다.
 */
async function recordEvent(db: Db, provider: string, eventId: string, eventType: string, body: unknown) {
  const inserted = (
    await db.query<{ id: string }>(
      `insert into payment_events (provider, event_id, event_type, payload) values ($1, $2, $3, $4)
       on conflict (provider, event_id) do nothing returning id`,
      [provider, eventId, eventType, JSON.stringify(body ?? {})],
    )
  ).rows[0];
  if (!inserted) {
    const prev = (
      await db.query<{ processed_at: string | null }>(
        `select processed_at::text from payment_events where provider = $1 and event_id = $2`,
        [provider, eventId],
      )
    ).rows[0];
    if (prev?.processed_at) return null;
  }
  return (error: string | null) =>
    db.query(
      `update payment_events set processed_at = case when $3::text is null then now() else null end, process_error = $3
        where provider = $1 and event_id = $2`,
      [provider, eventId, error],
    );
}

/** 결제 전 주문이면 결제 완료 → 제출 대기(레슨은 예약 확정)로 옮긴다. 이미 취소 등으로 결제를 받을 수 없으면 false. */
async function markOrderPaid(tx: SqlExecutor, orderId: string): Promise<boolean> {
  const order = (
    await tx.query<{ status: OrderStatus; kind: string }>(
      `select status, ${orderKindSql()} as kind from orders where id = $1 for update`,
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

  const finish = await recordEvent(db, 'toss', eventId, eventType, body);
  if (!finish) return; // 이미 처리한 알림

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
  pg: PaymentDeps | undefined,
  orderId: string,
  by: RefundBy,
  check?: (tx: SqlExecutor) => Promise<void>,
): Promise<OrderStatus> {
  await db.transaction(async (tx) => {
    await tx.query('select id from orders where id = $1 for update', [orderId]);
    await check?.(tx);
    await transitionOrder(tx, orderId, 'refund_requested', by);
  });
  return processRefund(db, pg, orderId, by.reason);
}

/** 환불 대기 주문의 결제를 결제사에서 전액 취소하고 refunded로 옮긴다. 취소하지 못하면 refund_requested 그대로. */
export async function processRefund(
  db: Db,
  pg: PaymentDeps | undefined,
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
  if (pay?.provider === 'test') {
    // 테스트 결제는 결제사가 없으니 바로 취소로 둔다
    await db.query(`update payments set status = 'canceled', canceled_krw = amount_krw where id = $1`, [pay.id]);
  } else if (pay && Number(pay.canceled_krw) < Number(pay.amount_krw)) {
    // 결제한 결제사로 취소한다(결제사를 바꿔도 예전 결제는 예전 결제사로)
    const toss = pg?.toss;
    const payple = pg?.payple?.client;
    if (pay.provider === 'toss' ? !toss : pay.provider === 'payple' ? !payple : true) return 'refund_requested';
    try {
      if (pay.provider === 'toss') {
        const canceled = await toss!.cancel(pay.payment_key!, { cancelReason: reason.slice(0, 200) }, `refund-${orderId}`);
        await applyTossPayment(db, toss!, canceled);
      } else {
        const canceled = await paypleCancelAll(payple!)(pay);
        await applyProviderPayment(db, canceled, paypleCancelAll(payple!));
      }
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
