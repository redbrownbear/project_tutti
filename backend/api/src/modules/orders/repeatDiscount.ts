// 같은 곡 다시 신청 할인은 어드민 v8(2026-12-21)에서 없앴다. 그 전에 만든 주문의 금액 계산에만 쓴다.

/** 할인 금액(원 단위 버림 — 학생이 내는 금액이 정가 × (1 − 비율)보다 적어지지 않게) */
export function repeatDiscountKrw(priceKrw: number, pct: number): number {
  return Math.floor((priceKrw * pct) / 100);
}
