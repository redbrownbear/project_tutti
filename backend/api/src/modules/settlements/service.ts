import { audit } from '../../lib/audit.js';
import type { SqlExecutor } from '../../lib/db/migrate.js';
import type { Db } from '../../lib/db/types.js';
import { ApiError } from '../../lib/errors.js';
import { getSettlementCycle, nextPayableAt } from '../../lib/settlementCycle.js';
import { orderKindSql } from '../../lib/sql.js';
import { adjustPaidSettlement, logSettlementEvent, selfSettlementEnabled } from './tax.js';
import { accrueReferralReward, cancelReferralRewardForRefund, makeReferralRewardsPayable } from '../referrals/service.js';

export type SettlementStatus = 'pending' | 'payable' | 'processing' | 'paid' | 'adjusted' | 'failed' | 'held' | 'cancelled';

export type Settlement = {
  id: string;
  orderId: string;
  expertId: string;
  orderTitle: string | null;
  productType: string;
  grossKrw: number;
  feeKrw: number;
  netKrw: number;
  status: SettlementStatus;
  confirmedAt: string;
  payableAt: string | null;
  paidAt: string | null;
  failureReason: string | null;
  /** 테스트 결제로 생긴 정산(실제 지급 안 함) */
  isTest: boolean;
};

type Row = {
  id: string;
  order_id: string;
  expert_id: string;
  order_title: string | null;
  product_type: string | null;
  gross_krw: string | number;
  fee_krw: string | number;
  net_krw: string | number;
  status: SettlementStatus;
  confirmed_at: string;
  payable_at: string | null;
  paid_at: string | null;
  failure_reason: string | null;
  is_test: boolean;
};

const SELECT = `
  select st.id, st.order_id, st.expert_id, o.service_snapshot->>'title' as order_title,
         ${orderKindSql('o.')} as product_type,
         st.gross_krw, st.fee_krw, st.net_krw, st.status, st.confirmed_at::text, st.payable_at::text,
         st.paid_at::text, st.failure_reason, st.is_test
    from settlements st join orders o on o.id = st.order_id`;

function toSettlement(r: Row): Settlement {
  return {
    id: r.id,
    orderId: r.order_id,
    expertId: r.expert_id,
    orderTitle: r.order_title,
    productType: r.product_type ?? 'crit',
    grossKrw: Number(r.gross_krw),
    feeKrw: Number(r.fee_krw),
    netKrw: Number(r.net_krw),
    status: r.status,
    confirmedAt: r.confirmed_at,
    payableAt: r.payable_at,
    paidAt: r.paid_at,
    failureReason: r.failure_reason,
    isTest: r.is_test,
  };
}

/** 수수료 = 정액 + 금액 × 정률. 주문 금액을 넘지 않는다. */
export function computeFee(grossKrw: number, policy: { rate_bp: number; fixed_krw: number }): number {
  return Math.min(grossKrw, policy.fixed_krw + Math.floor((grossKrw * policy.rate_bp) / 10000));
}

type FeePolicyRow = { id: string; rate_bp: number; fixed_krw: string | number; from_ms: number; to_ms: number | null };

/**
 * 결제한 때의 수수료 정책을 고르는 함수(상품 유형 전용 → 전체 순). 결제한 뒤 수수료가 바뀌어도 그 주문은 그대로다(2026-12-31 사용자).
 * 결제한 때 정책이 없었거나 결제 시각을 모르면 지금 정책, 그것도 없으면 null.
 */
async function feePolicyPicker(db: SqlExecutor, productType: string): Promise<(paidAtMs: number | null) => FeePolicyRow | null> {
  const { rows } = await db.query<FeePolicyRow & { now_ms: number }>(
    `select id, rate_bp, fixed_krw, (extract(epoch from effective_from) * 1000)::float8 as from_ms,
            (extract(epoch from effective_to) * 1000)::float8 as to_ms, (extract(epoch from now()) * 1000)::float8 as now_ms
       from fee_policies where product_type = $1 or product_type is null
      order by (product_type is null), effective_from desc`,
    [productType],
  );
  const at = (ms: number) => rows.find((r) => r.from_ms <= ms && (r.to_ms === null || r.to_ms > ms)) ?? null;
  return (paidAtMs) => (paidAtMs === null ? null : at(paidAtMs)) ?? (rows[0] ? at(rows[0].now_ms) : null);
}

