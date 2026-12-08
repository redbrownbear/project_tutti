/**
 * 토스페이먼츠 API(v1) 클라이언트. 서버만 시크릿 키를 갖고, 승인 · 조회 · 취소는 모두 여기서 부른다.
 * 테스트에서는 같은 모양의 가짜를 끼운다.
 */

/** 토스가 돌려주는 결제 객체 중 우리가 쓰는 부분 */
export type TossPayment = {
  paymentKey: string;
  orderId: string;
  status: 'READY' | 'IN_PROGRESS' | 'WAITING_FOR_DEPOSIT' | 'DONE' | 'CANCELED' | 'PARTIAL_CANCELED' | 'ABORTED' | 'EXPIRED';
  totalAmount: number;
  balanceAmount: number;
  approvedAt: string | null;
  method?: string | null;
  [key: string]: unknown;
};

export class TossError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type TossClient = {
  confirm(input: { paymentKey: string; orderId: string; amount: number }, idempotencyKey: string): Promise<TossPayment>;
  get(paymentKey: string): Promise<TossPayment>;
  cancel(
    paymentKey: string,
    input: { cancelReason: string; cancelAmount?: number | undefined },
    idempotencyKey: string,
  ): Promise<TossPayment>;
};

export function createTossClient(
  secretKey: string,
  opts: { baseUrl?: string; fetch?: typeof fetch } = {},
): TossClient {
  const base = opts.baseUrl ?? 'https://api.tosspayments.com';
  const doFetch = opts.fetch ?? fetch;
  const auth = `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;

  async function call(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string) {
    const headers: Record<string, string> = { Authorization: auth };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const res = await doFetch(`${base}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new TossError(res.status, String(data.code ?? 'UNKNOWN'), String(data.message ?? '결제사 응답 오류'));
    }
    return data as TossPayment;
  }

  return {
    confirm: (input, key) => call('POST', '/v1/payments/confirm', input, key),
    get: (paymentKey) => call('GET', `/v1/payments/${encodeURIComponent(paymentKey)}`),
    cancel: (paymentKey, input, key) =>
      call('POST', `/v1/payments/${encodeURIComponent(paymentKey)}/cancel`, input, key),
  };
}
