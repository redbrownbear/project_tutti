/**
 * 자체 정산 — 원천징수(TaxManager)와 상태 이력(SettlementHistory).
 * 세율은 코드에 두지 않고 tax_rules(소득 구분 · 기간별)에서 읽는다. 어느 소득으로 볼지는 선생님 세무 정보(expert_tax_profiles).
 * 2026-12-21 기획서 v1.0: 세율 · 소득 구분 · 절사 · 소액부징수 기준은 세무사 확인 전 임시다.
 */
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';
import { validBusinessNumber } from '../experts/business.js';
import { encryptAccount } from '../payouts/crypto.js';
import { parseRrn, rrnOpen } from './rrn.js';

export type IncomeType = 'business' | 'other';

/** 정책 self_settlement_enabled: 켜져 있으면 지급은 자체 정산(회사 계좌 이체)으로 한다 */
export async function selfSettlementEnabled(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'self_settlement_enabled')) === true;
}

/** 정책 payout_account_open: 꺼져 있으면(false) 정산 계좌 · 세무 정보를 새로 받거나 바꾸지 않는다(0083). 등록된 것은 그대로 보인다 */
export async function payoutAccountOpen(db: SqlExecutor): Promise<boolean> {
  return (await getSetting<boolean>(db, 'payout_account_open')) !== false;
}

// --- 이력 ----------------------------------------------------------------------------------------

/** 정산 · 지급 · 조정의 상태 변화를 쌓는다(수정 · 삭제 불가 테이블) */
export async function logSettlementEvent(
  tx: SqlExecutor,
  e: { entity: 'settlement' | 'payout' | 'adjustment'; ids: string[]; from: string | null; to: string; actorId?: string | null; reason?: string | null },
): Promise<void> {
  if (e.ids.length === 0) return;
  await tx.query(
    `insert into settlement_events (entity, entity_id, from_status, to_status, actor_id, reason)
     select $1, unnest($2::uuid[]), $3, $4, $5, $6`,
    [e.entity, e.ids, e.from, e.to, e.actorId ?? null, e.reason ?? null],
  );
}

export type SettlementEvent = {
  entity: string;
  entityId: string;
  from: string | null;
  to: string;
  actorId: string | null;
  reason: string | null;
  createdAt: string;
};

export async function listSettlementEvents(db: SqlExecutor, entity: string, entityId: string): Promise<SettlementEvent[]> {
  const { rows } = await db.query<{
    entity: string;
    entity_id: string;
    from_status: string | null;
    to_status: string;
    actor_id: string | null;
    reason: string | null;
    created_at: string;
  }>(
    `select entity, entity_id, from_status, to_status, actor_id, reason, created_at::text
       from settlement_events where entity = $1 and entity_id = $2 order by id`,
    [entity, entityId],
  );
  return rows.map((r) => ({
    entity: r.entity,
    entityId: r.entity_id,
    from: r.from_status,
    to: r.to_status,
    actorId: r.actor_id,
    reason: r.reason,
    createdAt: r.created_at,
  }));
}

// --- 세율표 --------------------------------------------------------------------------------------

export type TaxRule = {
  id: string;
  incomeType: IncomeType;
  incomeRateBp: number;
  localRateBp: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  note: string | null;
};

type TaxRuleRow = {
  id: string;
  income_type: IncomeType;
  income_rate_bp: number;
  local_rate_bp: number;
  effective_from: string;
  effective_to: string | null;
  note: string | null;
};

const RULE_COLS = 'id, income_type, income_rate_bp, local_rate_bp, effective_from::text, effective_to::text, note';

const toRule = (r: TaxRuleRow): TaxRule => ({
  id: r.id,
  incomeType: r.income_type,
  incomeRateBp: r.income_rate_bp,
  localRateBp: r.local_rate_bp,
  effectiveFrom: r.effective_from,
  effectiveTo: r.effective_to,
  note: r.note,
});

