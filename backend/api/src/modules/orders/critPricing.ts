// 코멘트 영상 길이 가격(2026-12-10 회의): 기본가에 기준 분까지 포함, 넘으면 1분마다 추가 금액.
// 금액은 서버가 정한다 — 클라이언트는 영상만 낸다. 길이는 올린 파일의 길이(유튜브는 낸 길이).
// 2026-12-11 사용자 결정: 1분당 추가 금액은 선생님이 상품마다 정한다(주문 사본 perMinuteKrw), 기준 분은 정책값.
import type { SqlExecutor } from '../../lib/db/migrate.js';
import { getSetting } from '../../lib/settings.js';
import { repeatDiscountKrw } from './repeatDiscount.js';

export type CritPricing = { includedMin: number; perMinKrw: number };
export type LengthPrice = CritPricing & { durationSec: number; extraMin: number; extraKrw: number };

/** 이 주문의 길이 가격. 상품에 1분당 금액이 없거나 기준 분 정책값이 없으면 null(곡당 단일가). */
export async function critPricing(db: SqlExecutor, perMinuteKrw: number | null | undefined): Promise<CritPricing | null> {
  if (typeof perMinuteKrw !== 'number' || perMinuteKrw <= 0) return null;
  const inc = await getSetting<number>(db, 'crit_included_minutes');
  if (typeof inc !== 'number' || inc <= 0) return null;
  return { includedMin: inc, perMinKrw: perMinuteKrw };
}

/** 기준 분을 넘은 만큼(시작한 분은 1분으로) 추가 금액. 짧아도 기본가는 같다. */
export function lengthPrice(p: CritPricing, durationSec: number): LengthPrice {
  const minutes = Math.ceil(Math.max(0, durationSec) / 60);
  const extraMin = Math.max(0, minutes - p.includedMin);
  return { ...p, durationSec: Math.round(durationSec), extraMin, extraKrw: extraMin * p.perMinKrw };
}

/** 정가(기본가 + 길이 추가)와 같은 곡 할인을 다시 계산한 결제 금액 */
export function totalWithLength(basePriceKrw: number, price: LengthPrice | null, discountPct: number | null) {
  const listKrw = basePriceKrw + (price?.extraKrw ?? 0);
  const discountKrw = discountPct ? repeatDiscountKrw(listKrw, discountPct) : 0;
  return { listKrw, discountKrw, amountKrw: listKrw - discountKrw };
}
