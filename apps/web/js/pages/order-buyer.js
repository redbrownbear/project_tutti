// 학생 쪽 악보 코멘트 주문 화면 조각(웹 v16): 「내 코멘트」 카드 · 주문 상세 · 진행 막대 · 팝업.
// 목록(order-list.js) · 상세(orders.js) · 코멘트 결과(result-buyer.js)가 같이 쓴다. 선생님 화면은 order-panels.js 그대로.
import { api } from "../api.js";
import { MEDIA_TYPE, ORDER_STATUS, teacherName } from "../labels.js";
import { t as tr, td } from "../shared/i18n.js";
import { bytesText, html, raw, won } from "../shared/ui.js";
import { FIX_REASONS, fixPanel } from "./order-panels.js";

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
  const p = sub?.piece;
  return [p?.composer, p?.title, p?.movement].filter(Boolean).join(" ") || o.service?.title || tr("orders.015");
}
export function playLength(o, sub) {
  return mmss(o.service?.length?.durationSec ?? (sub?.media?.durationMs ? sub.media.durationMs / 1000 : 0));
}

/**
 * 주문 하나의 학생 쪽 모습: 라벨 · 상태 · 진행 막대 · 안내 한 줄.
 * o는 목록 행이거나 상세(history · fixRequest · noResponse가 더 있다). x = { acceptHours, autoDays }
 */
