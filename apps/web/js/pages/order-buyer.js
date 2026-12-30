// 학생 쪽 악보 코멘트 주문 화면 조각(웹 v17): 「내 코멘트」 카드 · 주문 상세 · 진행 막대 · 팝업.
// 목록(order-list.js) · 상세(orders.js) · 코멘트 결과(result-buyer.js)가 같이 쓴다. 선생님 화면은 order-panels.js 그대로.
import { api } from "../api.js";
import { ORDER_STATUS, teacherName } from "../labels.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, confirmDialog, html, raw, toast, won, wonHtml } from "../shared/ui.js";
import { boldText, periodText, sentFold } from "./order-info.js";
import { FIX_REASONS } from "./order-panels.js";
import { reupCard } from "./order-reup.js";
import { facePhoto } from "./v6-parts.js";

const DAY = 86400_000;
/** 12월 4일(한국 시간) */
export function md(iso) {
  const t = Date.parse(iso ?? "");
  if (Number.isNaN(t)) return "";
  const d = new Date(t + 9 * 3600_000);
  return tr("w16c.md", { m: d.getUTCMonth() + 1, d: d.getUTCDate() });
}
const mmss = (sec) => (sec > 0 ? `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}` : "");
const hoursToDays = (h) => (typeof h === "number" && h > 0 ? Math.max(1, Math.round(h / 24)) : null);
export const FIX_REASON_TEXT = Object.fromEntries(FIX_REASONS);

/** 곡 이름(없으면 상품 이름) */
export function pieceTitle(o, sub) {
  const p = sub?.piece?.title ? sub.piece : o.piece;
  return [p?.composer, p?.title, p?.movement].filter(Boolean).join(" ") || o.service?.title || tr("orders.015");
}
export function playLength(o, sub) {
  return mmss(o.service?.length?.durationSec ?? (sub?.media?.durationMs ? sub.media.durationMs / 1000 : 0));
}

/**
 * 주문 하나의 학생 쪽 모습(웹 v17): 이름표 · 상태 · 진행 막대 · 목록 한 줄 · 「지금 상황」 · 어느 탭인지.
 * 상태 판단은 서버 값(status · opsReview · lastFix · endReason · completedBy · materialDueAt)만 쓴다.
 * x = { acceptHours, autoDays } 정책값(없으면 날짜 없이 말한다)
 */
