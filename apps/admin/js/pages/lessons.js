// 레슨 예약 — 다가오는 레슨 · 시간 변경 요청 · 취소(누가 · 왜). 줄을 누르면 주문 상세(상태 이력 · 결제 · 관리자 환불).
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { label, ORDER_STATUS } from "../labels.js";
import { html, state, view, won } from "../shared/ui.js";
import { fillCounts, onTabs, tabsHtml } from "./kit.js";
import { openOrder } from "./orders.js";

const TABS = [["all", "전체"], ["upcoming", "다가오는 레슨"], ["changes", "시간 변경 요청"], ["cancelled", "취소 · 환불"]];
export const LESSON_CANCEL_REASON = { schedule_changed: "일정이 바뀌었어요", other_teacher: "다른 선생님과 하기로 했어요", other: "기타", expert: "선생님 사정" };
export const CANCELLED_BY = { buyer: "학생", expert: "선생님", admin: "관리자", system: "자동" };
const who = (p) => p.displayName ?? p.id.slice(0, 8);

function cancelText(l) {
  if (!l.cancelledBy) return "";
  const why = l.cancelReasonCode ? LESSON_CANCEL_REASON[l.cancelReasonCode] ?? l.cancelReasonCode : "";
  return `${CANCELLED_BY[l.cancelledBy] ?? l.cancelledBy} 취소${why ? ` · ${why}` : ""}${l.cancelReasonText ? ` · ${l.cancelReasonText}` : ""}`;
}

function changeText(l) {
  const c = l.openChange;
  if (!c) return l.changeCount ? `변경 기록 ${l.changeCount}건` : "";
  const by = c.requestedBy === "buyer" ? "학생 부탁" : "선생님 제안";
  return `${by}${c.proposedStartsAt ? ` → ${dateText(c.proposedStartsAt, true)}` : ""}${c.respondBy ? ` · 답 기한 ${dateText(c.respondBy, true)}` : ""}${c.message ? ` · ${c.message}` : ""}`;
}

export async function lessonsPage(el, { query }) {
  const tab = TABS.some(([k]) => k === query.filter) ? query.filter : "all";
  el.innerHTML = String(html`${tabsHtml(TABS, tab)}
    <div class="bar"><span class="sp"></span><span class="cnt">한국 시간(KST) · 무료 취소 · 변경 기한은 정책에서 바꿔요</span></div><div id="list"></div>`);
  onTabs(el, (k) => (location.hash = k === "all" ? "#/lessons" : `#/lessons?filter=${k}`));
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.lessons(tab), ({ lessons }) => {
      rows = lessons;
      fillCounts(el, { [tab]: lessons.length });
      return lessons.length
        ? html`<div class="tw"><table class="t"><colgroup><col><col style="width:14%"><col style="width:14%"><col style="width:15%"><col style="width:11%"><col style="width:24%"></colgroup>
          <thead><tr><th>레슨</th><th>학생</th><th>선생님</th><th>시간</th><th>상태</th><th>변경 · 취소</th></tr></thead>
          <tbody>${lessons.map((l) => {
            const [sn, sc] = label(ORDER_STATUS, l.status);
            return html`<tr data-id="${l.id}"><td><b>${l.title || "(상품명 없음)"}</b><br><span class="cnt">${l.mode === "online" ? "온라인" : "대면"} · ${won(l.amountKrw)}${l.materialCount ? ` · 자료 ${l.materialCount}` : ""}${l.lateAckAt ? " · 무료 취소 기한 지나 예약(환불 불가 확인함)" : ""}</span></td>
              <td>${who(l.buyer)}</td><td>${who(l.expert)}</td><td>${stampText(l.startsAt)}</td><td><span class="chip ${sc}">${sn}</span></td>
              <td><span class="cnt">${changeText(l)}${changeText(l) && cancelText(l) ? html`<br>` : ""}${cancelText(l)}</span></td></tr>`;
          })}</tbody></table></div>`
        : state.empty("해당하는 레슨이 없어요");
    });
  listEl.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr && rows.some((r) => r.id === tr.dataset.id)) openOrder(tr.dataset.id, draw);
  });
  await draw();
}
