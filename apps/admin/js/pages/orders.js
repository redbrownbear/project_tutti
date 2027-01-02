// 주문(어드민 v8) — 코멘트 · 악보마켓 두 탭. 코멘트는 마감 빠른 순. 줄을 누르면 상세(신청 내용 · 이력 · 파일 · 결제 · 정산)와 관리자 환불.
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { END_REASON, GENRE, GOAL, KIND, label, OPS_REVIEW, ORDER_STATUS, orderState, PAYMENT_STATUS, PG, PURPOSE, SETTLEMENT_STATUS } from "../labels.js";
import { busy, bytesText, confirmDialog, esc, html, msText, raw, toast, view, won } from "../shared/ui.js";
import { countTabs, daysBetween, dday, instrumentOptions, link, mask, maxText, mini, nameOf, onFilter, onTabs, orderNo, reasonFields, reasonText, select, tabsHtml } from "./kit.js";
import { closeFix, REASON } from "./fixRequests.js";
import { CANCELLED_BY, LESSON_CANCEL_REASON } from "./lessons.js";
import { openPanel } from "./panel.js";
import { pagedTable } from "./table.js";

// 관리자 환불이 되는 상태(서버 상태 전이표 TRANSITIONS에서 admin → refund_requested)
const REFUNDABLE = new Set(["paid", "scheduled", "waiting_submission", "submitted", "in_review", "revision_requested", "feedback_completed", "completed"]);
const CHANGE_STATUS = { open: "답 기다림", accepted: "받아들임", declined: "거절", replaced: "새 요청으로 바뀜", expired: "답 기한 지남", cancelled: "예약 취소로 닫힘" };
export const FIX_STATUS = { waiting: "선생님 답 대기", resent: "고쳐 다시 보냄", replied: "선생님이 답장함", escalated: "운영팀 확인", closed: "처리 마침" };
const TRACK = { susi: "수시", jeongsi: "정시", arts_school: "예고 · 예중", transfer: "편입" };
const SCHOOL = { elementary: "초등학교", middle: "중학교", high: "고등학교", univ: "대학교", none: "해당 없음" };
const MEDIA = { video: "영상", audio: "녹음", youtube: "유튜브 링크" };

// 상태 고르기: 묶음(view:)과 상태 하나(status:)를 한 칸에서
const STATES = [
  ["", "상태 전체"],
  ["v:urgent", "마감 임박 (D-1 이하)"],
  ["v:active", "진행 중 전체"],
  ["v:ops", "운영팀 확인 중"],
  ["v:fix_late", "보완 요청 답변 기한 지남"],
  ["v:fix_wait", "보완 요청 답변 대기"],
  ["v:score_missing", "점수 · 한마디 요청했는데 없이 도착"],
  ["v:extended", "마감 미룬 주문"],
  ["v:issue", "분쟁"],
  ["v:expired", "기한 초과"],
  ...["submitted", "revision_requested", "in_review", "feedback_completed", "completed", "cancelled", "refund_requested", "refunded", "pending_payment"].map((s) => [`s:${s}`, ORDER_STATUS[s][0]]),
];

/** 두 탭 이름 옆 개수(서버가 한 번에 50건까지 준다) */
const counts = (el) => countTabs(el, { crit: () => api.orders({ kind: "crit", sort: "due", limit: 50 }), note: () => api.orders({ kind: "note", limit: 50 }) }, "orders");