export function critState(o, x = {}) {
  const acceptDays = hoursToDays(x.acceptHours);
  const k = (key, v) => tr(`v17c.${key}`, v);
  const f = o.fixRequest ?? o.lastFix;
  const until = (iso) => (iso ? k("u_until", { d: md(iso) }) : "");
  const paidAt = o.paidAt ? k("u_paid", { d: md(o.paidAt) }) : "";
  const acc = o.reviewStartedAt ? md(o.reviewStartedAt) : "";
  // 문제 신고가 처리 전이면 자동 확인이 멈춘다. 운영팀이 처리를 마치면 그때부터 다시 센다
  const held = !!o.issueReportedAt && !o.issueClosedAt;
  // 자동 확인 날짜: 도착(보완 요청 · 신고 처리가 끝났으면 그때)부터 정책 일수 — 서버 예약 작업과 같은 기준
  const from = Math.max(Date.parse(o.deliveredAt ?? "") || 0, Date.parse(f?.resolvedAt ?? "") || 0, Date.parse(o.issueClosedAt ?? "") || 0);
  const auto = x.autoDays && from ? md(new Date(from + x.autoDays * DAY).toISOString()) : "";
  const mine = [["s", k("lb_mine")]];
  const theirs = [["t", k("lb_teacher")]];
  const step = (l, c = "", s = "") => ({ l, c, s });
  const five = (cur, subs) => [k("st_recv"), k("st_acc"), k("st_write"), k("st_arr"), k("st_ck")].map((l, i) => step(l, i < cur ? "dn" : i === cur ? "cur" : "", i <= cur ? (subs[i] ?? "") : ""));
  const base = { labels: f ? mine : [], note: "", amSub: "", done: false, tab: "ing", now: "" };
  const reqAt = o.materialRequestedAt;

  switch (o.status) {
    case "paid":
    case "waiting_submission":
      return { ...base, key: "upload", chip: ["y", ORDER_STATUS.waiting_submission[0]], btn: ["rd", tr("orders.211")], steps: five(0, [paidAt]), now: tr("w16c.now_upload") };
    case "submitted":
      if (!o.reviewStartedAt) {
        return {
          ...base, key: "wait", chip: ["k", k("s_new")], steps: five(1, [paidAt, until(o.dueAt)]),
          note: o.dueAt ? k("l_new", { d: md(o.dueAt) }) : "", now: o.dueAt ? k("n_new", { d: md(o.dueAt) }) : k("n_new0"),
        };
      }
    // 수락한 뒤 다시 올려 이어지는 중 → 작성 중과 같이 다룬다
    // eslint-disable-next-line no-fallthrough
    case "in_review":
      if (o.resubmittedAfterRevision) {
        return {
          ...base, key: "refile", tab: "fix", labels: theirs, chip: ["y", k("s_fw")], note: k("l_fw"),
          steps: [step(k("st_acc"), "dn", acc), step(k("st_req"), "dn", md(reqAt)), step(k("st_reup"), "dn", md(o.resubmittedAt)), step(k("st_filecheck"), "cur"), step(k("st_write"), "", until(o.dueAt))],
          now: o.dueAt ? k("n_fw", { a: md(o.resubmittedAt), d: md(o.dueAt) }) : k("l_fw"),
        };
      }
      return {
        ...base, key: "writing", chip: ["y", k("s_ing")], steps: five(2, [paidAt, acc, until(o.dueAt)]),
        note: o.deadlineExtendedAt && o.dueAt ? k("l_ext", { d: md(o.dueAt) }) : "",
        now: `${acc && o.dueAt ? k("n_ing", { a: acc, d: md(o.dueAt) }) : k("n_ing0")}${o.deadlineExtendedAt ? ` ${k("n_ext")}` : ""}`,
      };
    case "revision_requested":
      return {
        ...base, key: "revision", tab: "fix", labels: theirs, chip: ["r", k("s_fx")], btn: ["rd", k("b_reup")],
        steps: [step(k("st_acc"), "dn", acc), step(k("st_req"), "dn", md(reqAt)), step(k("st_reup"), "cur", until(o.materialDueAt)), step(k("st_filecheck")), step(k("st_write"))],
        note: o.materialDueAt ? k("l_fx", { d: md(o.materialDueAt) }) : "", now: o.materialDueAt ? k("n_fx", { d: md(o.materialDueAt) }) : k("n_fx0"),
      };
    case "feedback_completed": {
      const arr = md(o.deliveredAt);
      if (o.opsReview) {
        const noFix = o.opsReview === "issue";
        const late = o.opsReview === "late";
        const n = f?.respondBy ? Math.round((Date.parse(f.respondBy) - Date.parse(f.createdAt)) / DAY) : 0;
        return {
          ...base, key: "ops", tab: "fix", chip: ["y", k("s_dp")],
          steps: [step(k("st_arr"), "dn", arr), ...(noFix ? [step(k("st_issue"), "dn", o.issueReason ? `${md(o.issueReportedAt)} · ${o.issueReason}` : md(o.issueReportedAt))] : [step(k("st_mine"), "dn", md(f?.createdAt)), step(k("st_reply"), "dn", late ? (n ? k("u_noans", { n }) : k("u_noans0")) : md(f?.resolvedAt))]), step(k("st_ops"), "cur", k("u_paused")), step(k("st_ck"), "", k("u_paused"))],
          note: `${late ? k("l_dp_late") : k("l_dp")} · ${k("l_rv")}`, now: `${late && f?.respondBy ? k("n_dp_late_d", { d: md(f.respondBy) }) : k(`n_dp_${o.opsReview}`)} ${k("n_dp")}`,
        };
      }
      if (f?.status === "waiting") {
        return {
          ...base, key: "myfix", tab: "fix", chip: ["y", k("s_rv")],
          steps: [step(k("st_arr"), "dn", arr), step(k("st_mine"), "dn", md(f.createdAt)), step(k("st_reply"), "cur", until(f.respondBy)), step(k("st_ck"), "", k("u_paused"))],
          note: [FIX_REASON_TEXT[f.reasonCode], k("l_rv")].filter(Boolean).join(" · "), now: f.respondBy ? k("n_rv", { d: md(f.respondBy) }) : k("n_rv0"),
        };
      }
      if (f) {
        // 선생님이 고쳐 보냈거나 답장함(운영팀이 마친 것은 도착과 같다)
        const said = f.status === "resent" ? "fixed" : f.status === "replied" ? "reply" : "";
        return {
          ...base, key: "arrived", tab: "ck", replied: !!said, chip: ["r", k("s_ck")], btn: ["dk", k("b_view")],
          steps: [step(k("st_arr"), "dn", arr), step(k("st_mine"), "dn", md(f.createdAt)), step(said ? k("st_reply") : k("st_ops"), "dn", md(f.resolvedAt)), step(k("st_ck"), "cur", auto && !held ? k("u_auto", { d: auto }) : "")],
          note: said ? k(`l_ra_${said}`) : k("rv_closed"), now: `${said ? k(`n_ra_${said}`) : `${k("rv_closed")}.`} ${auto && !held ? k("n_ra", { d: auto }) : k("n_ra0")}`,
        };
      }
      const when = held ? "" : auto;
      return {
        ...base, key: "arrived", tab: "ck", chip: ["r", k("s_ck")], btn: ["dk", k("b_view")],
        steps: five(4, [paidAt, acc, "", arr, when ? k("u_auto", { d: when }) : ""]), now: when ? k("n_ck", { d: when }) : k("n_ck0"),
      };
    }
    case "completed": {
      const at = md(o.completedAt);
      if (o.completedBy === "no_material") {
        return {
          ...base, key: "nofile", tab: "cf", done: true, labels: theirs, chip: ["m", k("s_nf")], amSub: k("am_norefund"),
          steps: [step(k("st_acc"), "dn", acc), step(k("st_req"), "dn", md(reqAt)), step(k("st_reup"), "dn", k("u_noup")), step(k("st_end"), "cur", at)],
          note: `${k("l_nf")} · ${k("am_norefund")}`, now: o.materialDueAt ? k("n_nf_d", { a: md(reqAt), u: md(o.materialDueAt) }) : k("n_nf", { a: md(reqAt), d: at }),
        };
      }
      const days = from && o.completedAt ? Math.round((Date.parse(o.completedAt) - from) / DAY) : 0;
      const end = o.completedBy === "auto" ? k("u_auto", { d: at }) : at;
      return {
        ...base, key: "done", tab: "cf", done: true, chip: ["g", k("s_cf")],
        steps: f ? [step(k("st_arr"), "dn", md(o.deliveredAt)), step(k("st_mine"), "dn", md(f.createdAt)), step(k("st_reply"), "dn", md(f.resolvedAt)), step(k("st_ck"), "dn", end)] : five(5, [paidAt, acc, "", md(o.deliveredAt), end]),
        now: `${o.completedBy === "auto" ? (days ? k("n_cf_auto_n", { n: days, d: at }) : k("n_cf_auto", { d: at })) : k("n_cf", { d: at })} ${k("n_cf2")}`,
      };
    }
    case "refund_requested":
    case "refunded":
    case "cancelled": {
      const d = md(o.refundedAt ?? o.cancelledAt ?? o.endedAt);
      const why = o.endReason;
      const refund = o.paidAt ? ` ${k("n_refund", { amount: won(o.amountKrw) })}` : "";
      const v = { ...base, tab: "cx", done: true, amSub: o.paidAt ? k("am_refund") : "" };
      if (why === "accept_timeout") {
        return {
          ...v, key: "auto", chip: ["m", k("s_auto")], steps: [step(k("st_recv"), "dn", paidAt), step(k("st_acc"), "", acceptDays ? k("u_noacc", { n: acceptDays }) : k("u_nodel")), step(k("st_autocx"), "cur", d)],
          note: acceptDays ? k("l_cx_acc", { n: acceptDays }) : k("l_cx_acc0"), now: (acceptDays ? k("n_cx_acc", { n: acceptDays, d }) : k("n_cx_acc0", { d })) + refund,
        };
      }
      if (why === "deliver_timeout") {
        return {
          ...v, key: "auto", chip: ["m", k("s_auto")], steps: [step(k("st_recv"), "dn", paidAt), step(k("st_acc"), "dn", acc), step(k("st_write"), "", k("u_nodel")), step(k("st_autocx"), "cur", d)],
          note: k("l_cx_late"), now: (o.dueAt ? k("n_cx_late_d", { a: acc, u: md(o.dueAt) }) : k("n_cx_late", { a: acc, d })) + refund,
        };
      }
      const self = why === "buyer";
      return {
        ...v, key: "cancelled", chip: ["m", o.paidAt ? k("s_cx") : ORDER_STATUS.cancelled[0]], steps: [step(k("st_recv"), "dn", paidAt), step(self ? k("st_selfcx") : k("st_cx"), "cur", d)],
        note: self ? k("l_cx_self") : "", now: (self ? k("n_cx_self") : k("n_cx_etc", { d })) + refund,
      };
    }
    default:
      return { ...base, key: "etc", chip: ["m", ORDER_STATUS[o.status]?.[0] ?? o.status], steps: five(0, [paidAt]) };
  }
}

