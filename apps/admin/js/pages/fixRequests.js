// 보완 · 마감(어드민 v8) — 학생의 코멘트 보완 요청 · 선생님의 마감 미루기 · 선생님의 자료 수정 요청.
// 보완 요청은 선생님 답 기한이 지났거나 학생이 이견을 내면 운영팀 확인으로 넘어온다. 환불이 필요하면 주문 상세의 강제 취소 · 환불을 쓴다.
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { orderState } from "../labels.js";
import { busy, confirmDialog, esc, html, state, toast, view } from "../shared/ui.js";
import { countTabs, dday, fillCounts, link, mask, nameOf, onFilter, onTabs, orderNo, select, tabsHtml } from "./kit.js";
import { FIX_STATUS, openOrder } from "./orders.js";
import { pagedTable } from "./table.js";

export const REASON = { position: "코멘트 위치가 안 맞아요", answer: "질문 답이 빠졌어요", marking: "악보 표시가 잘 안 보여요", other: "기타" };
const CHIP = { waiting: "a", escalated: "r", replied: "k", resent: "g", closed: "" };

export async function fixRequestsPage(el, { query }) {
  const tab = ["extended", "material"].includes(query.tab) ? query.tab : "fix";
  // 예전 주소(?tab=escalated)도 받는다
  const status = FIX_STATUS[query.status] ? query.status : FIX_STATUS[query.tab] ? query.tab : "";
  el.innerHTML = String(html`${tabsHtml([["fix", "코멘트 보완 요청"], ["extended", "마감 미루기"], ["material", "자료 수정 요청"]], tab)}
    ${tab === "fix" ? html`<form class="bar" id="f">${select("status", "상태", [["", "상태 전체"], ...Object.entries(FIX_STATUS)], status)}</form>` : ""}
    <div id="list"></div>`);
  // 보완 요청 개수는 아직 끝나지 않은 것만(답 대기 · 운영팀 확인)
  api.fixRequests().then((r) => fillCounts(el, { fix: r.fixRequests.filter((f) => ["waiting", "escalated"].includes(f.status)).length }), () => {});
  countTabs(el, { extended: () => api.orders({ view: "extended", limit: 50 }), material: () => api.orders({ view: "material", limit: 50 }) }, "orders");
  onTabs(el, (k) => (location.hash = link("/fix-requests", { tab: k === "fix" ? "" : k })));
  const listEl = el.querySelector("#list");
  if (tab !== "fix") return orderList(listEl, tab);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/fix-requests", v)));

  let rows = [];
  const draw = () =>
    view(listEl, () => api.fixRequests(status || undefined), ({ fixRequests }) => {
      // 처리할 것(운영팀 확인 → 답 대기)을 위로
      const rank = { escalated: 0, waiting: 1 };
      rows = [...fixRequests].sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2));
      if (!rows.length) return state.empty("보완 요청이 없어요");
      return html`<div class="tw"><table class="t"><colgroup><col style="width:108px"><col style="width:22%"><col><col style="width:140px"><col style="width:90px"><col style="width:130px"><col style="width:132px"></colgroup>
        <thead><tr><th>주문번호</th><th>코멘트</th><th>이유</th><th>요청</th><th>남은 기한</th><th>상태</th><th></th></tr></thead>
        <tbody>${rows.map((f) => html`<tr data-id="${f.orderId}"><td class="mono">${orderNo(f.orderId)}</td><td class="wr"><b>${f.pieceTitle ?? f.orderTitle ?? "코멘트"}</b><br><small>${nameOf(f.expert)} · ${mask(f.buyer)}</small></td>
          <td class="wr">${REASON[f.reasonCode] ?? f.reasonCode}${f.body ? html`<br><small>학생: ${f.body}</small>` : ""}${f.replyBody ? html`<br><small>선생님: ${f.replyBody}</small>` : ""}${f.escalatedAt ? html`<br><small>${f.escalatedBy === "system" ? "답 기한 지남" : "답장에 동의 안 함"} · ${dateText(f.escalatedAt, true)}</small>` : ""}${f.closedNote ? html`<br><small>처리: ${f.closedNote}</small>` : ""}</td>
          <td>${stampText(f.createdAt)}</td><td>${f.status === "waiting" ? (new Date(f.respondBy) < new Date() ? html`<span class="chip r">기한 지남</span>` : dday(f.respondBy)) : "—"}</td><td><span class="chip ${CHIP[f.status] ?? ""}">${FIX_STATUS[f.status] ?? f.status}</span></td>
          <td>${f.status === "closed" ? "" : html`<button type="button" class="btn s ${f.status === "escalated" ? "p" : ""}" data-close="${f.id}">처리 마침</button>`}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-close]");
    if (!b) {
      const tr = e.target.closest("tr[data-id]");
      if (tr) openOrder(tr.dataset.id, draw);
      return;
    }
    const f = rows.find((r) => r.id === b.dataset.close);
    if (!f) return;
    await closeFix(b, f, draw);
  };
}

