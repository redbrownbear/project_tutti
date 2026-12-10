// 같은 곡 다시 신청 할인(웹 v4 #21). 금액은 서버가 정한다 — 클라이언트는 예전 신청 id만 보낸다.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { ApiError } from '../../lib/errors.js';
import { getSetting } from '../../lib/settings.js';

/** 선생님이 할인을 켰는지(프로필 값이 없으면 정책 기본값, 그것도 없으면 꺼짐) */
export async function repeatDiscountEnabled(db: SqlExecutor, expertId: string): Promise<boolean> {
  const def = await getSetting<boolean>(db, 'repeat_discount_default_on');
  const r = (
    await db.query<{ v: boolean | null }>('select repeat_discount_enabled as v from expert_profiles where user_id = $1', [expertId])
  ).rows[0];
  return r?.v ?? def === true;
}

export async function repeatDiscountPct(db: SqlExecutor): Promise<number | null> {
  const pct = await getSetting<number>(db, 'repeat_request_discount_pct');
  return typeof pct === 'number' && pct > 0 && pct < 100 ? pct : null;
}

/** 할인 금액(원 단위 버림 — 학생이 내는 금액이 정가 × (1 − 비율)보다 적어지지 않게) */
export function repeatDiscountKrw(priceKrw: number, pct: number): number {
  return Math.floor((priceKrw * pct) / 100);
}

/**
 * 예전 신청을 이어 다시 신청할 수 있는지 확인하고 할인 비율을 돌려준다. 맞지 않으면 409.
 * 같은 학생 · 같은 선생님 · 크리틱 · 코멘트 도착(확정 포함) · 아직 그 신청으로 진행 중인 재신청이 없음 · 선생님 할인 켬 · 정책 비율 있음.
 * 주문을 만들 때는 트랜잭션 안에서 예전 신청 행을 잠가 동시에 두 번 쓰지 않게 한다.
 */
export async function checkRepeatOrder(
  tx: SqlExecutor,
  buyerId: string,
  expertId: string,
  repeatOfOrderId: string,
  lock = false,
): Promise<number> {
  const o = (
    await tx.query<{ buyer_id: string; expert_id: string; kind: string; delivered: boolean; status: string }>(
      `select buyer_id, expert_id, coalesce(service_snapshot->>'kind', 'crit') as kind, (delivered_at is not null) as delivered, status
         from orders where id = $1 ${lock ? 'for update' : ''}`,
      [repeatOfOrderId],
    )
  ).rows[0];
  if (!o || o.buyer_id !== buyerId) throw new ApiError(404, 'not_found', '예전 신청이 없어요.');
  if (o.expert_id !== expertId) throw new ApiError(409, 'order.repeat_not_allowed', '같은 선생님에게만 다시 신청할 수 있어요.');
  if (o.kind !== 'crit' || !o.delivered || !['feedback_completed', 'completed'].includes(o.status)) {
    throw new ApiError(409, 'order.repeat_not_allowed', '코멘트를 받은 신청만 다시 신청할 수 있어요.');
  }
  const used = await tx.query(
    `select 1 from orders where repeat_of_order_id = $1 and status not in ('cancelled', 'refunded') limit 1`,
    [repeatOfOrderId],
  );
  if (used.rows.length) throw new ApiError(409, 'order.repeat_used', '이 신청으로 이미 다시 신청했어요.');
  const pct = await repeatDiscountPct(tx);
  if (pct === null || !(await repeatDiscountEnabled(tx, expertId))) {
    throw new ApiError(409, 'order.repeat_discount_off', '이 선생님은 지금 같은 곡 할인을 하지 않아요.');
  }
  return pct;
}
