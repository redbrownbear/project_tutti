// 선생님 코멘트 주문 상세 — 웹 시안 v16(2026-12-22). orders.js가 선생님 · 코멘트 주문이면 이 화면으로 넘긴다.
//  - 기본: 학생이 보낸 자료 · 내가 보낸 코멘트 노트 · 질문 답 · 점수 + 오른쪽 할 일(수락 / 쓰기 / 학생 확인 기다림) · 보완 요청 이력 · 정산
//  - ?v=rv 학생 보완 요청 상세: 고쳐서 다시 보내기 / 답장만 보내기
//  - ?v=fx 선생님 자료 보완 요청 상세: 기다림 / 보완 결과 확인(확인했어요 · 다시 요청)
// 날짜 · 금액 · 기한은 모두 서버 값. 정산 금액은 정산 내역이 생긴 뒤에만 보여 준다.
import { api } from "../api.js";
import { go } from "../router.js";
import { session } from "../session.js";
import { t } from "../shared/i18n.js";
import { busy, html, toast, view, won } from "../shared/ui.js";
import { boldText, goalCard, pairAnswers } from "./order-info.js";
import { FIX_REASONS } from "./order-panels.js";
import { stateOf } from "./pro-orders.js";
import { addDays, bindMaterial, cancelWhy, dday, dleft, expectedRow, flow, materialBox, md, mediaText, pageThumbs, pieceTitle, pop, popClose, popHead, purposeText, revisionPop, splitComments, whoText } from "./tv16.js";

const FIX_LABEL = Object.fromEntries(FIX_REASONS);

