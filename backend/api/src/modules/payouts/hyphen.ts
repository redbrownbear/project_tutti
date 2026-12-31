/**
 * 하이픈 입금이체(송금대행) 클라이언트. 규격: https://www.hyphen.im/product-api/view?seq=100 (2026-12-30 확인)
 * 하이픈이 발급한 가상계좌에 넣어 둔 회사 돈에서 선생님 계좌로 보낸다.
 *  - 거래 구분은 '보낸 날 + 6자리 일련번호'뿐이다 → 지급 id와의 짝을 hyphen_transfers에 남기고, 짝을 먼저 저장한 다음 보낸다(지급마다 한 번만).
 *  - successYn: Y 이체 성공 · N 전문 실패 · W 시간 초과 · R 재시도 필요. 성공은 Y만 믿는다.
 *  - N · W · R은 돈이 나갔는지 확실하지 않다 → '결과 모름'으로 두고 다시 보내지 않는다. 송금 전에 거절된 것이 분명한 코드(REJECTED)와
 *    하이픈이 '돈이 나가지 않은 실패'라고 확인해 준 코드(HYPHEN_FAIL_CODES)만 실패로 처리한다(정산이 다시 지급 대상이 된다).
 *  - 받는 분 이름을 보내는 칸이 없다 → 예금주 확인은 accountHolder.ts(볼타)가 맡는다.
 */
import type { Db } from '../../lib/db/types.js';
import { kstDate } from '../../lib/kst.js';
import type { BankTransferClient, TransferResult } from './bankTransfer.js';

export type HyphenConfig = {
  /** test = 송금 테스트용 주소(돈이 나가지 않는다) */
  env: 'test' | 'live';
  userId: string;
  hkey: string;
  ekey: string;
  msalt: string;
  kscode: string;
  compCode: string;
  /** 발급받은 가상계좌(돈이 나가는 계좌) */
  bankCode: string;
  account: string;
  /** 돈이 나가지 않은 것이 확실한 응답 코드 */
  failCodes?: ReadonlySet<string> | undefined;
};

const BASE = 'https://api.hyphen.im';
const TIMEOUT_MS = 60_000;
/** 일련번호를 한 번에 하나씩 매기기 위한 잠금 번호 */
const SEQ_LOCK = 70_417_002;

/**
 * 송금 요청이 은행에 가기 전에 거절된 코드. 하이픈 공식 응답코드표(실시간 펌뱅킹 은행응답코드.xlsx 「송금대행」, 2026-12-30)에서
 * 뜻이 분명한 것만 골랐다. 중복(KS05) · 처리 중(KS99) · 응답 미수신(KS22) · 내부 에러(KS04, KS15, KS16, KS98) 등은 넣지 않는다.
 */
const REJECTED: ReadonlySet<string> = new Set([
  'KS03', // 업체코드 확인불가, 서비스 이용불가 상태
  'KS11', // 잔액 부족
  'KS12', // 등록되지 않은 출금계좌
  'KS13', // 지원하지 않는 전문종류
  'KS19', // 서비스 가능 시간 아님
  'KS20', // 요청날짜 상이
  'KS21', // 은행코드 아님
  'KS23', // 이체금액 포맷오류
  'KS24', // 건당 최소금액 미만
  'KS25', // 건당 최대금액 초과
  'KS26', // 업체 당월 출금한도 초과
  'KS27', // 은행 당월 출금한도 초과
  'KS28', // 계약 외 서비스 요청
  'KS32', // 전문 포맷 · 은행코드 오류
]);

type Reply = {
  successYn?: unknown;
  replyCode?: unknown;
  replyMessage?: unknown;
  resultCode?: unknown;
  tradeTime?: unknown;
  amount?: unknown;
  inAccountNo?: unknown;
};

const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const digits = (v: unknown) => str(v).replace(/\D/g, '');