const feeOf = (gross: number, p: FeePolicyRow) => computeFee(gross, { rate_bp: p.rate_bp, fixed_krw: Number(p.fixed_krw) });

/** 정산이 아직 없는 주문의 예상 정산액(결제한 때의 수수료 기준, 결제 전이면 지금 수수료). 정책이 없으면 null */
export async function expectedNet(db: SqlExecutor, productType: string): Promise<(grossKrw: number, paidAt: string | null) => number | null> {
  const pick = await feePolicyPicker(db, productType);
  return (gross, paidAt) => {
    const policy = pick(paidAt === null ? null : Date.parse(paidAt));
    return policy ? gross - feeOf(gross, policy) : null;
  };
}

/**
 * 주문의 정산을 만든다(이미 있으면 그대로). 결제한 때의 수수료 정책(feePolicyPicker)을 쓰고, 정책이 없으면 만들지 않고
 * false — 정책이 생기면 예약 작업(backfillSettlements)이 채운다.
 * 지급 예정일은 정산 주기 정책(lib/settlementCycle: 달 정산은 다음 달 N일, 주 정산은 다음 주 정한 요일)을 따른다. 정책이 없으면 잡지 않는다.
 */
export async function createSettlement(tx: SqlExecutor, orderId: string): Promise<boolean> {
  const order = (
    await tx.query<{ expert_id: string; amount_krw: string | number; kind: string; paid_ms: number | null }>(
      `select expert_id, amount_krw, ${orderKindSql()} as kind, (extract(epoch from paid_at) * 1000)::float8 as paid_ms from orders where id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!order) return false;
  // 테스트 결제(결제 건너뛰기)로 진행한 주문은 '테스트' 정산으로 남긴다 — 화면에는 보이지만 지급대행에서 빠진다
  const testPaid = (
    await tx.query(`select 1 from payments where order_id = $1 and provider = 'test' and status = 'done' limit 1`, [orderId])
  ).rows.length > 0;
  const policy = (await feePolicyPicker(tx, order.kind))(order.paid_ms);
  if (!policy) return false;
  const gross = Number(order.amount_krw);
  const fee = feeOf(gross, policy);
  const payableAt = nextPayableAt(await getSettlementCycle(tx));
  const inserted = await tx.query<{ id: string }>(
    `insert into settlements (order_id, expert_id, fee_policy_id, gross_krw, fee_krw, net_krw, payable_at, is_test)
     values ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8)
     on conflict (order_id) do nothing returning id`,
    [orderId, order.expert_id, policy.id, gross, fee, gross - fee, payableAt ? payableAt.toISOString() : null, testPaid],
  );
  // 추천 보상: 정산이 새로 생길 때 플랫폼 수수료 안에서 쌓는다(선생님 지급액 net은 그대로)
  const settlementId = inserted.rows[0]?.id;
  if (settlementId && !testPaid) await accrueReferralReward(tx, { orderId, settlementId, grossKrw: gross, feeKrw: fee });
  return true;
}

/**
 * 주문이 환불로 가면 아직 지급하지 않은 정산은 취소한다. 이미 지급한 정산은 그대로 두고 보류 사유를 남긴다
 * (시안: 지급 뒤 환불은 다음 정산에서 차감). 자체 정산(self_settlement_enabled)이 켜져 있으면 지급 끝난 정산은
 * 차감 조정(settlement_adjustments)을 만들어 다음 지급에서 뺀다. 이체 중인 정산은 결과 입력 때 처리한다.
 */
export async function cancelSettlementForRefund(tx: SqlExecutor, orderId: string): Promise<void> {
  const cancelled = await tx.query<{ id: string; status: string }>(
    `update settlements s set status = 'cancelled' from settlements old
      where s.id = old.id and s.order_id = $1 and s.status in ('pending', 'payable', 'held') returning s.id, old.status`,
    [orderId],
  );
  for (const r of cancelled.rows) await logSettlementEvent(tx, { entity: 'settlement', ids: [r.id], from: r.status, to: 'cancelled', reason: '환불' });
  if (await selfSettlementEnabled(tx)) {
    const paid = (await tx.query<{ id: string }>(`select id from settlements where order_id = $1 and status = 'paid'`, [orderId])).rows;
    for (const r of paid) await adjustPaidSettlement(tx, r.id, null);
  }
  await tx.query(
    `update settlements set failure_reason = '지급 뒤 환불 — 다음 정산에서 차감 필요' where order_id = $1 and status in ('paid', 'processing')`,
    [orderId],
  );
  await cancelReferralRewardForRefund(tx, orderId);
}

/** 예약 작업: 정책이 없어서 못 만든 정산을 채우고, 지급 예정일이 지난 정산을 지급 대상으로 옮긴다. */
export async function runSettlementJobs(
  db: Db,
): Promise<{ created: number; madePayable: number; referralRewardsPayable: number }> {
  const missing = await db.query<{ id: string }>(
    `select o.id from orders o
      where o.status = 'completed'
        and not exists (select 1 from settlements s where s.order_id = o.id)
      order by o.delivered_at limit 100`,
  );
  let created = 0;
  for (const { id } of missing.rows) {
    if (await db.transaction((tx) => createSettlement(tx, id))) created++;
  }
  const payable = await db.query<{ id: string }>(
    `update settlements set status = 'payable' where status = 'pending' and payable_at <= now() returning id`,
  );
  // 정산이 지급 대상이 된 주문의 추천 보상도 지급 대상으로
  const referralRewardsPayable = await makeReferralRewardsPayable(db);
  return { created, madePayable: payable.rows.length, referralRewardsPayable };
}

/** 선생님 본인 정산 목록과 상태별 합계. */
export async function listMySettlements(db: SqlExecutor, expertId: string) {
  const { rows } = await db.query<Row>(`${SELECT} where st.expert_id = $1 order by st.confirmed_at desc, st.id desc limit 200`, [
    expertId,
  ]);
  const totals = (
    await db.query<{ status: SettlementStatus; net: string }>(
      `select status, coalesce(sum(net_krw), 0)::text as net from settlements where expert_id = $1 group by status`,
      [expertId],
    )
  ).rows;
  const sum = (s: SettlementStatus) => Number(totals.find((t) => t.status === s)?.net ?? 0);
  return {
    cycle: await getSettlementCycle(db),
    settlements: rows.map(toSettlement),
    totals: { pendingKrw: sum('pending'), payableKrw: sum('payable'), processingKrw: sum('processing'), paidKrw: sum('paid') },
  };
}

export async function getMySettlement(db: SqlExecutor, expertId: string, id: string): Promise<Settlement | null> {
  const row = (await db.query<Row>(`${SELECT} where st.id = $1 and st.expert_id = $2`, [id, expertId])).rows[0];
  return row ? toSettlement(row) : null;
}

export async function listSettlementsForAdmin(db: SqlExecutor, status: SettlementStatus | undefined) {
  const { rows } = await db.query<Row & { expert_name: string | null }>(
    `select x.*, u.display_name as expert_name
       from (${SELECT} ${status ? 'where st.status = $1' : ''} order by st.confirmed_at desc, st.id desc limit 200) x
       join users u on u.id = x.expert_id order by x.confirmed_at::timestamptz desc, x.id desc`,
    status ? [status] : [],
  );
  return rows.map((r) => ({ ...toSettlement(r), expertName: r.expert_name }));
}

/** 관리자가 실제 이체를 마친 뒤 지급 완료로 기록한다. 지급 대상(payable)만, 감사 로그를 남긴다. */
export async function markSettlementPaid(db: Db, adminId: string, id: string, note?: string): Promise<Settlement> {
  await db.transaction(async (tx) => {
    const cur = (await tx.query<{ status: SettlementStatus }>('select status from settlements where id = $1 for update', [id]))
      .rows[0];
    if (!cur) throw new ApiError(404, 'not_found', '정산이 없어요.');
    if (cur.status !== 'payable') throw new ApiError(409, 'settlement.not_payable', '지급 대상인 정산만 지급 완료로 바꿀 수 있어요.');
    if (await selfSettlementEnabled(tx))
      throw new ApiError(409, 'settlement.self_settlement', '자체 정산을 쓰는 동안에는 지급 묶음(검토 · 승인)으로만 지급해요.');
    await tx.query(`update settlements set status = 'paid', paid_at = now(), paid_by = $2, paid_note = $3 where id = $1`, [
      id,
      adminId,
      note ?? null,
    ]);
    await audit(tx, { actorId: adminId, action: 'settlement.mark_paid', targetType: 'settlement', targetId: id, detail: { note: note ?? null } });
  });
  return (await db.query<Row>(`${SELECT} where st.id = $1`, [id])).rows.map(toSettlement)[0]!;
}

export type FeePolicy = {
  id: string;
  productType: string | null;
  rateBp: number;
  fixedKrw: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  note: string | null;
};

export async function listFeePolicies(db: SqlExecutor): Promise<FeePolicy[]> {
  const { rows } = await db.query<{
    id: string;
    product_type: string | null;
    rate_bp: number;
    fixed_krw: string | number;
    effective_from: string;
    effective_to: string | null;
    note: string | null;
  }>(
    `select id, product_type, rate_bp, fixed_krw, effective_from::text, effective_to::text, note
       from fee_policies order by effective_from desc`,
  );
  return rows.map((r) => ({
    id: r.id,
    productType: r.product_type,
    rateBp: r.rate_bp,
    fixedKrw: Number(r.fixed_krw),
    effectiveFrom: r.effective_from,
    effectiveTo: r.effective_to,
    note: r.note,
  }));
}

/**
 * 새 수수료 정책을 적용 시작일 0시(한국 시간, 오늘이거나 없으면 지금)부터 적용한다. 같은 상품 유형의 이전 정책은 그때 끝나고,
 * 아직 시작하지 않은 예정 수수료는 새 것으로 바꾼다. 이미 만든 정산은 그대로(만든 때의 정책).
 * 수수료는 결제한 때의 정책으로 정해진다(createSettlement). 이미 결제된 주문은 바뀌지 않는다.
 */
export async function createFeePolicy(
  db: Db,
  adminId: string,
  input: { productType: 'crit' | 'lesson' | 'note' | null; rateBp: number; fixedKrw: number; note?: string | undefined; startsOn?: string | undefined },
): Promise<FeePolicy[]> {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  if (input.startsOn && input.startsOn < today) throw new ApiError(400, 'validation', '적용 시작일은 오늘이나 그 뒤로 골라 주세요.');
  const start = input.startsOn && input.startsOn > today ? `${input.startsOn}T00:00:00+09:00` : null;
  await db.transaction(async (tx) => {
    await tx.query('delete from fee_policies where product_type is not distinct from $1 and effective_from > now()', [input.productType]);
    await tx.query(
      `update fee_policies set effective_to = coalesce($2::timestamptz, now())
        where product_type is not distinct from $1 and (effective_to is null or effective_to > now())`,
      [input.productType, start],
    );
    const row = (
      await tx.query<{ id: string }>(
        `insert into fee_policies (product_type, rate_bp, fixed_krw, effective_from, note, created_by)
         values ($1, $2, $3, coalesce($6::timestamptz, now()), $4, $5) returning id`,
        [input.productType, input.rateBp, input.fixedKrw, input.note ?? null, adminId, start],
      )
    ).rows[0]!;
    await audit(tx, { actorId: adminId, action: 'fee_policy.create', targetType: 'fee_policy', targetId: row.id, detail: input });
  });
  return listFeePolicies(db);
}