const bar = (cls, steps, dash = false) => html`<ol class="${cls}">${steps.map((s) => html`<li class="${s.c}"><i></i><b>${s.l}</b><small>${s.s || (dash ? "—" : "")}</small></li>`)}</ol>`;
export const labels = (v) => html`<span class="st y">${tr("w16c.kind")}</span>${v.labels.map(([c, n]) => html`<span class="oplb ${c}">${n}</span>`)}`;
/** 큰 진행 막대 + 「지금 상황」(주문 상세 · 코멘트 결과가 같이 쓴다) */
export const flowBar = (v) => bar("opflow w17f", v.steps, true);
export const nowBox = (v) => (v.now ? html`<div class="pn w17sit"><h3>${tr("w16c.now_title")}</h3><p class="w17now">${boldText(v.now)}</p></div>` : "");

/** 보완 요청 주고받은 내용 + 「동의하지 않아요」. 요청이 없으면 "" */
export function rvBox(o) {
  const f = o.fixRequest;
  if (!f) return "";
  const k = (key, v) => tr(`v17c.${key}`, v);
  const late = o.opsReview === "late" || (f.status === "escalated" && f.escalatedBy === "system");
  // 운영팀으로 넘어간 뒤에도 선생님이 무엇을 답했는지 남는다(답장 글이 없으면 고친 코멘트를 다시 보낸 것)
  const answer = f.replyBody ? html`<b>${k("rv_reply")}</b><p class="pre">${f.replyBody}</p>` : f.status === "resent" || (!late && f.escalatedBy === "buyer" && f.resolvedAt) ? html`<b>${k("rv_fixed")}</b>` : late ? html`<p>${k("rv_late")}</p>` : f.status === "closed" ? html`<p>${k("rv_late")}</p>` : html`<p>${k("rv_wait")}</p>`;
  const tail = o.opsReview
    ? html`<p class="note" style="margin:12px 0 0">${k("rv_ops")}</p>`
    : o.status === "feedback_completed" && ["resent", "replied"].includes(f.status)
      ? html`<button type="button" class="b w" style="margin-top:14px" data-act="fixescalate">${k("rv_dispute")}</button>`
      : f.status === "closed" ? html`<p class="note" style="margin:12px 0 0">${k("rv_closed")}${f.closedNote ? ` · ${f.closedNote}` : ""}</p>` : "";
  return html`<h3>${k("rv_title")}</h3><dl class="w17rv"><dt>${k("rv_mine")} <small>${md(f.createdAt)}</small></dt><dd><b>${FIX_REASON_TEXT[f.reasonCode] ?? ""}</b>${f.body ? html`<p class="pre">${f.body}</p>` : ""}</dd>
    <dt>${k("rv_ans")} <small>${f.resolvedAt && !late ? md(f.resolvedAt) : f.respondBy ? k("u_until", { d: md(f.respondBy) }) : ""}</small></dt><dd>${answer}</dd></dl>${tail}`;
}