export async function listTaxRules(db: SqlExecutor): Promise<TaxRule[]> {
  const { rows } = await db.query<TaxRuleRow>(`select ${RULE_COLS} from tax_rules order by income_type, effective_from desc`);
  return rows.map(toRule);
}

/** 지금 적용 중인 세율 */
export async function currentTaxRule(db: SqlExecutor, incomeType: IncomeType): Promise<TaxRule | null> {
  const row = (
    await db.query<TaxRuleRow>(
      `select ${RULE_COLS} from tax_rules
        where income_type = $1 and effective_from <= now() and (effective_to is null or effective_to > now())
        order by effective_from desc limit 1`,
      [incomeType],
    )
  ).rows[0];
  return row ? toRule(row) : null;
}

/** 새 세율을 지금부터 적용한다. 같은 소득 구분의 이전 세율은 지금 끝낸다. 이미 만든 지급은 그대로(만든 때의 세율) */
export async function createTaxRule(
  db: Db,
  adminId: string,
  input: { incomeType: IncomeType; incomeRateBp: number; localRateBp: number; note?: string | undefined },
): Promise<TaxRule[]> {
  await db.transaction(async (tx) => {
    // 아직 시작하지 않은 예정 세율은 지우고(지급에 붙은 적이 없다), 적용 중인 세율은 지금 끝낸다
    await tx.query(`delete from tax_rules where income_type = $1 and effective_from > now()`, [input.incomeType]);
    await tx.query(
      `update tax_rules set effective_to = now() where income_type = $1 and (effective_to is null or effective_to > now())`,
      [input.incomeType],
    );
    const row = (
      await tx.query<{ id: string }>(
        `insert into tax_rules (income_type, income_rate_bp, local_rate_bp, note, created_by) values ($1, $2, $3, $4, $5) returning id`,
        [input.incomeType, input.incomeRateBp, input.localRateBp, input.note ?? null, adminId],
      )
    ).rows[0]!;
    await tx.query(
      `insert into audit_logs (actor_id, action, target_type, target_id, detail) values ($1, 'tax_rule.create', 'tax_rule', $2, $3)`,
      [adminId, row.id, JSON.stringify(input)],
    );
  });
  return listTaxRules(db);
}

/**
 * 원천징수액. 소득세 · 지방소득세를 금액에 각 세율을 곱해 따로 구하고 10원 미만은 버린다(임시 — 세무사 확인 필요).
 * 과세 금액이 0 이하이면 0.
 */
export function computeWithholding(taxableKrw: number, rule: { incomeRateBp: number; localRateBp: number }) {
  if (taxableKrw <= 0) return { incomeKrw: 0, localKrw: 0 };
  const cut = (v: number) => Math.floor(v / 10) * 10;
  return {
    incomeKrw: cut(Math.floor((taxableKrw * rule.incomeRateBp) / 10000)),
    localKrw: cut(Math.floor((taxableKrw * rule.localRateBp) / 10000)),
  };
}

// --- 선생님 세무 정보 -----------------------------------------------------------------------------

export type TaxpayerKind = 'individual' | 'business';
export type BizType = 'INDIVIDUAL_BUSINESS' | 'CORPORATE';
export type TaxProfile = {
  incomeType: IncomeType;
  legalName: string;
  /** 사업자등록이 없는 개인 · 사업자 */
  taxpayerKind: TaxpayerKind;
  /** 900101-*******. 등록하지 않았으면 null */
  rrnMasked: string | null;
  bizNumber: string | null;
  bizName: string | null;
  /** 개인사업자 · 법인. 사업자가 아니면 null(예전에 등록한 사업자는 비어 있을 수 있다) */
  bizType: BizType | null;
  /** 대표자 이름 */
  bizOwner: string | null;
  consentAt: string;
  updatedAt: string;
};
type TaxProfileRow = {
  income_type: IncomeType;
  legal_name: string;
  taxpayer_kind: TaxpayerKind;
  rrn_masked: string | null;
  biz_number: string | null;
  biz_name: string | null;
  biz_type: BizType | null;
  biz_owner: string | null;
  consent_at: string;
  updated_at: string;
};

