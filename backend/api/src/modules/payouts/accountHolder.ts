/**
 * 예금주 확인 — 선생님이 적은 예금주와 은행에 등록된 이름을 비교한다. 업체는 볼타(계약 없이 키 발급, 찾은 계좌당 50원).
 * 규격: https://docs.bolta.io/en/docs/api-introduction/bank-account-holder
 *  - 조회할 때마다 비용이 들고 멱등 키가 없다 → 자동으로 다시 조회하지 않고, 한 사람이 하루에 조회할 수 있는 횟수를 막는다.
 *  - 은행에 등록된 이름은 저장하지도, 화면 · 오류 문구로 알려 주지도 않는다(남의 계좌 이름을 알아내는 데 쓰이지 않게).
 */
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';

export type HolderLookup = { state: 'found'; holderName: string } | { state: 'not_found' } | { state: 'unavailable'; note: string };
export type AccountHolderClient = {
  /** 업체 이름(기록용) */
  name: string;
  lookup(bankCode: string, accountNumber: string): Promise<HolderLookup>;
};

/** 한 사람이 24시간 동안 조회할 수 있는 횟수 */
export const DAILY_LIMIT = 5;

const BOLTA_URL = 'https://xapi.bolta.io/v1/bankAccountHolders:inquire';
/** 볼타는 한 건에 최대 45초까지 기다린다 */
const TIMEOUT_MS = 50_000;
/** 계좌 자체의 문제(다시 조회해도 같다). 나머지 오류는 '지금 확인할 수 없음' */
const BAD_ACCOUNT = new Set(['ACCOUNT_NOT_VERIFIED', 'ACCOUNT_NOT_AVAILABLE', 'AMOUNT_REQUIRED', 'AMOUNT_MISMATCH', 'AMOUNT_VERIFICATION_UNAVAILABLE']);

export function createBoltaClient(apiKey: string, fetchImpl: typeof fetch = fetch): AccountHolderClient {
  const authorization = `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
  return {
    name: 'bolta',
    async lookup(bankCode, accountNumber) {
      let res: Response;
      try {
        res = await fetchImpl(BOLTA_URL, {
          method: 'POST',
          headers: { authorization, 'content-type': 'application/json' },
          body: JSON.stringify({ bankCode, accountNumber }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        return { state: 'unavailable', note: err instanceof Error ? err.name : 'network' };
      }
      const body = (await res.json().catch(() => null)) as { holderName?: unknown; code?: unknown; error?: { code?: unknown } } | null;
      if (res.ok) {
        const name = typeof body?.holderName === 'string' ? body.holderName.trim() : '';
        return name ? { state: 'found', holderName: name } : { state: 'unavailable', note: 'empty response' };
      }
      const code = String(body?.error?.code ?? body?.code ?? '');
      return res.status === 400 && BAD_ACCOUNT.has(code) ? { state: 'not_found' } : { state: 'unavailable', note: `${res.status} ${code}`.trim() };
    },
  };
}

/** 비교용 이름: 띄어쓰기 · 괄호 · 회사 표기 · 대소문자 차이를 없앤다 */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKC')
    .replace(/주식회사|\(주\)|㈜/g, '')
    .replace(/[\s().,·・\-_]/g, '')
    .toUpperCase();
}

/** 같은 이름인지. 은행이 긴 이름(외국 이름 등)을 잘라 주는 경우가 있어 8자 이상이면 앞부분만 맞아도 같은 이름으로 본다 */
export function sameHolder(written: string, bankName: string): boolean {
  const a = normalizeName(written);
  const b = normalizeName(bankName);
  if (!a || !b) return false;
  return a === b || (b.length >= 8 && a.startsWith(b));
}

/** 은행에 물어 이름이 맞는지 확인한다. 맞지 않거나 확인할 수 없으면 예외. 외부 호출이라 트랜잭션 밖에서 부른다 */
export async function verifyHolder(
  db: Db,
  client: AccountHolderClient,
  userId: string,
  input: { bankCode: string; accountNumber: string; holderName: string },
  /** 관리자가 지급을 승인하면서 확인할 때는 선생님의 하루 횟수로 막지 않는다 */
  opts: { limit: boolean } = { limit: true },
): Promise<void> {
  if (opts.limit) {
    const used = Number(
      (await db.query<{ n: string }>(`select count(*)::text as n from account_holder_checks where user_id = $1 and created_at > now() - interval '24 hours'`, [userId]))
        .rows[0]!.n,
    );
    if (used >= DAILY_LIMIT) throw new ApiError(429, 'payout.holder_check_limit', '계좌 확인을 여러 번 했어요. 내일 다시 시도하거나 고객센터로 알려 주세요.');
  }
  const r = await client.lookup(input.bankCode, input.accountNumber);
  const result = r.state === 'found' ? (sameHolder(input.holderName, r.holderName) ? 'match' : 'mismatch') : r.state;
  await db.query('insert into account_holder_checks (user_id, provider, result) values ($1, $2, $3)', [userId, client.name, result]);
  if (result === 'match') return;
  if (result === 'mismatch') throw new ApiError(400, 'payout.holder_mismatch', '예금주 이름이 은행에 등록된 이름과 달라요. 통장에 적힌 이름 그대로 넣어 주세요.');
  if (result === 'not_found') throw new ApiError(400, 'payout.account_not_found', '계좌를 찾을 수 없어요. 은행과 계좌번호를 다시 확인해 주세요.');
  if (r.state === 'unavailable') console.error('account holder lookup unavailable', client.name, r.note);
  throw new ApiError(503, 'payout.holder_check_unavailable', '지금은 은행에서 계좌를 확인할 수 없어요. 잠시 뒤 다시 시도해 주세요.');
}