export async function proOrderPage(el, ctx, pre) {
  const id = ctx.params.id;
  const reload = (v) => {
    if (v !== undefined) history.replaceState(null, "", v ? `/orders/${id}?v=${v}` : `/orders/${id}`);
    return proOrderPage(el, { ...ctx, query: v !== undefined ? (v ? { v } : {}) : ctx.query });
  };
  el.className = "tv";
  const data = await view(el, async () => {
    const o = pre ?? (await api.order(id)).order;
    const [subs, st, pol, accH] = await Promise.all([
      api.submissions(o.id).then((r) => r.submissions ?? []).catch(() => []),
      api.settlements().then((r) => (r.settlements ?? []).find((x) => x.orderId === o.id && x.status !== "cancelled") ?? null).catch(() => null),
      session.expert?.id ? api.expert(session.expert.id).then((r) => r.expert?.policies ?? {}).catch(() => ({})) : {},
      api.refundPolicy().then((r) => r.orderAcceptHours).catch(() => null),
    ]);
    const s = subs.length ? subs.reduce((a, b) => (b.seq > a.seq ? b : a)) : null;
    const c = s && o.reviewStartedAt ? splitComments((await api.comments(s.id).catch(() => ({ comments: [] }))).comments) : { pages: [], answers: [] };
    const thumbs = c.pages.length ? await pageThumbs(c.pages, o.fixRequest?.pageNo) : "";
    return { o, subs, s, c, st, pol, thumbs, accDays: typeof accH === "number" ? Math.round(accH / 24) : 0 };
  }, () => "");
  if (!data) return;
  const { o, s, c, st, pol, thumbs, accDays } = data;
  window.dispatchEvent(new CustomEvent("lessonlink:role", { detail: { role: "expert", lesson: false } }));
  const draft = c.pages.length || c.answers.length ? c : null;
  const state = stateOf(o, o.status === "in_review" ? draft : null);
  const f = o.fixRequest;
  const ops = o.opsReview; // 운영팀 확인 중: 답 기한 지남 · 학생 이견 · 문제 신고 — 선생님은 더 답할 수 없다
  const fOpen = f?.status === "waiting" && !ops;
  const noFile = o.completedBy === "no_material"; // 자료를 다시 안 올려 코멘트 없이 끝난 주문
  const sent = ["SENT", "DONE"].includes(state);
  const cf = state === "DONE";
  const nw = state === "NEW";
  const title = pieceTitle(o, s);
  const who = whoText(o, s);
  const sec = o.service?.length?.durationSec ?? 0;
  const days = typeof pol.order_feedback_deadline_hours === "number" ? Math.round(pol.order_feedback_deadline_hours / 24) : null;
  const auto = o.deliveredAt && typeof pol.order_auto_confirm_days === "number" && !o.fixRequestOpen && !ops && (!o.issueReportedAt || o.issueClosedAt) ? addDays([o.deliveredAt, f?.resolvedAt, o.issueClosedAt].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0], pol.order_auto_confirm_days) : null;
  const rvAt = (o.history ?? []).filter((h) => h.to === "revision_requested").pop();
  const v = ctx.query?.v === "rv" && f ? "rv" : state === "FIX" || state === "BACK" ? "fx" : "od";
  const back = html`<a class="back" href="/pro">${t("nav.pro_orders")}</a>`;
  const crit = html`<span class="st y">${t("po.crit")}</span>`;
  const noteBox = html`<div class="pn"><h3>${t("od.my_note")}${sent && c.pages.length ? html` <small>${md(o.deliveredAt)} · ${t("od.n_pages", { n: c.pages.length })}</small>` : ""}</h3>${sent && c.pages.length ? thumbs : html`<p class="note" style="margin:0">${sent ? t("od.no_pages") : t("od.not_sent")}</p>`}</div>`;
  const { pairs, loose, numbered } = pairAnswers(s, c.answers);
  const ansP = (a) => html`<p class="pre">${a.body ?? t("viewer.voice")}</p>`;
  const qaBox = pairs.length || loose.length ? html`<div class="pn"><h3>${t("od.sent_answers")}</h3>${pairs.map(({ q, a }, i) => html`<div class="opqa"><b class="pre">${pairs.length > 1 ? `Q${i + 1}. ` : "Q. "}${q}</b>${a ? ansP(a) : numbered || !loose.length ? html`<p class="miss">${t("od.no_answer")}</p>` : ""}</div>`)}${loose.length ? html`<div class="opqa">${loose.map(ansP)}</div>` : ""}</div>` : "";
  const gmBox = goalCard(s, title);
  // 학생이 적은 질문은 자료 아래에 보여 준다. 예전 방식 메모는 곡 · 목표 칸에 이미 있다
  const asks = (s?.request?.questions ?? []).filter(Boolean);
  const askBox = asks.length ? html`<div class="w17ask"><b>${t("v17c.od_asks")}</b>${asks.map((q, i) => html`<p class="pre">${asks.length > 1 ? `Q${i + 1}. ` : "Q. "}${q}</p>`)}</div>` : "";
  const said = s?.resubmitNote ? html`<p class="opmsg pre">“${s.resubmitNote}”</p><small class="note">${t("v17c.od_memo")}</small>` : "";
  const opsBox = ops ? html`<div class="pn"><h3>${t("v17c.po_ops")}</h3><p class="note" style="margin:0">${t(`v17c.od_ops_${ops}`)} ${t("v17c.od_ops_tail")}</p></div>` : "";

  let body;
  if (v === "rv") {
    const l = f.respondBy ? dleft(f.respondBy) : 9;
    const steps = [
      [t("od.f_sent"), "dn", md(o.deliveredAt)],
      [t("od.f_sfix"), "dn", md(f.createdAt)],
      [t("od.f_thandle"), fOpen ? "cur" : "dn", fOpen ? (f.respondBy ? t("po.until", { d: md(f.respondBy) }) : "") : ops === "late" ? t("v17c.po_noans") : t("od.done")],
      ...(ops ? [[t("v17c.po_ops"), "cur", ""]] : []),
      [t("po.st_check"), fOpen || ops ? "" : cf ? "dn" : "cur", ops ? t("po.b_paused") : fOpen ? "—" : cf ? md(o.completedAt) : auto ? t("po.until", { d: md(auto) }) : "—"],
      [t("po.st_done"), cf ? "dn" : "", cf ? md(o.completedAt) : "—"],
    ];
    const answered = f.replyBody ? html`<div class="pn"><h3>${t("od.fx_replied")} <small>${md(f.resolvedAt)}</small></h3><p class="opmsg pre">“${f.replyBody}”</p></div>` : "";
    const res = fOpen ? "" : ops ? html`${opsBox}${answered}` : html`<div class="pn opres"><span class="st g">${t(`od.fx_${f.status}`)}</span><b>${f.resolvedAt ? `${md(f.resolvedAt)} · ` : ""}${f.status === "resent" ? t("od.res_resent") : f.status === "replied" ? t("od.res_replied") : t(`od.fx_${f.status}`)}</b>${f.replyBody ? html`<p>“${f.replyBody}”</p>` : ""}${f.closedNote ? html`<p>${f.closedNote}</p>` : ""}
      <small>${f.status === "resent" ? t("od.res_resent_sub") : f.status === "replied" ? t("od.res_replied_sub") : ""}${auto && !cf ? ` ${t("od.res_auto", { d: md(auto) })}` : ""}</small><a class="b sm" style="margin-top:12px" href="/orders/${o.id}" data-v="">${t("od.open_detail")}</a></div>`;
    const ch = fOpen ? html`<div class="pn opch"><h3>${t("od.how")}</h3>
        <button type="button" class="opc" data-fix-go><b>${t("od.fix_resend")}</b><small>${t("od.fix_resend_sub")}</small><span>›</span></button>
        <button type="button" class="opc" data-ry><b>${t("od.fix_reply")}</b><small>${t("od.fix_reply_sub")}</small><span>›</span></button>
        <div class="opry" hidden><textarea id="opryt" rows="4" maxlength="1000" placeholder="${t("od.reply_ph")}"></textarea><p class="note">${t("od.reply_keep")}</p><button type="button" class="b dk" data-ry-go>${t("od.reply_go")}</button></div>
        ${f.respondBy ? html`<p class="note">${t("od.reply_due", { d: md(f.respondBy), dd: dday(f.respondBy) })} · ${t("v17c.od_reply_n", { n: Math.round((Date.parse(f.respondBy) - Date.parse(f.createdAt)) / 86_400_000) })}</p>` : ""}</div>` : "";
    body = html`<div class="pgh oprvh">${back}<div class="rvtg">${crit}<span class="oplb s">${t("po.lb_student_fix")}</span>${fOpen ? (f.respondBy ? html`<span class="dl${l <= 1 ? " hot" : ""}">${t("po.reply_by", { d: md(f.respondBy) })} · ${dday(f.respondBy)}</span>` : "") : ops ? html`<span class="st y">${t("v17c.po_ops")}</span>` : html`<span class="st g">${t("od.handled")}</span>`}</div><h1>${title}</h1><p>${[who, t("od.rv_sub", { sent: md(o.deliveredAt), at: md(f.createdAt) })].filter(Boolean).join(" · ")}</p></div>
      ${flow(steps, "w17f")}<div class="opcols"><div><div class="pn"><h3>${t("od.student_req")}</h3><span class="opwhy">${FIX_LABEL[f.reasonCode] ?? f.reasonCode}</span>${f.body ? html`<p class="opmsg">“${f.body}”</p>` : ""}${f.pageNo ? html`<small class="note" style="display:block;margin-top:10px">${t("v17e.fix_page_at", { n: f.pageNo })}</small>` : ""}</div>${noteBox}${qaBox}</div><aside>${ch}${res}</aside></div>`;
  } else if (v === "fx") {
    const bk = state === "BACK";
    const steps = [
      [t("po.st_paid"), "dn", md(o.paidAt)],
      [t("od.f_tfix"), "dn", md(rvAt?.at)],
      [t("od.f_reup"), bk ? "dn" : "cur", bk ? md(s?.createdAt) : o.materialDueAt ? t("po.until", { d: md(o.materialDueAt) }) : t("od.f_waiting")],
      [t("po.back_check"), bk ? "cur" : "", bk ? t("od.f_check_now") : "—"],
      [t("po.st_write"), "", bk && o.dueAt ? t("po.until", { d: md(o.dueAt) }) : "—"],
    ];
    const side = bk
      ? html`<div class="pn opch"><h3>${t("od.fx_check")}</h3><p class="note" style="margin:0 0 14px">${t("od.fx_check_sub")}</p>
          <button type="button" class="opc" data-fx-ok><b>${t("od.fx_ok")}</b><small>${o.dueAt ? t("od.fx_ok_sub", { d: md(o.dueAt) }) : ""}</small><span>›</span></button>
          <button type="button" class="opc" data-fx-again><b>${t("od.fx_again")}</b><small>${t("od.fx_again_sub")}</small><span>›</span></button></div>`
      : html`<div class="pn opch"><h3>${t("od.fx_wait")}</h3><p class="note" style="margin:0">${t("od.fx_wait_sub")}${o.materialDueAt ? html` ${boldText(t("v17c.od_fx_due", { d: md(o.materialDueAt) }))}` : ""}</p></div>`;
    body = html`<div class="pgh oprvh">${back}<div class="rvtg">${crit}<span class="oplb t">${t("po.lb_teacher_fix")}</span><span class="dl${bk ? " hot" : ""}">${bk ? t("od.fx_arrived") : t("od.fx_paused")}</span></div><h1>${title}</h1><p>${[who, t("po.paid_at", { at: md(o.paidAt) }), rvAt ? t("od.fx_at", { d: md(rvAt.at) }) : ""].filter(Boolean).join(" · ")}</p></div>
      ${flow(steps, "w17f")}<div class="opcols"><div>${gmBox}<div class="pn"><h3>${t("od.my_req")}</h3>${rvAt?.reason ? html`<span class="opwhy">${rvAt.reason}</span>` : ""}<small class="note" style="display:block;margin-top:10px">${rvAt ? `${t("od.req_at", { d: md(rvAt.at) })} · ` : ""}${t("od.req_paused")}${o.materialDueAt ? ` · ${t("v17c.od_req_due", { d: md(o.materialDueAt) })}` : ""}</small></div>
        ${s ? html`<div class="pn"><h3>${bk ? t("od.reup_files") : t("od.first_files")}${bk ? html` <small>${md(s.createdAt)}</small>` : ""}</h3>${materialBox(s)}${bk && s.score && !s.score.expired && !s.carried?.score ? html`<div class="w17up" data-reup-score="${s.score.id}" data-pdf="${s.score.mimeType === "application/pdf" ? 1 : ""}"></div>` : ""}${askBox}${said}</div>` : ""}</div><aside>${side}</aside></div>`;
  } else {
    const steps = [
      [t("po.st_paid"), "dn", md(o.paidAt)],
      [t("po.st_accept"), nw ? "cur" : state === "WAIT" ? "" : "dn", nw ? (o.dueAt ? t("po.until", { d: md(o.dueAt) }) : "") : o.reviewStartedAt ? md(o.reviewStartedAt) : "—"],
      [t("od.f_sent"), sent ? "dn" : ["ACC", "ING", "BACK", "FIX"].includes(state) ? "cur" : "", sent ? md(o.deliveredAt) : state === "FIX" ? t("po.b_paused") : !nw && o.dueAt ? t("po.until", { d: md(o.dueAt) }) : "—"],
    ];
    if (noFile) steps.splice(2, 1, [t("od.f_tfix"), "dn", md(rvAt?.at)], [t("v17c.od_nofile_flow"), "dn", ""]);
    if (f) steps.push([t("od.f_sfix"), "dn", md(f.createdAt)], [t("od.f_thandle"), fOpen ? "cur" : "dn", fOpen ? (f.respondBy ? t("po.until", { d: md(f.respondBy) }) : "") : ops === "late" ? t("v17c.po_noans") : t("od.done")]);
    if (ops) steps.push([t("v17c.po_ops"), "cur", ""]);
    if (state === "X") steps.splice(o.reviewStartedAt ? 2 : 1); // 하지 않은 단계는 뺀다
    if (state === "X") steps.push([cancelWhy(o)[0], "cur", md(o.refundedAt ?? o.cancelledAt)]);
    else steps.push(...(noFile ? [] : [[t("po.st_check"), cf ? "dn" : sent && !o.fixRequestOpen && !ops ? "cur" : "", cf ? md(o.completedAt) : sent ? (o.fixRequestOpen || ops ? t("po.b_paused") : auto ? t("po.until", { d: md(auto) }) : "—") : "—"]]), [t("po.st_done"), cf ? "dn" : "", cf ? md(o.completedAt) : "—"]);
    const mat = html`<div class="pn"><h3>${t("od.materials")}</h3>${s ? html`${materialBox(s)}${askBox}${said}` : html`<p class="note" style="margin:0">${nw ? t("orders.053") : t("od.no_material")}</p>`}</div>`;
    const fb = o.feedback && (o.feedback.rating != null || o.feedback.headline) ? html`<div class="pn"><h3>${t("od.score_line")}</h3><p class="opmsg">${o.feedback.rating != null ? `${t("od.points", { n: o.feedback.rating, max: o.ratingRule?.max ?? "" })}` : ""}${o.feedback.rating != null && o.feedback.headline ? " · " : ""}${o.feedback.headline ? `“${o.feedback.headline}”` : ""}</p></div>` : "";
    const mine = noFile || state === "X" ? "" : sent ? html`${noteBox}${qaBox}${fb}` : noteBox;
    const stTxt = cf
      ? html`<span class="st g">${t("po.tab_done")}</span>${st?.paidAt ? ` ${t("od.paid_out", { d: md(st.paidAt) })}` : st?.payableAt ? ` ${t("od.pay_at", { d: md(st.payableAt) })}` : ""}`
      : sent
        ? html`<span class="st y">${t("po.accept_k_amount")}</span> ${t("od.pay_after_check")}${ops ? ` · ${t("v17c.po_ops")}` : o.fixRequestOpen ? ` · ${t("od.pay_paused")}` : auto ? ` · ${t("od.pay_auto", { d: md(auto) })}` : ""}`
        : state === "X" ? html`<span class="st m">${t("v17c.po_nosettle")}</span> ${t("v17c.po_nosettle_sub")}` : html`<span class="st y">${t("po.accept_k_amount")}</span> ${t("od.pay_after_send")}`;
    // 정산이 확정됐으면 그 금액, 아직이면 결제한 때 수수료로 계산한 예정 금액
    const netKrw = st ? st.netKrw : (o.expectedNetKrw ?? null);
    const pay = html`<div class="pn"><h3>${t("hd.settle")}</h3><dl class="oddl"><dt>${t("po.acc_paid")}</dt><dd>${won(o.amountKrw)}</dd>${netKrw != null ? html`<dt>${t("od.fee")}</dt><dd>${won(o.amountKrw - netKrw)}</dd><dt>${t("po.csv_net")}</dt><dd><b>${won(netKrw)}</b></dd>` : ""}<dt>${t("pro.043")}</dt><dd class="w17st">${stTxt}</dd></dl></div>`;
    const hist = f ? html`<div class="pn"><h3>${t("od.fix_hist")}</h3><span class="oplb s">${t("po.lb_student_fix")}</span><b class="odk2">${FIX_LABEL[f.reasonCode] ?? f.reasonCode}</b>${f.body ? html`<p class="opmsg">“${f.body}”</p>` : ""}<small class="note">${t("od.req_at", { d: md(f.createdAt) })} · ${fOpen ? `${t("od.not_handled")}${f.respondBy ? ` · ${t("po.reply_by", { d: md(f.respondBy) })} (${dday(f.respondBy)})` : ""}` : ops === "late" ? t("v17c.po_over") : t(`od.fx_${f.status}`)}</small>
      <a class="b w${fOpen ? " dk" : ""}" style="margin-top:14px" href="/orders/${o.id}?v=rv" data-v="rv">${fOpen ? t("od.fix_handle") : t("po.fix_view")}</a></div>` : "";
    const act = state === "WAIT" ? ""
      : state === "X" ? html`<div class="pn"><h3>${cancelWhy(o)[0]}</h3><p class="note" style="margin:0">${cancelWhy(o)[1]}<br>${t("v17c.po_nosettle")} · ${t("v17c.po_nosettle_sub")}</p></div>`
      : noFile ? html`<div class="pn"><h3>${t("v17c.od_nofile_h")}</h3><p class="note" style="margin:0">${t("v17c.od_nofile_p")}</p></div>`
      : ops ? opsBox
      : sent ? (cf || o.fixRequestOpen ? "" : html`<div class="pn"><h3>${t("od.wait_check")}</h3><p class="note" style="margin:0">${auto ? t("od.wait_check_sub", { d: md(auto) }) : t("od.wait_check_plain")}</p></div>`)
      : nw ? html`<div class="pn"><h3>${t("od.accept_please")}${o.dueAt ? html` <small>${t("po.until", { d: md(o.dueAt) })} · ${dday(o.dueAt)}</small>` : ""}</h3><p class="note" style="margin:0 0 14px">${days && accDays ? t("od.accept_sub", { a: accDays, n: days, d: md(addDays(new Date().toISOString(), days)) }) : t("po.acc_note_plain")}</p><button type="button" class="b dk w" data-acc>${t("po.accept")}</button></div>`
      : state === "FIX" || state === "BACK" ? html`<div class="pn"><a class="b w${state === "BACK" ? " dk" : ""}" href="/orders/${o.id}?v=fx" data-v="fx">${state === "BACK" ? t("po.back_check") : t("po.req_view")}</a></div>`
      : html`<div class="pn"><a class="b dk w" href="/submissions/${s?.id ?? ""}">${state === "ING" ? t("po.write_more") : t("po.st_write")}</a></div>`;
    const chip = cf ? ["g", t("po.tab_done")] : state === "X" ? ["m", t("po.cancelled")] : ops ? ["y", t("v17c.po_ops")] : o.fixRequestOpen ? ["r", t("od.c_fixing")] : sent ? ["y", t("po.tab_check")] : nw ? ["y", t("po.tab_accept")] : state === "FIX" ? ["y", t("po.lb_t")] : state === "WAIT" ? ["m", t("po.wait_material")] : state === "BACK" ? ["y", t("po.m_back")] : ["y", t("po.st_write")];
    body = html`<div class="pgh oprvh">${back}<div class="rvtg">${crit}${f ? html`<span class="oplb s">${t("po.lb_student_fix")}</span>` : ""}<span class="st ${chip[0]}">${chip[1]}</span></div><h1>${title}</h1><p>${[who, purposeText(s), mediaText(o.service?.mediaType, sec), t("po.paid_at", { at: md(o.paidAt) }), won(o.amountKrw)].filter(Boolean).join(" · ")}</p></div>
      ${flow(steps, "w17f")}<div class="opcols"><div>${gmBox}${mat}${mine}</div><aside>${act}${hist}${pay}</aside></div>`;
  }
  el.innerHTML = String(html`<div class="wrap opw">${body}</div>`);
  bindMaterial(el);
  showReup(el.querySelector("[data-reup-score]"));

  el.addEventListener("click", async (e) => {
    const lv = e.target.closest("a[data-v]");
    if (lv) {
      e.preventDefault();
      window.scrollTo(0, 0);
      return reload(lv.dataset.v);
    }
    const acc = e.target.closest("[data-acc]");
    if (acc) {
      const box = pop(String(html`${popHead(t("po.accept_title"))}<div class="bd"><dl class="oddl"><dt>${t("po.acc_piece")}</dt><dd>${title}</dd>${who ? html`<dt>${t("po.acc_student")}</dt><dd>${who}</dd>` : ""}${o.dueAt ? html`<dt>${t("po.accept_k_by")}</dt><dd>${md(o.dueAt)} · ${dday(o.dueAt)}</dd>` : ""}${days ? html`<dt>${t("po.accept_k_due")}</dt><dd>${t("po.acc_days", { n: days })}<br><small>${t("po.acc_if_today", { d: md(addDays(new Date().toISOString(), days)) })}</small></dd>` : ""}<dt>${t("po.acc_paid")}</dt><dd>${won(o.amountKrw)}</dd>${expectedRow(o)}</dl><p class="nt">${t("po.acc_note2")}</p>
        <button type="button" class="b dk w" data-acc2="w">${t("po.accept_write")}</button><button type="button" class="b w" data-acc2="">${t("po.accept_only")}</button></div>`));
      box.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-acc2]");
        if (!b) return;
        busy(b, async () => {
          await api.startReview(o.id);
          popClose();
          toast(t("po.accepted_toast"));
          if (b.dataset.acc2 === "w") {
            const subs = (await api.submissions(o.id)).submissions ?? [];
            if (subs.length) return go(`/submissions/${subs.reduce((a, x) => (x.seq > a.seq ? x : a)).id}`);
          }
          reload();
        });
      });
      return;
    }
    if (e.target.closest("[data-fx-ok]")) return go(`/submissions/${s.id}`);
    if (e.target.closest("[data-fx-again]")) {
      if (await revisionPop(o.id, { again: true })) {
        toast(t("od.rr_again_done"));
        window.scrollTo(0, 0);
        reload("fx");
      }
      return;
    }
    if (e.target.closest("[data-fix-go]")) return go(`/submissions/${s.id}`);
    const ry = e.target.closest("[data-ry]");
    if (ry) {
      const box = el.querySelector(".opry");
      box.hidden = !box.hidden;
      ry.classList.toggle("on", !box.hidden);
      ry.querySelector("span").textContent = box.hidden ? "›" : "⌄";
      if (!box.hidden) box.querySelector("textarea").focus();
      return;
    }
    const rg = e.target.closest("[data-ry-go]");
    if (rg) {
      const text = el.querySelector("#opryt").value.trim();
      if (text.length < 5) return toast(t("od.reply_short"));
      busy(rg, async () => {
        await api.fixReply(o.id, text);
        toast(t("od.reply_sent"));
        window.scrollTo(0, 0);
        reload("rv");
      });
    }
  });
}

/** 다시 올린 악보를 앞 6쪽까지 작은 그림으로 보여 준다. 못 읽으면 아무것도 두지 않는다(위의 내려받기는 그대로) */
async function showReup(box) {
  if (!box) return;
  const cell = (src, i) => `<figure><img src="${src}" alt=""><figcaption>p.${i + 1} · ${t("cw.reup_new")}</figcaption></figure>`;
  try {
    const { url } = await api.mediaAccess(box.dataset.reupScore);
    if (!box.dataset.pdf) return void (box.innerHTML = cell(String(html`${url}`), 0));
    const [{ pdfToImages }, blob] = await Promise.all([import("../pdf-pages.js"), fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))]);
    const pages = await pdfToImages(new File([blob], "score.pdf", { type: "application/pdf" }), undefined, 6);
    box.innerHTML = pages.map((f, i) => cell(URL.createObjectURL(f), i)).join("");
  } catch {
    box.innerHTML = "";
  }
}
