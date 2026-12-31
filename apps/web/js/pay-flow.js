// 결제창(페이플 또는 토스페이먼츠 — 서버 /payments/prepare가 정한 결제사). 금액 · 주문번호는 서버가 정한 값만 쓴다.
// 페이플: 결제창이 인증 결과를 서버(/payments/payple/result)로 바로 보내고, 서버가 승인한 뒤 ?paid=주문&done=1로 돌려보낸다.
// 토스: 결제창에서 돌아오면 서버 승인(/payments/confirm)이 금액을 다시 확인한다.
import { api } from "./api.js";
import { t } from "./shared/i18n.js";

const SDK = "https://js.tosspayments.com/v2/standard";

// 결제창(다른 사이트)으로 넘어갔다가 결제하지 않고 브라우저 「뒤로」로 돌아오면, 브라우저가 떠날 때의 화면을 그대로 되살린다(bfcache).
// 그러면 결제창 스크립트가 띄운 「이동 중」 가림막과 눌러 둔 버튼이 남아 끝없이 로딩하는 것처럼 보인다 → 되살아난 화면이면 새로 연다.
const LEFT = "pay.left";
const markLeaving = () => {
  try {
    sessionStorage.setItem(LEFT, "1");
  } catch {
    // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)는 표시 없이 간다
  }
};
addEventListener("pageshow", (e) => {
  let left = false;
  try {
    left = sessionStorage.getItem(LEFT) === "1";
    sessionStorage.removeItem(LEFT);
  } catch {
    left = false;
  }
  if (e.persisted && left) location.reload();
});

/** 페이플 결제창 스크립트(테스트 · 라이브 주소는 서버가 준다) */
function loadPayple(src) {
  if (window.PaypleCpayAuthCheck) return Promise.resolve(window.PaypleCpayAuthCheck);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => (window.PaypleCpayAuthCheck ? resolve(window.PaypleCpayAuthCheck) : reject(new Error(t("pay.load_failed"))));
    s.onerror = () => reject(new Error(t("pay.load_failed_retry")));
    document.head.append(s);
  });
}

/** 페이플 결제창을 연다(절대 주소 = 화면 전환 방식, 모바일 · 인앱 브라우저에서도 팝업 차단 없이) */
async function startPayple(p) {
  const open = await loadPayple(p.payple.scriptUrl);
  markLeaving();
  open({
    clientKey: p.clientKey,
    PCD_PAY_TYPE: "card",
    PCD_PAY_WORK: "CERT",
    PCD_CARD_VER: "02",
    PCD_PAY_GOODS: p.payple.goods,
    PCD_PAY_TOTAL: p.amountKrw,
    PCD_PAY_OID: p.providerOrderId,
    PCD_RST_URL: p.payple.resultUrl,
    // 승인 뒤 돌아올 웹 출처(서버가 허용 목록으로 다시 확인한다)
    PCD_USER_DEFINE1: location.origin,
  });
}

function loadSdk() {
  if (window.TossPayments) return Promise.resolve(window.TossPayments);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SDK;
    s.onload = () => (window.TossPayments ? resolve(window.TossPayments) : reject(new Error(t("pay.load_failed"))));
    s.onerror = () => reject(new Error(t("pay.load_failed_retry")));
    document.head.append(s);
  });
}

/** 결제창을 연다. 성공 · 실패 모두 이 사이트로 돌아온다(?paid= · ?payfail=, 토스가 결과 값을 덧붙인다) */
export async function startPayment(orderId) {
  // 테스트 기간(정책 payment_test_mode): 결제창 없이 결제 완료로 처리하고 주문 화면으로 간다
  const { testMode } = await api.paymentTestStatus().catch(() => ({ testMode: false }));
  if (testMode) {
    await api.testPay(orderId);
    location.assign(`${location.origin}/orders/${orderId}?done=1`);
    return;
  }
  const { payment: p } = await api.preparePayment(orderId);
  if (p.provider === "payple") return startPayple(p);
  const TossPayments = await loadSdk();
  const back = (k) => `${location.origin}/?${k}=${encodeURIComponent(orderId)}`;
  markLeaving();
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
  // done=1: 코멘트 주문이면 「신청이 끝났어요」 화면(그 밖의 주문은 주문 화면 그대로)
  const go = (paid) => history.replaceState(null, "", `/orders/${orderId}${paid ? "?done=1" : ""}`);
  if (bad) {
    go();
    return q.get("code") === "PAY_PROCESS_CANCELED" ? t("pay.cancelled") : t("pay.failed", { message: q.get("message") ?? "" }).trim();
  }
  // 페이플: 서버가 이미 승인했다
  if (q.get("done") === "1") {
    go(true);
    return t("pay.done");
  }
  try {
    await api.confirmPayment({ paymentKey: q.get("paymentKey") ?? "", orderId: q.get("orderId") ?? "", amount: Number(q.get("amount")) });
    go(true);
    return t("pay.done");
  } catch (err) {
    go();
    return err?.message ?? t("pay.confirm_failed");
  }
}
