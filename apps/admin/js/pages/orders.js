// 주문 — 상품명 · 사람 · 주문 id로 찾고 상태 · 유형으로 거른다. 줄을 누르면 상세(상태 이력 · 결제 · 정산)와 관리자 환불.
import { api } from "../api.js";
import { KIND, label, ORDER_STATUS, PAYMENT_STATUS, SETTLEMENT_STATUS } from "../labels.js";
import { busy, confirmDialog, dateText, esc, html, raw, state, toast, view, won } from "../shared/ui.js";
import { CANCELLED_BY, LESSON_CANCEL_REASON } from "./lessons.js";
import { panelEl } from "./panel.js";
import { pagedTable } from "./table.js";

// 관리자 환불이 되는 상태(서버 상태 전이표 TRANSITIONS에서 admin → refund_requested)
const REFUNDABLE = new Set(["paid", "scheduled", "waiting_submission", "submitted", "in_review", "revision_requested", "feedback_completed", "completed"]);

const CHANGE_STATUS = { open: "답 기다림", accepted: "받아들임", declined: "거절", replaced: "새 요청으로 바뀜", expired: "답 기한 지남", cancelled: "예약 취소로 닫힘" };
const who = (p) => p.displayName ?? p.email ?? p.id.slice(0, 8);

export async function ordersPage(el, { query }) {
  const status = ORDER_STATUS[query.status] ? query.status : "";
  const kind = KIND[query.kind] ? query.kind : "";
  const q = query.q ?? "";
  const overdue = query.overdue === "1";
  el.innerHTML = String(html`<form class="bar" id="f"><input class="in" name="q" value="${q}" placeholder="상품명 · 수강생 · 선생님 · 주문 id" style="flex:1;min-width:200px">
      <select class="sel" name="kind"><option value="">모든 상품</option>${Object.entries(KIND).map(([k, n]) => html`<option value="${k}" ${k === kind ? raw("selected") : ""}>${n}</option>`)}</select>
      <select class="sel" name="status"><option value="">모든 상태</option>${Object.entries(ORDER_STATUS).map(([k, [n]]) => html`<option value="${k}" ${k === status ? raw("selected") : ""}>${n}</option>`)}</select>
      <button class="btn">찾기</button></form>${overdue ? html`<p class="cnt">코멘트 마감이 지난 주문만 보고 있어요 · <a href="#/orders">모두 보기</a></p>` : ""}<div id="list"></div>`);
  el.querySelector("#f").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const p = new URLSearchParams([...f].map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v));
    location.hash = `#/orders${p.size ? `?${p}` : ""}`;
  });
  const listEl = el.querySelector("#list");
  const filter = { status: status || undefined, kind: kind || undefined, q: q || undefined, overdue: overdue ? "1" : undefined };
  const draw = () => pagedTable(listEl, (cursor) => api.orders({ ...filter, cursor }), "orders", {
    empty: "찾는 주문이 없어요",
    head: html`<colgroup><col><col style="width:15%"><col style="width:15%"><col style="width:11%"><col style="width:12%"><col style="width:11%"></colgroup>
      <thead><tr><th>상품</th><th>수강생</th><th>선생님</th><th>금액</th><th>상태</th><th>주문일</th></tr></thead>`,
    row: (o) => {
      const [sn, sc] = label(ORDER_STATUS, o.status);
      return html`<tr data-id="${o.id}"><td><b>${o.title || "(상품명 없음)"}</b><br><span class="cnt">${KIND[o.kind] ?? o.kind}${o.issueReportedAt ? " · 문제 신고됨" : ""}${o.deadlineExtendedAt ? " · 마감 미룸" : ""}</span></td>
        <td>${who(o.buyer)}</td><td>${who(o.expert)}</td><td>${won(o.amountKrw)}</td><td><span class="chip ${sc}">${sn}</span></td><td>${dateText(o.createdAt)}</td></tr>`;
    },
    onRow: (o) => openOrder(o.id, draw),
  });
  await draw();
  // 주문 id로 찾았으면 바로 상세를 연다(회원 상세 → 주문 링크)
  if (/^[0-9a-f-]{36}$/i.test(q)) openOrder(q, draw);
}

const FIX_STATUS = { waiting: "선생님 답 기다림", resent: "다시 보냄", replied: "답장함", escalated: "운영팀 확인", closed: "처리 마침" };

