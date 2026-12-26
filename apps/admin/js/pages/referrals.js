// 추천 보상 — 선생님을 직접 추천한 분에게 주는 보상(추천한 선생님 결제 금액의 %, 플랫폼 수수료에서).
// 정산이 지급 대상이 되면 보상도 지급 대상이 된다. 실제 이체는 운영팀이 직접 하고 '지급 완료'로 기록한다
// (보상 받을 계좌 등록 방식은 아직 정하지 않음). 지급 전에 환불되면 자동으로 취소된다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, esc, html, raw, state, toast, view, won } from "../shared/ui.js";

const TABS = [
  ["payable", "지급 가능"],
  ["pending", "정산 지급일 전"],
  ["paid", "지급 완료"],
  ["cancelled", "취소(환불)"],
];
const CHIP = { payable: "a", pending: "", paid: "g", cancelled: "" };
const NAME = Object.fromEntries(TABS);

export async function referralsPage(el, { query }) {
  const tab = NAME[query.status] ? query.status : "payable";
  el.innerHTML = String(html`<div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div>
    <div id="list"></div><p style="margin-top:12px;font-size:12.5px;color:var(--dim)">보상 비율과 이벤트 기간은 <a class="lk" href="#/policies">정책</a>에서 바꿔요. 이벤트 기간 안에 결제된 주문만 보상해요.</p>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/referrals?status=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.referralRewards(tab), ({ rewards }) => {
      rows = rewards;
      if (!rewards.length) return state.empty(`${NAME[tab]} 보상이 없어요`);
      const sum = rewards.reduce((a, r) => a + r.amountKrw, 0);
      return html`<div class="bar"><span class="cnt">${rewards.length}건 · 보상 ${won(sum)}</span></div>
        <div class="tw"><table class="t"><colgroup><col style="width:20%"><col style="width:14%"><col><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:9%"><col style="width:11%"></colgroup>
        <thead><tr><th>추천한 분</th><th>선생님</th><th>주문</th><th>결제</th><th>수수료</th><th>보상</th><th>상태</th><th></th></tr></thead>
        <tbody>${rewards.map((r) => html`<tr><td><b>${r.referrer.displayName || "(이름 없음)"}</b><br><span class="cnt">${r.referrer.email ?? ""}</span></td><td>${r.expert.displayName || "-"}</td>
          <td>${r.orderTitle ?? "-"}<br><span class="cnt">${dateText(r.createdAt)}${r.paidAt ? ` · 지급 ${dateText(r.paidAt)}` : ""}${r.cancelledAt ? ` · 취소 ${dateText(r.cancelledAt)}` : ""}${r.paidNote ? ` · ${r.paidNote}` : ""}</span></td>
          <td>${won(r.grossKrw)}</td><td>${won(r.feeKrw)}</td><td><b>${won(r.amountKrw)}</b><br><span class="cnt">${r.rewardPct}%</span></td>
          <td><span class="chip ${CHIP[r.status] ?? ""}">${NAME[r.status] ?? r.status}</span></td>
          <td>${r.status === "payable" ? html`<button type="button" class="btn" data-paid="${r.id}">지급 완료</button>` : raw("")}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-paid]");
    const r = b && rows.find((x) => x.id === b.dataset.paid);
    if (!r) return;
    const v = await confirmDialog({
      title: "추천 보상 지급 완료로 기록",
      body: `${esc(r.referrer.displayName || r.referrer.email || "추천한 분")} · ${won(r.amountKrw)}<br>직접 이체를 마친 뒤에 눌러 주세요.`,
      fields: [{ key: "note", label: "메모(이체 번호 등, 선택)", type: "textarea" }],
      ok: "지급 완료",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.markReferralRewardPaid(r.id, v.note?.trim() || undefined);
      toast("지급 완료로 기록했어요");
      draw();
    });
  };
}