export function critState(o, x = {}) {
  const hist = o.history ?? [];
  const last = (to) => [...hist].reverse().find((h) => h.to === to);
  const acceptDays = hoursToDays(x.acceptHours);
  const paid = { l: tr("step.v_received"), s: o.paidAt ? tr("w16c.f_paid_on", { d: md(o.paidAt) }) : "" };
  const five = (cur, subs = {}) =>
    [paid, { l: tr("step.v_accepted") }, { l: tr("step.writing") }, { l: tr("step.arrived") }, { l: tr("step.v_checked") }].map((s, i) => ({
      ...s,
      s: subs[i] ?? s.s ?? "",
      c: i < cur ? "dn" : i === cur ? "cur" : "",
    }));
  const accepted = o.reviewStartedAt ? tr("w16c.f_acc_on", { d: md(o.reviewStartedAt) }) : "";
  const until = o.dueAt ? tr("w16c.f_until", { d: md(o.dueAt) }) : "";
  const f = o.fixRequest;
  const base = { labels: [], note: "", noteCls: "", amSub: "", done: false };

  switch (o.status) {
    case "paid":
    case "waiting_submission":
      return { ...base, key: "upload", chip: ["y", ORDER_STATUS.waiting_submission[0]], steps: five(0), now: tr("w16c.now_upload") };
    case "submitted":
      if (!o.reviewStartedAt) {
        return {
          ...base, key: "wait", chip: ["k", tr("w16c.s_wait_accept")], steps: five(1, { 1: until }),
          note: o.dueAt ? tr("w16c.n_accept_by", { d: md(o.dueAt) }) : "",
          now: o.dueAt ? tr("w16c.now_wait", { d: md(o.dueAt) }) : tr("w16c.now_wait0"),
        };
      }
    // 다시 올려 이어지는 중(수락은 이미 했다) → 작성 중과 같다
    // eslint-disable-next-line no-fallthrough
    case "in_review":
      return {
        ...base, key: "writing", chip: ["y", tr("w16c.s_writing")], steps: five(2, { 1: accepted, 2: until }),
        now: o.reviewStartedAt && o.dueAt ? tr("w16c.now_writing", { a: md(o.reviewStartedAt), d: md(o.dueAt) }) : tr("w16c.now_writing0"),
      };
    case "revision_requested": {
      const at = last("revision_requested")?.at;
      return {
        ...base, key: "revision", labels: [["t", tr("w16c.lb_teacher_fix")]], chip: ["r", tr("w16c.s_reup_please")], btn: ["rd", tr("w16c.f_reup")],
        steps: [
          { l: tr("step.paid"), s: md(o.paidAt), c: "dn" },
          { l: tr("ov.tab_fix"), s: md(at), c: "dn" },
          { l: tr("w16c.f_reup"), s: "", c: "cur" },
          { l: tr("step.writing"), s: "", c: "" },
          { l: tr("step.arrived"), s: "", c: "" },
        ],
        note: tr("w16c.n_reup"), now: tr("w16c.now_revision"), revisionAt: at, revisionReason: last("revision_requested")?.reason ?? "",
      };
    }
    case "feedback_completed": {
      if (o.fixRequestOpen || f?.status === "waiting") {
        const reason = f ? (FIX_REASON_TEXT[f.reasonCode] ?? "") : "";
        return {
          ...base, key: "myfix", labels: [["s", tr("w16c.lb_my_fix")]], chip: ["y", tr("w16c.s_wait_reply")],
          steps: [
            { l: tr("step.arrived"), s: md(o.deliveredAt), c: "dn" },
            { l: tr("w16c.f_myfix"), s: md(f?.createdAt), c: "dn" },
            { l: tr("w16c.f_tproc"), s: f?.respondBy ? tr("w16c.f_until", { d: md(f.respondBy) }) : "", c: "cur" },
            { l: tr("step.v_checked"), s: tr("w16c.f_auto_paused"), c: "" },
          ],
          note: reason ? `${reason} · ${tr("w16c.n_fix_pause").split(" · ").pop()}` : tr("w16c.n_fix_pause"),
          now: f?.respondBy ? tr("w16c.now_fix", { reason, d: md(f.respondBy) }) : tr("w16c.n_fix_pause"),
        };
      }
      // 자동 확인 날짜: 도착 + 정책 일수(보완 요청이 있었으면 서버가 다시 세므로 날짜를 적지 않는다)
      const auto = x.autoDays && o.deliveredAt && !f ? md(new Date(Date.parse(o.deliveredAt) + x.autoDays * DAY).toISOString()) : "";
      return {
        ...base, key: "arrived", chip: ["r", tr("w16c.s_check")], btn: ["dk", tr("w16c.s_view")],
        steps: five(4, { 1: accepted, 3: md(o.deliveredAt), 4: auto ? tr("w16c.f_auto", { d: auto }) : "" }),
        now: auto ? tr("w16c.now_arrived", { d: auto }) : tr("w16c.now_arrived0"),
      };
    }
    case "completed":
      return {
        ...base, key: "done", done: true, chip: ["g", tr("ov.tab_done")],
        steps: five(5, { 1: accepted, 3: md(o.deliveredAt), 4: md(o.completedAt) }),
        now: o.deliveredAt ? tr("w16c.now_done") : tr("w16c.now_done_nofb"),
      };
    case "refund_requested":
    case "refunded":
    case "cancelled": {
      const at = o.refundedAt ?? o.cancelledAt ?? last("refund_requested")?.at ?? last("cancelled")?.at;
      const end = (l) => ({ l, s: at ? (o.paidAt ? tr("w16c.f_refunded_on", { d: md(at) }) : md(at)) : "", c: "cur" });
      const amSub = o.paidAt ? tr("w16c.f_refund") : "";
      if (o.noResponse === "accept") {
        return {
          ...base, key: "auto", done: true, chip: ["m", tr("w16c.s_auto_refund")], amSub,
          steps: [{ ...paid, c: "dn" }, { l: tr("step.v_accepted"), s: acceptDays ? tr("w16c.f_no_accept", { n: acceptDays }) : tr("w16c.f_no_accept0"), c: "dn" }, end(tr("w16c.f_autocancel"))],
          note: acceptDays ? tr("w16c.n_auto_cancel", { n: acceptDays }) : tr("w16c.n_auto_cancel0"),
          now: acceptDays ? tr("w16c.now_auto", { n: acceptDays }) : tr("w16c.now_auto0"),
          alert: [acceptDays ? tr("w16c.al_auto_title", { n: acceptDays, d: md(at) }) : tr("w16c.al_auto_title0", { d: md(at) }), tr("w16c.al_auto_body", { amount: won(o.amountKrw) })],
        };
      }
      if (o.noResponse === "deliver") {
        return {
          ...base, key: "auto", done: true, chip: ["m", tr("w16c.s_auto_refund")], amSub,
          steps: [{ ...paid, c: "dn" }, { l: tr("step.v_accepted"), s: accepted, c: "dn" }, { l: tr("step.writing"), s: tr("w16c.f_no_deliver"), c: "dn" }, end(tr("w16c.f_autocancel"))],
          note: tr("w16c.n_auto_deliver"), now: tr("w16c.now_auto_deliver"),
          alert: [tr("w16c.al_auto_title0", { d: md(at) }), tr("w16c.al_auto_body", { amount: won(o.amountKrw) })],
        };
      }
      return {
        ...base, key: "cancelled", done: true, chip: ["m", o.status === "refund_requested" ? ORDER_STATUS.refund_requested[0] : o.paidAt ? tr("w16c.s_cancelled") : ORDER_STATUS.cancelled[0]], amSub,
        steps: [{ ...paid, c: "dn" }, end(tr("w16c.f_cancel"))],
        now: o.status === "refund_requested" ? tr("orders.041") : o.paidAt ? tr("w16c.now_cancelled") : tr("orders.033"),
      };
    }
    default:
      return { ...base, key: "etc", chip: ["m", ORDER_STATUS[o.status]?.[0] ?? o.status], steps: five(0), now: "" };
  }
}

