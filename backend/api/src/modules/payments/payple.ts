/**
 * 페이플 국내 결제(앱카드 · 카카오페이 · 네이버페이) 서버 클라이언트. 문서: https://docs.payple.kr/v2/card-app
 * custKey · PCD_REFUND_KEY는 서버만 갖는다. clientKey는 결제창 스크립트에 그대로 내려준다(등록한 도메인에서만 동작).
 * 테스트(demo)와 라이브는 키 · 주소가 모두 다르다 — 환경 변수로만 나눈다. 테스트에서는 같은 모양의 가짜를 끼운다.
 */

export type PaypleEnv = 'test' | 'live';

export type PaypleConfig = {
  env: PaypleEnv;
  cstId: string;
  custKey: string;
  clientKey: string;
  /** 결제 취소용 키(파트너관리자). 없으면 취소만 못 한다 */
  refundKey?: string | undefined;
  /** 페이플에 등록한 도메인(예: https://dev.lesson-link.co). 서버 요청의 Referer로 보낸다 — 다르면 AUTH0004 */
  referer: string;
};

export const PAYPLE_HOSTS = {
  test: { cpay: 'https://democpay.payple.kr', api: 'https://demo-api-v2.payple.kr' },
  live: { cpay: 'https://cpay.payple.kr', api: 'https://api-v2.payple.kr' },
} as const;

export function paypleScriptUrl(env: PaypleEnv): string {
  return `${PAYPLE_HOSTS[env].cpay}/js/v1/payment.js`;
}

/** 페이플 응답(PCD_*). 값은 대부분 문자열이다 */
export type PaypleFields = Record<string, unknown> & {
  PCD_PAY_RST?: string;
  PCD_PAY_CODE?: string;
  PCD_PAY_MSG?: string;
  PCD_PAY_OID?: string;
};

/** 다건 결과조회 한 건(원결제 기준 현재 상태) */
export type PaypleTx = {
  oid: string;
  /** 결제완료 | 부분승인취소완료 | 승인취소완료 */
  state: string;
  /** 원결제 승인 금액 */
  amount: number;
  /** 누적 환불을 뺀 잔액 */
  balance: number;
  /** 'YYYY-MM-DD hh:mm:ss' (한국 시간) */
  payTime: string;
  tradeNum: string | null;
  raw: Record<string, unknown>;
};

export class PaypleError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** 페이플까지 닿지 못했거나 5xx — 다시 시도할 만한 오류 */
    readonly transient = false,
  ) {
    super(message);
  }
}

export type PaypleClient = {
  readonly env: PaypleEnv;
  readonly clientKey: string;
  /** 결제 취소 키가 있는지(없으면 환불이 실패한다). 오픈 점검에서 본다 */
  readonly canRefund?: boolean;
  /** 결제창 인증 결과(PCD_AUTH_KEY · PCD_PAY_REQKEY)로 승인한다. 인증 후 10분 안에 불러야 한다 */
  /** cofUrl = 인증 결과의 PCD_PAY_COFURL(승인 요청 주소). 페이플 도메인일 때만 쓰고, 없으면 문서의 고정 주소 */
  confirm(input: { authKey: string; reqKey: string; cofUrl?: string | undefined }): Promise<PaypleFields>;
  /** 승인 취소(전액 또는 부분). payDate = 원거래 결제일 YYYYMMDD */
  cancel(input: { oid: string; payDate: string; amount: number }): Promise<PaypleFields>;
  /** 주문번호로 결제 현재 상태를 찾는다(다건 결과조회, payDate 하루). 없으면 null */
  find(input: { oid: string; payDate: string }): Promise<PaypleTx | null>;
};

const ok = (r: PaypleFields) => r.PCD_PAY_RST === 'success';

