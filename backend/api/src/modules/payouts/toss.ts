/**
 * 토스페이먼츠 지급대행(v2) 클라이언트. 셀러 등록 · 수정 · 조회와 지급 요청 · 조회.
 * 본문이 있는 요청은 보안 키로 JWE(dir + A256GCM) 암호화하고, 암호화된 응답은 같은 키로 푼다.
 * 서버만 시크릿 키 · 보안 키를 갖는다. 테스트에서는 같은 모양의 가짜를 끼운다.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { TossError } from '../payments/toss.js';

export type SellerStatus = 'APPROVAL_REQUIRED' | 'PARTIALLY_APPROVED' | 'KYC_REQUIRED' | 'APPROVED';
/** 지급을 요청할 수 있는 셀러 상태 */
export const PAYABLE_SELLER: SellerStatus[] = ['PARTIALLY_APPROVED', 'APPROVED'];
export type BusinessType = 'INDIVIDUAL' | 'INDIVIDUAL_BUSINESS' | 'CORPORATE';

export type SellerInput = {
  refSellerId?: string;
  businessType?: BusinessType;
  individual?: { name: string; email: string; phone: string } | null;
  company?: {
    name: string;
    representativeName: string;
    businessRegistrationNumber: string;
    email: string;
    phone: string;
  } | null;
  account?: { bankCode: string; accountNumber: string; holderName: string };
  metadata?: Record<string, string>;
};

export type TossSeller = { id: string; refSellerId: string; status: SellerStatus; [key: string]: unknown };

export type TossPayoutStatus =
  | 'APPROVAL_PENDING'
  | 'REQUESTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELED'
  | 'DELETED'
  | 'REJECTED'
  | 'APPROVAL_REJECTED'
  | 'APPROVAL_EXPIRED';

export type PayoutRequest = {
  refPayoutId: string;
  destination: string;
  scheduleType: 'EXPRESS' | 'SCHEDULED';
  payoutDate?: string;
  amount: { currency: 'KRW'; value: number };
  transactionDescription: string;
  metadata?: Record<string, string>;
};

export type TossPayout = {
  id: string;
  refPayoutId: string;
  destination: string;
  status: TossPayoutStatus;
  amount: { currency: string; value: number };
  error?: { code?: string; message?: string } | null;
  [key: string]: unknown;
};

export type TossPayoutClient = {
  registerSeller(input: SellerInput): Promise<TossSeller>;
  updateSeller(id: string, input: SellerInput): Promise<TossSeller>;
  getSeller(id: string): Promise<TossSeller>;
  requestPayouts(items: PayoutRequest[], idempotencyKey: string): Promise<TossPayout[]>;
  getPayout(id: string): Promise<TossPayout>;
};

/** 토스 지급대행에 필요한 것(키가 없으면 AppDeps.payouts가 비어 있다) */
export type PayoutDeps = { client: TossPayoutClient; securityKey: string };

// --- JWE (compact, alg=dir, enc=A256GCM) ---------------------------------------------------------

function keyBytes(securityKey: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(securityKey)) throw new Error('토스 보안 키는 16진수 64자예요.');
  return Buffer.from(securityKey, 'hex');
}

/** 한국 시간 yyyy-MM-ddTHH:mm:ss+09:00 */
function seoulIso(now = new Date()): string {
  const s = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 19);
  return `${s}+09:00`;
}

export function jweEncrypt(payload: string, securityKey: string, now = new Date()): string {
  const header = { alg: 'dir', enc: 'A256GCM', iat: seoulIso(now), nonce: randomUUID() };
  const protectedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyBytes(securityKey), iv);
  cipher.setAAD(Buffer.from(protectedHeader, 'ascii'));
  const ct = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [protectedHeader, '', iv.toString('base64url'), ct.toString('base64url'), tag.toString('base64url')].join('.');
}

