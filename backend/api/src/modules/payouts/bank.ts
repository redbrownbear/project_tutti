/**
 * 자체 정산 지급(PayoutManager, provider 'bank') — 2026-12-21 기획서 v1.0.
 * PG 정산금은 회사 계좌로 들어오고, 회사가 선생님 계좌로 직접 이체한다. 1단계는 기업뱅킹 대량이체 파일 + 관리자 결과 입력.
 *
 * 흐름: 지급 묶음 만들기(pending, 정산 → processing, 미반영 조정 → in_payout, 원천세 계산)
 *       → 검토(reviewing) → 승인(approved) → 대량이체 파일 내보내기(processing, 이체 시도 기록)
 *       → 결과 입력: 성공(completed, 정산 paid · 조정 applied) / 실패(failed, 정산 · 조정 되돌림) / 모름(unknown, 그대로 묶어 둠)
 * 성공을 추측하지 않는다. unknown인 동안 묶인 정산은 processing이라 다른 지급에 들어가지 않는다.
 * 계좌번호 원문은 서버 키(SETTLEMENT_ACCOUNT_KEY)로 암호화해 두고 파일을 만들 때만 푼다.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { adjustPaidSettlement, computeWithholding, currentTaxRule, getTaxProfile, logSettlementEvent } from '../settlements/tax.js';
import type { IncomeType } from '../settlements/tax.js';
import { mask } from './accounts.js';
import type { PayoutAccount } from './accounts.js';
import { releaseSettlements } from './service.js';

export type BankPayoutDeps = { accountKey: Buffer };

/** 통장에 찍히는 문구 */
const MEMO = '레슨링크정산';

// --- 계좌번호 암호화 -------------------------------------------------------------------------------

export function encryptAccount(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join(':');
}

export function decryptAccount(key: Buffer, enc: string): string {
  const [v, iv, tag, ct] = enc.split(':');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('bad account cipher');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

/** 환경 변수 값(32바이트, hex 64자 또는 base64) → 키. 잘못된 값이면 undefined */
export function parseAccountKey(v: string | undefined): Buffer | undefined {
  if (!v) return undefined;
  const b = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, 'hex') : Buffer.from(v, 'base64');
  return b.length === 32 ? b : undefined;
}

// --- 정산 계좌 ------------------------------------------------------------------------------------

type AccountRow = {
  id: string;
  bank_code: string;
  account_masked: string;
  holder_name: string;
  account_number_enc: string | null;
  updated_at: string;
};

async function activeBankAccount(db: SqlExecutor, expertId: string): Promise<AccountRow | undefined> {
  return (
    await db.query<AccountRow>(
      `select id, bank_code, account_masked, holder_name, account_number_enc, updated_at::text
         from payout_accounts where expert_id = $1 and is_active and provider = 'bank'`,
      [expertId],
    )
  ).rows[0];
}

function toAccount(r: AccountRow): PayoutAccount {
  return {
    id: r.id,
    provider: 'bank',
    businessType: 'INDIVIDUAL',
    bankCode: r.bank_code,
    accountMasked: r.account_masked,
    holderName: r.holder_name,
    companyName: null,
    status: r.account_number_enc ? 'REGISTERED' : 'REVERIFY_REQUIRED',
    canReceive: !!r.account_number_enc,
    updatedAt: r.updated_at,
  };
}

export async function getMyBankAccount(db: SqlExecutor, expertId: string): Promise<PayoutAccount | null> {
  const r = await activeBankAccount(db, expertId);
  return r ? toAccount(r) : null;
}

/**
 * 계좌를 저장한다(이전 계좌는 끄고 계좌번호 원문은 지운다). 가입 중 · 심사 중에도 등록할 수 있다(지급은 승인 뒤 정산이 생겨야 나간다). 예금주는 관리자가 지급 승인 때 세무 정보의 실명과 함께 확인한다.
 * 진행 중인 지급이 있으면 바꾸지 못한다(파일에 들어간 계좌와 달라지지 않게).
 */