/** 운영팀에 확인 요청 창 → 보냈으면 true */
export async function askEscalate(o) {
  const v = await confirmDialog({ title: tr("orders.108"), body: tr("orders.109"), fields: [{ key: "note", label: tr("orders.110"), type: "textarea" }], ok: tr("orders.111") });
  if (!v) return false;
  await api.fixEscalate(o.id, v.note?.trim() || undefined);
  toast(tr("orders.112"));
  return true;
}

/** 「내 코멘트」 카드 한 장. sub = 가장 최근 제출(없을 수 있다) · method = 결제 수단 이름 */
export function orderCard(o, sub, x, method = "") {
  const v = critState(o, x);
  const delivered = sub && o.deliveredAt && ["feedback_completed", "completed"].includes(o.status);
  const href = delivered ? `/submissions/${sub.id}` : v.key === "upload" ? `/orders/${o.id}/submit` : `/orders/${o.id}`;
  const len = playLength(o, sub);
  return html`<a class="oprow sord${v.done ? " dn" : ""}" href="${href}"><div class="t">${labels(v)}<b>${pieceTitle(o, sub)}</b>
    <small>${teacherName(o.service?.expertDisplayName)} · ${tr("orders.012", { created: md(o.createdAt) })}${len ? ` · ${len}` : ""}</small>${v.note ? html`<em class="opdr">${v.note}</em>` : ""}</div>
    ${bar("opbar", v.steps)}
    <span class="am">${won(o.amountKrw)}${v.amSub || method ? html`<small>${v.amSub || method}</small>` : ""}</span>
    ${v.btn ? html`<span class="b sm ${v.btn[0]}">${v.btn[1]}</span>` : html`<span class="st ${v.chip[0]}">${v.chip[1]}</span>`}</a>`;
}