export async function ordersPage(el, { query }) {
  const q = query.q ?? "";
  const byId = /^[0-9a-f-]{36}$/i.test(q);
  const tab = query.tab === "note" || query.kind === "note" ? "note" : query.tab === "all" || byId ? "all" : "crit";
  const go = (next) => (location.hash = link("/orders", next));
  if (tab === "note") return marketOrders(el, q, go);

  const state = query.view ? `v:${query.view}` : query.status ? `s:${query.status}` : query.overdue === "1" ? "v:urgent" : "";
  const scores = ["1", "0"].includes(query.scores) ? query.scores : "";
  const genre = GENRE[query.genre] ? query.genre : "";
  const tier = ["regular", "professor"].includes(query.tier) ? query.tier : "";
  el.innerHTML = String(html`${tabsHtml([["crit", "코멘트"], ["note", "악보마켓"]], tab === "all" ? "crit" : tab)}
    <form class="bar six" id="f"><input class="in q" name="q" value="${q}" placeholder="주문번호 · 학생 · 선생님 · 곡명 검색" aria-label="주문번호 · 학생 · 선생님 · 곡명 검색">
      ${select("state", "상태", STATES, state)}${select("genre", "장르", [["", "장르 전체"], ...Object.entries(GENRE)], genre)}<span id="cats"></span>
      ${select("scores", "점수 · 한마디", [["", "점수 · 한마디 전체"], ["1", "점수 · 한마디 요청함"], ["0", "요청 안 함"]], scores)}
      ${select("tier", "선생님 구분", [["", "선생님 구분 전체"], ["regular", "일반 선생님"], ["professor", "교수진 선생님"]], tier)}<span class="sp"></span><span class="cnt" id="n">마감 빠른 순</span></form>
    <div id="list"></div>`);
  onTabs(el, (k) => go(k === "note" ? { tab: "note" } : {}));
  counts(el);
  const form = el.querySelector("#f");
  onFilter(form, (v) => {
    const [t, s] = [v.state?.[0], v.state?.slice(2)];
    go({ q: v.q, view: t === "v" ? s : "", status: t === "s" ? s : "", genre: v.genre, category: v.genre && v.genre !== genre ? "" : v.category, scores: v.scores, tier: v.tier });
  });
  api.categories().then(({ categories }) => {
    const box = el.querySelector("#cats");
    if (box) box.outerHTML = String(select("category", "악기", [["", "악기 전체"], ...instrumentOptions(categories, { genre, keep: query.category })], query.category ?? ""));
  }, () => {});
  const filter = { kind: tab === "all" ? undefined : "crit", q: q || undefined, status: state[0] === "s" ? state.slice(2) : undefined, view: state[0] === "v" ? state.slice(2) : undefined, genre: genre || undefined, category: query.category || undefined, scores: scores || undefined, tier: tier || undefined, sort: "due" };
  const listEl = el.querySelector("#list");
  const draw = () => pagedTable(listEl, (cursor) => api.orders({ ...filter, limit: 50, offset: cursor }), "orders", {
    empty: "조건에 맞는 주문이 없어요",
    onCount: (n) => (el.querySelector("#n").textContent = `${n}건 · 마감 빠른 순`),
    head: html`<colgroup><col style="width:108px"><col style="width:128px"><col style="width:112px"><col style="width:90px"><col style="width:90px"><col style="width:112px"><col><col style="width:92px"><col style="width:108px"></colgroup>
      <thead><tr><th>주문번호</th><th>상태</th><th>마감 · 확정</th><th>학생</th><th>선생님</th><th>장르 · 악기</th><th>곡 · 목표</th><th>점수 · 한마디</th><th class="num">결제액</th></tr></thead>`,
    row: (o) => html`<tr data-id="${o.id}"><td class="mono">${orderNo(o.id)}</td><td>${chips(o)}</td><td>${dueCell(o)}</td><td>${mask(o.buyer)}</td><td>${nameOf(o.expert)}</td>
      <td class="wr"><small>${GENRE[o.category?.genre] ?? ""}</small> ${o.category?.name ?? "-"}</td><td class="wr">${pieceCell(o)}</td><td>${scoreCell(o)}</td><td class="num">${won(o.amountKrw)}</td></tr>`,
    onRow: (o) => openOrder(o.id, draw),
  });
  await draw();
  // 주문 id로 찾았으면 바로 상세를 연다(회원 상세 → 주문 링크)
  if (byId) openOrder(q, draw);
}