export async function saveBankAccount(
  db: Db,
  deps: BankPayoutDeps,
  expertId: string,
  input: { bankCode: string; accountNumber: string; holderName: string },
): Promise<PayoutAccount> {
  const st = (await db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [expertId])).rows[0]?.status;
  if (!st || st === 'suspended') throw new ApiError(403, 'expert.not_approved', '선생님으로 가입한 뒤에 정산 계좌를 등록할 수 있어요.');
  await db.transaction(async (tx) => {
    const open = (
      await tx.query(
        `select 1 from payouts where expert_id = $1 and provider = 'bank' and status in ('pending', 'reviewing', 'approved', 'processing', 'unknown') limit 1`,
        [expertId],
      )
    ).rows.length;
    if (open) throw new ApiError(409, 'payout.in_progress', '진행 중인 지급이 끝난 뒤에 계좌를 바꿀 수 있어요.');
    await tx.query(`update payout_accounts set is_active = false, account_number_enc = null where expert_id = $1 and is_active`, [expertId]);
    await tx.query(
      `insert into payout_accounts (expert_id, provider, bank_code, account_masked, holder_name, account_number_enc)
       values ($1, 'bank', $2, $3, $4, $5)`,
      [expertId, input.bankCode, mask(input.accountNumber), input.holderName, encryptAccount(deps.accountKey, input.accountNumber)],
    );
  });
  return (await getMyBankAccount(db, expertId))!;
}

// --- 지급 묶음 ------------------------------------------------------------------------------------

export type BankPayoutStatus = 'pending' | 'reviewing' | 'approved' | 'processing' | 'completed' | 'failed' | 'unknown' | 'canceled';
const OPEN: BankPayoutStatus[] = ['pending', 'reviewing', 'approved', 'processing', 'unknown'];

export type BankPayout = {
  id: string;
  expertId: string;
  expertName: string | null;
  status: BankPayoutStatus;
  /** 묶인 정산 실수령액 합 */
  grossKrw: number;
  /** 조정(음수 = 차감) */
  adjustmentKrw: number;
  withholdingIncomeKrw: number;
  withholdingLocalKrw: number;
  /** 실제 이체 금액 */
  amountKrw: number;
  incomeType: IncomeType | null;
  settlementCount: number;
  adjustmentCount: number;
  bankCode: string;
  accountMasked: string;
  holderName: string;
  legalName: string | null;
  failureReason: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  completedAt: string | null;
  createdAt: string;
};

type Row = {
  id: string;
  expert_id: string;
  expert_name: string | null;
  status: BankPayoutStatus;
  gross_krw: string | null;
  adjustment_krw: string;
  withholding_income_krw: string;
  withholding_local_krw: string;
  amount_krw: string;
  income_type: IncomeType | null;
  settlement_count: number;
  adjustment_count: number;
  bank_code: string;
  account_masked: string;
  holder_name: string;
  legal_name: string | null;
  failure_reason: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  completed_at: string | null;
  created_at: string;
  payout_account_id: string;
  account_number_enc: string | null;
  account_active: boolean;
};

const SELECT = `
  select p.id, p.expert_id, u.display_name as expert_name, p.status, p.gross_krw::text, p.adjustment_krw::text,
         p.withholding_income_krw::text, p.withholding_local_krw::text, p.amount_krw::text, p.income_type,
         coalesce(array_length(p.settlement_ids, 1), 0) as settlement_count, coalesce(array_length(p.adjustment_ids, 1), 0) as adjustment_count,
         a.bank_code, a.account_masked, a.holder_name, t.legal_name, p.failure_reason,
         p.reviewed_at::text, p.approved_at::text, p.completed_at::text, p.created_at::text,
         p.payout_account_id, a.account_number_enc, a.is_active as account_active
    from payouts p
    join payout_accounts a on a.id = p.payout_account_id
    left join users u on u.id = p.expert_id
    left join expert_tax_profiles t on t.user_id = p.expert_id`;

const toBankPayout = (r: Row): BankPayout => ({
  id: r.id,
  expertId: r.expert_id,
  expertName: r.expert_name,
  status: r.status,
  grossKrw: Number(r.gross_krw ?? r.amount_krw),
  adjustmentKrw: Number(r.adjustment_krw),
  withholdingIncomeKrw: Number(r.withholding_income_krw),
  withholdingLocalKrw: Number(r.withholding_local_krw),
  amountKrw: Number(r.amount_krw),
  incomeType: r.income_type,
  settlementCount: Number(r.settlement_count),
  adjustmentCount: Number(r.adjustment_count),
  bankCode: r.bank_code,
  accountMasked: r.account_masked,
  holderName: r.holder_name,
  legalName: r.legal_name,
  failureReason: r.failure_reason,
  reviewedAt: r.reviewed_at,
  approvedAt: r.approved_at,
  completedAt: r.completed_at,
  createdAt: r.created_at,
});

