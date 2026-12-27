// 정산 주기(정책값). 한 달에 한 번(다음 달 N일) 또는 일주일에 한 번(한 주 확정분을 다음 주 정한 요일에).
// 주 정산은 세 값(settlement_weekly · settlement_week_start · settlement_week_payday)이 모두 있어야 켜진다 — 하나라도 없으면 달 정산 그대로.
// 요일은 1 = 월 … 7 = 일. 날짜는 모두 한국 시간.
import type { SqlExecutor } from './db/migrate.js';
import { getSettings } from './settings.js';

export type SettlementCycle = { kind: 'weekly'; weekStart: number; payWeekday: number } | { kind: 'monthly'; payDay: number | null };

const KST_MS = 9 * 3600_000;
const DAY_MS = 86400_000;
const weekday = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7 ? v : null);

export async function getSettlementCycle(db: SqlExecutor): Promise<SettlementCycle> {
  const s = await getSettings(db, ['settlement_weekly', 'settlement_week_start', 'settlement_week_payday', 'settlement_payout_day'] as const);
  const weekStart = weekday(s.settlement_week_start);
  const payWeekday = weekday(s.settlement_week_payday);
  if (s.settlement_weekly === true && weekStart && payWeekday) return { kind: 'weekly', weekStart, payWeekday };
  const day = s.settlement_payout_day;
  return { kind: 'monthly', payDay: typeof day === 'number' && day >= 1 && day <= 28 ? Math.floor(day) : null };
}

/**
 * 지금 확정되는 정산의 지급 예정일(그날 0시, 한국 시간).
 *  - 달 정산: 다음 달 N일. 지급일을 정하지 않았으면 null(지급 대상으로 넘어가지 않는다).
 *  - 주 정산: 이번 주(시작 요일부터 7일)가 끝난 다음 주의 지급 요일.
 */
export function nextPayableAt(cycle: SettlementCycle, now: Date = new Date()): Date | null {
  const k = new Date(now.getTime() + KST_MS); // UTC 칸에 한국 시각을 담는다
  if (cycle.kind === 'monthly') {
    if (cycle.payDay === null) return null;
    return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth() + 1, cycle.payDay) - KST_MS);
  }
  const today = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate());
  const dow = k.getUTCDay() || 7; // 1 = 월 … 7 = 일
  const weekStart = today - ((dow - cycle.weekStart + 7) % 7) * DAY_MS;
  const pay = weekStart + (7 + ((cycle.payWeekday - cycle.weekStart + 7) % 7)) * DAY_MS;
  return new Date(pay - KST_MS);
}

/** 정산 묶음의 이름: 달 정산은 확정된 달(YYYY-MM), 주 정산은 확정된 주의 첫날(YYYY-MM-DD). col = 확정 시각 열 */
export function batchKeySql(cycle: SettlementCycle, col: string): string {
  const day = `(${col} at time zone 'Asia/Seoul')::date`;
  if (cycle.kind === 'monthly') return `to_char(${day}, 'YYYY-MM')`;
  return `to_char(${day} - ((extract(isodow from ${day})::int - ${cycle.weekStart} + 7) % 7), 'YYYY-MM-DD')`;
}

/** 묶음 이름으로 그 묶음의 정산을 고르는 조건. n = 묶음 이름이 들어가는 자리 번호 */
export function batchWhereSql(key: string, col: string, n: number): string {
  const day = `(${col} at time zone 'Asia/Seoul')::date`;
  return key.length === 7 ? `to_char(${day}, 'YYYY-MM') = $${n}` : `${day} between $${n}::date and $${n}::date + 6`;
}