export async function getTaxProfile(db: SqlExecutor, userId: string): Promise<TaxProfile | null> {
  const row = (
    await db.query<TaxProfileRow>(
      `select income_type, legal_name, taxpayer_kind, rrn_masked, biz_number, biz_name, biz_type, biz_owner, consent_at::text, updated_at::text from expert_tax_profiles where user_id = $1`,
      [userId],
    )
  ).rows[0];
  if (!row) return null;
  return {
    incomeType: row.income_type,
    legalName: row.legal_name,
    taxpayerKind: row.taxpayer_kind,
    rrnMasked: row.rrn_masked,
    bizNumber: row.biz_number,
    bizName: row.biz_name,
    bizType: row.biz_type,
    bizOwner: row.biz_owner,
    consentAt: row.consent_at,
    updatedAt: row.updated_at,
  };
}

export type TaxProfileInput = {
  incomeType: IncomeType;
  legalName: string;
  consent: true;
  taxpayerKind?: TaxpayerKind | undefined;
  /** 개인만. 비우면 이미 등록한 번호를 그대로 둔다 */
  rrn?: string | undefined;
  bizNumber?: string | undefined;
  bizName?: string | undefined;
  bizType?: BizType | undefined;
  bizOwner?: string | undefined;
};

type AccountBiz = { business_type: string; company_name: string | null; business_number: string | null; representative_name: string | null };

/**
 * 소득 구분 · 실명 · 원천징수 동의와 신고에 쓸 번호를 저장한다. 승인된 선생님만.
 * 개인은 주민등록번호(정책 tax_rrn_open이 켜져 있을 때만), 사업자는 사업자등록번호 · 상호. 사업자로 바꾸면 주민등록번호는 지운다.
 */