async function loadRow(db: SqlExecutor, id: string, lock = false): Promise<Row> {
  const row = (await db.query<Row>(`${SELECT} where p.id = $1 and p.provider = 'bank' ${lock ? 'for update of p' : ''}`, [id])).rows[0];
  if (!row) throw new ApiError(404, 'not_found', '지급이 없어요.');
  return row;
}

export async function listBankPayouts(db: SqlExecutor, status?: BankPayoutStatus): Promise<BankPayout[]> {
  const { rows } = await db.query<Row>(
    `${SELECT} where p.provider = 'bank' ${status ? 'and p.status = $1' : ''} order by p.created_at desc, p.id desc limit 200`,
    status ? [status] : [],
  );
  return rows.map(toBankPayout);
}

/** 선생님 본인 지급 내역(원천세 · 차감 포함) */
export async function listMyBankPayouts(db: SqlExecutor, expertId: string): Promise<BankPayout[]> {
  const { rows } = await db.query<Row>(`${SELECT} where p.provider = 'bank' and p.expert_id = $1 order by p.created_at desc limit 100`, [
    expertId,
  ]);
  return rows.map(toBankPayout);
}

export type Adjustment = {
  id: string;
  expertId: string;
  settlementId: string | null;
  orderId: string | null;
  amountKrw: number;
  reason: string;
  status: string;
  payoutId: string | null;
  note: string | null;
  createdAt: string;
};

export async function listAdjustments(db: SqlExecutor, opts: { expertId?: string | undefined; status?: string | undefined }) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.expertId) where.push(`expert_id = $${args.push(opts.expertId)}`);
  if (opts.status) where.push(`status = $${args.push(opts.status)}`);
  const { rows } = await db.query<{
    id: string;
    expert_id: string;
    settlement_id: string | null;
    order_id: string | null;
    amount_krw: string;
    reason: string;
    status: string;
    payout_id: string | null;
    note: string | null;
    created_at: string;
  }>(
    `select id, expert_id, settlement_id, order_id, amount_krw::text, reason, status, payout_id, note, created_at::text
       from settlement_adjustments ${where.length ? `where ${where.join(' and ')}` : ''} order by created_at desc limit 200`,
    args,
  );
  return rows.map(
    (r): Adjustment => ({
      id: r.id,
      expertId: r.expert_id,
      settlementId: r.settlement_id,
      orderId: r.order_id,
      amountKrw: Number(r.amount_krw),
      reason: r.reason,
      status: r.status,
      payoutId: r.payout_id,
      note: r.note,
      createdAt: r.created_at,
    }),
  );
}

export type Skipped = { expertId: string; expertName: string | null; amountKrw: number; reason: string };

/**
 * 지급 대상 정산(테스트 · 보류 제외)과 미반영 조정을 선생님별로 묶어 지급(pending)을 만든다.
 * 원천세는 이때 지금 세율로 계산해 지급에 고정한다. 계좌 · 세무 정보가 없거나 차감 후 금액이 0 이하이면 만들지 않는다(다음으로 이월).
 */
