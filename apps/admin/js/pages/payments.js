// 결제 · 환불(어드민 v8) — 결제 내역(악보마켓 포함) · 환불 대기(결제사 취소가 안 끝난 것) · 자동 환불(기한 초과). 줄을 누르면 주문 상세.
import { api } from "../api.js";
import { KIND, label, ORDER_STATUS, PAYMENT_STATUS } from "../labels.js";
import { dateText, html, won } from "../shared/ui.js";
import { link, mask, nameOf, onFilter, onTabs, orderNo, select, tabsHtml } from "./kit.js";
import { openOrder } from "./orders.js";
import { pagedTable } from "./table.js";

const STATUS = [["", "상태 전체"], ["done", "승인"], ["partial_canceled", "부분 취소"], ["canceled", "전체 취소"], ["failed", "실패"]];
const PG = { payple: "페이플", toss: "토스페이먼츠", test: "테스트" };

export async function paymentsPage(el, { query }) {
  const tab = ["refunds", "auto"].includes(query.tab) ? query.tab : query.status === "refunds" ? "refunds" : "list";
  const status = STATUS.some(([k]) => k === query.status) ? query.status : "";
  const kind = KIND[query.kind] ? query.kind : "";
  const q = query.q ?? "";
  el.innerHTML = String(html`${tabsHtml([["list", "결제 내역"], ["refunds", "환불 대기"], ["auto", "자동 환불"]], tab)}
    ${tab === "list"
      ? html`<form class="bar" id="f"><input class="in q" name="q" value="${q}" placeholder="거래번호 · 학생 · 상품" aria-label="찾기">${select("status", "상태", STATUS, status)}${select("kind", "상품", [["", "상품 전체"], ...Object.entries(KIND)], kind)}<button class="btn">찾기</button><span class="sp"></span><span class="cnt">카드 번호는 저장하지 않고 뒷자리만 보여요</span></form>`
      : html`<p class="note">${tab === "refunds" ? "환불하기로 했지만 결제사 취소가 아직 끝나지 않은 주문이에요. 줄을 눌러 「결제 취소 다시 시도」를 해 주세요. 악보마켓은 구매 후 환불이 없어요." : "선생님이 기한 안에 수락하지 않았거나 마감까지 코멘트를 보내지 않아 자동으로 전액 환불된 주문이에요. 정산은 생기지 않아요."}</p>`}
    <div id="list"></div>`);
  onTabs(el, (k) => (location.hash = link("/payments", k === "list" ? {} : { tab: k })));
  const listEl = el.querySelector("#list");
  if (tab !== "list") {
    const auto = tab === "auto";
    const draw = () => pagedTable(listEl, (cursor) => api.orders(auto ? { view: "expired", cursor } : { status: "refund_requested", cursor }), "orders", {
      empty: auto ? "자동 환불된 주문이 없어요" : "환불 대기 주문이 없어요",
      head: html`<colgroup><col style="width:108px"><col><col style="width:90px"><col style="width:124px"><col style="width:26%"><col style="width:100px"><col style="width:156px"></colgroup>
        <thead><tr><th>주문번호</th><th>상품</th><th>학생</th><th>선생님</th><th>사유</th><th class="num">환불액</th><th>주문일</th></tr></thead>`,
      row: (o) => html`<tr data-id="${o.id}"><td class="mono">${orderNo(o.id)}</td><td class="wr"><b>${o.request?.title ?? o.title ?? "-"}</b></td><td>${mask(o.buyer)}</td><td>${nameOf(o.expert)}</td>
        <td class="wr">${o.expired ? (o.expired === "accept" ? "수락 기한 지남" : "도착 마감 지남") : "취소 · 환불 처리 중"}</td><td class="num">${won(o.amountKrw)}</td><td>${dateText(o.createdAt, true)}</td></tr>`,
      onRow: (o) => openOrder(o.id, draw),
    });
    return draw();
  }
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/payments", v)));
  const draw = () => pagedTable(listEl, (cursor) => api.payments({ status: status || undefined, kind: kind || undefined, q: q || undefined, cursor }), "payments", {
    empty: "조건에 맞는 결제가 없어요",
    head: html`<colgroup><col style="width:140px"><col style="width:100px"><col style="width:92px"><col><col style="width:128px"><col style="width:90px"><col style="width:92px"><col style="width:92px"><col style="width:100px"><col style="width:116px"></colgroup>
      <thead><tr><th>결제일</th><th>주문번호</th><th>상품</th><th>PG 거래번호</th><th>결제 수단</th><th>학생</th><th class="num">금액</th><th class="num">환불액</th><th>상태</th><th>주문 상태</th></tr></thead>`,
    row: (pm) => {
      const [pn, pc] = label(PAYMENT_STATUS, pm.status);
      const [on, oc] = pm.opsReview ? ["운영팀 확인 중", "ls"] : label(ORDER_STATUS, pm.orderStatus);
      return html`<tr data-id="${pm.id}"><td>${dateText(pm.approvedAt ?? pm.createdAt, true)}</td><td class="mono">${orderNo(pm.orderId)}</td><td>${KIND[pm.kind] ?? pm.kind}</td><td class="mono"><small>${PG[pm.provider] ?? pm.provider}</small> ${pm.providerOrderId}</td><td>${pm.method ?? "—"}</td>
        <td>${mask(pm.buyer)}</td><td class="num">${won(pm.amountKrw)}</td><td class="num">${pm.canceledKrw ? html`<span class="neg">−${won(pm.canceledKrw)}</span>` : "—"}</td><td><span class="chip ${pc}">${pn}</span></td><td><span class="chip ${oc}">${on}</span></td></tr>`;
    },
    onRow: (pm) => openOrder(pm.orderId, draw),
  });
  await draw();
}