export async function saveTaxProfile(db: Db, accountKey: Buffer | undefined, userId: string, input: TaxProfileInput): Promise<TaxProfile> {
  const st = (await db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [userId])).rows[0];
  if (st?.status !== 'approved') throw new ApiError(403, 'expert.not_approved', '승인된 선생님만 세무 정보를 등록할 수 있어요.');
  // 구분 · 사업자 정보를 보내지 않으면 이미 등록한 세무 정보, 그것도 없으면 계좌를 등록할 때 고른 값을 쓴다(예전 앱은 구분을 보내지 않는다)
  const before = await getTaxProfile(db, userId);
  const acct = (
    await db.query<AccountBiz>(
      `select business_type, company_name, business_number, representative_name from payout_accounts where expert_id = $1 and is_active and provider = 'bank'`,
      [userId],
    )
  ).rows[0];
  const acctBiz = acct && acct.business_type !== 'INDIVIDUAL' ? acct : null;
  const kind = input.taxpayerKind ?? before?.taxpayerKind ?? (acctBiz ? 'business' : 'individual');
  let biz: { number: string; name: string; type: BizType | null; owner: string | null } | null = null;
  let rrn: ReturnType<typeof parseRrn> = null;
  if (kind === 'business') {
    const number = (input.bizNumber ?? before?.bizNumber ?? acctBiz?.business_number ?? '').replace(/-/g, '');
    if (!validBusinessNumber(number)) throw new ApiError(400, 'business.invalid_number', '사업자등록번호를 다시 확인해 주세요.');
    const name = input.bizName ?? before?.bizName ?? acctBiz?.company_name;
    if (!name) throw new ApiError(400, 'validation', '상호를 넣어 주세요.');
    biz = {
      number,
      name,
      type: input.bizType ?? before?.bizType ?? (acctBiz ? (acctBiz.business_type as BizType) : null),
      owner: input.bizOwner?.trim() || before?.bizOwner || acctBiz?.representative_name || null,
    };
  } else if (input.rrn) {
    if (!(await rrnOpen(db))) throw new ApiError(503, 'tax.rrn_closed', '주민등록번호는 아직 받지 않아요. 열리면 정산 화면에서 등록할 수 있어요.');
    if (!accountKey) throw new ApiError(503, 'payout.unavailable', '세무 정보 등록은 준비 중이에요.');
    rrn = parseRrn(input.rrn);
    if (!rrn) throw new ApiError(400, 'tax.invalid_rrn', '주민등록번호를 다시 확인해 주세요.');
  }
  const enc = rrn && accountKey ? encryptAccount(accountKey, rrn.digits) : null;
  await db.transaction(async (tx) => {
    await tx.query(
      `insert into expert_tax_profiles (user_id, income_type, legal_name, consent_at, taxpayer_kind, biz_number, biz_name, rrn_enc, rrn_masked, is_foreigner, rrn_collected_at, biz_type, biz_owner)
       values ($1, $2, $3, now(), $4, $5, $6, $7, $8, $9, case when $7::text is null then null else now() end, $10, $11)
       on conflict (user_id) do update set income_type = excluded.income_type, legal_name = excluded.legal_name, consent_at = now(),
         taxpayer_kind = excluded.taxpayer_kind, biz_number = excluded.biz_number, biz_name = excluded.biz_name, biz_type = excluded.biz_type, biz_owner = excluded.biz_owner`,
      [userId, input.incomeType, input.legalName, kind, biz?.number ?? null, biz?.name ?? null, enc, rrn?.masked ?? null, rrn?.foreigner ?? null, biz?.type ?? null, biz?.owner ?? null],
    );
    // 계좌에 적힌 구분도 같은 값으로 맞춘다(구분이 두 곳에서 달라지지 않게)
    await tx.query(
      `update payout_accounts set business_type = $2, company_name = $3, business_number = $4, representative_name = $5
        where expert_id = $1 and is_active and provider = 'bank'`,
      [userId, biz ? (biz.type ?? 'INDIVIDUAL_BUSINESS') : 'INDIVIDUAL', biz?.name ?? null, biz?.number ?? null, biz?.owner ?? null],
    );
    if (kind === 'business')
      await tx.query(`update expert_tax_profiles set rrn_enc = null, rrn_masked = null, is_foreigner = null, rrn_collected_at = null where user_id = $1`, [userId]);
    else if (rrn)
      await tx.query(`update expert_tax_profiles set rrn_enc = $2, rrn_masked = $3, is_foreigner = $4, rrn_collected_at = now() where user_id = $1`, [
        userId,
        enc,
        rrn.masked,
        rrn.foreigner,
      ]);
  });
  return (await getTaxProfile(db, userId))!;
}

/**
 * 지급 끝난 정산의 주문이 환불됐을 때: 정산은 adjusted로, 실수령액만큼 차감 조정을 만든다(한 정산에 한 번).
 * 원래 정산 금액은 고치지 않는다.
 */
export async function adjustPaidSettlement(tx: SqlExecutor, settlementId: string, actorId: string | null): Promise<void> {
  const s = (
    await tx.query<{ id: string; expert_id: string; order_id: string; net_krw: string }>(
      `update settlements set status = 'adjusted', failure_reason = '지급 뒤 환불 — 다음 지급에서 차감'
        where id = $1 and status = 'paid' returning id, expert_id, order_id, net_krw::text`,
      [settlementId],
    )
  ).rows[0];
  if (!s || Number(s.net_krw) <= 0) return;
  const adj = (
    await tx.query<{ id: string }>(
      `insert into settlement_adjustments (expert_id, settlement_id, order_id, amount_krw, reason, created_by)
       values ($1, $2, $3, $4, 'refund_after_payout', $5) on conflict do nothing returning id`,
      [s.expert_id, s.id, s.order_id, -Number(s.net_krw), actorId],
    )
  ).rows[0];
  await logSettlementEvent(tx, { entity: 'settlement', ids: [s.id], from: 'paid', to: 'adjusted', actorId, reason: '지급 뒤 환불' });
  if (adj) await logSettlementEvent(tx, { entity: 'adjustment', ids: [adj.id], from: null, to: 'open', actorId, reason: '지급 뒤 환불' });
}