export async function openOrder(id, redraw) {
  const p = panelEl();
  p.classList.add("on");
  const data = await view(p, () => api.order(id), ({ order: o }) => {
    const [sn, sc] = label(ORDER_STATUS, o.status);
    const st = o.settlement;
    return html`<div class="ph"><div><small>${KIND[o.kind] ?? o.kind} 주문 · <span class="chip ${sc}">${sn}</span></small><h2>${o.title || "(상품명 없음)"}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
      <div class="pb">
        <div class="sec"><h4>주문</h4><dl class="kv"><dt>주문 id</dt><dd>${o.id}</dd><dt>금액</dt><dd>${won(o.amountKrw)}</dd>
          <dt>수강생</dt><dd><a href="#/users?q=${o.buyer.id}">${who(o.buyer)}</a></dd><dt>선생님</dt><dd><a href="#/users?q=${o.expert.id}">${who(o.expert)}</a></dd>
          <dt>주문일</dt><dd>${dateText(o.createdAt, true)}</dd>${o.paidAt ? html`<dt>결제</dt><dd>${dateText(o.paidAt, true)}</dd>` : ""}
          ${o.dueAt ? html`<dt>코멘트 마감</dt><dd>${dateText(o.dueAt, true)}</dd>` : ""}
          ${o.order?.discountKrw ? html`<dt>같은 곡 할인</dt><dd>정가 ${won(o.order.service?.priceKrw ?? 0)} − ${won(o.order.discountKrw)}${o.order.repeatOfOrderId ? html` · <a href="#/orders?q=${o.order.repeatOfOrderId}">예전 신청</a>` : ""}</dd>` : ""}
          ${o.deadlineExtendedAt ? html`<dt>마감 미룸</dt><dd>${dateText(o.deadlineExtendedAt, true)} · ${o.order?.deadlineExtensionCount ?? 1}번</dd>` : ""}
          ${o.issueReportedAt ? html`<dt>문제 신고</dt><dd>${dateText(o.issueReportedAt, true)}</dd>` : ""}
          ${o.fixRequest ? html`<dt>코멘트 보완 요청</dt><dd><a href="#/fix-requests?tab=${o.fixRequest.status}">${FIX_STATUS[o.fixRequest.status] ?? o.fixRequest.status}</a> · ${dateText(o.fixRequest.createdAt, true)}</dd>` : ""}
          ${o.lesson ? html`<dt>레슨</dt><dd>${o.lesson.mode === "online" ? "온라인" : "대면"} · ${dateText(o.lesson.startsAt, true)}</dd>` : ""}
          ${o.lesson?.lateAckAt ? html`<dt>환불 불가 확인</dt><dd>${dateText(o.lesson.lateAckAt, true)}</dd>` : ""}
          ${o.lesson?.cancelledBy ? html`<dt>레슨 취소</dt><dd>${CANCELLED_BY[o.lesson.cancelledBy] ?? o.lesson.cancelledBy}${o.lesson.cancelReasonCode ? ` · ${LESSON_CANCEL_REASON[o.lesson.cancelReasonCode] ?? o.lesson.cancelReasonCode}` : ""}${o.lesson.cancelReasonText ? ` · ${o.lesson.cancelReasonText}` : ""}</dd>` : ""}
          ${o.feedback ? html`<dt>평점 · 한줄평</dt><dd>${o.feedback.rating ?? "-"} · ${o.feedback.headline ?? "-"}</dd>` : ""}</dl></div>
        ${o.lesson?.changeRequests?.length ? html`<div class="sec"><h4>레슨 시간 변경</h4><dl class="kv">${o.lesson.changeRequests.map((r) => html`<dt>${dateText(r.createdAt, true)}</dt><dd>${r.requestedBy === "buyer" ? "수강생 부탁" : "선생님 제안"} · ${CHANGE_STATUS[r.status] ?? r.status}<br><span class="cnt">${dateText(r.previousStartsAt, true)} → ${r.proposedStartsAt ? dateText(r.proposedStartsAt, true) : "시간 미정"}${r.message ? ` · ${r.message}` : ""}</span></dd>`)}</dl></div>` : ""}
        <div class="sec"><h4>상태 이력</h4><dl class="kv">${o.history.map((h) => html`<dt>${dateText(h.at, true)}</dt><dd>${label(ORDER_STATUS, h.to)[0]}${h.by ? ` · ${h.by}` : " · 시스템"}${h.reason ? html`<br><span class="cnt">${h.reason}</span>` : ""}</dd>`)}</dl></div>
        <div class="sec"><h4>결제</h4>${o.payments.length
          ? html`<dl class="kv">${o.payments.map((pm) => html`<dt>${label(PAYMENT_STATUS, pm.status)[0]}</dt><dd>${won(pm.amountKrw)}${pm.canceledKrw ? ` (취소 ${won(pm.canceledKrw)})` : ""} · ${dateText(pm.approvedAt ?? pm.createdAt, true)}<br><span class="cnt">${pm.providerOrderId}</span></dd>`)}</dl>`
          : state.empty("결제 기록이 없어요")}</div>
        ${st ? html`<div class="sec"><h4>정산</h4><dl class="kv"><dt>상태</dt><dd>${SETTLEMENT_STATUS[st.status] ?? st.status}</dd><dt>지급액</dt><dd>${won(st.netKrw)} (수수료 ${won(st.feeKrw)})</dd><dt>지급일</dt><dd>${dateText(st.payableAt)}</dd></dl></div>` : ""}
      </div>
      <div class="pf"><span class="sp"></span>
        ${o.status === "refund_requested" ? html`<button type="button" class="btn p" data-act="retry">결제 취소 다시 시도</button>` : raw("")}
        ${REFUNDABLE.has(o.status) ? html`<button type="button" class="btn d" data-act="refund">전액 환불</button>` : raw("")}</div>`;
  });
  p.querySelector(".x")?.addEventListener("click", () => p.classList.remove("on"));
  p.querySelector(".pf")?.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "refund") {
      const v = await confirmDialog({
        title: "전액 환불",
        body: `${esc(data?.order.title ?? "")} · ${won(data?.order.amountKrw)}<br>토스페이먼츠 결제를 전액 취소해요. 지급 전 정산은 함께 취소돼요.`,
        fields: [{ key: "reason", label: "환불 사유(기록에 남아요)", type: "textarea", required: true }],
        ok: "환불",
        danger: true,
      });
      if (!v) return;
      await busy(b, async () => {
        const r = await api.refundOrder(id, v.reason.trim());
        toast(r.status === "refunded" ? "환불했어요" : "결제 취소가 아직 안 됐어요. 환불 요청 상태로 두었어요");
        openOrder(id, redraw);
        redraw?.();
      });
    } else {
      await busy(b, async () => {
        const r = await api.retryRefund(id);
        toast(r.status === "refunded" ? "환불했어요" : "아직 결제 취소가 안 돼요. 잠시 뒤 다시 시도해 주세요");
        openOrder(id, redraw);
        redraw?.();
      });
    }
  });
}
