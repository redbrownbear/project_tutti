// 토스페이먼츠 결제창(SDK v2 standard). 금액 · 주문번호는 서버가 정한 값(/payments/prepare)만 쓰고,
// 결제창에서 돌아오면 서버 승인(/payments/confirm)이 금액을 다시 확인한다.
import { api } from "./api.js";

const SDK = "https://js.tosspayments.com/v2/standard";

function loadSdk() {
  if (window.TossPayments) return Promise.resolve(window.TossPayments);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SDK;
    s.onload = () => (window.TossPayments ? resolve(window.TossPayments) : reject(new Error("결제창을 불러오지 못했어요.")));
    s.onerror = () => reject(new Error("결제창을 불러오지 못했어요. 잠시 후 다시 시도해 주세요."));
    document.head.append(s);
  });
}

/** 결제창을 연다. 성공 · 실패 모두 이 사이트로 돌아온다(?paid= · ?payfail=, 토스가 결과 값을 덧붙인다) */
export async function startPayment(orderId) {
  // 테스트 기간(정책 payment_test_mode): 결제창 없이 결제 완료로 처리하고 주문 화면으로 간다
  const { testMode } = await api.paymentTestStatus().catch(() => ({ testMode: false }));
  if (testMode) {
    await api.testPay(orderId);
    location.assign(`${location.origin}/orders/${orderId}`);
    return;
  }
  const [{ payment: p }, TossPayments] = await Promise.all([api.preparePayment(orderId), loadSdk()]);
  const back = (k) => `${location.origin}/?${k}=${encodeURIComponent(orderId)}`;
  await TossPayments(p.clientKey)
    .payment({ customerKey: TossPayments.ANONYMOUS })
    .requestPayment({
      method: "CARD",
      amount: { currency: "KRW", value: p.amountKrw },
      orderId: p.providerOrderId,
      orderName: p.orderName,
      successUrl: back("paid"),
      failUrl: back("payfail"),
    });
}

/**
 * 결제창에서 돌아왔으면 승인하고 주문 화면(/orders/:id)으로 바꾼다. 라우터를 시작하기 전에 부른다.
 * @returns {Promise<string|null>} 보여 줄 문구
 */
export async function finishPayment() {
  const q = new URLSearchParams(location.search);
  const ok = q.get("paid");
  const bad = q.get("payfail");
  const orderId = ok ?? bad;
  if (!orderId || !/^[0-9a-f-]{36}$/i.test(orderId)) return null;
  const go = () => history.replaceState(null, "", `/orders/${orderId}`);
  if (bad) {
    go();
    return q.get("code") === "PAY_PROCESS_CANCELED" ? "결제를 취소했어요." : `결제하지 못했어요. ${q.get("message") ?? ""}`.trim();
  }
  try {
    await api.confirmPayment({ paymentKey: q.get("paymentKey") ?? "", orderId: q.get("orderId") ?? "", amount: Number(q.get("amount")) });
    go();
    return "결제가 완료됐어요.";
  } catch (err) {
    go();
    return err?.message ?? "결제 확인에 실패했어요. 고객센터로 문의해 주세요.";
  }
}