/** 보완 요청 처리 마침(이 화면과 주문 상세가 함께 쓴다) */
export async function closeFix(button, f, done) {
  const v = await confirmDialog({
    title: "보완 요청 처리 마침",
    body: `${[f.orderTitle, REASON[f.reasonCode]].filter(Boolean).map(esc).join(" · ")}<br>마치면 자동 확정이 다시 시작되고, 연결된 신고도 해결로 바뀌어요.${f.status === "escalated" ? " 적은 글은 학생에게 알림으로 가요." : ""} 환불이 필요하면 먼저 주문 상세에서 환불해 주세요.`,
    fields: [{ key: "note", label: f.status === "escalated" ? "학생에게 보낼 글(처리 내용으로도 남아요)" : "처리 내용(기록에 남아요)", type: "textarea", required: true }],
    ok: "처리 마침",
  });
  if (!v) return;
  await busy(button, async () => {
    await api.closeFixRequest(f.id, v.note.trim());
    toast("처리를 마쳤어요");
    done();
  });
}

/** 요청을 받은 학생이 자료를 다시 올려 이어 가는 주문(끝난 주문은 주문 상태를 그대로 보인다) */
const again = (o) => ["submitted", "in_review", "feedback_completed", "completed"].includes(o.status) && !o.noComment;

function orderList(el, tab) {
  const ext = tab === "extended";
  const draw = () => pagedTable(el, (cursor) => api.orders({ view: tab, cursor }), "orders", {
    empty: ext ? "마감을 미룬 주문이 없어요" : "자료 수정 요청이 없어요",
    head: html`<colgroup><col style="width:108px"><col><col style="width:110px"><col style="width:90px"><col style="width:${ext ? "150px" : "30%"}"><col style="width:150px"><col style="width:152px"></colgroup>
      <thead><tr><th>주문번호</th><th>코멘트</th><th>선생님</th><th>학생</th><th>${ext ? "지금 마감" : "보낸 말"}</th><th>${ext ? "미룬 때" : "요청한 때"}</th><th>상태</th></tr></thead>`,
    row: (o) => {
      const [n, c] = orderState(o);
      return html`<tr data-id="${o.id}"><td class="mono">${orderNo(o.id)}</td><td class="wr"><b>${o.request?.title ?? o.title ?? "-"}</b></td><td>${nameOf(o.expert)}</td><td>${mask(o.buyer)}</td>
        <td class="wr">${ext ? dateText(o.dueAt, true) || "—" : o.materialRequestNote || "—"}</td><td>${dateText(ext ? [o.deadlineExtendedAt, o.opsExtendedAt].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0] : o.materialRequestedAt, true) || "—"}${ext && o.opsExtendedDays ? html`<br><small>운영팀 연장 ${o.opsExtendedDays}일</small>` : ""}</td><td><span class="chip ${!ext && again(o) ? "g" : c}">${!ext && again(o) ? "다시 올림" : n}</span></td></tr>`;
    },
    onRow: (o) => openOrder(o.id, draw),
  });
  return draw();
}
