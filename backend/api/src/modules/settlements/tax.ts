/**
 * 자체 정산 — 원천징수(TaxManager)와 상태 이력(SettlementHistory).
 * 세율은 코드에 두지 않고 tax_rules(소득 구분 · 기간별)에서 읽는다. 어느 소득으로 볼지는 선생님 세무 정보(expert_tax_profiles).
 * 2026-12-21 기획서 v1.0: 세율 · 소득 구분 · 절사 · 소액부징수 기준은 세무사 확인 전 임시다.
 */
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';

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

export type TaxProfile = { incomeType: IncomeType; legalName: string; consentAt: string; updatedAt: string };

export async function getTaxProfile(db: SqlExecutor, userId: string): Promise<TaxProfile | null> {
  const row = (
    await db.query<{ income_type: IncomeType; legal_name: string; consent_at: string; updated_at: string }>(
      `select income_type, legal_name, consent_at::text, updated_at::text from expert_tax_profiles where user_id = $1`,
      [userId],
    )
  ).rows[0];
  return row ? { incomeType: row.income_type, legalName: row.legal_name, consentAt: row.consent_at, updatedAt: row.updated_at } : null;
}

/** 소득 구분 · 실명 · 원천징수 동의를 저장한다. 승인된 선생님만 */
export async function saveTaxProfile(
  db: Db,
  userId: string,
  input: { incomeType: IncomeType; legalName: string; consent: true },
): Promise<TaxProfile> {
  const st = (await db.query<{ status: string }>('select status from expert_profiles where user_id = $1', [userId])).rows[0];
  if (st?.status !== 'approved') throw new ApiError(403, 'expert.not_approved', '승인된 선생님만 세무 정보를 등록할 수 있어요.');
  await db.query(
    `insert into expert_tax_profiles (user_id, income_type, legal_name, consent_at) values ($1, $2, $3, now())
     on conflict (user_id) do update set income_type = excluded.income_type, legal_name = excluded.legal_name, consent_at = now()`,
    [userId, input.incomeType, input.legalName],
  );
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
