// 코멘트 보완 요청(학생 → 선생님) — 선생님 답 기한이 지났거나 학생이 이견을 내면 운영팀 확인으로 넘어온다.
// 확인을 마치면 '처리 마침'(연결된 신고도 해결). 환불이 필요하면 주문 화면의 관리자 환불을 쓴다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, esc, html, state, toast, view } from "../shared/ui.js";

const TABS = [["escalated", "운영팀 확인"], ["waiting", "선생님 답 기다림"], ["replied", "답장함"], ["resent", "다시 보냄"], ["closed", "처리 마침"]];
const REASON = { position: "코멘트 위치가 안 맞아요", answer: "질문 답이 빠졌어요", marking: "악보 표시가 잘 안 보여요", other: "기타" };

export async function fixRequestsPage(el, { query }) {
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : "escalated";
  el.innerHTML = String(html`<div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/fix-requests?tab=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.fixRequests(tab), ({ fixRequests }) => {
      rows = fixRequests;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col><col style="width:16%"><col style="width:16%"><col style="width:14%"><col style="width:12%"></colgroup>
            <thead><tr><th>주문 · 사유</th><th>학생</th><th>선생님</th><th>${tab === "waiting" ? "답 기한" : "요청한 날"}</th><th></th></tr></thead>
            <tbody>${rows.map((f) => html`<tr><td><a href="#/orders?q=${f.orderId}"><b>${f.orderTitle ?? "주문"}</b></a><br><span class="chip">${REASON[f.reasonCode] ?? f.reasonCode}</span>
                ${f.body ? html`<br><span class="cnt">학생: ${f.body.slice(0, 100)}</span>` : ""}${f.replyBody ? html`<br><span class="cnt">선생님: ${f.replyBody.slice(0, 100)}</span>` : ""}
                ${f.escalatedAt ? html`<br><span class="cnt">${f.escalatedBy === "system" ? "답 기한 지남" : "학생 이견"} · ${dateText(f.escalatedAt, true)}</span>` : ""}${f.closedNote ? html`<br><span class="cnt">처리: ${f.closedNote}</span>` : ""}</td>
              <td>${f.buyer.displayName ?? "-"}</td><td>${f.expert.displayName ?? "-"}</td>
              <td>${dateText(tab === "waiting" ? f.respondBy : f.createdAt, true)}</td>
              <td>${f.status === "closed" ? "" : html`<button type="button" class="btn ${f.status === "escalated" ? "p" : ""}" data-close="${f.id}">처리 마침</button>`}</td></tr>`)}</tbody></table></div>`
        : state.empty("이 상태의 보완 요청이 없어요");
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-close]");
    const f = b && rows.find((r) => r.id === b.dataset.close);
    if (!f) return;
    const v = await confirmDialog({
      title: "보완 요청 처리 마침",
      body: `${esc(f.orderTitle ?? "")} · ${esc(REASON[f.reasonCode] ?? "")}<br>마치면 자동 확정이 다시 시작되고, 연결된 신고도 해결로 바뀌어요. 환불이 필요하면 먼저 주문 화면에서 환불해 주세요.`,
      fields: [{ key: "note", label: "처리 내용(기록에 남아요)", type: "textarea", required: true }],
      ok: "처리 마침",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.closeFixRequest(f.id, v.note.trim());
      toast("처리를 마쳤어요");
      draw();
    });
  };
}
