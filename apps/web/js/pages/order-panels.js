// 주문 상세 화면의 패널들(상태 기록 · 버튼 · 마감 · 수정 요청 · 다시 신청 · 레슨). orders.js의 orderPage가 쓴다.
import { api } from "../api.js";
import { KST_NOTE, kstText } from "../lesson-ui.js";
import { MEDIA_TYPE, ORDER_STATUS, awaitingAccept, teacherName } from "../labels.js";
import { t as tr, td } from "../shared/i18n.js";
import { dateText, html, view, won } from "../shared/ui.js";

/**
 * 상태 기록: 주문 상태 + 마감 연장 · 레슨 시간 변경(QA L-5). 결제 직후 거쳐 가는 내부 상태(결제 완료 → 자료 올리기 전)는
 * 바로 다음 단계로 넘어갔으면 숨긴다(QA L-6). 최신이 위.
 */
export function timeline(o, role) {
  const hist = [...(o.history ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const rows = hist
    .filter((h, i) => {
      const next = hist[i + 1];
      return !(next && ["paid", "waiting_submission"].includes(h.to) && Date.parse(next.at) - Date.parse(h.at) < 60_000);
    })
    .map((h) => ({ at: h.at, label: ORDER_STATUS[h.to]?.[role === "expert" ? 1 : 0] ?? h.to, byMe: h.byMe, reason: h.reason }));
  if (o.deadlineExtendedAt) rows.push({ at: o.deadlineExtendedAt, label: `${tr("orders.188")}${o.deadlineExtensionCount > 1 ? ` ${tr("orders.187", { deadlineExtensionCou: o.deadlineExtensionCount })}` : ""}` });
  const RES = { accepted: tr("orders.189"), declined: tr("orders.tl_declined"), replaced: tr("orders.190"), expired: tr("orders.191"), cancelled: tr("orders.192") };
  for (const r of o.lesson?.changeRequests ?? []) {
    const who = r.requestedBy === "expert" ? tr("orders.193") : tr("orders.007");
    const what = r.requestedBy === "expert" ? tr("orders.tl_proposal") : tr("orders.194");
    rows.push({ at: r.createdAt, label: `${who} ${what}`, reason: r.proposedStartsAt ? tr("orders.195", { proposedStarts: kstText(r.proposedStartsAt) }) : "" });
    if (r.respondedAt && RES[r.status]) rows.push({ at: r.respondedAt, label: `${what} ${RES[r.status]}` });
  }
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function actions(o, subs) {
  const latest = subs[subs.length - 1];
  const expertLabel = o.status === "in_review" || o.fixRequest?.status === "waiting" ? tr("orders.196") : ["submitted", "revision_requested"].includes(o.status) ? tr("orders.197") : tr("orders.198");
  const buyerLabel = ["feedback_completed", "completed"].includes(o.status) ? tr("orders.199") : tr("orders.197");
  const view = latest ? html`<a class="b w" href="/submissions/${latest.id}">${o.myRole === "expert" ? expertLabel : buyerLabel}</a>` : "";
  if (o.service?.kind === "lesson") return lessonActions(o);
  if (o.myRole === "expert") {
    const ext = deadlineBox(o);
    if (o.status === "submitted") return html`<button type="button" class="b dk w" data-act="start">${tr("orders.080")}</button><p class="note">${tr("orders.200")}</p>${ext}`;
    if (o.status === "in_review") return html`${view}<button type="button" class="b dk w" data-act="finish">${tr("orders.083")}</button><p class="note">${tr("orders.201")}</p><button type="button" class="b w" data-act="fix">${tr("orders.091")}</button>${ext}`;
    if (o.status === "revision_requested") return html`${view}<p class="note">${tr("orders.202")}</p>${ext}`;
    if (o.fixRequest?.status === "waiting") return html`${view}<p class="note">${tr("orders.203")}</p>`;
    if (o.question && !o.question.answer) return html`${view}<button type="button" class="b dk w" data-act="answer">${tr("orders.163")}</button>`;
    return view || html`<p class="note">${tr("orders.204")}</p>`;
  }
  // 웹 v15: 추가 질문하기는 없앴다(질문은 신청할 때 적고 코멘트에서 답한다)
  switch (o.status) {
    case "pending_payment":
      // 코멘트는 영상을 먼저 올려야 금액이 정해진다
      if ((o.service?.kind ?? "crit") === "crit" && !subs.length && !o.service?.payBeforeUpload) {
        return html`<a class="b dk w" href="/orders/${o.id}/submit">${tr("orders.206", { mediaType: MEDIA_TYPE[o.service?.mediaType] ?? tr("orders.205") })}</a><p class="note">${tr("orders.207")}</p><button type="button" class="b w" data-act="pay">${tr("submit.pay_no_video", { amount: won(o.amountKrw) })}</button><p class="note">${tr("submit.pay_no_video_note")}</p><button type="button" class="b rd w" data-act="cancel">${tr("orders.073")}</button>`;
      }
      if ((o.service?.kind ?? "crit") === "crit" && !o.service?.payBeforeUpload) {
        return html`<button type="button" class="b dk w" data-act="pay">${tr("orders.208", { amount: won(o.amountKrw) })}</button><a class="b w" href="/orders/${o.id}/submit">${tr("orders.209")}</a><p class="note">${tr("orders.210")}</p><button type="button" class="b rd w" data-act="cancel">${tr("orders.073")}</button>`;
      }
      return html`<button type="button" class="b dk w" data-act="pay">${tr("orders.208", { amount: won(o.amountKrw) })}</button><button type="button" class="b rd w" data-act="cancel">${tr("orders.073")}</button>`;
    case "waiting_submission":
      return html`<a class="b dk w" href="/orders/${o.id}/submit">${tr("orders.211")}</a><p class="note">${tr("orders.212")}</p><button type="button" class="b w" data-act="refund">${tr("orders.181")}</button>`;
    case "revision_requested":
      return html`<p class="note">${tr("orders.213")}${fixReason(o) ? ` — “${fixReason(o).replace(/[.。]\s*$/, "")}”` : ""}${tr("orders.214")}</p><a class="b dk w" href="/orders/${o.id}/submit">${tr("orders.215")}</a>${view}`;
    case "submitted":
      if (o.reviewStartedAt) return html`<p class="note">${tr("orders.217")}</p>`;
      return html`<p class="note">${o.dueAt ? tr("ov.auto_refund_by", { at: new Date(o.dueAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }) }) : tr("orders.216")}</p><button type="button" class="b w" data-act="refund">${tr("ov.cancel_refund")}</button>`;
    case "in_review":
      return html`<p class="note">${tr("orders.217")}</p>`;
    case "feedback_completed":
      // 보완 요청이 답을 기다리는 동안은 확정 · 신고 대신 기다림 안내
      if (o.fixRequest?.status === "waiting") return html`${view}<p class="note">${tr("orders.218")}</p>`;
      // 확인하기(웹 v15): 「코멘트 확인했어요」 또는 「리뷰 쓰고 확인하기」 — 확인하면 선생님 정산이 확정되고 보완 요청은 닫힌다
      return html`${view}<button type="button" class="b dk w" data-act="complete">${tr("ov.confirm_ok")}</button>${o.review ? "" : html`<button type="button" class="b w" data-act="reviewconfirm">${tr("ov.review_confirm")}</button>`}<p class="note">${tr("ov.confirm_note")}</p><button type="button" class="b w" data-act="issue">${tr("orders.176")}</button>`;
    case "completed":
      return html`${view}${o.review ? "" : html`<button type="button" class="b dk w" data-act="review">${tr("orders.168")}</button>`}<p class="note">${tr("ov.closed_fix")} <a class="lnk" href="/help">${tr("ov.contact")}</a></p>`;
    case "refunded":
    case "refund_requested":
    case "cancelled":
      return html`<p class="note">${tr("orders.219")}</p>`;
    default:
      return view || html`<p class="note">—</p>`;
  }
}

/** 무응답으로 환불된 주문: 같은 분야의 다른 선생님 추천(회의 2026-12-10) */
export async function renderSimilar(box, o) {
  if (!box) return;
  const r = await api.experts({ categoryId: o.service?.category?.id, limit: 7 }).catch(() => null);
  const list = (r?.experts ?? []).filter((t) => t.id !== o.expertId).slice(0, 6);
  box.innerHTML = list.length
    ? html`<div>${list.map(
        (t) => html`<a class="up" href="/teachers/${t.id}" style="text-decoration:none"><div class="gr"><b>${teacherName(t.displayName, tr("orders.220"))}</b><small>${[t.teachingSchool, t.headline].filter(Boolean).join(" · ") || (t.categories ?? []).map((c) => td(c.name)).join(" · ")}</small></div><span class="chev"></span></a>`,
      )}</div>`.toString()
    : html`<a class="b w" href="/">${tr("orders.221")}</a>`.toString();
}

// 선생님 자료 보완 요청의 자주 쓰는 사유 [고르는 이름, 보낼 문구] (웹 v4 #15)
// 앱 v14 사유 칩: 끊김 / 소리 안 남 / 파일 안 열림 / 악보 빠짐 / 다른 곡 섞임 (+ 악보 흐림은 웹에서 쓰던 것 유지)
export const REVISION_PRESETS = [
  [tr("orders.222"), tr("orders.223")],
  [tr("orders.224"), tr("orders.225")],
  [tr("orders.226"), tr("orders.227")],
  [tr("orders.228"), tr("orders.229")],
  [tr("orders.230"), tr("orders.231")],
  [tr("orders.232"), tr("orders.233")],
];

// 학생 코멘트 보완 요청 사유(서버 reason_code와 같다)
export const FIX_REASONS = [
  ["position", tr("orders.234")],
  ["answer", tr("orders.235")],
  ["marking", tr("orders.236")],
  ["other", tr("orders.237")],
];
const FIX_REASON = Object.fromEntries(FIX_REASONS.map(([k, v]) => [k, k === "other" ? tr("orders.238") : v]));

export const extendLen = (h) => (h % 24 === 0 ? (h === 24 ? tr("orders.239") : tr("orders.240", { h: h / 24 })) : tr("orders.241", { h: h }));

/** 마감 미루기(선생님): 미룰 수 있으면 버튼, 이미 미뤘으면 안내 */
function deadlineBox(o) {
  if (o.deadlineExtendHours) {
    return html`<button type="button" class="b w" data-act="extend">${tr("orders.242", { deadlineExtendHours: extendLen(o.deadlineExtendHours) })}</button><p class="note">${tr("orders.243")}</p>`;
  }
  if (o.deadlineExtendedAt) return html`<p class="note">${tr("orders.245")}${o.dueAt ? ` ${tr("orders.244", { due: dateText(o.dueAt, true) })}` : ""} ${tr("orders.246")}</p>`;
  return "";
}

/** 학생 → 선생님 코멘트 보완 요청 상자(웹 v4 #20 #26) */
export function fixPanel(o) {
  const f = o.fixRequest;
  if (o.service?.kind === "lesson" || o.service?.kind === "note") return "";
  const head = f ? html`<p><span class="chip">${FIX_REASON[f.reasonCode] ?? f.reasonCode}</span> <small class="note">${tr("orders.247", { created: dateText(f.createdAt, true) })}</small></p>${f.body ? html`<p class="quote" style="margin-top:8px;white-space:pre-line;font-size:15px">${f.body}</p>` : ""}` : "";
  const reply = f?.replyBody ? html`<div style="margin-top:12px"><b>${tr("orders.248")}</b><p style="white-space:pre-line;margin-top:4px">${f.replyBody}</p></div>` : "";
  const overdue = f?.status === "waiting" && f.respondBy && Date.parse(f.respondBy) < Date.now();
  if (o.myRole === "expert") {
    if (!f) return "";
    if (f.status === "waiting") {
      return html`<div class="pn"><h3>${tr("orders.250")} <small>${f.respondBy ? tr("orders.249", { respondBy: dateText(f.respondBy, true) }) : ""}</small></h3>${head}
        <p class="note" style="margin-top:10px">${tr("orders.251")}</p>
        <div style="display:grid;gap:8px;margin-top:12px"><button type="button" class="b dk w" data-act="fixresend">${tr("orders.252")}</button><button type="button" class="b w" data-act="fixreply">${tr("orders.113")}</button></div>
        <p class="note" style="margin-top:6px">${tr("orders.114")}</p></div>`;
    }
    return html`<div class="pn"><h3>${tr("orders.253")}</h3>${head}${reply}<p class="note" style="margin-top:10px">${FIX_STATUS_TEXT[f.status] ?? ""}${f.closedNote ? ` · ${f.closedNote}` : ""}</p></div>`;
  }
  if (f && (f.status !== "closed" || !o.fixRequestOpenUntil)) {
    const canEscalate = o.status === "feedback_completed" && (["resent", "replied"].includes(f.status) || overdue);
    return html`<div class="pn"><h3>${f.status === "waiting" ? tr("orders.098") : tr("orders.103")}</h3>${head}${reply}
      <p class="note" style="margin-top:10px">${f.status === "waiting" ? (overdue ? tr("orders.254") : `${tr("orders.256")}${f.respondBy ? ` ${tr("orders.255", { respondBy: dateText(f.respondBy, true) })}` : ""}`) : (FIX_STATUS_BUYER[f.status] ?? "")}${f.closedNote ? ` · ${f.closedNote}` : ""}</p>
      ${canEscalate ? html`<button type="button" class="b w" style="margin-top:10px" data-act="fixescalate">${tr("orders.108")}</button><p class="note" style="margin-top:6px">${tr("orders.257")}</p>` : ""}</div>`;
  }
  if (o.fixRequestOpenUntil) {
    return html`<div class="pn"><h3>${tr("orders.258")}</h3><p class="sub">${tr("orders.259", { fixRequestOpenUntil: dateText(o.fixRequestOpenUntil, true) })}</p>
      <button type="button" class="b w" style="margin-top:12px" data-act="fixreq">${tr("orders.260")}</button><p class="note" style="margin-top:6px">${tr("orders.257")}</p></div>`;
  }
  return "";
}
const FIX_STATUS_TEXT = { resent: tr("orders.261"), replied: tr("orders.262"), escalated: tr("orders.263"), closed: tr("orders.264") };
const FIX_STATUS_BUYER = { resent: tr("orders.265"), replied: tr("orders.266"), escalated: tr("orders.267"), closed: tr("orders.264") };

/** 같은 곡 다시 받기(선생님이 할인을 켜 두었을 때, 웹 v4 #21) */
export function repeatPanel(o, offer) {
  if (!offer) return "";
  return html`<div class="pn"><h3>${tr("orders.268")} <small>${tr("orders.269")}</small></h3>
    <p class="sub">${tr("orders.270")} <b>${tr("orders.271", { pct: offer.pct })}</b>${tr("orders.272")}</p>
    <p style="margin-top:8px"><s class="note">${won(offer.priceKrw)}</s> <b>${won(offer.amountKrw)}</b></p>
    <a class="b w" style="margin-top:12px" href="/request/${offer.serviceId}?t=${o.expertId}&repeat=${o.id}">${tr("orders.273")}</a></div>`;
}

/** 가장 최근 보완 요청 사유 */
function fixReason(o) {
  return [...(o.history ?? [])].reverse().find((h) => h.to === "revision_requested")?.reason ?? "";
}

/** 추가 질문 · 답변, 내가 쓴 리뷰 */
export function followUp(o) {
  const q = o.question;
  const r = o.review;
  return html`${q
    ? html`<div class="pn"><h3>${tr("orders.277")}</h3><div class="tl"><div><b>Q. ${q.question}</b><small>${dateText(q.askedAt, true)}</small></div>${
        q.answer
          ? html`<div><b style="white-space:pre-line">A. ${q.answer}</b><small>${dateText(q.answeredAt, true)}</small>${q.answerFileId ? html`<p><button type="button" class="lnk" data-img="${q.answerFileId}" style="background:none;border:0;padding:0;color:var(--ink);text-decoration:underline">${tr("orders.274")}</button></p>` : ""}</div>`
          : html`<div><small>${o.myRole === "expert" ? tr("orders.275") : tr("orders.276")}</small></div>`
      }</div></div>`
    : ""}${r
    ? html`<div class="pn"><h3>${o.myRole === "expert" ? tr("orders.278") : tr("orders.279")}</h3><p><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)}</b> ${r.tags.map((t) => html`<span class="chip">${t}</span> `)}</p>${r.body ? html`<p class="quote" style="white-space:pre-line">${r.body}</p>` : ""}</div>`
    : ""}`;
}

/** 레슨 예약 정보(시간은 한국 시간) · 시간 변경 요청 · 취소 사유 */
const CANCEL_REASON = { schedule_changed: tr("orders.280"), other_teacher: tr("orders.281"), other: tr("orders.238"), expert: tr("orders.282") };
const openChange = (o) => o.lesson?.changeRequests?.find((r) => r.status === "open") ?? null;
export function lessonPanel(o) {
  const l = o.lesson;
  const req = openChange(o);
  const mine = req && req.requestedBy === o.myRole;
  return html`<div class="pn"><h3>${tr("orders.304")}</h3><dl class="kv"><dt>${tr("orders.305")}</dt><dd>${l.mode === "offline" ? tr("orders.009") : tr("orders.283")}</dd><dt>${tr("orders.306")}</dt><dd>${tr("orders.307", { starts: kstText(l.startsAt), durationMin: l.durationMin })}</dd>
    ${l.location ? html`<dt>${tr("orders.284")}</dt><dd>${l.location}</dd>` : ""}${l.respondBy && (o.status === "awaiting_confirmation" || awaitingAccept(o)) ? html`<dt>${awaitingAccept(o) ? tr("orders.065") : tr("orders.285")}</dt><dd>${kstText(l.respondBy)}${awaitingAccept(o) ? tr("orders.286") : ""}</dd>` : ""}
    ${["awaiting_confirmation", "pending_payment", "scheduled"].includes(o.status) && (l.lateAckAt || l.freeCancelUntil)
      ? html`<dt>${tr("orders.290")}</dt><dd>${l.lateAckAt ? tr("orders.287") : Date.parse(l.freeCancelUntil) > Date.now() ? tr("orders.288", { freeCancelUntil: kstText(l.freeCancelUntil) }) : tr("orders.289")}</dd>`
      : ""}
    ${l.lateAckAt ? html`<dt>${tr("orders.291")}</dt><dd>${dateText(l.lateAckAt, true)}</dd>` : ""}
    ${l.rejectReason ? html`<dt>${tr("orders.292")}</dt><dd>${l.rejectReason}</dd>` : ""}
    ${l.cancelledBy ? html`<dt>${tr("orders.294")}</dt><dd>${l.cancelledBy === "expert" ? tr("orders.282") : l.cancelledBy === "buyer" ? tr("orders.007") : tr("orders.293")}${l.cancelReasonCode && l.cancelReasonCode !== "expert" ? ` · ${CANCEL_REASON[l.cancelReasonCode]}` : ""}${l.cancelReasonText ? ` · ${l.cancelReasonText}` : ""}</dd>` : ""}</dl>
    <p class="note" style="margin-top:8px">${KST_NOTE}</p>
    ${l.buyerNote ? html`<p class="quote" style="margin-top:12px;white-space:pre-line">${l.buyerNote}</p>` : ""}
    ${req ? html`<div class="alert gd" id="chg" style="margin-top:14px"><b>${mine ? (o.myRole === "expert" ? tr("orders.295") : tr("orders.296")) : req.requestedBy === "buyer" ? tr("orders.297") : tr("orders.298")}</b>
      <p style="margin-top:4px">${req.proposedStartsAt ? `${kstText(req.previousStartsAt)} → ${kstText(req.proposedStartsAt)}` : tr("orders.299")}${req.respondBy ? ` ${tr("orders.300", { respondBy: kstText(req.respondBy) })}` : ""}</p>
      ${req.message ? html`<p class="quote" style="margin-top:6px;white-space:pre-line">${req.message}</p>` : ""}
      ${req.refundOnExpire && req.respondBy && !mine ? html`<p class="note">${tr("orders.301")}</p>` : ""}
      ${mine ? html`<p class="note" style="margin-top:6px">${tr("orders.275")}</p>` : html`<p style="margin-top:10px;display:flex;gap:8px"><button type="button" class="b sm dk" data-act="laccept">${o.myRole === "expert" && !req.proposedStartsAt ? tr("orders.302") : tr("orders.303")}</button><button type="button" class="b sm" data-act="ldecline">${tr("orders.152")}</button></p>`}</div>` : ""}</div>`;
}

/** 화상 레슨 입장 버튼(온라인 · 결제 완료). 입장 시간 전이면 언제부터인지 알려 준다 */
function roomButton(o) {
  const w = o.lesson?.room ?? {};
  if (o.lesson?.mode !== "online" || w.testMode || o.status !== "scheduled") return "";
  const now = Date.now();
  if (w.opensAt && now < Date.parse(w.opensAt)) return html`<button type="button" class="b dk w" disabled>${tr("orders.308")}</button><p class="note">${tr("orders.309", { opens: dateText(w.opensAt, true) })}</p>`;
  if (w.closesAt && now > Date.parse(w.closesAt)) return html`<p class="note">${tr("orders.310")}</p>`;
  return html`<button type="button" class="b dk w" data-act="enter">${tr("orders.308")}</button>`;
}

/** 테스트 모드(관리자 정책): 결제 · 확정과 상관없이 맨 아래에 '테스트 영상으로 입장' — 수강생 · 선생님 각자 */
function testRoomButton(o) {
  if (!o.lesson?.room?.testMode || !["awaiting_confirmation", "pending_payment", "scheduled"].includes(o.status)) return "";
  const who = o.myRole === "expert" ? tr("orders.193") : tr("orders.007");
  return html`<div style="margin-top:8px;padding-top:14px;border-top:1px dashed var(--line2)"><a class="b dk w" href="/orders/${o.id}/room">${tr("orders.311", { who: who })}</a>
    <p class="note" style="margin-top:6px">${tr("orders.312")}</p></div>`;
}

function lessonActions(o) {
  return html`${lessonActionsMain(o)}${testRoomButton(o)}`;
}

function lessonActionsMain(o) {
  if (o.myRole === "expert") {
    const future = Date.parse(o.lesson.startsAt) > Date.now();
    const propose = future ? html`<button type="button" class="b w" data-act="lpropose">${tr("orders.139")}</button>` : "";
    const more = future ? html`${propose}<button type="button" class="b rd w" data-act="lxcancel">${tr("orders.154")}</button>` : "";
    // 확정 전에는 '거절'이 곧 취소라 '선생님 사정으로 취소'를 따로 두지 않는다
    if (o.status === "awaiting_confirmation") return html`${roomButton(o)}${future && openChange(o)?.requestedBy === "expert" ? html`<button type="button" class="b dk w" disabled>${tr("orders.121")}</button><p class="note">${tr("orders.313")}</p>` : future ? html`<button type="button" class="b dk w" data-act="lconfirm">${tr("orders.121")}</button>` : html`<p class="note">${tr("orders.314")}</p>`}${propose}<button type="button" class="b rd w" data-act="lreject">${tr("orders.152")}</button>`;
    if (o.status === "pending_payment") return html`${roomButton(o)}<p class="note">${tr("orders.315")}</p>${more}`;
    if (awaitingAccept(o)) {
      // 먼저 결제한 레슨(앱 v14): 확정하기 · 다른 시간 제안(채팅에서도) · 거절(전액 환불)
      return html`${future && openChange(o)?.requestedBy === "expert"
        ? html`<button type="button" class="b dk w" disabled>${tr("orders.087")}</button><p class="note">${tr("orders.316")}</p>`
        : future ? html`<button type="button" class="b dk w" data-act="lconfirm">${tr("orders.087")}</button>` : html`<p class="note">${tr("orders.317")}</p>`}
        ${propose}<a class="b w" href="/chat?with=${o.buyerId}">${tr("orders.319")}</a><button type="button" class="b rd w" data-act="lreject">${tr("orders.320")}</button>
        <p class="note">${o.lesson.respondBy ? tr("orders.318", { respondBy: kstText(o.lesson.respondBy) }) : ""}</p>`;
    }
    if (o.status === "scheduled") {
      const done = future
        ? html`<button type="button" class="b w" disabled>${tr("orders.129")}</button><p class="note">${tr("orders.321")}</p>`
        : html`<button type="button" class="b ${o.lesson?.mode === "online" ? "" : "dk "}w" data-act="ldone">${tr("orders.129")}</button>`;
      return html`${roomButton(o)}${done}${more}${future ? html`<p class="note">${tr("orders.322")}</p>` : ""}`;
    }
    return html`<p class="note">${tr("orders.204")}</p>`;
  }
  switch (o.status) {
    case "awaiting_confirmation":
      return html`${roomButton(o)}<p class="note">${tr("orders.323")}</p><button type="button" class="b rd w" data-act="cancel">${tr("orders.324")}</button>`;
    case "pending_payment":
      return html`${roomButton(o)}<button type="button" class="b dk w" data-act="pay">${tr("orders.208", { amount: won(o.amountKrw) })}</button><button type="button" class="b rd w" data-act="cancel">${tr("orders.294")}</button>`;
    case "scheduled": {
      if (awaitingAccept(o)) {
        return html`<div class="alert gd" style="margin-bottom:4px"><b>${tr("orders.326")}</b><p style="margin-top:4px">${tr("orders.327")}${o.lesson.respondBy ? ` ${tr("orders.325", { respondBy: kstText(o.lesson.respondBy) })}` : ""}</p></div>
          <a class="b w" href="/chat?with=${o.expertId}">${tr("orders.328")}</a><button type="button" class="b rd w" data-act="lcancel">${tr("orders.329")}</button>`;
      }
      const until = o.lesson?.freeCancelUntil;
      const started = Date.parse(o.lesson.startsAt) <= Date.now();
      if (started) return html`${roomButton(o)}<p class="note">${tr("orders.330")}</p>`;
      const ask = openChange(o) ? "" : html`<button type="button" class="b w" data-act="lask">${tr("orders.134")}</button>`;
      if (until && Date.now() < Date.parse(until)) {
        return html`${roomButton(o)}<p class="note">${tr("orders.331", { until: kstText(until) })}</p><button type="button" class="b w" data-act="lcancel">${tr("orders.332")}</button>${ask}`;
      }
      return html`${roomButton(o)}<div class="alert" style="margin-bottom:4px"><b>${tr("orders.334")}</b><p style="margin-top:4px">${tr("orders.335", { until: until ? tr("orders.333") : "" })}</p></div>${ask}`;
    }
    case "completed":
      return o.review ? html`<p class="note">${tr("orders.336")}</p>` : html`<button type="button" class="b dk w" data-act="review">${tr("orders.168")}</button>`;
    default:
      return html`<p class="note">—</p>`;
  }
}