const bar = (cls, steps, dash = false) => html`<ol class="${cls}">${steps.map((s) => html`<li class="${s.c}"><i></i><b>${s.l}</b><small>${s.s || (dash ? "—" : "")}</small></li>`)}</ol>`;
const labels = (v) => html`<span class="st y">${tr("w16c.kind")}</span>${v.labels.map(([c, n]) => html`<span class="oplb ${c}">${n}</span>`)}`;

/** 「내 코멘트」 카드 한 장. sub = 가장 최근 제출(없을 수 있다) */
export function orderCard(o, sub, x) {
  const v = critState(o, x);
  const delivered = sub && o.deliveredAt && ["feedback_completed", "completed"].includes(o.status);
  const href = delivered ? `/submissions/${sub.id}` : `/orders/${o.id}`;
  const len = playLength(o, sub);
  return html`<a class="oprow sord${v.done ? " dn" : ""}" href="${href}"><div class="t">${labels(v)}<b>${pieceTitle(o, sub)}</b>
    <small>${teacherName(o.service?.expertDisplayName)} · ${tr("orders.012", { created: md(o.createdAt) })}${len ? ` · ${len}` : ""}</small>${v.note ? html`<em class="opdr">${v.note}</em>` : ""}</div>
    ${bar("opbar", v.steps)}
    <span class="am">${won(o.amountKrw)}${v.amSub ? html`<small>${v.amSub}</small>` : ""}</span>
    ${v.btn ? html`<span class="b sm ${v.btn[0]}">${v.btn[1]}</span>` : html`<span class="st ${v.chip[0]}">${v.chip[1]}</span>`}</a>`;
}

const ICON_PLAY = raw(`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="1.5"/><path d="M16 10.5l5-3v9l-5-3z"/></svg>`);
const ICON_DOC = raw(`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M10 12h5M10 16h5"/></svg>`);
export const fileIcon = (doc) => html`<span class="fi">${doc ? ICON_DOC : ICON_PLAY}</span>`;

