// 결제 수단 이름 · 할부: 결제사가 돌려준 값(payments.raw)에서만 읽는다. 화면에서 고르거나 지어내지 않는다(12.27 ②).

/** 결제 수단 이름: 토스 raw(method · easyPay · card) · 페이플 raw(PCD_PAY_*). 카드 번호는 뒷자리 4개만 내보낸다 */
export const paymentMethodSql = (p: string) => `
  case when ${p}.provider = 'test' then '테스트 결제'
       else coalesce(${p}.raw->'easyPay'->>'provider',
                     nullif(concat_ws(' ', ${p}.raw->>'PCD_PAY_CARDNAME', '****' || right(nullif(${p}.raw->>'PCD_PAY_CARDNUM', ''), 4)), ''),
                     nullif(concat_ws(' ', ${p}.raw->>'method', '****' || right(nullif(${p}.raw->'card'->>'number', ''), 4)), ''),
                     ${p}.raw->>'PCD_PAY_TYPE') end`;

/** 할부 개월(글자 그대로): 페이플 PCD_PAY_CARDQUOTA("00" = 일시불) · 토스 card.installmentPlanMonths. 결제사가 안 주면 null */
export const paymentInstallmentSql = (p: string) => `coalesce(${p}.raw->>'PCD_PAY_CARDQUOTA', ${p}.raw->'card'->>'installmentPlanMonths')`;

/** 할부 개월 글자 → 숫자(0 = 일시불). 숫자가 아니면 null */
export function installmentMonths(v: string | null | undefined): number | null {
  if (v == null || !/^\d{1,2}$/.test(v.trim())) return null;
  return Number(v);
}

/** 영수증 주소: 토스 raw(receipt.url) · 페이플 raw(PCD_PAY_CARDRECEIPT, 카드 매출전표). p = payments 별칭 */
export const paymentReceiptSql = (p: string) => `coalesce(${p}.raw->'receipt'->>'url', ${p}.raw->>'PCD_PAY_CARDRECEIPT')`;