const ICON_PLAY = raw(`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="1.5"/><path d="M16 10.5l5-3v9l-5-3z"/></svg>`);
const ICON_DOC = raw(`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M10 12h5M10 16h5"/></svg>`);
export const fileIcon = (doc) => html`<span class="fi">${doc ? ICON_DOC : ICON_PLAY}</span>`;

/** 선생님 작은 카드(사진 · 이름 · 분야 · 평균 회신) */
export function teacherMini(o, expert) {
  const name = teacherName(o.service?.expertDisplayName);
  const days = hoursToDays(expert?.stats?.replyAvgHours);
  const sub = [td(o.service?.category?.name), days ? tr("w16c.t_reply", { n: days }) : ""].filter(Boolean).join(" · ");
  return html`<a class="tmini" href="/teachers/${o.expertId}"><i>${name.slice(0, 1)}${facePhoto(o.expertId)}</i><div><b>${name}</b><small>${sub}</small></div></a>`;
}
/** 이 주문의 결제 한 건(내 결제 내역에서). 못 찾으면 null */
export const findPayment = (orderId) => api.payments({}).then((r) => (r.payments ?? []).find((p) => p.orderId === orderId) ?? null, () => null);
/** 받는 것: 코멘트 노트 · 질문 답 · (골랐으면) 점수 · 한마디 — 한 줄에 하나 */
const getsText = (s) => raw([tr("w16c.gets_1"), tr("v16.rq_get2"), ...(s?.wantScores ? [tr("v16.rq_get4")] : [])].map((x) => String(html`${x}`)).join("<br>"));
/** 받는 것을 한 줄로(결제 내용 확인 · 신청 완료) */
const getsLine = (s) => [tr("w16c.gets_1"), tr("v16.rq_get2"), tr("v16.rq_get3"), ...(s?.wantScores ? [tr("v16.rq_get4")] : [])].join(" ");
/** 결제 수단 글: "신한 ****8821 · 일시불". 결제사가 돌려준 값만 쓴다(없으면 "") */
export function payMethodText(p) {
  if (!p?.method) return "";
  const m = p.installmentMonths;
  return [p.method, m === 0 ? tr("v17d.pay_lump") : m > 0 ? tr("v17d.pay_months", { n: m }) : ""].filter(Boolean).join(" · ");
}

/** 결제 전 「결제 내용을 확인해 주세요」: 자료를 올린 뒤 결제창으로 가기 전 화면 */
export function payConfirm(o, subs, { expert, policy } = {}) {
  const s = subs[subs.length - 1];
  const a = periodText(policy?.orderAcceptHours);
  const w = periodText(policy?.orderFeedbackDeadlineHours);
  const len = o.service?.length;
  const item = tr("v17c.pay_item", { title: o.service?.title ?? "" });
  const agree = (k) => html`<label class="chk"><input type="checkbox" data-agree><span>${tr(k)}</span></label>`;
  return html`<div class="wrap w17pay"><div class="pgh"><a class="back" href="/orders/${o.id}/submit">${tr("v17c.pay_back")}</a><h1>${tr("v17c.pay_title")}</h1></div>
    <div class="cols"><div>
      <div class="pn"><h3>${tr("v17c.pay_order")}</h3><a class="tmini" href="/teachers/${o.expertId}"><i>${(o.service?.expertDisplayName ?? "?")[0]}${facePhoto(o.expertId)}</i><div><b>${teacherName(o.service?.expertDisplayName)}</b><small>${[td(o.service?.category?.name), expert?.headline].filter(Boolean).join(" · ")}</small></div></a><dl class="kv"><dt>${tr("v17c.pay_product")}</dt><dd>${item}</dd><dt>${tr("v17c.pay_piece")}</dt><dd>${pieceTitle(o, s)}</dd><dt>${tr("v17c.pd_get")}</dt><dd>${getsLine(s)}</dd>${w ? html`<dt>${tr("step.arrived")}</dt><dd>${tr("v17c.rq_arrive", { period: w })} · ${tr("v16.rq_late")}</dd>` : ""}</dl></div>
      <div class="pn"><h3>${tr("v17c.pay_refund")}</h3><ul><li>${tr("v17c.pay_rf1")}</li>${a ? html`<li>${tr("v17c.pay_rf2", { a })}</li>` : ""}${w ? html`<li>${tr("v17c.pay_rf3", { w })}</li>` : ""}</ul></div>
    </div><aside class="stick"><div class="pn"><h3>${tr("v17c.pd_amount")}</h3>
      <dl class="kv"><dt>${item}</dt><dd>${won(o.amountKrw)}${len?.extraKrw ? html`<br><small>${tr("v17c.sent_extra", { min: len.extraMin, amount: won(len.extraKrw) })}</small>` : ""}</dd><dt class="tot">${tr("v17c.pay_total")}</dt><dd class="tot">${wonHtml(o.amountKrw)}</dd></dl>
      <div class="ag">${agree("v17c.pay_ag1")}${agree("v17c.pay_ag2")}</div>
      <button type="button" class="b dk w" data-act="pay" disabled>${tr("orders.208", { amount: won(o.amountKrw) })}</button><p class="note">${tr("v17c.pay_note")}</p><button type="button" class="lnk m" data-act="cancel">${tr("orders.073")}</button></div></aside></div></div>`;
}