/** 올린 자료 줄들(연주 · 악보) */
export function uploadRows(o, subs) {
  const s = subs[subs.length - 1];
  if (!s) return html`<p class="sub">${o.status === "waiting_submission" ? tr("orders.054") : tr("w16c.up_none")}</p>`;
  const len = playLength(o, s);
  const kind = s.youtube ? tr("w16c.up_youtube") : s.media.fileType === "video" ? tr("w16c.up_video") : s.media.fileType === "audio" ? tr("w16c.up_audio") : (MEDIA_TYPE[s.media.fileType] ?? tr("w16c.up_file"));
  const small = [len, s.youtube ? "" : bytesText(s.media.fileSize), s.media.expired ? tr("viewer.expired") : ""].filter(Boolean).join(" · ");
  return html`<a class="up" href="/submissions/${s.id}" style="text-decoration:none">${fileIcon(false)}<div class="gr"><b>${kind}</b><small>${small}</small></div></a>
    ${s.score ? html`<a class="up" href="/submissions/${s.id}" style="text-decoration:none">${fileIcon(true)}<div class="gr"><b>${tr("w16c.up_score")}</b><small>${[s.score.fileType === "document" ? "PDF" : MEDIA_TYPE[s.score.fileType], bytesText(s.score.fileSize)].filter(Boolean).join(" · ")}</small></div></a>` : ""}`;
}

/** 선생님 작은 카드(사진 · 이름 · 분야 · 평균 회신) */
export function teacherMini(o, expert) {
  const name = teacherName(o.service?.expertDisplayName);
  const days = hoursToDays(expert?.stats?.replyAvgHours);
  const sub = [td(o.service?.category?.name), days ? tr("w16c.t_reply", { n: days }) : ""].filter(Boolean).join(" · ");
  return html`<a class="tmini" href="/teachers/${o.expertId}"><i>${name.slice(0, 1)}<span data-tphoto="${expert?.photoId ?? ""}"></span></i><div><b>${name}</b><small>${sub}</small></div></a>`;
}
/** 선생님 사진을 뒤늦게 채운다(없으면 첫 글자 그대로) */
export async function mountTeacherPhoto(root) {
  for (const el of root.querySelectorAll("[data-tphoto]")) {
    const id = el.dataset.tphoto;
    if (!id) continue;
    const a = await api.mediaAccess(id).catch(() => null);
    if (a?.url) el.outerHTML = `<img src="${a.url}" alt="">`;
  }
}

