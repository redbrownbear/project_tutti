/**
 * 자동 송금 — 승인된 자체 정산 지급을 송금 업체 API(송금대행 · 펌뱅킹)로 보낸다. 업체와 상관없는 부분만 여기 있다.
 * 업체는 BankTransferClient를 구현해 index.ts의 bankPayout.transfer에 넣는다(하이픈: hyphen.ts).
 *
 * 두 번 보내지 않는 규칙:
 *  1) 보내기 전에 지급을 processing으로 바꾸고 시도를 기록해 커밋한다 → 동시에 눌러도 한 번만 나간다.
 *  2) 업체에 보내는 거래 번호는 지급 id로 고정한다(업체 쪽 중복 방지에도 쓴다).
 *  3) 응답을 못 받거나 조회되지 않으면 실패로 보지 않고 '결과 모름'으로 둔다. 자동으로 다시 보내지 않는다.
 *     업체가 '실패'라고 답했을 때만 정산을 다시 지급 대상으로 돌린다.
 */
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { selfSettlementEnabled } from '../settlements/tax.js';
import { claimForTransfer, getBankPayout, recordBankResult } from './bank.js';
import type { BankPayout, BankPayoutDeps } from './bank.js';

export type TransferRequest = {
  /** 거래 번호(지급 id). 같은 번호로는 한 번만 이체돼야 한다 */
  transferId: string;
  bankCode: string;
  accountNumber: string;
  holderName: string;
  amountKrw: number;
  /** 받는 분 통장 표시 */
  memo: string;
};
export type TransferResult = {
  /** pending: 접수됨 · 처리 중, not_found: 업체에 그 거래 번호가 없음(조회에서만) */
  state: 'success' | 'failed' | 'pending' | 'not_found';
  bankRef?: string | undefined;
  note?: string | undefined;
};
export type BankTransferClient = {
  /** 업체 이름(기록용) */
  name: string;
  /** 이체 요청. 확실한 거절만 failed로 답하고, 시간 초과 · 알 수 없는 응답은 예외를 던진다 */
  send(req: TransferRequest): Promise<TransferResult>;
  /** 거래 번호로 결과 조회 */
  lookup(transferId: string): Promise<TransferResult>;
};

/** 이 시간이 지나도 결과가 없으면 '결과 모름'으로 바꿔 관리자가 보게 한다 */
const STALE_MIN = 30;

/** 자동 송금을 쓸 수 있는지: 업체 연결 + 정책 bank_auto_transfer_enabled + 자체 정산 켜짐 */
export async function autoTransferReady(db: Db, deps: BankPayoutDeps | undefined): Promise<boolean> {
  return !!deps?.transfer && (await getSetting<boolean>(db, 'bank_auto_transfer_enabled')) === true && (await selfSettlementEnabled(db));
}

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 200);

/** 업체 답을 반영한다. 그 사이 다른 쪽(송금 응답 · 동기화)이 먼저 반영했으면 그대로 둔다 */
async function record(db: Db, id: string, input: { result: 'success' | 'failed' | 'unknown'; bankRef?: string | undefined; note?: string | undefined }): Promise<void> {
  try {
    await recordBankResult(db, null, id, input);
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'payout.bad_status')) throw err;
  }
}

async function apply(db: Db, id: string, r: TransferResult): Promise<void> {
  if (r.state === 'success' || r.state === 'failed') await record(db, id, { result: r.state, bankRef: r.bankRef, note: r.note });
}

/** 승인된 지급 한 건을 송금한다. 결과가 바로 오면 반영하고, 아니면 동기화(syncBankTransfers)가 이어서 확인한다 */
export async function sendBankPayout(db: Db, deps: BankPayoutDeps | undefined, adminId: string, id: string): Promise<BankPayout> {
  const client = deps?.transfer;
  if (!deps || !client || !(await autoTransferReady(db, deps))) throw new ApiError(503, 'payout.auto_off', '자동 송금이 켜져 있지 않아요.');
  const req = await claimForTransfer(db, deps, adminId, id, client.name);
  let r: TransferResult;
  try {
    r = await client.send(req);
  } catch (err) {
    // 돈이 나갔는지 알 수 없다 → 묶어 두고 조회로 확인
    await record(db, id, { result: 'unknown', note: `송금 결과 확인 필요 — ${errText(err)}` });
    return getBankPayout(db, id);
  }
  await apply(db, id, r);
  return getBankPayout(db, id);
}

/** 결과를 기다리는 자동 송금을 업체에 다시 물어 반영한다(/jobs/payouts). 정책을 꺼도 이미 보낸 건은 확인한다 */
export async function syncBankTransfers(db: Db, deps: BankPayoutDeps | undefined): Promise<{ checked: number; errors: number }> {
  const client = deps?.transfer;
  if (!client) return { checked: 0, errors: 0 };
  const { rows } = await db.query<{ id: string; status: string; stale: boolean }>(
    `select id, status, updated_at < now() - make_interval(mins => $2) as stale from payouts
      where provider = 'bank' and transfer_provider = $1 and status in ('processing', 'unknown') order by updated_at limit 100`,
    [client.name, STALE_MIN],
  );
  let errors = 0;
  for (const p of rows) {
    try {
      const r = await client.lookup(p.id);
      if (r.state === 'success' || r.state === 'failed') await apply(db, p.id, r);
      else if (p.status === 'processing' && p.stale)
        await record(db, p.id, { result: 'unknown', note: r.state === 'not_found' ? '송금 업체에서 거래를 찾지 못함' : `${STALE_MIN}분 넘게 처리 중${r.note ? ` — ${r.note}` : ''}` });
    } catch (err) {
      errors += 1;
      console.error('bank transfer sync', p.id, errText(err));
    }
  }
  return { checked: rows.length, errors };
}