export function jweDecrypt(token: string, securityKey: string): string {
  const parts = token.trim().split('.');
  if (parts.length !== 5) throw new Error('JWE 형식이 아니에요.');
  const [protectedHeader, , iv, ct, tag] = parts as [string, string, string, string, string];
  const header = JSON.parse(Buffer.from(protectedHeader, 'base64url').toString('utf8')) as { alg?: string; enc?: string };
  if (header.alg !== 'dir' || header.enc !== 'A256GCM') throw new Error('지원하지 않는 JWE 알고리즘이에요.');
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(securityKey), Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(protectedHeader, 'ascii'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}

/** 응답 본문: JSON이면 그대로, JWE면 풀어서 */
function parseBody(text: string, securityKey: string): Record<string, unknown> {
  const t = text.trim();
  if (!t) return {};
  const json = t.startsWith('{') || t.startsWith('[') ? t : jweDecrypt(t, securityKey);
  return JSON.parse(json) as Record<string, unknown>;
}

// --- 웹훅 서명 -------------------------------------------------------------------------------------

/**
 * 웹훅 서명 확인: HMAC-SHA256(보안 키, `${본문}:${전송 시각}`)이 서명 헤더의 v1 값 중 하나와 같아야 한다.
 * 전송 시각이 지금과 5분 넘게 차이 나면 거절(재전송 공격).
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  transmissionTime: string | undefined,
  securityKey: string,
  now = new Date(),
): boolean {
  if (!signatureHeader || !transmissionTime) return false;
  const sent = Date.parse(transmissionTime);
  if (!Number.isFinite(sent) || Math.abs(now.getTime() - sent) > 5 * 60_000) return false;
  // 문서가 키를 바이트로 바꿔 쓰는지 문자열 그대로 쓰는지 밝히지 않아 둘 다 받는다(둘 다 우리 보안 키로만 만들 수 있다)
  const msg = `${rawBody}:${transmissionTime}`;
  const candidates = [keyBytes(securityKey), Buffer.from(securityKey, 'utf8')].map((k) =>
    createHmac('sha256', k).update(msg).digest(),
  );
  return signatureHeader
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('v1:'))
    .some((s) => {
      const got = Buffer.from(s.slice(3), 'base64');
      return candidates.some((exp) => got.length === exp.length && timingSafeEqual(got, exp));
    });
}

export function signWebhookForTest(rawBody: string, transmissionTime: string, securityKey: string): string {
  return `v1:${createHmac('sha256', keyBytes(securityKey)).update(`${rawBody}:${transmissionTime}`).digest('base64')}`;
}

// --- 클라이언트 ------------------------------------------------------------------------------------

export function createTossPayoutClient(
  secretKey: string,
  securityKey: string,
  opts: { baseUrl?: string; fetch?: typeof fetch } = {},
): TossPayoutClient {
  keyBytes(securityKey); // 형식이 틀리면 시작할 때 바로 알린다
  const base = opts.baseUrl ?? 'https://api.tosspayments.com';
  const doFetch = opts.fetch ?? fetch;
  const auth = `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;

  async function call(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string) {
    const headers: Record<string, string> = { Authorization: auth, 'TossPayments-api-security-mode': 'ENCRYPTION' };
    if (body !== undefined) headers['Content-Type'] = 'text/plain';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const res = await doFetch(`${base}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: jweEncrypt(JSON.stringify(body), securityKey) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = parseBody(text, securityKey);
    } catch {
      if (res.ok) throw new TossError(502, 'BAD_RESPONSE', '지급대행 응답을 읽지 못했어요.');
    }
    if (!res.ok) {
      const err = (data.error ?? data) as Record<string, unknown>;
      throw new TossError(res.status, String(err.code ?? 'UNKNOWN'), String(err.message ?? '지급대행 응답 오류'));
    }
    return (data.entityBody ?? data) as Record<string, unknown>;
  }

  return {
    registerSeller: async (input) => (await call('POST', '/v2/sellers', input)) as TossSeller,
    updateSeller: async (id, input) => (await call('POST', `/v2/sellers/${encodeURIComponent(id)}`, input)) as TossSeller,
    getSeller: async (id) => (await call('GET', `/v2/sellers/${encodeURIComponent(id)}`)) as TossSeller,
    requestPayouts: async (items, key) => {
      const body = await call('POST', '/v2/payouts', items, key);
      return ((body.items as TossPayout[] | undefined) ?? []) as TossPayout[];
    },
    getPayout: async (id) => (await call('GET', `/v2/payouts/${encodeURIComponent(id)}`)) as TossPayout,
  };
}