async function marketOrders(el, q, go) {
  el.innerHTML = String(html`${tabsHtml([["crit", "코멘트"], ["note", "악보마켓"]], "note")}
    <form class="bar" id="f"><input class="in q" name="q" value="${q}" placeholder="주문번호 · 학생 · 선생님 · 악보 검색" aria-label="주문번호 · 학생 · 선생님 · 악보 검색"><span class="sp"></span><span class="cnt" id="n"></span></form><div id="list"></div>`);
  counts(el);
  onTabs(el, (k) => go(k === "note" ? { tab: "note" } : {}));
  onFilter(el.querySelector("#f"), (v) => go({ tab: "note", q: v.q }));
  const listEl = el.querySelector("#list");
  const draw = () => pagedTable(listEl, (cursor) => api.orders({ kind: "note", limit: 50, q: q || undefined, cursor }), "orders", {
    empty: "악보마켓 주문이 없어요",
    onCount: (n) => (el.querySelector("#n").textContent = `${n}건`),
    head: html`<colgroup><col style="width:108px"><col style="width:132px"><col style="width:90px"><col style="width:90px"><col><col style="width:128px"><col style="width:92px"><col style="width:92px"><col style="width:84px"><col style="width:108px"></colgroup>
      <thead><tr><th>주문번호</th><th>결제일</th><th>학생</th><th>선생님</th><th>악보</th><th>결제 수단</th><th class="num">결제액</th><th class="num">선생님 정산</th><th>내려받기</th><th>상태</th></tr></thead>`,
    row: (o) => {
      const [n, c] = orderState(o);
      return html`<tr data-id="${o.id}"><td class="mono">${orderNo(o.id)}</td><td>${stampText(o.paidAt ?? o.createdAt)}</td><td>${mask(o.buyer)}</td><td>${nameOf(o.expert)}</td><td class="wr"><b>${o.title || "-"}</b></td>
        <td>${o.payMethod ?? "—"}</td><td class="num">${won(o.amountKrw)}</td><td class="num">${o.settlement ? won(o.settlement.netKrw) : "—"}</td><td>${!o.paidAt ? "—" : o.noteDownloadedAt ? html`<span class="chip g">내려받음</span>` : html`<span class="chip a">아직</span>`}</td><td><span class="chip ${c}">${n}</span></td></tr>`;
    },
    onRow: (o) => openOrder(o.id, draw),
  });
  await draw();
}

/** 상태 칩 묶음: 상품 → 보완 요청 → 상태 */
function chips(o) {
  const [n, c] = orderState(o);
  const fix = !o.opsReview && o.fix && ["waiting", "escalated"].includes(o.fix.status);
  return html`<span class="olb"><span class="chip k">${o.kind === "crit" ? "악보 코멘트" : KIND[o.kind] ?? o.kind}</span>${fix ? html`<span class="chip ls">보완 요청 옴</span>` : ""}<span class="chip ${c}">${n}</span></span>`;
}

function dueCell(o) {
  if (o.status === "submitted") return html`<small>수락</small> ${dday(o.dueAt)}`;
  if (o.status === "in_review") return html`${dday(o.dueAt)}${o.deadlineExtendedAt ? html`<br><small>하루 미룸</small>` : ""}`;
  if (o.status === "revision_requested") {
    const n = daysBetween(o.materialRequestedAt, new Date().toISOString());
    return html`<span class="cnt">마감 멈춤</span>${n == null ? "" : html`<br><small>자료 ${n ? `${n}일째 기다림` : "오늘 요청"}</small>`}`;
  }
  if (o.opsReview) return html`<span class="cnt">자동 확정 멈춤</span>`;
  if (o.deliveredAt) {
    const n = daysBetween(o.acceptedAt, o.deliveredAt);
    const by = { buyer: "직접 확정", system: "자동 확정", admin: "운영팀 확정" }[o.completedBy];
    return html`<span class="cnt">${n == null ? "도착" : `회신 ${n}일`}${by ? html`<br>${by}` : ""}</span>`;
  }
  return html`<span class="cnt">—</span>`;
}

