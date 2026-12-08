// 대시보드 — 지금 서버에서 셀 수 있는 것은 심사 대기 선생님뿐이다. 나머지 수치는 대시보드 API가 생기면 채운다.
import { api } from "../api.js";
import { html, view } from "../shared/ui.js";

export async function dashboardPage(el) {
  el.innerHTML = String(html`<div class="kpis"><a class="kpi" href="#/experts"><span>심사 대기 선생님</span><b id="pend">–</b><i>선생님 심사로 가기</i></a></div>
    <div class="card"><h3>오늘 주문 · 매출 · 지연 건</h3><div id="dash"></div></div>
    <div class="card"><h3>처리 대기 — 환불 · 신고 · 문의</h3><div id="queue"></div></div>`);
  view(el.querySelector("#dash"), () => api.dashboard(), () => null);
  view(el.querySelector("#queue"), () => api.reports(), () => null);
  const pend = el.querySelector("#pend");
  api
    .experts("pending")
    .then(({ experts }) => (pend.textContent = String(experts.length)))
    .catch(() => (pend.textContent = "!"));
}
