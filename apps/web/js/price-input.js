// 가격 칸(12.27 시안): 숫자만 받고, 쉼표를 자동으로 넣고, 전각 숫자(１２３)도 알아듣는다. 규칙에 안 맞으면 이유와 예시 금액을 돌려준다.
import { t } from "./shared/i18n.js";
import { won } from "./shared/ui.js";

/** 코멘트 상품을 처음 만들 때 미리 채우는 추천 금액(시안 기본값 50,000 · 1분마다 10,000). 시작 준비와 상품 관리 팝업이 같이 쓴다 */
export const RECO_PRICE = { base: 50000, perMinute: 10000 };

/** "３０,000원" → 30000 (숫자가 없으면 0) */
export function priceNumber(v) {
  const half = String(v ?? "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  return Number(half.replace(/\D/g, "")) || 0;
}
/** 30000 → "30,000" (0이면 빈 칸) */
export const priceText = (n) => (n ? n.toLocaleString("en-US") : "");

/** 입력할 때마다 부른다: 칸의 글자를 쉼표 넣은 숫자로 바꾸고 그 값을 돌려준다(숫자만 다루므로 한글 조합과 부딪히지 않는다) */
export function formatPriceInput(input) {
  const n = priceNumber(input.value);
  const text = priceText(n);
  if (input.value !== text) input.value = text;
  return n;
}

/** 안내에 쓰는 단위 이름: 1000 → 「1천 원」 */
export const unitText = (unit) => (unit === 1000 ? t("v17d.won_1k") : won(unit));

/**
 * 가격이 규칙에 맞는지. 맞으면 "", 아니면 칸 아래에 보일 안내(이유 + 예시 금액).
 * rule: { unit: 단위(원), min, max }
 */
export function priceProblem(n, { unit = 1000, min = unit, max = Infinity } = {}) {
  if (!n) return t("v17d.price_need");
  // 위 한도가 없는 칸(코멘트 가격)은 「얼마부터」만 말한다
  if (n < min || n > max) return max === Infinity ? t("v17d.price_min", { min: won(min) }) : t("v17d.price_range", { min: won(min), max: won(max) });
  if (n % unit === 0) return "";
  return t("v17d.price_unit", { unit: unitText(unit), a: priceText(Math.min(Math.max(Math.round(n / unit) * unit, min), max)) });
}
