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
import { consumeIdentity, identityRequired } from './identity.js';
import type { IdentityClient } from './identity.js';
import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { csvCell } from '../../lib/csv.js';
import { ApiError } from '../../lib/errors.js';
import { adjustPaidSettlement, computeWithholding, currentTaxRule, getTaxProfile, logSettlementEvent, payoutAccountOpen } from '../settlements/tax.js';
import type { BizType, IncomeType, TaxpayerKind } from '../settlements/tax.js';
import { DOC_LABEL, missingSettlementDocs } from '../settlements/documents.js';
import { validBusinessNumber } from '../../lib/businessNumber.js';
import type { BusinessType } from './toss.js';
import { rrnOpen } from '../settlements/rrn.js';
import { getSetting } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';
import { normalizeName, verifyHolder } from './accountHolder.js';
import type { AccountHolderClient } from './accountHolder.js';
import { decryptAccount, encryptAccount } from '../../lib/crypto.js';
import { mask } from './accounts.js';
import type { PayoutAccount } from './accounts.js';
import { releaseSettlements } from './service.js';
import type { BankTransferClient, TransferRequest } from './bankTransfer.js';

export type BankPayoutDeps = {
  accountKey: Buffer;
  /** 송금 업체 API. 없으면 대량이체 파일로만 보낸다 */
  transfer?: BankTransferClient | undefined;
  /** 예금주 조회. 없으면 등록할 때 은행 확인 없이 받고, 실명과 예금주가 같은지만 본다 */
  accountHolder?: AccountHolderClient | undefined;
  /** 본인인증(PASS) 업체. 없으면 인증을 시작할 수 없다(정책 payout_identity_required가 켜져 있으면 계좌 등록도 못 한다) */
  identity?: IdentityClient | undefined;
  /** 본인인증 창에서 돌아갈 웹 주소 */
  webBaseUrl?: string | undefined;
};

/** 통장에 찍히는 문구 */
const MEMO = '레슨링크정산';

// --- 계좌번호 암호화 -------------------------------------------------------------------------------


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
  business_type: BusinessType;
  company_name: string | null;
  business_number: string | null;
  representative_name: string | null;
  updated_at: string;
};

async function activeBankAccount(db: SqlExecutor, expertId: string): Promise<AccountRow | undefined> {
  return (
    await db.query<AccountRow>(
      `select id, bank_code, account_masked, holder_name, account_number_enc, business_type, company_name, business_number, representative_name, updated_at::text
         from payout_accounts where expert_id = $1 and is_active and provider = 'bank'`,
      [expertId],
    )
  ).rows[0];
}

function toAccount(r: AccountRow): PayoutAccount {
  return {
    id: r.id,
    provider: 'bank',
    businessType: r.business_type,
    bankCode: r.bank_code,
    accountMasked: r.account_masked,
    holderName: r.holder_name,
    companyName: r.company_name,
    businessNumber: r.business_number,
    representativeName: r.representative_name,
    status: r.account_number_enc ? 'REGISTERED' : 'REVERIFY_REQUIRED',
    canReceive: !!r.account_number_enc,
    updatedAt: r.updated_at,
  };
}

export async function getMyBankAccount(db: SqlExecutor, expertId: string): Promise<PayoutAccount | null> {
  const r = await activeBankAccount(db, expertId);
  return r ? toAccount(r) : null;
}

async function hasOpenPayout(db: SqlExecutor, expertId: string): Promise<boolean> {
  const { rows } = await db.query(
    `select 1 from payouts where expert_id = $1 and provider = 'bank' and status in ('pending', 'reviewing', 'approved', 'processing', 'unknown') limit 1`,
    [expertId],
  );
  return rows.length > 0;
}
const accountLocked = () => new ApiError(409, 'payout.in_progress', '진행 중인 지급이 끝난 뒤에 계좌를 바꿀 수 있어요.');

export type BankAccountInput = {
  bankCode: string;
  accountNumber: string;
  holderName: string;
  consent?: true | undefined;
  /** 개인 / 사업자. 보내지 않으면(예전 앱) 이미 등록한 구분을 그대로 둔다 */
  taxpayerKind?: TaxpayerKind | undefined;
  /** 사업자일 때만 */
  business?: { type: BizType; number: string; name: string; owner: string } | undefined;
};