export function createPaypleClient(cfg: PaypleConfig, opts: { fetch?: typeof fetch } = {}): PaypleClient {
  const doFetch = opts.fetch ?? fetch;
  const hosts = PAYPLE_HOSTS[cfg.env];

  async function post(url: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    let res: Response;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', Referer: cfg.referer },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      throw new PaypleError('NETWORK', err instanceof Error ? err.message : '결제사 연결 실패', true);
    }
    const text = await res.text();
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new PaypleError(`HTTP_${res.status}`, '결제사 응답을 읽지 못했어요.', res.status >= 500);
    }
    if (res.status >= 500) throw new PaypleError(`HTTP_${res.status}`, String(data.PCD_PAY_MSG ?? '결제사 응답 오류'), true);
    return data;
  }

  /** 취소 · 조회 전 파트너 인증. 돌려받은 키와 주소로 본 요청을 한다 */
  async function partnerAuth(flags: Record<string, string>) {
    const r = await post(`${hosts.cpay}/php/auth.php`, { cst_id: cfg.cstId, custKey: cfg.custKey, ...flags });
    if (r.result !== 'success') throw new PaypleError(String(r.result ?? 'AUTH'), String(r.result_msg ?? '결제사 인증 실패'));
    const returnUrl = String(r.return_url ?? '');
    // 돌려받은 주소는 페이플 도메인일 때만 쓴다
    if (!/^https:\/\/[a-z0-9.-]+\.payple\.kr\//.test(returnUrl)) throw new PaypleError('AUTH_URL', '결제사 인증 주소가 이상해요.');
    return { cstId: String(r.cst_id), custKey: String(r.custKey), authKey: String(r.AuthKey), url: returnUrl };
  }

  return {
    env: cfg.env,
    clientKey: cfg.clientKey,
    canRefund: !!cfg.refundKey,

    async confirm({ authKey, reqKey, cofUrl }) {
      // 결제수단(앱카드 · 카카오페이 · 네이버페이)마다 승인 주소가 다를 수 있어 결제창이 준 주소를 먼저 쓴다(2026-12-22 테스트 계정:
      // 고정 주소로 보내니 '승인 요청 주소를 다시 확인해주세요'). 엉뚱한 곳으로 키를 보내지 않게 페이플 도메인만
      const url = cofUrl && /^https:\/\/[a-z0-9.-]+\.payple\.kr\//.test(cofUrl) ? cofUrl : `${hosts.api}/api/v1/payments/cards/approval/confirm`;
      return (await post(url, {
        PCD_CST_ID: cfg.cstId,
        PCD_CUST_KEY: cfg.custKey,
        PCD_AUTH_KEY: authKey,
        PCD_PAY_REQKEY: reqKey,
      })) as PaypleFields;
    },

    async cancel({ oid, payDate, amount }) {
      if (!cfg.refundKey) throw new PaypleError('NO_REFUND_KEY', '결제 취소 키가 설정되지 않았어요.');
      const a = await partnerAuth({ PCD_PAYCANCEL_FLAG: 'Y' });
      const r = (await post(a.url, {
        PCD_CST_ID: a.cstId,
        PCD_CUST_KEY: a.custKey,
        PCD_AUTH_KEY: a.authKey,
        PCD_REFUND_KEY: cfg.refundKey,
        PCD_PAYCANCEL_FLAG: 'Y',
        PCD_PAY_OID: oid,
        PCD_PAY_DATE: payDate,
        PCD_REFUND_TOTAL: String(amount),
      })) as PaypleFields;
      if (!ok(r)) throw new PaypleError(String(r.PCD_PAY_CODE ?? 'CANCEL'), String(r.PCD_PAY_MSG ?? '결제 취소 실패'));
      return r;
    },

    async find({ oid, payDate }) {
      let lastKey: string | null = null;
      // 하루 거래만 본다. 한 쪽 최대 5000건 — 그 이상이면 다음 쪽
      for (let page = 0; page < 20; page++) {
        const a = await partnerAuth({ PCD_PAYCHK_FLAG: 'Y', PCD_PAYCHK_LIST_FLAG: 'Y' });
        const listUrl = a.url.replace(/PayChkAct\.php$/, 'PayChkActList.php');
        const r = await post(listUrl, {
          PCD_CST_ID: a.cstId,
          PCD_CUST_KEY: a.custKey,
          PCD_AUTH_KEY: a.authKey,
          PCD_PAYCHK_LIST_FLAG: 'Y',
          PCD_START_DATE: payDate,
          PCD_END_DATE: payDate,
          PCD_PAY_TYPE: 'card',
          PCD_LIMIT: 5000,
          ...(lastKey ? { PCD_LASTKEY: lastKey } : {}),
        });
        const data = (r.PCD_DATA ?? {}) as { PCD_HAS_MORE?: boolean; PCD_LASTKEY?: string | null; PCD_CONTENT?: Record<string, unknown>[] };
        if (!data.PCD_CONTENT) throw new PaypleError(String(r.PCD_PAY_CODE ?? 'CHK'), String(r.PCD_PAY_MSG ?? '결제 조회 실패'));
        const hit = data.PCD_CONTENT.find((x) => x.PCD_PAY_OID === oid);
        if (hit) {
          return {
            oid,
            state: String(hit.PCD_PAY_STATE ?? ''),
            amount: Number(hit.PCD_PAY_AMOUNT),
            balance: Number(hit.PCD_PAY_TOTAL),
            payTime: String(hit.PCD_PAY_TIME ?? ''),
            tradeNum: hit.PCD_PAY_CARDTRADENUM ? String(hit.PCD_PAY_CARDTRADENUM) : null,
            raw: hit,
          };
        }
        if (!data.PCD_HAS_MORE || !data.PCD_LASTKEY) return null;
        lastKey = data.PCD_LASTKEY;
      }
      return null;
    },
  };
}

/** 'YYYYMMDDhhmmss' 또는 'YYYY-MM-DD hh:mm:ss'(한국 시간)를 ISO로. 읽지 못하면 null */
export function paypleTimeToIso(v: unknown): string | null {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length < 14) return null;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(8, 10)}:${d.slice(10, 12)}:${d.slice(12, 14)}+09:00`;
}

/** 한국 날짜 YYYYMMDD */
export function kstDate(at: Date | string): string {
  const t = new Date(typeof at === 'string' ? at : at.getTime());
  return new Date(t.getTime() + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '');
}

/** 상품명: 페이플이 막는 문자(& ' " \ < > | 줄바꿈 , +)와 이모지를 빼고 255자로 */
export function payGoodsName(title: string): string {
  const cleaned = title
    .replace(/[&'"\\<>|,+\r\n]/g, ' ')
    .replace(/[^\p{L}\p{N}\s`!@#$%^*()_=\-[\]{};:./?]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || '레슨링크 주문').slice(0, 255);
}