const pieceOf = (r) => [r?.composer, r?.title, r?.movement].filter(Boolean).join(" ");
const goalOf = (r) => {
  const i = r?.info ?? {};
  return [GOAL[i.goalGroup], i.goal ?? PURPOSE[r?.purpose]].filter(Boolean).join(" · ");
};

function pieceCell(o) {
  const r = o.request;
  if (!r) return html`<b>${o.title || "-"}</b> <small>자료를 아직 안 올렸어요</small>`;
  return html`<b>${pieceOf(r) || o.title || "-"}</b> <small>${goalOf(r)}</small>${r.anonymous ? html` <span class="chip k">익명</span>` : ""}${r.media === "audio" ? html` <span class="chip">녹음만</span>` : ""}`;
}

function scoreCell(o) {
  if (o.rating != null) return html`<b>${o.rating}</b>점`;
  if (!o.request?.wantScores) return html`<span class="cnt">요청 안 함</span>`;
  return o.deliveredAt ? html`<span class="chip r">빠짐</span>` : html`<span class="chip a">요청함</span>`;
}

export async function openOrder(id, redraw) {
  const p = openPanel();
  const data = await view(p, () => api.order(id), ({ order: o }) => orderPanel(o));
  p.querySelector(".pf")?.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "close-fix") {
      await closeFix(b, { ...data.order.fixRequest, orderTitle: data.order.title }, () => (openOrder(id, redraw), redraw?.()));
    } else if (b.dataset.act === "extend") {
      const due = data?.order.dueAt;
      const v = await confirmDialog({
        title: "마감 연장",
        body: `${due ? `지금 마감 ${dateText(due, true)}. ` : "자료를 기다리는 동안 마감이 멈춰 있어, 남은 시간에 더해져요. "}연장하면 학생과 선생님에게 알리고, 기한 초과 자동 환불도 새 마감 기준으로 바뀌어요. 선생님이 스스로 미룰 수 있는 횟수는 줄지 않아요.`,
        fields: [{ key: "days", label: "연장 일수", type: "select", options: [["1", "1일"], ["2", "2일"], ["3", "3일"]], value: "1" }, ...reasonFields(["선생님 건강 · 사고", "학생과 합의", "시스템 장애", "보완 자료 늦게 도착", "기타"], { required: true })],
        ok: "연장",
        validate: maxText(500),
      });
      if (!v) return;
      await busy(b, async () => {
        const r = await api.extendOrder(id, Number(v.days), reasonText(v));
        toast(r.order.dueAt ? `마감을 ${dateText(r.order.dueAt, true)}(으)로 연장했어요` : `마감을 ${v.days}일 연장했어요`);
        openOrder(id, redraw);
        redraw?.();
      });
    } else if (b.dataset.act === "refund") {
      const pg = [...new Set((data?.order.payments ?? []).filter((x) => x.approvedAt).map((x) => PG[x.provider] ?? x.provider))].join(" · ");
      const v = await confirmDialog({
        title: "강제 취소 · 전액 환불",
        body: `${esc(data?.order.title ?? "")} · ${won(data?.order.amountKrw)}<br>${pg ? `결제사(${esc(pg)}) 결제를` : "결제를"} 전액 취소해요. 지급 전 정산은 함께 취소돼요.${data?.order.kind === "note" ? "<br>악보마켓은 구매 후 환불이 없는 상품이에요. 결제 오류 같은 예외일 때만 써 주세요." : ""}`,
        fields: reasonFields(["선생님 연락 두절", "학생 요청(운영자 판단)", "부적절한 자료", "중복 결제", "기타"], { label: "사유(기록에 남아요)", required: true }),
        ok: "환불",
        danger: true,
        validate: maxText(500),
      });
      if (!v) return;
      await busy(b, async () => {
        const r = await api.refundOrder(id, reasonText(v));
        toast(r.status === "refunded" ? "환불했어요" : "결제 취소가 아직 안 됐어요. 환불 대기 상태로 두었어요");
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

function orderPanel(o) {
  const st = o.settlement;
  const r = o.request;
  const crit = o.kind === "crit";
  const ops = o.opsReview;
  const snap = o.order?.service ?? {};
  const row = (k, v) => (v == null || v === "" ? "" : html`<dt>${k}</dt><dd>${v}</dd>`);
  return html`<div class="ph"><div><small>${KIND[o.kind] ?? o.kind} 주문${o.category ? ` · ${[GENRE[o.category.genre], o.category.name].filter(Boolean).join(" · ")}` : ""}</small><h2><span class="mono">${orderNo(o.id)}</span>${chips(o)}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb">
      ${ops ? html`<p class="note"><b>운영팀 확인 중</b> ${OPS_REVIEW[ops] ?? ""}. 학생 확인 · 자동 확정 · 정산이 멈춰 있어요. ${ops === "issue" ? html`<a href="#/reports?tab=disputes">리뷰 · 분쟁</a>에서 신고를 처리하거나 아래에서 환불해 주세요.` : "아래에서 처리를 마치거나 환불해 주세요."}</p>` : ""}
      <div class="sec"><h4>주문 요약</h4><dl class="kv">
        <dt>학생</dt><dd><a href="#/users?q=${o.buyer.id}">${nameOf(o.buyer)}</a>${o.buyerInfo?.guardianConsentAt ? html` <small>보호자 동의 완료</small>` : ""}</dd>
        <dt>선생님</dt><dd><a href="#/users?tab=experts&q=${o.expert.id}">${nameOf(o.expert)}</a></dd>
        ${crit ? html`<dt>곡 · 목표</dt><dd>${pieceOf(r) || "안 적음"}${goalOf(r) ? ` · ${goalOf(r)}` : ""}</dd>` : html`<dt>${o.kind === "note" ? "악보" : "레슨"}</dt><dd>${o.title || "-"}</dd>`}
        ${crit && snap.priceKrw != null ? html`<dt>코멘트 가격</dt><dd>${won(snap.priceKrw)}${snap.length?.extraKrw ? ` · 길이 추가 ${won(snap.length.extraKrw)}` : ""} <small>결제 ${won(o.amountKrw)}</small></dd>` : html`<dt>금액</dt><dd>${won(o.amountKrw)}</dd>`}
        ${crit && r ? html`<dt>신청한 것</dt><dd>코멘트 노트${r.wantScores ? html` + 점수 · 한마디 ${scoreCell(o)}` : html` <small>점수 · 한마디는 요청 안 함</small>`}</dd>` : ""}
        <dt>접수</dt><dd>${dateText(o.createdAt, true)}</dd>${row("결제", o.paidAt && dateText(o.paidAt, true))}${row("수락", o.acceptedAt && dateText(o.acceptedAt, true))}
        ${o.dueAt && ["submitted", "in_review"].includes(o.status) ? html`<dt>${o.status === "submitted" ? "수락 기한" : "마감"}</dt><dd>${dateText(o.dueAt, true)} ${dday(o.dueAt)}</dd>` : ""}
        ${o.status === "revision_requested" ? html`<dt>마감</dt><dd>학생이 자료를 다시 올릴 때까지 멈춤${o.deadlineRemainingSec != null ? html` <small>다시 올리면 ${Math.max(1, Math.round(o.deadlineRemainingSec / 3600))}시간 남음</small>` : ""}</dd><dt>자료 요청</dt><dd>${dateText(o.materialRequestedAt, true)}${o.materialRequestNote ? ` · ${o.materialRequestNote}` : ""}</dd>${o.order?.materialDueAt ? html`<dt>다시 올릴 기한</dt><dd>${dateText(o.order.materialDueAt, true)} ${dday(o.order.materialDueAt)} <small>지나면 코멘트 없이 종료</small></dd>` : ""}` : ""}
        ${row("다시 올림", o.order?.resubmittedAt && dateText(o.order.resubmittedAt, true))}${row("도착", o.deliveredAt && dateText(o.deliveredAt, true))}
        ${o.completedAt ? html`<dt>확정</dt><dd>${dateText(o.completedAt, true)} <small>${o.noComment ? "자료를 다시 올리지 않아 코멘트 없이 종료" : { buyer: "학생이 확인", system: "자동 확정", admin: "운영팀 확정" }[o.completedBy] ?? ""}</small></dd>` : ""}
        ${o.expired ? html`<dt>기한 초과</dt><dd>${o.expired === "accept" ? "수락 기한이 지나" : "도착 마감이 지나"} 자동 전액 환불</dd>` : END_REASON[o.order?.endReason] ? html`<dt>끝난 이유</dt><dd>${END_REASON[o.order.endReason]}</dd>` : ""}
        ${o.deadlineExtendedAt ? html`<dt>마감 미룸</dt><dd>${dateText(o.deadlineExtendedAt, true)} · ${o.order?.deadlineExtensionCount ?? 1}번 <small>선생님</small></dd>` : ""}
        ${o.opsExtendedAt ? html`<dt>운영팀 연장</dt><dd>${dateText(o.opsExtendedAt, true)} · 모두 ${o.opsExtendedDays}일</dd>` : ""}
        ${o.order?.discountKrw ? html`<dt>같은 곡 할인</dt><dd>− ${won(o.order.discountKrw)}${o.order.repeatOfOrderId ? html` · <a href="#/orders?q=${o.order.repeatOfOrderId}">예전 신청</a>` : ""}</dd>` : ""}
        ${o.issueReportedAt ? html`<dt>문제 신고</dt><dd><a href="#/reports?tab=disputes">${dateText(o.issueReportedAt, true)}</a></dd>` : ""}
        ${o.fixRequest ? html`<dt>보완 요청</dt><dd><a href="#/fix-requests?status=${o.fixRequest.status}">${FIX_STATUS[o.fixRequest.status] ?? o.fixRequest.status}</a> · ${dateText(o.fixRequest.createdAt, true)}</dd>` : ""}
        ${o.kind === "note" && o.paidAt ? html`<dt>내려받기</dt><dd>${o.noteDownloadedAt ? dateText(o.noteDownloadedAt, true) : "아직 안 받음"}</dd>` : ""}
        ${o.lesson ? html`<dt>레슨</dt><dd>${o.lesson.mode === "online" ? "온라인" : "대면"} · ${dateText(o.lesson.startsAt, true)}</dd>` : ""}
        ${o.lesson?.lateAckAt ? html`<dt>환불 불가 확인</dt><dd>${dateText(o.lesson.lateAckAt, true)}</dd>` : ""}
        ${o.lesson?.cancelledBy ? html`<dt>레슨 취소</dt><dd>${CANCELLED_BY[o.lesson.cancelledBy] ?? o.lesson.cancelledBy}${o.lesson.cancelReasonCode ? ` · ${LESSON_CANCEL_REASON[o.lesson.cancelReasonCode] ?? o.lesson.cancelReasonCode}` : ""}${o.lesson.cancelReasonText ? ` · ${o.lesson.cancelReasonText}` : ""}</dd>` : ""}</dl></div>
      ${crit ? requestSection(o) : ""}
      ${o.feedback ? html`<div class="sec"><h4>선생님이 보낸 점수 · 한마디</h4><dl class="kv"><dt>점수</dt><dd>${o.feedback.rating ?? "없음"}</dd><dt>한마디</dt><dd>${o.feedback.headline || "없음"}</dd></dl></div>` : ""}
      ${o.fixRequest ? fixSection(o.fixRequest, ops) : ""}
      ${o.lesson?.changeRequests?.length ? html`<div class="sec"><h4>레슨 시간 변경</h4><dl class="kv">${o.lesson.changeRequests.map((c) => html`<dt>${dateText(c.createdAt, true)}</dt><dd>${c.requestedBy === "buyer" ? "학생 부탁" : "선생님 제안"} · ${CHANGE_STATUS[c.status] ?? c.status}
        <small>${dateText(c.previousStartsAt, true)} → ${c.proposedStartsAt ? dateText(c.proposedStartsAt, true) : "시간 미정"}${c.message ? ` · ${c.message}` : ""}</small></dd>`)}</dl></div>` : ""}
      <div class="sec"><h4>상태 변경 이력</h4><div class="tl">${[...o.history].reverse().map((h) => html`<div><b>${h.from ? `${label(ORDER_STATUS, h.from)[0]} → ` : ""}${label(ORDER_STATUS, h.to)[0]}</b> · ${{ buyer: "학생", expert: "선생님", admin: "운영팀" }[h.role] ?? "자동"}<small>${dateText(h.at, true)}${h.reason ? ` · ${h.reason}` : ""}</small></div>`)}</div></div>
      ${crit ? html`<div class="sec"><h4>파일 목록 · 버전 <small>내용은 학생 · 선생님만 봐요</small></h4>${mini(["종류", "버전", "올린 사람", ["크기", "num"], "올린 날"], (o.files ?? []).map((f) => html`<tr><td>${{ media: MEDIA[f.type] ?? "연주", score: f.type === "imslp" ? "악보(IMSLP)" : "악보", comment: f.type === "audio" ? "음성 코멘트" : "코멘트 노트" }[f.kind] ?? f.kind}${f.durationMs ? html` <small>${msText(f.durationMs)}</small>` : ""}</td>
        <td>v${f.version}</td><td>${f.owner === "expert" ? "선생님" : "학생"}</td><td class="num">${f.bytes == null ? "—" : bytesText(f.bytes)}</td><td>${["deleted", "expired"].includes(f.status) ? "보관 기간 지남" : dateText(f.at, true)}</td></tr>`), "올린 파일이 없어요")}</div>` : ""}
      <div class="sec"><h4>결제 · 환불</h4>${o.payments.length ? html`<dl class="kv">${o.payments.map((pm) => html`<dt>${label(PAYMENT_STATUS, pm.status)[0]}</dt><dd>${won(pm.amountKrw)} · ${dateText(pm.approvedAt ?? pm.createdAt, true)}${pm.method ? ` · ${pm.method}` : ""}<small style="display:block">거래번호 ${pm.providerOrderId}</small></dd>
          <dt>환불</dt><dd>${pm.canceledKrw ? won(pm.canceledKrw) : "없음"}</dd>`)}</dl>` : html`<p class="note">결제 기록이 없어요.</p>`}</div>
      <div class="sec"><h4>정산</h4>${st ? html`<dl class="kv"><dt>상태</dt><dd>${SETTLEMENT_STATUS[st.status] ?? st.status}</dd><dt>선생님 정산</dt><dd>${won(st.netKrw)} <small>결제 ${won(st.grossKrw)} − 수수료 ${won(st.feeKrw)}</small></dd><dt>지급일</dt><dd>${st.payableAt ? dateText(st.payableAt) : "정하지 않음"}</dd></dl>` : html`<p class="note">${["refunded", "refund_requested", "cancelled"].includes(o.status) ? "취소 · 환불된 주문이라 정산이 없어요." : "확정된 뒤 정산 대상이 돼요."}</p>`}</div>
    </div>
    <div class="pf">${["late", "dispute"].includes(ops) && o.fixRequest ? html`<button type="button" class="btn p" data-act="close-fix">보완 요청 처리 마침</button>` : ""}${o.status === "refund_requested" ? html`<button type="button" class="btn p" data-act="retry">결제 취소 다시 시도</button>` : ""}${(["submitted", "in_review"].includes(o.status) && o.dueAt) || (o.status === "revision_requested" && o.deadlineRemainingSec != null) ? html`<button type="button" class="btn" data-act="extend">마감 연장</button>` : ""}${REFUNDABLE.has(o.status) ? html`<button type="button" class="btn d" data-act="refund">강제 취소 · 환불</button>` : ""}</div>`;
}

/** 학생의 코멘트 보완 요청: 요청 · 답변 글과 답 기한(어드민 시안 v8) */
function fixSection(f, ops) {
  return html`<div class="sec"><h4>보완 요청 <small>${FIX_STATUS[f.status] ?? f.status}</small></h4><dl class="kv">
      <dt>요청한 때</dt><dd>${dateText(f.createdAt, true)}</dd><dt>이유</dt><dd>${REASON[f.reasonCode] ?? f.reasonCode}</dd>
      ${f.respondBy ? html`<dt>답 기한</dt><dd>${dateText(f.respondBy, true)}${f.status === "waiting" ? html` ${dday(f.respondBy)}` : ""}</dd>` : ""}
      ${f.escalatedAt ? html`<dt>운영팀으로</dt><dd>${dateText(f.escalatedAt, true)} <small>${f.escalatedBy === "buyer" ? "학생이 답에 동의하지 않음" : "선생님 답 기한이 지남"}</small></dd>` : ""}</dl>
    ${f.body ? html`<h5 class="ob8">학생이 적은 글</h5><div class="quote pre">${f.body}</div>` : ""}
    ${f.replyBody ? html`<h5 class="ob8">선생님 답변</h5><div class="quote pre">${f.replyBody}</div>` : ""}
    ${f.closedNote ? html`<h5 class="ob8">처리 내용</h5><div class="quote pre">${f.closedNote}</div>` : ""}
    ${["late", "dispute"].includes(ops) ? html`<p class="note keep" style="margin-top:8px">처리를 마칠 때까지 <b>자동 확정과 정산이 멈춰요</b>.</p>` : ""}</div>`;
}

/** 신청할 때 보낸 내용. 칸으로 받기 전의 주문은 메모 글을 그대로 보인다 */
function requestSection(o) {
  const r = o.request;
  if (!r) return html`<div class="sec"><h4>신청할 때 보낸 내용</h4><p class="note">아직 자료를 올리지 않았어요.</p></div>`;
  const i = r.info ?? {};
  const f = (o.files ?? []).find((x) => x.kind === "media" && x.version === r.seq);
  const goal = [goalOf(r), i.schools?.join(", "), TRACK[i.track], i.eventName, i.eventDate, i.eventPart, SCHOOL[i.currentSchool] && `다니는 학교 ${SCHOOL[i.currentSchool]}`].filter(Boolean).join(" · ");
  return html`<div class="sec"><h4>신청할 때 보낸 내용</h4><dl class="kv">
      <dt>보내는 이름</dt><dd>${r.anonymous ? html`<span class="chip k">익명</span> <small>선생님에게 「익명 학생」으로 보임</small>` : "이름 공개"}</dd>
      <dt>영상</dt><dd>${MEDIA[r.media] ?? "—"}${f?.durationMs ? ` · ${msText(f.durationMs)}` : ""}</dd>
      <dt>목표 정보</dt><dd>${goal || "안 적음"}</dd>
      ${i.age != null ? html`<dt>나이</dt><dd>만 ${i.age}세</dd>` : ""}
      ${i.questions?.length ? html`<dt>질문</dt><dd>${i.questions.map((q, n) => html`${n ? raw("<br>") : ""}${n + 1}. ${q}`)}</dd>` : ""}
      ${r.resubmitNote ? html`<dt>다시 올리며 남긴 말</dt><dd>${r.resubmitNote}</dd>` : ""}
      <dt>점수 · 한마디</dt><dd>${r.wantScores ? "요청함" : "요청 안 함"}</dd></dl>
      ${!r.info && o.requestNote ? html`<div class="quote" style="margin-top:6px">${o.requestNote}</div>` : ""}</div>`;
}