/**
 * 계좌를 저장한다(이전 계좌는 끄고 계좌번호 원문은 지운다). 가입 중 · 심사 중에도 등록할 수 있다(지급은 승인 뒤 정산이 생겨야 나간다). 예금주 조회 업체가 연결돼 있으면 은행에 등록된 이름과 맞을 때만 저장하고, 세무 정보의 실명(사업자는 상호 · 대표자)과도 같아야 한다.
 * 진행 중인 지급이 있으면 바꾸지 못한다(파일에 들어간 계좌와 달라지지 않게).
 */
export async function saveBankAccount(
  db: Db,
  deps: BankPayoutDeps,
  expertId: string,
  input: BankAccountInput,
): Promise<PayoutAccount> {
  if (input.taxpayerKind === 'business') {
    if (!input.business) throw new ApiError(400, 'payout.company_required', '사업자 정보를 입력해 주세요.');
    if (!validBusinessNumber(input.business.number)) throw new ApiError(400, 'business.invalid_number', '사업자등록번호를 다시 확인해 주세요.');
  }
  const st = (await db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [expertId])).rows[0]?.status;
  if (!st || st === 'suspended') throw new ApiError(403, 'expert.not_approved', '선생님으로 가입한 뒤에 정산 계좌를 등록할 수 있어요.');
  if (await hasOpenPayout(db, expertId)) throw accountLocked();
  if (deps.accountHolder) await verifyHolder(db, deps.accountHolder, expertId, input);
  await db.transaction(async (tx) => {
    if (await hasOpenPayout(tx, expertId)) throw accountLocked();
    const before = await tx.query<{ id: string; provider: string; business_type: BusinessType; company_name: string | null; business_number: string | null; representative_name: string | null }>(
      `update payout_accounts set is_active = false, account_number_enc = null where expert_id = $1 and is_active
       returning id, provider, business_type, company_name, business_number, representative_name`,
      [expertId],
    );
    // 구분: 보낸 값 → 없으면 세무 정보 → 없으면 바꾸기 전 계좌
    const profile = await getTaxProfile(tx, expertId);
    const prev = before.rows.find((r) => r.provider === 'bank');
    const biz =
      input.taxpayerKind === 'business'
        ? { type: input.business!.type, number: input.business!.number.replace(/-/g, ''), name: input.business!.name.trim(), owner: input.business!.owner.trim() }
        : input.taxpayerKind === 'individual'
          ? null
          : profile
            ? profile.taxpayerKind === 'business' && profile.bizNumber && profile.bizName
              ? { type: profile.bizType ?? ('INDIVIDUAL_BUSINESS' as BizType), number: profile.bizNumber, name: profile.bizName, owner: profile.bizOwner }
              : null
            : prev && prev.business_type !== 'INDIVIDUAL' && prev.business_number && prev.company_name
              ? { type: prev.business_type as BizType, number: prev.business_number, name: prev.company_name, owner: prev.representative_name }
              : null;
    // 예금주가 세무 정보의 실명 · 상호 · 대표자와 다르면 지급할 때 빠지므로 저장할 때 알린다. 비교할 이름이 아직 없으면(세무 정보 등록 전 개인) 지급할 때 본다
    if ((profile || biz) && !holderMatches(input.holderName, profile?.legalName ?? null, biz?.name ?? null, biz?.owner ?? null))
      throw new ApiError(400, 'payout.holder_mismatch', biz ? '예금주가 상호 · 대표자 이름과 달라요. 사업자 이름이나 대표자 이름으로 된 계좌를 넣어 주세요.' : '예금주가 세무 정보의 실명과 달라요. 본인 이름으로 된 계좌를 넣어 주세요.');
    // 본인인증(정책이 켜져 있을 때): 예금주(사업자는 대표자)가 방금 인증한 이름과 같아야 한다. 바꿀 때마다 다시 인증
    if (await identityRequired(tx)) await consumeIdentity(tx, expertId, biz ? (biz.owner ?? '') : input.holderName, !!biz);
    // 구분을 골라 보냈으면 세무 정보도 같은 값으로 맞춘다. 사업자로 바꾸면 주민등록번호는 지운다(saveTaxProfile과 같음)
    if (input.taxpayerKind && profile) {
      if (biz)
        await tx.query(
          `update expert_tax_profiles set taxpayer_kind = 'business', biz_number = $2, biz_name = $3, biz_type = $4, biz_owner = $5,
                  rrn_enc = null, rrn_masked = null, is_foreigner = null, rrn_collected_at = null where user_id = $1`,
          [expertId, biz.number, biz.name, biz.type, biz.owner],
        );
      else
        await tx.query(
          `update expert_tax_profiles set taxpayer_kind = 'individual', biz_number = null, biz_name = null, biz_type = null, biz_owner = null where user_id = $1`,
          [expertId],
        );
    }
    await tx.query(
      `insert into payout_accounts (expert_id, provider, bank_code, account_masked, holder_name, account_number_enc, holder_verified_at, holder_verified_by, consent_at,
                                    business_type, company_name, business_number, representative_name)
       values ($1, 'bank', $2, $3, $4, $5, case when $6::text is null then null else now() end, $6, case when $7 then now() end, $8, $9, $10, $11)`,
      [
        expertId,
        input.bankCode,
        mask(input.accountNumber),
        input.holderName,
        encryptAccount(deps.accountKey, input.accountNumber),
        deps.accountHolder?.name ?? null,
        input.consent === true,
        biz?.type ?? 'INDIVIDUAL',
        biz?.name ?? null,
        biz?.number ?? null,
        biz?.owner ?? null,
      ],
    );
    // 다른 사람이 계좌를 바꿔 정산금을 가로채는 일을 본인이 바로 알 수 있게
    if (before.rows.length)
      await notify(tx, expertId, {
        kind: 'notice',
        event: 'account_changed',
        title: '정산 받을 계좌가 바뀌었어요',
        body: `새 계좌 끝 4자리 ${input.accountNumber.slice(-4)}. 직접 바꾸지 않았다면 바로 고객센터로 알려 주세요.`,
        link: '#/pro/settle',
      });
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
  /** 은행에 등록된 이름과 맞는 것을 확인한 때 */
  holderVerifiedAt: string | null;
  legalName: string | null;
  /** 예금주가 실명(사업자는 상호도)과 같은지. 다르면 승인할 수 없다 */
  holderMatches: boolean;
  taxpayerKind: TaxpayerKind | null;
  failureReason: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  completedAt: string | null;
  /** API로 보낸 송금 업체. null이면 대량이체 파일 */
  transferProvider: string | null;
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
  holder_verified_at: string | null;
  legal_name: string | null;
  biz_name: string | null;
  biz_owner: string | null;
  taxpayer_kind: TaxpayerKind | null;
  failure_reason: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  completed_at: string | null;
  transfer_provider: string | null;
  created_at: string;
  payout_account_id: string;
  account_number_enc: string | null;
  account_active: boolean;
};

const SELECT = `
  select p.id, p.expert_id, u.display_name as expert_name, p.status, p.gross_krw::text, p.adjustment_krw::text,
         p.withholding_income_krw::text, p.withholding_local_krw::text, p.amount_krw::text, p.income_type,
         coalesce(array_length(p.settlement_ids, 1), 0) as settlement_count, coalesce(array_length(p.adjustment_ids, 1), 0) as adjustment_count,
         a.bank_code, a.account_masked, a.holder_name, a.holder_verified_at::text, t.legal_name, t.biz_name, t.biz_owner, p.taxpayer_kind, p.failure_reason,
         p.reviewed_at::text, p.approved_at::text, p.completed_at::text, p.transfer_provider, p.created_at::text,
         p.payout_account_id, a.account_number_enc, a.is_active as account_active
    from payouts p
    join payout_accounts a on a.id = p.payout_account_id
    left join users u on u.id = p.expert_id
    left join expert_tax_profiles t on t.user_id = p.expert_id`;

/** 예금주가 세무 정보의 실명 · 상호 · 대표자 가운데 하나와 같은 이름인지 */
export function holderMatches(holder: string, legalName: string | null, bizName: string | null, bizOwner: string | null = null): boolean {
  const h = normalizeName(holder);
  return [legalName, bizName, bizOwner].some((n) => !!n && normalizeName(n) === h);
}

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
  holderVerifiedAt: r.holder_verified_at,
  legalName: r.legal_name,
  holderMatches: holderMatches(r.holder_name, r.legal_name, r.biz_name, r.biz_owner),
  taxpayerKind: r.taxpayer_kind,
  failureReason: r.failure_reason,
  reviewedAt: r.reviewed_at,
  approvedAt: r.approved_at,
  completedAt: r.completed_at,
  transferProvider: r.transfer_provider,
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
  const needRrn = await rrnOpen(db);
  // 사업자 선생님도 원천징수할지는 세무사 답을 받은 뒤 정책으로 정한다. 정하지 않았으면 지급을 만들지 않는다
  const bizWithheld = await getSetting<boolean>(db, 'business_teacher_withholding');
  const canFix = await payoutAccountOpen(db);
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
      const missingDocs = profile ? await missingSettlementDocs(tx, e.expert_id, profile.taxpayerKind) : [];
      const reason = !account?.account_number_enc
        ? '정산 계좌 없음'
        : !profile
          ? '세무 정보(소득 구분 · 원천징수 동의) 없음'
          : !holderMatches(account.holder_name, profile.legalName, profile.bizName, profile.bizOwner)
            ? '예금주가 세무 정보의 실명과 다름'
          : profile.taxpayerKind === 'business' && bizWithheld === null
            ? '사업자 선생님 세금 처리 기준을 정하지 않음(정책)'
          : profile.taxpayerKind === 'individual' && needRrn && !profile.rrnMasked
            ? '주민등록번호 없음'
          : missingDocs.length
            ? `확인된 정산 서류 없음(${missingDocs.map((t) => DOC_LABEL[t]).join(' · ')})`
          : !rule
            ? '적용 중인 원천징수 세율 없음'
            : taxable <= 0
              ? '차감 후 지급할 금액 없음(다음으로 이월)'
              : null;
      if (reason || !account || !profile || !rule) {
        skipped.push({ expertId: e.expert_id, expertName: e.expert_name, amountKrw: taxable, reason: reason ?? '' });
        // 선생님이 고치면 되는 이유만, 등록 · 변경을 받는 동안에만 알린다
        const fix = !canFix || taxable <= 0
          ? null
          : !account?.account_number_enc
            ? '정산 받을 계좌를 등록해 주세요.'
            : !profile
              ? '세무 정보를 등록해 주세요.'
              : !holderMatches(account.holder_name, profile.legalName, profile.bizName, profile.bizOwner)
                ? '예금주가 세무 정보의 이름과 달라요. 계좌나 세무 정보를 고쳐 주세요.'
                : profile.taxpayerKind === 'individual' && needRrn && !profile.rrnMasked
                  ? '주민등록번호를 등록해 주세요.'
                  : missingDocs.length
                    ? `확인된 정산 서류가 필요해요(${missingDocs.map((t) => DOC_LABEL[t]).join(' · ')}).`
                    : null;
        if (fix) await notifySkipped(tx, e.expert_id, fix);
        continue;
      }
      const withheld = profile.taxpayerKind === 'individual' || bizWithheld === true;
      const tax = withheld ? computeWithholding(taxable, rule) : { incomeKrw: 0, localKrw: 0 };
      const amount = taxable - tax.incomeKrw - tax.localKrw;
      const sIds = settlements.map((r) => r.id);
      const aIds = adjustments.map((r) => r.id);
      const pid = (
        await tx.query<{ id: string }>(
          `insert into payouts (expert_id, payout_account_id, provider, status, amount_krw, schedule_type, settlement_ids, adjustment_ids,
                                gross_krw, adjustment_krw, withholding_income_krw, withholding_local_krw, income_type, tax_rule_id, requested_by, taxpayer_kind, withheld)
           values ($1, $2, 'bank', 'pending', $3, 'EXPRESS', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
          [e.expert_id, account.id, amount, sIds, aIds, gross, adj, tax.incomeKrw, tax.localKrw, profile.incomeType, withheld ? rule.id : null, adminId, profile.taxpayerKind, withheld],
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
      await audit(tx, { actorId: adminId, action: 'payout.create', targetType: 'payout', detail: { payoutIds: created, provider: 'bank' } });
    }
  });
  const payouts = await Promise.all(created.map(async (id) => toBankPayout(await loadRow(db, id))));
  return { payouts, skipped };
}

/** 지급에서 빠졌다고 알린다. 지급은 여러 번 만들어 볼 수 있으므로 같은 이유는 일주일에 한 번만 */
async function notifySkipped(tx: SqlExecutor, expertId: string, fix: string) {
  const title = '이번 정산 지급에서 빠졌어요';
  const { rows } = await tx.query(
    `select 1 from notifications where user_id = $1 and title = $2 and body = $3 and created_at > now() - interval '7 days' limit 1`,
    [expertId, title, fix],
  );
  if (!rows.length) await notify(tx, expertId, { kind: 'notice', title, body: fix, link: '#/pro/settle' });
}

/** 묶인 정산 · 조정을 되돌린다(실패 · 취소). 지급 중에 환불된 주문의 정산은 취소되고 그 차감 조정은 없던 일로 */
async function releaseBank(tx: SqlExecutor, id: string, reason: string, actorId: string | null) {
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

async function setStatus(tx: SqlExecutor, row: Row, to: BankPayoutStatus, actorId: string | null, extra = '', reason: string | null = null) {
  await tx.query(`update payouts set status = $2 ${extra} where id = $1`, [row.id, to]);
  await logSettlementEvent(tx, { entity: 'payout', ids: [row.id], from: row.status, to, actorId, reason });
  await audit(tx, { actorId, action: `payout.${to}`, targetType: 'payout', targetId: row.id, detail: { from: row.status, reason } });
}

const conflict = (msg: string) => new ApiError(409, 'payout.bad_status', msg);

/** 묶은 뒤 환불된 주문이 있으면 승인하지도, 보내지도 않는다. 취소하고 다시 만들면 환불된 주문은 빠진다(releaseSettlements) */
async function assertNoRefunded(tx: SqlExecutor, payoutId: string): Promise<void> {
  const { rows } = await tx.query(
    `select 1 from settlements s join orders o on o.id = s.order_id
      where s.payout_id = $1 and o.status in ('refund_requested', 'refunded') limit 1`,
    [payoutId],
  );
  if (rows.length) throw new ApiError(409, 'payout.refunded_order', '묶은 뒤에 환불된 주문이 있어요. 이 지급을 취소하고 다시 만들어 주세요.');
}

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

/**
 * 승인(reviewing → approved). 계좌가 그대로 살아 있고, 예금주가 세무 정보의 실명과 같아야 한다.
 * 예금주 조회가 연결돼 있는데 아직 은행 확인을 하지 않은 계좌(연결 전에 등록)는 여기서 확인한다.
 */
export async function approveBankPayout(db: Db, deps: BankPayoutDeps | undefined, adminId: string, id: string): Promise<BankPayout> {
  if (deps?.accountHolder) {
    const p = await loadRow(db, id);
    if (p.status === 'reviewing' && p.account_active && p.account_number_enc && !p.holder_verified_at) {
      await verifyHolder(
        db,
        deps.accountHolder,
        p.expert_id,
        { bankCode: p.bank_code, accountNumber: decryptAccount(deps.accountKey, p.account_number_enc), holderName: p.holder_name },
        { limit: false },
      );
      await db.query(`update payout_accounts set holder_verified_at = now(), holder_verified_by = $2 where id = $1`, [p.payout_account_id, deps.accountHolder.name]);
    }
  }
  await db.transaction(async (tx) => {
    const row = await loadRow(tx, id, true);
    if (row.status !== 'reviewing') throw conflict('검토 중인 지급만 승인할 수 있어요.');
    await assertNoRefunded(tx, id);
    if (!row.account_active || !row.account_number_enc) throw conflict('선생님 계좌가 바뀌었어요. 이 지급을 취소하고 다시 만들어 주세요.');
    if (!row.legal_name) throw conflict('선생님 세무 정보가 없어요.');
    if (!holderMatches(row.holder_name, row.legal_name, row.biz_name, row.biz_owner))
      throw new ApiError(409, 'payout.holder_mismatch', '예금주가 세무 정보의 실명과 달라요. 선생님이 계좌나 세무 정보를 고치도록 이 지급을 취소해 주세요.');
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

export async function getBankPayout(db: SqlExecutor, id: string): Promise<BankPayout> {
  return toBankPayout(await loadRow(db, id));
}

/** 이체 시도를 기록하고 이체 중(processing)으로 바꾼다. 승인된 지급만, 계좌번호를 풀어 돌려준다 */
async function startTransfer(tx: SqlExecutor, deps: BankPayoutDeps, adminId: string, id: string): Promise<{ row: Row; account: string }> {
  const row = await loadRow(tx, id, true);
  if (row.status !== 'approved') throw conflict('승인된 지급만 보낼 수 있어요.');
  await assertNoRefunded(tx, id);
  if (!row.account_active || !row.account_number_enc) throw conflict('선생님 계좌가 바뀌었어요. 이 지급을 취소하고 다시 만들어 주세요.');
  const account = decryptAccount(deps.accountKey, row.account_number_enc);
  const attempt =
    Number((await tx.query<{ n: string }>(`select count(*)::text as n from payout_transactions where payout_id = $1 and kind = 'export'`, [id])).rows[0]!.n) + 1;
  await tx.query(
    `insert into payout_transactions (payout_id, attempt, kind, idempotency_key, result, amount_krw, recorded_by)
     values ($1, $2, 'export', $3, 'sent', $4, $5)`,
    [id, attempt, `${id}:${attempt}`, row.amount_krw, adminId],
  );
  await setStatus(tx, row, 'processing', adminId);
  return { row, account };
}

/** 자동 송금 한 건을 잡는다(커밋한 뒤에 보낸다). 같은 지급은 한 번만 잡힌다 */
export async function claimForTransfer(db: Db, deps: BankPayoutDeps, adminId: string, id: string, provider: string): Promise<TransferRequest> {
  return db.transaction(async (tx) => {
    const { row, account } = await startTransfer(tx, deps, adminId, id);
    await tx.query(`update payouts set transfer_provider = $2 where id = $1`, [id, provider]);
    return { transferId: id, bankCode: row.bank_code, accountNumber: account, holderName: row.holder_name, amountKrw: Number(row.amount_krw), memo: MEMO };
  });
}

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
      const { row, account } = await startTransfer(tx, deps, adminId, id);
      lines.push([row.bank_code, account, row.holder_name, row.amount_krw, MEMO, id].map(csvCell).join(','));
      total += Number(row.amount_krw);
    }
  });
  return { csv: `\uFEFF${lines.join('\r\n')}\r\n`, count: ids.length, totalKrw: total };
}

/**
 * 은행 결과를 넣는다. processing → success · failed · unknown, unknown → success · failed.
 * adminId가 null이면 자동 송금이 업체 답으로 넣은 결과. 자동 송금이 진행 중이면 손으로 넣지 못한다(업체 답과 어긋나 두 번 보내지 않게).
 * 성공: 정산 지급 완료(이체 중에 환불된 주문은 바로 차감 조정을 만든다), 조정 반영. 실패: 정산 · 조정 되돌림.
 */
export async function recordBankResult(
  db: Db,
  adminId: string | null,
  id: string,
  input: { result: 'success' | 'failed' | 'unknown'; bankRef?: string | undefined; note?: string | undefined },
): Promise<BankPayout> {
  await db.transaction(async (tx) => {
    const row = await loadRow(tx, id, true);
    const ok = row.status === 'processing' || (row.status === 'unknown' && input.result !== 'unknown');
    if (adminId && row.transfer_provider && row.status === 'processing') throw conflict('자동 송금 결과를 기다리는 중이에요. 결과가 자동으로 들어와요.');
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
