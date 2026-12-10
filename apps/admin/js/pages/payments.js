// 결제 · 환불 — 결제 내역(상태별)과 환불 대기 주문. 줄을 누르면 주문 상세(환불 · 재시도)가 열린다.
import { api } from "../api.js";
import { label, ORDER_STATUS, PAYMENT_STATUS } from "../labels.js";
import { dateText, html, won } from "../shared/ui.js";
import { openOrder } from "./orders.js";
import { pagedTable } from "./table.js";

const TABS = [["", "전체"], ["done", "결제 완료"], ["canceled", "전액 취소"], ["partial_canceled", "부분 취소"], ["failed", "실패"], ["refunds", "환불 요청"]];
const NAME = Object.fromEntries(TABS);

export async function paymentsPage(el, { query }) {
  const tab = query.status && NAME[query.status] ? query.status : "";
  el.innerHTML = String(html`<div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = b.dataset.tab ? `#/payments?status=${b.dataset.tab}` : "#/payments";
  });
  const listEl = el.querySelector("#list");
  if (tab === "refunds") {
    // 결제사 취소가 실패해 환불 대기로 남은 주문 — 다시 시도한다
    const draw = () => pagedTable(listEl, (cursor) => api.orders({ status: "refund_requested", cursor }), "orders", {
      empty: "환불 요청 주문이 없어요",
      head: html`<colgroup><col><col style="width:14%"><col style="width:16%"></colgroup><thead><tr><th>주문</th><th>금액</th><th>주문일</th></tr></thead>`,
      row: (o) => html`<tr data-id="${o.id}"><td><b>${o.title || "(상품명 없음)"}</b><br><span class="cnt">${o.buyer.displayName ?? o.buyer.email ?? ""}</span></td><td>${won(o.amountKrw)}</td><td>${dateText(o.createdAt)}</td></tr>`,
      onRow: (o) => openOrder(o.id, draw),
    });
    await draw();
    return;
  }
  const draw = () => pagedTable(listEl, (cursor) => api.payments({ status: tab || undefined, cursor }), "payments", {
    empty: `${NAME[tab]} 결제가 없어요`,
    head: html`<colgroup><col><col style="width:14%"><col style="width:13%"><col style="width:12%"><col style="width:12%"><col style="width:14%"></colgroup>
      <thead><tr><th>주문</th><th>수강생</th><th>결제 금액</th><th>결제</th><th>주문 상태</th><th>결제 시각</th></tr></thead>`,
    row: (pm) => {
      const [pn, pc] = label(PAYMENT_STATUS, pm.status);
      const [on, oc] = label(ORDER_STATUS, pm.orderStatus);
      return html`<tr data-id="${pm.id}"><td><b>${pm.orderTitle || "(상품명 없음)"}</b><br><span class="cnt">${pm.providerOrderId}</span></td>
        <td>${pm.buyer.displayName ?? pm.buyer.email ?? ""}</td><td>${won(pm.amountKrw)}${pm.canceledKrw ? html`<br><span class="cnt">취소 ${won(pm.canceledKrw)}</span>` : ""}</td>
        <td><span class="chip ${pc}">${pn}</span></td><td><span class="chip ${oc}">${on}</span></td><td>${dateText(pm.approvedAt ?? pm.createdAt, true)}</td></tr>`;
    },
    onRow: (pm) => openOrder(pm.orderId, draw),
  });
  await draw();
}
