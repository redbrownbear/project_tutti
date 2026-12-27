/**
 * 선생님 정산 계좌 = 토스 지급대행 셀러. 계좌 저장(셀러 등록 · 수정)과 셀러 상태 반영.
 * 지급 자체는 service.ts.
 */
import { randomBytes } from 'node:crypto';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { TossError } from '../payments/toss.js';
import type { BusinessType, SellerInput, SellerStatus, TossSeller } from './toss.js';
import { PAYABLE_SELLER } from './service.js';
import type { PayoutDeps } from './service.js';

// --- 정산 계좌(셀러) ------------------------------------------------------------------------------

export type PayoutAccount = {
  id: string;
  /** 지급대행 회사. 화면은 이 값으로 입력 칸을 고른다 */
  provider: 'toss' | 'payple' | 'bank';
  businessType: BusinessType;
  bankCode: string;
  accountMasked: string;
  holderName: string;
  companyName: string | null;
  /** 자체 정산의 사업자 계좌만: 사업자등록번호(숫자 10자리) · 대표자 */
  businessNumber?: string | null;
  representativeName?: string | null;
  /** 토스: 셀러 상태, 페이플: VERIFIED | REVERIFY_REQUIRED */
  status: string | null;
  /** 지급 받을 수 있는 상태인지(본인인증까지 끝남) */
  canReceive: boolean;
  updatedAt: string;
};

type AccountRow = {
  id: string;
  business_type: BusinessType;
  bank_code: string;
  account_masked: string;
  holder_name: string;
  company_name: string | null;
  toss_seller_id: string | null;
  toss_status: SellerStatus | null;
  updated_at: string;
};

const ACCOUNT_COLS =
  'id, business_type, bank_code, account_masked, holder_name, company_name, toss_seller_id, toss_status, updated_at::text';

function toAccount(r: AccountRow): PayoutAccount {
  return {
    id: r.id,
    provider: 'toss',
    businessType: r.business_type,
    bankCode: r.bank_code,
    accountMasked: r.account_masked,
    holderName: r.holder_name,
    companyName: r.company_name,
    status: r.toss_status,
    canReceive: r.toss_status !== null && PAYABLE_SELLER.includes(r.toss_status),
    updatedAt: r.updated_at,
  };
}

export type PayoutAccountInput = {
  businessType: BusinessType;
  bankCode: string;
  accountNumber: string;
  holderName: string;
  email: string;
  phone: string;
  company?: { name: string; representativeName: string; businessRegistrationNumber: string } | undefined;
};

export function mask(accountNumber: string): string {
  return `****${accountNumber.slice(-4)}`;
}

function newRefSellerId(): string {
  // 영문 · 숫자 12자(토스 7~20자)
  return `ll${randomBytes(8).toString('hex').slice(0, 10)}`;
}

async function activeAccount(db: SqlExecutor, expertId: string): Promise<AccountRow | undefined> {
  return (
    await db.query<AccountRow>(`select ${ACCOUNT_COLS} from payout_accounts where expert_id = $1 and is_active and provider = 'toss'`, [expertId])
  ).rows[0];
}

export async function requireApprovedExpert(db: SqlExecutor, userId: string): Promise<void> {
  const st = (await db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [userId])).rows[0];
  if (st?.status !== 'approved') throw new ApiError(403, 'expert.not_approved', '승인된 선생님만 정산 계좌를 등록할 수 있어요.');
}

/** 내 정산 계좌. 본인인증 · 심사 중이면 토스에 상태를 다시 물어 본다. */
export async function getMyPayoutAccount(
  db: Db,
  deps: PayoutDeps | undefined,
  expertId: string,
): Promise<PayoutAccount | null> {
  let row = await activeAccount(db, expertId);
  if (!row) return null;
  if (deps && row.toss_seller_id && row.toss_status !== 'APPROVED') {
    try {
      await applySeller(db, await deps.client.getSeller(row.toss_seller_id));
      row = (await activeAccount(db, expertId)) ?? row;
    } catch (err) {
      console.error('seller refresh failed', expertId, err);
    }
  }
  return toAccount(row);
}

/**
 * 정산 계좌를 등록하거나 바꾼다. 처음이면 토스에 셀러를 만들고, 이미 있으면 같은 셀러의 정보를 고친다.
 * 개인 · 개인사업자는 토스가 휴대폰으로 본인인증 문자를 보낸다(인증 전에는 지급 불가).
 * 계좌번호 원문은 저장하지 않는다.
 */
export async function savePayoutAccount(
  db: Db,
  deps: PayoutDeps,
  expertId: string,
  input: PayoutAccountInput,
): Promise<PayoutAccount> {
  await requireApprovedExpert(db, expertId);
  const isCompany = input.businessType !== 'INDIVIDUAL';
  if (isCompany && !input.company) throw new ApiError(400, 'payout.company_required', '사업자 정보를 입력해 주세요.');
  const processing = (
    await db.query<{ n: string }>(`select count(*)::text as n from payouts where expert_id = $1 and status in ('creating', 'approval_pending', 'requested', 'in_progress')`, [expertId])
  ).rows[0]!;
  if (Number(processing.n) > 0) throw new ApiError(409, 'payout.in_progress', '지급이 진행 중이라 지금은 계좌를 바꿀 수 없어요.');

  const cur = await activeAccount(db, expertId);
  const sellerBody: SellerInput = {
    businessType: input.businessType,
    account: { bankCode: input.bankCode, accountNumber: input.accountNumber, holderName: input.holderName },
    ...(isCompany
      ? { company: { ...input.company!, email: input.email, phone: input.phone }, individual: null }
      : { individual: { name: input.holderName, email: input.email, phone: input.phone }, company: null }),
  };

  let seller: TossSeller;
  let refSellerId: string;
  try {
    if (cur?.toss_seller_id) {
      seller = await deps.client.updateSeller(cur.toss_seller_id, sellerBody);
      refSellerId = seller.refSellerId;
    } else {
      refSellerId = newRefSellerId();
      seller = await deps.client.registerSeller({ refSellerId, ...sellerBody, metadata: { expertId } });
    }
  } catch (err) {
    if (err instanceof TossError && err.httpStatus < 500) {
      throw new ApiError(400, 'payout.seller_rejected', `계좌 등록이 거절됐어요: ${err.message}`);
    }
    throw new ApiError(502, 'payout.unavailable', '지급대행 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }

  await db.transaction(async (tx) => {
    await tx.query('update payout_accounts set is_active = false where expert_id = $1 and is_active', [expertId]);
    await tx.query(
      `insert into payout_accounts
         (expert_id, bank_code, account_masked, holder_name, business_type, company_name, business_number,
          ref_seller_id, toss_seller_id, toss_status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        expertId,
        input.bankCode,
        mask(input.accountNumber),
        input.holderName,
        input.businessType,
        input.company?.name ?? null,
        input.company?.businessRegistrationNumber ?? null,
        cur?.toss_seller_id ? null : refSellerId,
        seller.id,
        seller.status,
      ],
    );
  });
  return toAccount((await activeAccount(db, expertId))!);
}

/** 토스 셀러 상태를 반영한다(웹훅 · 조회) */
export async function applySeller(db: SqlExecutor, seller: TossSeller): Promise<void> {
  await db.query(`update payout_accounts set toss_status = $2 where toss_seller_id = $1 and is_active`, [seller.id, seller.status]);
}