/** 주문 상세(학생 · 악보 코멘트, 결제 뒤) */
export function buyerCritDetail(o, subs, { expert, policy } = {}) {
  const x = { acceptHours: policy?.orderAcceptHours, autoDays: expert?.policies?.order_auto_confirm_days };
  const v = critState(o, x);
  const s = subs[subs.length - 1];
  const view = s && o.deliveredAt ? `/submissions/${s.id}` : null;
  const paidState = ["refunded", "cancelled"].includes(o.status) ? tr("w16c.s_cancelled") : o.status === "refund_requested" ? ORDER_STATUS.refund_requested[0] : ORDER_STATUS.paid[0];
  const side = {
    wait: html`<button type="button" class="b rd w" style="margin-top:20px" data-act="cancelask">${tr("w16c.b_cancel")}</button><p class="note" style="margin-top:10px">${o.dueAt ? tr("w16c.nt_wait", { d: md(o.dueAt) }) : tr("w16c.nt_wait0")}</p>`,
    upload: html`<a class="b dk w" style="margin-top:20px" href="/orders/${o.id}/submit">${tr("orders.211")}</a><p class="note" style="margin-top:10px">${tr("orders.212")}</p><button type="button" class="b w" style="margin-top:10px" data-act="refund">${tr("orders.181")}</button>`,
    writing: html`<p class="note" style="margin-top:18px">${tr("w16c.nt_writing")}</p>`,
    revision: html`<p class="note" style="margin-top:18px">${tr("w16c.nt_rev")}</p>`,
    arrived: view ? html`<a class="b dk w" style="margin-top:20px" href="${view}">${tr("w16c.b_note")}</a>` : "",
    myfix: view ? html`<a class="b dk w" style="margin-top:20px" href="${view}">${tr("w16c.b_fixview")}</a>` : "",
    done: view ? html`<a class="b dk w" style="margin-top:20px" href="${view}">${tr("w16c.b_note")}</a>` : "",
  }[v.key] ?? "";
  // 보완 요청에 선생님이 답했거나 다시 보낸 뒤: 요청 · 답장 내용과 「운영팀에 확인 요청」(기다리는 중은 「지금 상황」이 알려 준다)
  const fix = o.fixRequest && o.fixRequest.status !== "waiting" && o.status === "feedback_completed" ? fixPanel(o) : "";
  return html`<div class="wrap"><div class="pgh"><a class="back" href="/orders">${tr("v15.nav_my_comments")}</a>
      <div class="rvtg">${labels(v)}<span class="st ${v.chip[0]}">${v.chip[1]}</span></div>
      <h1>${pieceTitle(o, s)}</h1><p>${tr("w16c.det_sub", { teacher: teacherName(o.service?.expertDisplayName), d: md(o.createdAt) })}</p></div>
    ${bar("opflow", v.steps, true)}
    <div class="cols"><div>
      ${v.key === "revision" ? html`<div class="alert rvq" style="margin-bottom:18px"><b>${tr("w16c.al_rev_title", { d: md(v.revisionAt) })}</b>${v.revisionReason ? html`<p style="margin-top:6px;white-space:pre-line">“${v.revisionReason}”</p>` : ""}
        <p class="note" style="margin-top:6px">${tr("w16c.al_rev_note")} <b>${tr("w16c.al_rev_warn")}</b></p>
        <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap"><a class="b dk sm" href="/orders/${o.id}/submit">${tr("w16c.b_reup_score")}</a><a class="b sm" href="/orders/${o.id}/submit">${tr("w16c.b_reup_play")}</a></div></div>` : ""}
      ${v.alert ? html`<div class="alert gd" style="margin-bottom:18px"><b>${v.alert[0]}</b>${o.paidAt ? html`<p style="margin-top:6px">${v.alert[1]}</p>` : ""}</div>` : ""}
      ${v.now ? html`<div class="pn"><h3>${tr("w16c.now_title")}</h3><p class="note" style="margin:0">${v.now}</p></div>` : ""}
      ${o.noResponse ? html`<div class="pn" id="similar"><h3>${tr("orders.038")} <small>${td(o.service?.category?.name) ?? ""}</small></h3><p class="sub">${tr("orders.039", { noResponse: o.noResponse === "accept" ? tr("orders.036") : tr("orders.037") })}</p><div class="sim-list"></div></div>` : ""}
      ${fix}
      <div class="pn"><h3>${tr("orders.057")}</h3>${uploadRows(o, subs)}
        <dl class="kv" style="margin-top:18px"><dt>${tr("w16c.gets_k")}</dt><dd>${tr("w16c.gets_v")}${s?.wantScores ? tr("w16c.gets_scores") : ""}</dd></dl></div>
    </div><aside class="stick"><div class="pn">${teacherMini(o, expert)}
      <dl class="kv"><dt>${tr("orders.071")}</dt><dd>${o.id.slice(0, 8).toUpperCase()}</dd>${o.discountKrw ? html`<dt>${tr("orders.060")}</dt><dd>−${won(o.discountKrw)}</dd>` : ""}<dt>${tr("w16c.k_pay")}</dt><dd>${won(o.amountKrw)}</dd><dt>${tr("w16c.k_state")}</dt><dd>${paidState}</dd></dl>
      <div id="acts">${side}</div>
      <a class="b w" style="margin-top:10px" href="/help">${tr("ov.contact")}</a></div></aside></div></div>`;
}

/** 작은 창 뼈대(공용 confirmDialog에 없는 칩 · 별 고르기용). build(ov, close)가 내용을 꾸민다 */
function sheet(inner, wire) {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "dialog-ov";
    ov.innerHTML = String(html`<div class="dialog" role="dialog" aria-modal="true">${inner}</div>`);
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

/** 코멘트 보완 요청 창 → { reasonCode, body? } */
export function fixRequestDialog() {
  return sheet(
    html`<h3>${tr("orders.103")}</h3><p class="sub">${tr("w16c.fixdlg_body")}</p>
      <div class="chips" style="margin-top:14px">${FIX_REASONS.map(([k, n]) => html`<button type="button" class="chip" data-k="${k}">${n}</button>`)}</div>
      <textarea class="inp" rows="3" style="margin-top:12px" placeholder="${tr("w16c.fixdlg_ph")}"></textarea><p class="err" data-err></p>
      <div class="acts"><button type="button" class="b" data-x>${tr("common.close")}</button><button type="button" class="b dk" data-ok>${tr("w16c.fixdlg_ok")}</button></div>`,
    (ov, close) => {
      let code = "";
      ov.addEventListener("click", (e) => {
        const c = e.target.closest("[data-k]");
        if (c) {
          code = c.dataset.k;
          for (const b of ov.querySelectorAll("[data-k]")) b.classList.toggle("on", b === c);
        }
        if (!e.target.closest("[data-ok]")) return;
        const body = ov.querySelector("textarea").value.trim();
        const err = ov.querySelector("[data-err]");
        if (!code) return void (err.textContent = tr("w16c.fixdlg_pick"));
        if (code === "other" && !body) return void (err.textContent = tr("orders.107"));
        close({ reasonCode: code, ...(body ? { body } : {}) });
      });
    },
  );
}

/** 코멘트에 문제가 있어요 → 고른 사유 글 */
export function issueDialog() {
  return sheet(
    html`<h3>${tr("w16c.issue_title")}</h3><p class="sub">${tr("w16c.issue_body")}</p>
      <div class="chips" style="margin-top:16px">${[1, 2, 3, 4].map((i) => html`<button type="button" class="chip" data-v="${tr(`w16c.issue_${i}`)}">${tr(`w16c.issue_${i}`)}</button>`)}</div>
      <div class="acts" style="margin-top:16px"><button type="button" class="b" data-x>${tr("common.close")}</button></div>`,
    (ov, close) => ov.addEventListener("click", (e) => e.target.closest("[data-v]") && close(e.target.closest("[data-v]").dataset.v)),
  );
}

/** 리뷰 창(별점 · 글) → { stars, tags: [], body? }. confirmed = 이미 확인을 마친 주문 */
export function reviewDialog(o, confirmed) {
  return sheet(
    html`<h3>${tr("w16c.rv_title", { name: teacherName(o.service?.expertDisplayName) })}</h3><p class="sub">${confirmed ? tr("w16c.rv_body_post") : tr("w16c.rv_body_pre")}</p>
      <span class="lab">${tr("orders.170")}</span><div class="stars">${[1, 2, 3, 4, 5].map((n) => html`<button type="button" data-star="${n}" aria-label="${tr("w16c.rv_star_n", { n })}">★</button>`)}</div>
      <label class="lab">${tr("w16c.rv_text")} <small>${tr("w16c.rv_optional")}</small><textarea class="inp" maxlength="2000" placeholder="${tr("w16c.rv_ph")}"></textarea></label>
      <p class="note" style="margin-top:12px">${tr("w16c.rv_note")}</p>
      <div class="acts" style="margin-top:14px"><button type="button" class="b" data-x>${tr("w16c.rv_later")}</button><button type="button" class="b dk" data-ok disabled>${confirmed ? tr("w16c.rv_ok_post") : tr("w16c.rv_ok_pre")}</button></div>`,
    (ov, close) => {
      let stars = 0;
      ov.addEventListener("click", (e) => {
        const st = e.target.closest("[data-star]");
        if (st) {
          stars = Number(st.dataset.star);
          for (const b of ov.querySelectorAll("[data-star]")) b.classList.toggle("on", Number(b.dataset.star) <= stars);
          ov.querySelector("[data-ok]").disabled = false;
        }
        if (e.target.closest("[data-ok]") && stars) {
          const body = ov.querySelector("textarea").value.trim();
          close({ stars, tags: [], ...(body ? { body } : {}) });
        }
      });
    },
  );
}
