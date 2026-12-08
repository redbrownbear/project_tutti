// 정산 — 상태별 목록. 지급일이 된 건(지급 가능)은 계좌로 보낸 뒤 '지급 완료'로 기록한다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, esc, html, raw, state, toast, view, won } from "../shared/ui.js";

const TABS = [
  ["payable", "지급 가능"],
  ["pending", "지급일 전"],
  ["paid", "지급 완료"],
  ["held", "보류"],
  ["failed", "실패"],
  ["cancelled", "취소(환불)"],
];
const CHIP = { payable: "a", pending: "", paid: "g", held: "k", failed: "r", cancelled: "" };
const NAME = Object.fromEntries(TABS);
const KIND = { crit: "크리틱", lesson: "1:1 레슨", note: "코멘트 노트" };

export async function settlementsPage(el, { query }) {
  const tab = NAME[query.status] ? query.status : "payable";
  el.innerHTML = String(html`<div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/settlements?status=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.settlements(tab), ({ settlements }) => {
      rows = settlements;
      if (!settlements.length) return state.empty(`${NAME[tab]} 정산이 없어요`);
      const sum = (k) => settlements.reduce((a, s) => a + Number(s[k] ?? 0), 0);
      return html`<div class="bar"><span class="cnt">${settlements.length}건 · 결제 ${won(sum("grossKrw"))} · 수수료 ${won(sum("feeKrw"))} · 지급액 ${won(sum("netKrw"))}</span></div>
        <div class="tw"><table class="t"><colgroup><col><col style="width:11%"><col style="width:11%"><col style="width:10%"><col style="width:11%"><col style="width:11%"><col style="width:9%"><col style="width:11%"></colgroup>
        <thead><tr><th>주문</th><th>상품</th><th>결제</th><th>수수료</th><th>지급액</th><th>지급일</th><th>상태</th><th></th></tr></thead>
        <tbody>${settlements.map((s) => html`<tr data-id="${s.id}"><td><b>${s.orderTitle ?? "-"}</b><br><span class="cnt">확정 ${dateText(s.confirmedAt)}${s.paidAt ? ` · 지급 ${dateText(s.paidAt)}` : ""}</span></td><td>${KIND[s.productType] ?? s.productType}</td><td>${won(s.grossKrw)}</td><td>${won(s.feeKrw)}</td><td><b>${won(s.netKrw)}</b></td><td>${dateText(s.payableAt)}</td><td><span class="chip ${CHIP[s.status] ?? ""}">${NAME[s.status] ?? s.status}</span></td>
          <td>${s.status === "payable" || s.status === "failed" || s.status === "held" ? html`<button type="button" class="btn p" data-paid="${s.id}">지급 완료</button>` : raw("")}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-paid]");
    const s = b && rows.find((r) => r.id === b.dataset.paid);
    if (!s) return;
    const v = await confirmDialog({
      title: "지급 완료로 기록",
      body: `${esc(s.orderTitle ?? "이 주문")} · ${won(s.netKrw)}<br>선생님 계좌로 실제로 보낸 뒤에 눌러 주세요.`,
      fields: [{ key: "note", label: "메모(이체 번호 등, 선택)", type: "textarea" }],
      ok: "지급 완료",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.markSettlementPaid(s.id, v.note?.trim() || undefined);
      toast("지급 완료로 기록했어요");
      draw();
    });
  };
}