/** 결제 직후 「신청이 끝났어요」(결제창에서 ?done=1로 돌아온 때 한 번) */
export function payDone(o, subs, { policy } = {}) {
  const s = subs[subs.length - 1];
  const a = periodText(policy?.orderAcceptHours);
  const w = periodText(policy?.orderFeedbackDeadlineHours);
  // 수락 기한(없으면 결제한 때 + 정책)에서 작성 기한을 더한 날
  const from = Date.parse(o.dueAt ?? "") || Date.parse(o.paidAt ?? "") + (policy?.orderAcceptHours ?? 0) * 3600_000;
  const last = a && w && from ? md(new Date(from + policy.orderFeedbackDeadlineHours * 3600_000).toISOString()) : "";
  return html`<div class="wrap"><div class="w17done"><span class="ck" aria-hidden="true"></span><h1>${tr("v17c.pd_title")}</h1><p>${a && w ? tr("v17c.pd_sub", { teacher: teacherName(o.service?.expertDisplayName), a, w }) : tr("v17c.pd_sub0")}</p>
    <dl class="kv"><dt>${tr("v17c.pd_no")}</dt><dd>${o.id.slice(0, 8).toUpperCase()}</dd><dt>${tr("v17c.pd_amount")}</dt><dd>${won(o.amountKrw)}</dd>${o.payMethod ? html`<dt>${tr("mk.pay_method")}</dt><dd>${o.payMethod}</dd>` : ""}<dt>${tr("v17c.pd_get")}</dt><dd>${getsLine(s)}</dd>${w ? html`<dt>${tr("v17c.pd_arr")}</dt><dd>${tr("v17c.pd_arr1", { w })}${last ? html`<br>${tr("v17c.pd_arr2", { d: last })}` : ""}</dd>` : ""}</dl>
    <p class="note">${tr("v17c.pd_note")}</p>
    <div class="acts">${o.receiptUrl ? html`<a class="b" href="${o.receiptUrl}" target="_blank" rel="noopener noreferrer">${tr("v17c.pd_receipt")}</a>` : ""}<a class="b" href="/my/payments">${tr("v17c.pd_pay")}</a><a class="b dk" href="/orders">${tr("v17c.pd_orders")}</a></div></div></div>`;
}