export function createHyphenClient(cfg: HyphenConfig, db: Db, fetchImpl: typeof fetch = fetch): BankTransferClient {
  async function post(path: string, body: Record<string, string>): Promise<Reply> {
    const res = await fetchImpl(BASE + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-id': cfg.userId,
        Hkey: cfg.hkey,
        ...(cfg.env === 'test' ? { 'hyphen-gustation': 'Y' } : {}),
      },
      body: JSON.stringify({ ekey: cfg.ekey, msalt: cfg.msalt, kscode: cfg.kscode, compCode: cfg.compCode, bankCode: cfg.bankCode, ...body }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => null)) as Reply | null;
    if (!res.ok || !json || typeof json !== 'object') throw new Error(`하이픈 응답 오류(HTTP ${res.status})`);
    return json;
  }

  const note = (r: Reply) =>
    `하이픈 ${str(r.successYn) || '?'} ${[str(r.replyCode), str(r.resultCode)].filter(Boolean).join('/')} ${str(r.replyMessage)}`.trim().slice(0, 200);
  const sendRejected = (r: Reply) =>
    str(r.successYn) === 'N' && [str(r.resultCode), str(r.replyCode)].some((c) => REJECTED.has(c) || cfg.failCodes?.has(c) === true);
  // 조회의 replyCode는 조회 요청 자체가 거절된 이유일 수 있다(예: 서비스 시간 아님) → 처리결과(resultCode)와 확인받은 코드만 본다
  const lookupFailed = (r: Reply) => str(r.successYn) === 'N' && cfg.failCodes?.has(str(r.resultCode)) === true;

  /** 이 지급의 일련번호를 매겨 저장한다. 이미 있으면 보낸 적이 있는 지급이라 던진다 */
  async function reserve(payoutId: string): Promise<{ date: string; seq: string }> {
    const date = kstDate(Date.now());
    return db.transaction(async (tx) => {
      await tx.query('select pg_advisory_xact_lock($1)', [SEQ_LOCK]);
      const row = (
        await tx.query<{ seq_no: number }>(
          `insert into hyphen_transfers (payout_id, send_date, seq_no)
           select $1, $2::date, coalesce(max(seq_no) + 1, 0) from hyphen_transfers where send_date = $2::date
           on conflict (payout_id) do nothing returning seq_no`,
          [payoutId, date],
        )
      ).rows[0];
      if (!row) throw new Error('이미 하이픈에 보낸 지급이에요');
      return { date, seq: String(row.seq_no).padStart(6, '0') };
    });
  }

  return {
    name: cfg.env === 'live' ? 'hyphen' : 'hyphen-test',

    async send(req): Promise<TransferResult> {
      if (!Number.isSafeInteger(req.amountKrw) || req.amountKrw <= 0) throw new Error('송금 금액이 올바르지 않아요');
      const { date, seq } = await reserve(req.transferId);
      const r = await post(cfg.env === 'live' ? '/hb0081000748' : '/hb0082000748', {
        outAccount: cfg.account,
        seqNo: seq,
        amount: String(req.amountKrw),
        inBankCode: req.bankCode,
        inAccount: req.accountNumber.replace(/\D/g, ''),
        inPrintContent: req.memo,
      });
      if (str(r.successYn) === 'Y') return { state: 'success', bankRef: `${date}-${seq}` };
      if (sendRejected(r)) return { state: 'failed', bankRef: `${date}-${seq}`, note: note(r) };
      throw new Error(note(r));
    },

    async lookup(transferId): Promise<TransferResult> {
      const t = (
        await db.query<{ send_date: string; seq_no: number; amount_krw: string }>(
          `select h.send_date::text, h.seq_no, p.amount_krw::text from hyphen_transfers h join payouts p on p.id = h.payout_id where h.payout_id = $1`,
          [transferId],
        )
      ).rows[0];
      if (!t) return { state: 'not_found' };
      const seq = String(t.seq_no).padStart(6, '0');
      const ref = `${t.send_date}-${seq}`;
      const r = await post('/hb0081000749', { proc_code: '1', oriSeqNo: seq, inquiryDate: t.send_date.replaceAll('-', '') });
      if (str(r.successYn) === 'Y') {
        // 다른 거래의 결과를 우리 것으로 받아들이지 않도록 금액을 맞춰 본다
        if (digits(r.amount) !== t.amount_krw) return { state: 'pending', note: `하이픈 조회 금액이 달라요(${str(r.amount) || '없음'})` };
        return { state: 'success', bankRef: ref };
      }
      if (lookupFailed(r)) return { state: 'failed', bankRef: ref, note: note(r) };
      return { state: 'pending', note: note(r) };
    },
  };
}

/**
 * 환경 변수 → 클라이언트. 값이 하나라도 비면 undefined(연결 전).
 * DEV에서는 테스트용 주소만, LIVE에서는 실제 송금만 통한다 — DEV에서 진짜 돈이 나가거나, LIVE에서 보내지도 않고 '완료'가 되는 일을 막는다.
 */
export function hyphenFromEnv(env: (k: string) => string | undefined, db: Db, fetchImpl: typeof fetch = fetch): BankTransferClient | undefined {
  const mode = env('HYPHEN_ENV');
  if (mode !== 'test' && mode !== 'live') return undefined;
  if ((env('DEV_ACCESS') === '1') !== (mode === 'test')) {
    console.error(`HYPHEN_ENV=${mode} is not allowed in this environment`);
    return undefined;
  }
  const [userId, hkey, ekey, msalt, kscode, compCode, bankCode, account] = [
    'HYPHEN_USER_ID',
    'HYPHEN_HKEY',
    'HYPHEN_EKEY',
    'HYPHEN_MSALT',
    'HYPHEN_KSCODE',
    'HYPHEN_COMP_CODE',
    'HYPHEN_BANK_CODE',
    'HYPHEN_ACCOUNT',
  ].map((k) => env(k)?.trim());
  if (!userId || !hkey || !ekey || !msalt || !kscode || !compCode || !bankCode || !account) return undefined;
  const failCodes = new Set((env('HYPHEN_FAIL_CODES') ?? '').split(/[\s,]+/).filter(Boolean));
  return createHyphenClient({ env: mode, userId, hkey, ekey, msalt, kscode, compCode, bankCode, account: account.replace(/\D/g, ''), failCodes }, db, fetchImpl);
}
