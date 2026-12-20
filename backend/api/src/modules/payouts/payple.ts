/**
 * 페이플 정산지급대행(플랫폼정산자동화) 서버 클라이언트. 문서: https://docs.payple.kr/v2/hub-payout
 * 요청마다 파트너 인증(/oauth/token, 토큰 60초)을 새로 받는다. 등록한 서버 IP(화이트리스트)에서만 통한다.
 * 테스트(demohub)와 라이브(hub)는 cst_id · custKey가 다르다. 결제(cpay) 키와 섞지 않는다.
 */
import { randomBytes } from 'node:crypto';

export type PaypleHubEnv = 'test' | 'live';

export type PaypleHubConfig = { env: PaypleHubEnv; cstId: string; custKey: string };

export const PAYPLE_HUB_HOSTS = { test: 'https://demohub.payple.kr', live: 'https://hub.payple.kr' } as const;

/** 페이플 정산지급대행 응답(값은 대부분 문자열) */
export type HubResult = Record<string, unknown> & { result?: string; message?: string };

export class PaypleHubError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** 연결 실패 · 5xx — 다시 시도할 만한 오류 */
    readonly transient = false,
  ) {
    super(message);
  }
}

export type AccountInquiry = {
  bankCode: string;
  accountNumber: string;
  /** 0 = 개인 · 개인사업자(생년월일 YYMMDD), 6 = 법인(사업자번호 10자리) */
  holderInfoType: '0' | '6';
  holderInfo: string;
  subId: string;
};

export type PaypleHubClient = {
  readonly env: PaypleHubEnv;
  /** 계좌 실명조회 → 예금주명 · 빌링키(billing_tran_id) */
  inquireAccount(input: AccountInquiry): Promise<HubResult>;
  /** 이체 대기 등록(실제 이체는 아직). distinctKey로 중복 이체를 막는다 */
  requestTransfer(input: { billingTranId: string; amount: number; distinctKey: string; subId: string; printContent: string }): Promise<HubResult>;
  /** 그룹의 대기 건을 실행(NOW) 또는 취소(CANCEL). 응답은 접수 결과일 뿐 이체 결과가 아니다 */
  executeTransfer(input: { groupKey: string; billingTranId: string; type: 'NOW' | 'CANCEL'; webhookUrl?: string | undefined }): Promise<HubResult>;
  /** 건별 실행결과 조회(distinct_key) */
  getTransfer(distinctKey: string): Promise<HubResult>;
};

export function createPaypleHubClient(cfg: PaypleHubConfig, opts: { fetch?: typeof fetch } = {}): PaypleHubClient {
  const doFetch = opts.fetch ?? fetch;
  const base = PAYPLE_HUB_HOSTS[cfg.env];

  async function post(path: string, body: Record<string, unknown>, token?: string): Promise<HubResult> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      throw new PaypleHubError('NETWORK', err instanceof Error ? err.message : '지급대행 연결 실패', true);
    }
    const data = (await res.json().catch(() => null)) as HubResult | null;
    if (!data) throw new PaypleHubError(`HTTP_${res.status}`, '지급대행 응답을 읽지 못했어요.', res.status >= 500);
    if (res.status >= 500) throw new PaypleHubError(`HTTP_${res.status}`, String(data.message ?? '지급대행 응답 오류'), true);
    return data;
  }

  /** 파트너 인증. code = 영문+숫자 10자리(우리가 만든다) */
  async function token(): Promise<string> {
    const code = randomBytes(8).toString('hex').slice(0, 10);
    const r = await post('/oauth/token', { cst_id: cfg.cstId, custKey: cfg.custKey, code });
    if (r.result !== 'T0000' || typeof r.access_token !== 'string') {
      throw new PaypleHubError(String(r.result ?? 'AUTH'), String(r.message ?? '지급대행 인증 실패'));
    }
    return r.access_token;
  }

  const keys = { cst_id: cfg.cstId, custKey: cfg.custKey };
  return {
    env: cfg.env,
    async inquireAccount(i) {
      return post(
        '/inquiry/real_name',
        {
          ...keys,
          sub_id: i.subId,
          bank_code_std: i.bankCode,
          account_num: i.accountNumber,
          account_holder_info_type: i.holderInfoType,
          account_holder_info: i.holderInfo,
        },
        await token(),
      );
    },
    async requestTransfer(i) {
      return post(
        '/transfer/request',
        {
          ...keys,
          sub_id: i.subId,
          distinct_key: i.distinctKey,
          billing_tran_id: i.billingTranId,
          tran_amt: String(i.amount),
          print_content: i.printContent,
        },
        await token(),
      );
    },
    async executeTransfer(i) {
      return post(
        '/transfer/execute',
        {
          ...keys,
          group_key: i.groupKey,
          billing_tran_id: i.billingTranId,
          execute_type: i.type,
          ...(i.webhookUrl ? { webhook_url: i.webhookUrl } : {}),
        },
        await token(),
      );
    },
    async getTransfer(distinctKey) {
      return post('/transfer/result', { ...keys, distinct_key: distinctKey }, await token());
    },
  };
}

/**
 * 이체 결과 코드 → 우리 지급 상태. A0000 = 완료. 계좌 오류(A0002 · A0009) · 장기 미실행 취소(A0099)는 실패.
 * 그 밖(처리 중 A0001, 내부 오류 A0003, 시간 초과 A0007, 통신 불가 A0999, 조회 결과 없음 등)은 확정 전 —
 * 페이플이 30분마다 다시 확인해 웹훅을 다시 보내므로 상태를 바꾸지 않는다.
 */
export function transferStatus(result: string | undefined): 'completed' | 'failed' | 'pending' {
  if (result === 'A0000') return 'completed';
  if (result === 'A0002' || result === 'A0009' || result === 'A0099') return 'failed';
  return 'pending';
}

/** 이체 실행 불가 시간(매일 23:00 ~ 다음 날 01:00, 한국 시간) */
export function inTransferBlackout(now: Date = new Date()): boolean {
  const h = new Date(now.getTime() + 9 * 3600_000).getUTCHours();
  return h >= 23 || h < 1;
}