/** 주문 상세(학생 · 악보 코멘트, 결제 뒤) */
export function buyerCritDetail(o, subs, { expert, policy } = {}) {
  const x = { acceptHours: policy?.orderAcceptHours, autoDays: expert?.policies?.order_auto_confirm_days };
  const v = critState(o, x);
  const s = subs[subs.length - 1];
  const view = s && o.deliveredAt ? `/submissions/${s.id}` : null;
  const paidState = v.tab === "cx" ? (o.status === "refund_requested" ? ORDER_STATUS.refund_requested[0] : v.amSub || v.chip[1]) : ORDER_STATUS.paid[0];
  const side = v.key === "wait" ? html`<button type="button" class="b rd w" style="margin-top:20px" data-act="cancelask">${tr("w16c.b_cancel")}</button>`
    : v.key === "upload" ? html`<a class="b dk w" style="margin-top:20px" href="/orders/${o.id}/submit">${tr("orders.211")}</a><p class="note" style="margin-top:10px">${tr("orders.212")}</p><button type="button" class="b w" style="margin-top:10px" data-act="refund">${tr("w16c.b_cancel")}</button>`
    : ["writing", "refile", "revision"].includes(v.key) ? html`<p class="note" style="margin-top:18px">${tr("v17c.nocancel")}</p>`
    : view ? html`<a class="b dk w" style="margin-top:20px" href="${view}">${tr("v17c.b_view")}</a>` : "";
  const why = [...(o.history ?? [])].reverse().find((h) => h.to === "revision_requested")?.reason ?? "";
  const rv = rvBox(o);
  return html`<div class="wrap"><div class="pgh"><a class="back" href="/orders">${tr("v15.nav_my_comments")}</a>
      <div class="rvtg">${labels(v)}<span class="st ${v.chip[0]}">${v.chip[1]}</span></div>
      <h1>${pieceTitle(o, s)}</h1><p>${tr("w16c.det_sub", { teacher: teacherName(o.service?.expertDisplayName), d: md(o.createdAt) })}</p></div>
    ${flowBar(v)}
    <div class="cols"><div>
      ${nowBox(v)}
      ${v.key === "revision" ? reupCard(o, s, why) : ""}
      ${v.key === "nofile" && why ? html`<div class="pn"><h3>${tr("v17c.nf_why")}</h3><p class="pre" style="margin:0">${why}</p></div>` : ""}
      ${rv ? html`<div class="pn">${rv}</div>` : ""}
      ${o.noResponse ? html`<div class="pn" id="similar"><h3>${tr("orders.038")} <small>${td(o.service?.category?.name) ?? ""}</small></h3><p class="sub">${tr("orders.039", { noResponse: o.noResponse === "accept" ? tr("orders.036") : tr("orders.037") })}</p><div class="sim-list"></div></div>` : ""}
      ${sentFold(o, subs, pieceTitle(o, s), md)}
    </div><aside class="stick"><div class="pn">${teacherMini(o, expert)}
      <dl class="kv"><dt>${tr("w16c.k_pay")}</dt><dd>${won(o.amountKrw)}</dd><dt>${tr("w16c.k_state")}</dt><dd>${paidState}</dd><dt>${tr("w16c.gets_k")}</dt><dd>${getsText(s)}</dd></dl>
      <div id="acts">${side}</div>
      <a class="b w" style="margin-top:10px" href="/help">${tr("ov.contact")}</a></div></aside></div></div>`;
}

/** 작은 창 뼈대(공용 confirmDialog에 없는 칩 · 별 고르기용). build(ov, close)가 내용을 꾸민다 */
function sheet(inner, wire) {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "dialog-ov";
    ov.innerHTML = String(html`<div class="dialog" role="dialog" aria-modal="true"><button type="button" class="xbtn" data-x aria-label="${tr("common.close")}"></button>${inner}</div>`);
    const onKey = (e) => e.key === "Escape" && close(null);
    const close = (val) => {
      document.removeEventListener("keydown", onKey);
      ov.remove();
      resolve(val);
    };
    document.addEventListener("keydown", onKey);
    ov.addEventListener("click", (e) => {
      if (e.target === ov || e.target.closest("[data-x]")) close(null);
    });
    wire(ov, close);
    document.body.append(ov);
  });
}