export async function createBankPayouts(db: Db, adminId: string): Promise<{ payouts: BankPayout[]; skipped: Skipped[] }> {
  const created: string[] = [];
  const skipped: Skipped[] = [];
  await db.transaction(async (tx) => {
    const experts = (
      await tx.query<{ expert_id: string; expert_name: string | null }>(
        `select x.expert_id, u.display_name as expert_name from (
           select expert_id from settlements where status = 'payable' and not is_test
           union select expert_id from settlement_adjustments where status = 'open') x
         left join users u on u.id = x.expert_id order by x.expert_id`,
      )
    ).rows;
    for (const e of experts) {
      const settlements = (
        await tx.query<{ id: string; net_krw: string }>(
          `select id, net_krw::text from settlements where expert_id = $1 and status = 'payable' and not is_test order by id for update`,
          [e.expert_id],
        )
      ).rows;
      const adjustments = (
        await tx.query<{ id: string; amount_krw: string }>(
          `select id, amount_krw::text from settlement_adjustments where expert_id = $1 and status = 'open' order by created_at for update`,
          [e.expert_id],
        )
      ).rows;
      const gross = settlements.reduce((s, r) => s + Number(r.net_krw), 0);
      const adj = adjustments.reduce((s, r) => s + Number(r.amount_krw), 0);
      const taxable = gross + adj;
      const account = await activeBankAccount(tx, e.expert_id);
      const profile = await getTaxProfile(tx, e.expert_id);
      const rule = profile ? await currentTaxRule(tx, profile.incomeType) : null;
      const reason = !account?.account_number_enc
        ? '정산 계좌 없음'
        : !profile
          ? '세무 정보(소득 구분 · 원천징수 동의) 없음'
          : !rule
            ? '적용 중인 원천징수 세율 없음'
            : taxable <= 0
              ? '차감 후 지급할 금액 없음(다음으로 이월)'
              : null;
      if (reason || !account || !profile || !rule) {
        skipped.push({ expertId: e.expert_id, expertName: e.expert_name, amountKrw: taxable, reason: reason ?? '' });
        continue;
      }
      const tax = computeWithholding(taxable, rule);
      const amount = taxable - tax.incomeKrw - tax.localKrw;
      const sIds = settlements.map((r) => r.id);
      const aIds = adjustments.map((r) => r.id);
      const pid = (
        await tx.query<{ id: string }>(
          `insert into payouts (expert_id, payout_account_id, provider, status, amount_krw, schedule_type, settlement_ids, adjustment_ids,
                                gross_krw, adjustment_krw, withholding_income_krw, withholding_local_krw, income_type, tax_rule_id, requested_by)
           values ($1, $2, 'bank', 'pending', $3, 'EXPRESS', $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
          [e.expert_id, account.id, amount, sIds, aIds, gross, adj, tax.incomeKrw, tax.localKrw, profile.incomeType, rule.id, adminId],
        )
      ).rows[0]!.id;
      await tx.query(`update settlements set status = 'processing', payout_id = $2, failure_reason = null where id = any($1::uuid[])`, [sIds, pid]);
      await tx.query(`update settlement_adjustments set status = 'in_payout', payout_id = $2 where id = any($1::uuid[])`, [aIds, pid]);
      await logSettlementEvent(tx, { entity: 'payout', ids: [pid], from: null, to: 'pending', actorId: adminId });
      await logSettlementEvent(tx, { entity: 'settlement', ids: sIds, from: 'payable', to: 'processing', actorId: adminId, reason: pid });
      await logSettlementEvent(tx, { entity: 'adjustment', ids: aIds, from: 'open', to: 'in_payout', actorId: adminId, reason: pid });
      created.push(pid);
    }
    if (created.length > 0) {
      await tx.query(
        `insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, 'payout.create', 'payout', null, $2)`,
        [adminId, JSON.stringify({ payoutIds: created, provider: 'bank' })],
      );
    }
  });
  const payouts = await Promise.all(created.map(async (id) => toBankPayout(await loadRow(db, id))));
  return { payouts, skipped };
}

/** 묶인 정산 · 조정을 되돌린다(실패 · 취소). 지급 중에 환불된 주문의 정산은 취소되고 그 차감 조정은 없던 일로 */
async function releaseBank(tx: SqlExecutor, id: string, reason: string, actorId: string) {
  const sIds = (await tx.query<{ id: string }>(`select id from settlements where payout_id = $1 and status = 'processing'`, [id])).rows.map(
    (r) => r.id,
  );
  await releaseSettlements(tx, id, reason);
  await logSettlementEvent(tx, { entity: 'settlement', ids: sIds, from: 'processing', to: 'payable', actorId, reason });
  const aIds = (
    await tx.query<{ id: string }>(
      `update settlement_adjustments set status = 'open', payout_id = null where payout_id = $1 and status = 'in_payout' returning id`,
      [id],
    )
  ).rows.map((r) => r.id);
  await logSettlementEvent(tx, { entity: 'adjustment', ids: aIds, from: 'in_payout', to: 'open', actorId, reason });
}

async function setStatus(tx: SqlExecutor, row: Row, to: BankPayoutStatus, actorId: string, extra = '', reason: string | null = null) {
  await tx.query(`update payouts set status = $2 ${extra} where id = $1`, [row.id, to]);
  await logSettlementEvent(tx, { entity: 'payout', ids: [row.id], from: row.status, to, actorId, reason });
  await tx.query(
    `insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, $2, 'payout', $3, $4)`,
    [actorId, `payout.${to}`, row.id, JSON.stringify({ from: row.status, reason })],
  );
}

const conflict = (msg: string) => new ApiError(409, 'payout.bad_status', msg);

/** 검토 시작(pending → reviewing) */
export async function reviewBankPayout(db: Db, adminId: string, id: string): Promise<BankPayout> {
  await db.transaction(async (tx) => {
    const row = await loadRow(tx, id, true);
    if (row.status !== 'pending') throw conflict('대기 중인 지급만 검토할 수 있어요.');
    await tx.query(`update payouts set reviewed_by = $2, reviewed_at = now() where id = $1`, [id, adminId]);
    await setStatus(tx, row, 'reviewing', adminId);
  });
  return toBankPayout(await loadRow(db, id));
}

/** 승인(reviewing → approved). 계좌가 그대로 살아 있고 세무 정보가 있어야 한다 */
export async function approveBankPayout(db: Db, adminId: string, id: string): Promise<BankPayout> {
  await db.transaction(async (tx) => {
    const row = await loadRow(tx, id, true);
    if (row.status !== 'reviewing') throw conflict('검토 중인 지급만 승인할 수 있어요.');
    if (!row.account_active || !row.account_number_enc) throw conflict('선생님 계좌가 바뀌었어요. 이 지급을 취소하고 다시 만들어 주세요.');
    if (!row.legal_name) throw conflict('선생님 세무 정보가 없어요.');
    await tx.query(`update payouts set approved_by = $2, approved_at = now() where id = $1`, [id, adminId]);
    await setStatus(tx, row, 'approved', adminId);
  });
  return toBankPayout(await loadRow(db, id));
}

/** 취소(이체 전: pending · reviewing · approved). 정산 · 조정은 다시 지급 대상으로 */
export async function cancelBankPayout(db: Db, adminId: string, id: string, reason: string): Promise<BankPayout> {
  await db.transaction(async (tx) => {
    const row = await loadRow(tx, id, true);
    if (!['pending', 'reviewing', 'approved'].includes(row.status)) throw conflict('이체 전 지급만 취소할 수 있어요.');
    await tx.query(`update payouts set failure_reason = $2 where id = $1`, [id, `취소 — ${reason}`.slice(0, 500)]);
    await setStatus(tx, row, 'canceled', adminId, '', reason);
    await releaseBank(tx, id, `취소 — ${reason}`, adminId);
  });
  return toBankPayout(await loadRow(db, id));
}

const csvCell = (v: string | number) => {
  const s = String(v);
  // 수식으로 읽히는 값 막기 + 따옴표 처리
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * 승인된 지급을 대량이체 파일(CSV)로 내보내고 이체 중(processing)으로 바꾼다. 같은 지급은 한 번만 내보낸다
 * (다시 보내야 하면 결과를 '실패'로 넣고 새 지급을 만든다). 파일 양식은 쓰는 은행 양식에 맞춰 바꿔야 한다(추가 확인 필요).
 */
export async function exportBankFile(
  db: Db,
  deps: BankPayoutDeps,
  adminId: string,
  ids: string[],
): Promise<{ csv: string; count: number; totalKrw: number }> {
  const lines = [['은행코드', '계좌번호', '예금주', '금액', '받는분 통장 표시', '지급ID'].join(',')];
  let total = 0;
  await db.transaction(async (tx) => {
    for (const id of ids) {
      const row = await loadRow(tx, id, true);
      if (row.status !== 'approved') throw conflict('승인된 지급만 파일로 내보낼 수 있어요.');
      if (!row.account_active || !row.account_number_enc) throw conflict('선생님 계좌가 바뀌었어요. 이 지급을 취소하고 다시 만들어 주세요.');
      const attempt =
        Number((await tx.query<{ n: string }>(`select count(*)::text as n from payout_transactions where payout_id = $1 and kind = 'export'`, [id])).rows[0]!.n) + 1;
      await tx.query(
        `insert into payout_transactions (payout_id, attempt, kind, idempotency_key, result, amount_krw, recorded_by)
         values ($1, $2, 'export', $3, 'sent', $4, $5)`,
        [id, attempt, `${id}:${attempt}`, row.amount_krw, adminId],
      );
      await setStatus(tx, row, 'processing', adminId);
      const account = decryptAccount(deps.accountKey, row.account_number_enc);
      lines.push([row.bank_code, account, row.holder_name, row.amount_krw, MEMO, id].map(csvCell).join(','));
      total += Number(row.amount_krw);
    }
  });
  return { csv: `\uFEFF${lines.join('\r\n')}\r\n`, count: ids.length, totalKrw: total };
}

/**
 * 은행 결과를 넣는다. processing → success · failed · unknown, unknown → success · failed.
 * 성공: 정산 지급 완료(이체 중에 환불된 주문은 바로 차감 조정을 만든다), 조정 반영. 실패: 정산 · 조정 되돌림.
 */
export async function recordBankResult(
  db: Db,
  adminId: string,
  id: string,
  input: { result: 'success' | 'failed' | 'unknown'; bankRef?: string | undefined; note?: string | undefined },
): Promise<BankPayout> {
  await db.transaction(async (tx) => {
    const row = await loadRow(tx, id, true);
    const ok = row.status === 'processing' || (row.status === 'unknown' && input.result !== 'unknown');
    if (!ok) throw conflict(row.status === 'unknown' ? '은행 내역을 확인해 성공 또는 실패로 넣어 주세요.' : '이체 중인 지급만 결과를 넣을 수 있어요.');
    const attempt = Number(
      (await tx.query<{ n: string }>(`select count(*)::text as n from payout_transactions where payout_id = $1 and kind = 'export'`, [id])).rows[0]!.n,
    );
    await tx.query(
      `insert into payout_transactions (payout_id, attempt, kind, idempotency_key, result, amount_krw, bank_ref, note, recorded_by)
       select $1, $2, 'result', $3 || ':' || (count(*) + 1), $4, $5, $6, $7, $8 from payout_transactions where payout_id = $1 and kind = 'result'`,
      [id, attempt, `${id}:${attempt}`, input.result, row.amount_krw, input.bankRef ?? null, input.note ?? null, adminId],
    );
    if (input.result === 'unknown') {
      await setStatus(tx, row, 'unknown', adminId, '', input.note ?? null);
      return;
    }
    if (input.result === 'failed') {
      const reason = `이체 실패${input.note ? ` — ${input.note}` : ''}`.slice(0, 500);
      await tx.query(`update payouts set failure_reason = $2 where id = $1`, [id, reason]);
      await setStatus(tx, row, 'failed', adminId, '', input.note ?? null);
      await releaseBank(tx, id, reason, adminId);
      return;
    }
    await setStatus(tx, row, 'completed', adminId, ', completed_at = now(), failure_reason = null', input.bankRef ?? null);
    const paid = (
      await tx.query<{ id: string }>(
        `update settlements set status = 'paid', paid_at = now(), paid_by = $2, paid_note = $3
          where payout_id = $1 and status = 'processing' returning id`,
        [id, adminId, input.bankRef ? `이체 ${input.bankRef}` : null],
      )
    ).rows.map((r) => r.id);
    await logSettlementEvent(tx, { entity: 'settlement', ids: paid, from: 'processing', to: 'paid', actorId: adminId, reason: id });
    const applied = (
      await tx.query<{ id: string }>(
        `update settlement_adjustments set status = 'applied' where payout_id = $1 and status = 'in_payout' returning id`,
        [id],
      )
    ).rows.map((r) => r.id);
    await logSettlementEvent(tx, { entity: 'adjustment', ids: applied, from: 'in_payout', to: 'applied', actorId: adminId, reason: id });
    // 이체 중에 환불된 주문: 이미 돈이 나갔으므로 다음 지급에서 차감
    const refunded = (
      await tx.query<{ id: string }>(
        `select s.id from settlements s join orders o on o.id = s.order_id
          where s.payout_id = $1 and s.status = 'paid' and o.status in ('refund_requested', 'refunded')`,
        [id],
      )
    ).rows.map((r) => r.id);
    for (const sid of refunded) await adjustPaidSettlement(tx, sid, adminId);
  });
  return toBankPayout(await loadRow(db, id));
}