/** 코멘트 보완 요청 창 → { reasonCode, body?, pageNo? }. pages: 받은 코멘트 노트 쪽 수(두 쪽부터 어느 쪽인지 고를 수 있다) */
export function fixRequestDialog(pages = 0) {
  return sheet(
    html`<h3>${tr("orders.103")}</h3><p class="sub">${tr("w16c.fixdlg_body")}</p>
      <div class="chips ch">${FIX_REASONS.map(([k, n]) => html`<button type="button" class="chip" data-k="${k}">${n}</button>`)}</div>
      ${pages > 1 ? html`<span class="lab">${tr("v17e.fix_page")} <small>${tr("w16c.rv_optional")}</small></span><div class="chips ch">${Array.from({ length: pages }, (_, i) => html`<button type="button" class="chip" data-pg="${i + 1}" aria-pressed="false">${tr("v17d.pages_n", { n: i + 1 })}</button>`)}</div>` : ""}
      <textarea class="inp" rows="3" placeholder="${tr("w16c.fixdlg_ph")}"></textarea><p class="err" data-err></p>
      <div class="acts"><button type="button" class="b" data-x>${tr("common.close")}</button><button type="button" class="b dk" data-ok>${tr("w16c.fixdlg_ok")}</button></div>`,
    (ov, close) => {
      let code = "";
      let pageNo = 0;
      ov.addEventListener("click", (e) => {
        const c = e.target.closest("[data-k]");
        if (c) {
          code = c.dataset.k;
          for (const b of ov.querySelectorAll("[data-k]")) b.classList.toggle("on", b === c);
        }
        const p = e.target.closest("[data-pg]");
        if (p) {
          pageNo = pageNo === Number(p.dataset.pg) ? 0 : Number(p.dataset.pg); // 다시 누르면 안 고른 것으로
          for (const b of ov.querySelectorAll("[data-pg]")) {
            const on = Number(b.dataset.pg) === pageNo;
            b.classList.toggle("on", on);
            b.setAttribute("aria-pressed", String(on));
          }
        }
        if (!e.target.closest("[data-ok]")) return;
        const body = ov.querySelector("textarea").value.trim();
        const err = ov.querySelector("[data-err]");
        if (!code) return void (err.textContent = tr("w16c.fixdlg_pick"));
        if (code === "other" && !body) return void (err.textContent = tr("orders.107"));
        close({ reasonCode: code, ...(body ? { body } : {}), ...(pageNo ? { pageNo } : {}) });
      });
    },
  );
}

/** 코멘트에 문제가 있어요 → 고른 사유 글 */
export function issueDialog() {
  return sheet(
    html`<h3>${tr("w16c.issue_title")}</h3><p class="sub">${tr("w16c.issue_body")}</p>
      <div class="chips ch">${[1, 2, 3, 4].map((i) => html`<button type="button" class="chip" data-v="${tr(`w16c.issue_${i}`)}">${tr(`w16c.issue_${i}`)}</button>`)}</div>
      <div class="acts"><button type="button" class="b" data-x>${tr("common.close")}</button></div>`,
    (ov, close) => ov.addEventListener("click", (e) => e.target.closest("[data-v]") && close(e.target.closest("[data-v]").dataset.v)),
  );
}

/** 리뷰 쓰기 화면(시안 review). root에 그리고, 올리면 onSend({ stars, tags, body? })를 부른다. back = 돌아갈 결과 화면 주소 */
export function mountReview(root, o, back, onSend) {
  const confirmed = o.status === "completed";
  root.innerHTML = String(html`<div class="wrap rv17"><div class="pgh"><a class="back" href="${back}">${tr("v17d.rs_note_title")}</a>
      <h1>${tr("w16c.rv_title", { name: teacherName(o.service?.expertDisplayName) })}</h1><p>${confirmed ? tr("w16c.rv_body_post") : tr("w16c.rv_body_pre")}</p></div>
    <div class="pn"><span class="lab" style="margin-top:0">${tr("orders.170")}</span><div class="stars">${[1, 2, 3, 4, 5].map((n) => html`<button type="button" data-star="${n}" aria-pressed="false" aria-label="${tr("w16c.rv_star_n", { n })}">★</button>`)}</div>
      <label class="lab" for="rvText">${tr("w16c.rv_text")} <small>${tr("w16c.rv_optional")}</small></label><textarea class="inp" id="rvText" maxlength="2000" placeholder="${tr("w16c.rv_ph")}"></textarea>
      <p class="note" style="margin-top:12px">${tr("w16c.rv_note")}</p>
      <div class="jnav"><a class="b" href="${back}">${tr("w16c.rv_later")}</a><button type="button" class="b dk" data-ok disabled>${confirmed ? tr("w16c.rv_ok_post") : tr("w16c.rv_ok_pre")}</button></div></div></div>`);
  let stars = 0;
  const ok = root.querySelector("[data-ok]");
  root.querySelector(".stars").addEventListener("click", (e) => {
    const st = e.target.closest("[data-star]");
    if (!st) return;
    stars = Number(st.dataset.star);
    for (const b of root.querySelectorAll("[data-star]")) {
      b.classList.toggle("on", Number(b.dataset.star) <= stars);
      b.setAttribute("aria-pressed", String(Number(b.dataset.star) === stars));
    }
    ok.disabled = false;
  });
  ok.addEventListener("click", () => {
    if (!stars) return;
    const body = root.querySelector("textarea").value.trim();
    busy(ok, () => onSend({ stars, tags: [], ...(body ? { body } : {}) }));
  });
}
