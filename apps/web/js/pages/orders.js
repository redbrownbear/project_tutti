// 주문 상세(수강생 · 선생님 모두 쓴다, 서버가 myRole을 알려 준다). 목록은 order-list.js, 상세 패널은 order-panels.js.
import { api } from "../api.js";
import { startPayment } from "../pay-flow.js";
import { uploadOne } from "../upload.js";
import { cancelReasonDialog, entryDialog, kstText, pickTimeDialog, renderMaterials } from "../lesson-ui.js";
import { go } from "../router.js";
import { LESSON_STEPS, MEDIA_TYPE, NOTE_STEPS, ORDER_STEPS, ORDER_STEPS_EXPERT, awaitingAccept, isCritDraft, statusChip, teacherName } from "../labels.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, bytesText, confirmDialog, dateText, esc, html, raw, toast, view, won } from "../shared/ui.js";
import { proOrderPage } from "./pro-order.js";
import { askEscalate, buyerCritDetail, findPayment, payConfirm, payDone, payMethodText } from "./order-buyer.js";
import { bindFold } from "./order-info.js";
import { mountReup } from "./order-reup.js";
import { timeline, actions, renderSimilar, REVISION_PRESETS, FIX_REASONS, extendLen, fixPanel, followUp, lessonPanel } from "./order-panels.js";


/** 리뷰 창(별점 · 태그 · 글). 리뷰 쓰고 확인하기에서 쓴다 */
async function reviewDialog() {
  const v = await confirmDialog({
    title: tr("orders.168"),
    body: tr("orders.169"),
    fields: [
      { key: "stars", label: tr("orders.170"), type: "select", value: "5", options: [["5", "★★★★★ 5"], ["4", "★★★★ 4"], ["3", "★★★ 3"], ["2", "★★ 2"], ["1", "★ 1"]] },
      { key: "tags", label: tr("orders.171"), placeholder: tr("orders.172") },
      { key: "body", label: tr("orders.173"), type: "textarea" },
    ],
    ok: tr("ov.review_confirm"),
  });
  if (!v) return null;
  const tags = (v.tags ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 8);
  return { stars: Number(v.stars), tags, ...(v.body?.trim() ? { body: v.body.trim() } : {}) };
}

export async function orderPage(el, ctx) {
  const { params } = ctx;
  // 선생님이 보는 코멘트 주문은 시안 v16 화면(pro-order.js)으로 넘긴다
  let pre = await api.order(params.id).then((r) => r.order).catch(() => null);
  if (pre?.myRole === "expert" && (pre.service?.kind ?? "crit") === "crit") return proOrderPage(el, ctx, pre);
  const reload = () => orderPage(el, { params });
  const data = await view(
    el,
    async () => {
      const order = pre ?? (await api.order(params.id)).order;
      pre = null;
      // 산 악보는 주문 화면 대신 악보마켓의 결제 완료 창으로 보낸다(코멘트 주문 화면의 단계 · 문구가 맞지 않는다)
      if (order.noteId && order.myRole === "buyer" && ["paid", "completed"].includes(order.status)) return { order, toMarket: true };
      const subs = ["paid", "waiting_submission"].includes(order.status) || ["lesson", "note"].includes(order.service?.kind)
        ? []
        : ((await api.submissions(order.id)).submissions ?? []);
      // 학생 쪽 악보 코멘트(웹 v16): 선생님 카드 · 정책 일수를 같이 읽는다(없어도 화면은 그린다)
      const buyerCrit = order.myRole !== "expert" && (order.service?.kind ?? "crit") === "crit";
      if (buyerCrit && isCritDraft(order) && !subs.length) return { order, toSubmit: true };
      // 결제 수단은 결제사가 돌려준 값(내 결제 내역)에서 읽는다
      const [expert, policy, pay] = buyerCrit ? await Promise.all([api.expert(order.expertId).then((r) => r.expert).catch(() => null), api.refundPolicy().catch(() => null), findPayment(order.id)]) : [null, null, null];
      order.payMethod = payMethodText(pay);
      order.receiptUrl = pay?.receiptUrl ?? null;
      return { order, subs, buyerCrit, expert, policy };
    },
    ({ order: o, subs, toMarket, buyerCrit, expert, policy, toSubmit }) => {
      if (toMarket || toSubmit) return "";
      const role = o.myRole;
      window.dispatchEvent(new CustomEvent("lessonlink:role", { detail: { role, lesson: o.service?.kind === "lesson" } }));
      // 결제 전: 자료를 올렸으면 결제 내용 확인(자료가 없으면 위에서 올리기 화면으로 보낸다)
      if (buyerCrit && isCritDraft(o)) return payConfirm(o, subs, { expert, policy });
      if (buyerCrit) return ctx.query?.done === "1" && o.status === "submitted" ? payDone(o, subs, { policy }) : buyerCritDetail(o, subs, { expert, policy });
      const STEPS = o.service?.kind === "lesson" ? LESSON_STEPS : o.service?.kind === "note" ? NOTE_STEPS : role === "expert" ? ORDER_STEPS_EXPERT : ORDER_STEPS;
      let idx = STEPS.reduce((n, s, i) => (s[1].includes(o.status) ? i : n), -1);
      // 먼저 결제한 레슨: 결제(1) → 선생님 확정(2) → 레슨 완료(3)
      if (o.service?.kind === "lesson" && o.status === "scheduled") idx = awaitingAccept(o) ? 1 : 2;
      const lesson = o.service?.kind === "lesson";
      const back = lesson
        ? html`<a class="back" href="/lessons${role === "expert" ? "?as=expert" : ""}">${role === "expert" ? tr("orders.029") : tr("orders.030")}</a>`
        : role === "expert" ? html`<a class="back" href="/pro">${tr("orders.031")}</a>` : html`<a class="back" href="/orders">${tr("orders.032")}</a>`;
      return html`<div class="wrap"><div class="pgh">${back}<div>${raw(statusChip(o.status, role, o.service?.kind, awaitingAccept(o)))}</div>
        <h1>${o.service?.title ?? tr("orders.015")}</h1>
        <p>${role === "expert" ? tr("orders.008") : `${teacherName(o.service?.expertDisplayName)}`} ${tr("orders.068", { name: td(o.service?.category?.name) ?? "", created: dateText(o.createdAt) })}</p></div>
        <div class="cols af"><div>
          ${o.status === "cancelled" ? html`<div class="alert gd" style="margin-bottom:16px"><b>${tr("orders.033")}</b></div>` : ""}
          ${o.status === "refunded" ? html`<div class="alert gd" style="margin-bottom:16px"><b>${tr("orders.034")}</b><p style="margin-top:4px">${won(o.amountKrw)}${o.refundedAt ? ` · ${dateText(o.refundedAt, true)}` : ""}${tr("orders.035")}</p></div>` : ""}
          ${o.noResponse && role !== "expert" ? html`<div class="pn" id="similar"><h3>${tr("orders.038")} <small>${td(o.service?.category?.name) ?? ""}</small></h3><p class="sub">${tr("orders.039", { noResponse: o.noResponse === "accept" ? tr("orders.036") : tr("orders.037") })}</p><div class="sim-list"></div></div>` : ""}
          ${o.status === "refund_requested" ? html`<div class="alert" style="margin-bottom:16px"><b>${tr("orders.040")}</b><p style="margin-top:4px">${tr("orders.041")}</p></div>` : ""}
          <div class="pn"><h3>${tr("orders.069")}</h3><div class="steps">${STEPS.map((s, i) => html`<div class="${i <= idx ? "on" : ""}${i === idx ? " cur" : ""}">${s[0]}</div>`)}</div></div>
          ${o.lesson ? lessonPanel(o) : ""}
          ${o.lesson ? html`<div class="pn"><h3>${tr("orders.042")} <small>${tr("orders.043")}</small></h3><div id="mats"></div></div>` : ""}
          ${o.service?.kind === "note" && role !== "expert" && ["paid", "completed"].includes(o.status)
            ? html`<div class="mkdone"><div class="w16mb"><div class="pn"><div class="ok">✓</div><h3 class="c">${tr("w16c.mk_done_h")}</h3><p class="by c">「${o.service?.title ?? ""}」 · ${teacherName(o.service?.expertDisplayName)}</p>
                <dl class="kv"><dt>${tr("orders.071")}</dt><dd>${o.id.slice(0, 8).toUpperCase()}</dd><dt>${tr("w16c.k_pay")}</dt><dd>${won(o.amountKrw)}</dd><dt>${tr("w16c.mk_done_get")}</dt><dd>${tr("w16c.mk_done_get_v")}</dd></dl>
                <a class="b dk w pay" href="/notes/${o.noteId}">${tr("w16c.mk_owned_btn")}</a><a class="b w" style="margin-top:8px" href="/market?mine=1">${tr("w16c.mk_done_own")}</a><p class="nt">${tr("w16c.mk_done_nt")}</p></div></div></div>`
            : o.service?.kind === "note" ? html`<div class="pn"><h3>${tr("orders.046")}</h3>${["paid", "completed"].includes(o.status) ? html`<a class="b dk" href="/notes/${o.noteId}">${tr("orders.044")}</a>` : html`<p class="sub">${tr("orders.045")}</p>`}</div>` : ""}
          ${o.service?.kind === "lesson" || o.service?.kind === "note" ? "" : html`<div class="pn"><h3>${tr("orders.057")} <small>${MEDIA_TYPE[o.service?.mediaType] ?? ""}</small></h3>${
            subs.length
              ? html`<div>${subs.map(
                  (s) => html`<a class="up" href="/submissions/${s.id}" style="text-decoration:none"><div class="gr"><b>${tr("orders.052", { seq: s.seq, fileType: MEDIA_TYPE[s.media.fileType] ?? s.media.fileType })}</b>
                    <small>${s.youtube ? tr("orders.047") : bytesText(s.media.fileSize)} · ${dateText(s.createdAt, true)}${s.media.expired ? tr("orders.048") : ""}</small>${s.piece?.title ? html`<small>${[s.piece.composer, s.piece.title, s.piece.movement].filter(Boolean).join(" · ")}${s.anonymous ? tr("orders.049") : ""}${s.wantScores ? tr("orders.050") : ""}</small>` : ""}${s.note ? html`<small style="white-space:pre-line">${tr("orders.051", { note: s.note })}</small>` : ""}</div><span class="chev"></span></a>`,
                )}</div>`
              : html`<p class="sub">${o.myRole === "expert" && !o.reviewStartedAt && ["submitted", "revision_requested"].includes(o.status) ? tr("orders.053") : o.status === "waiting_submission" ? tr("orders.054") : o.status === "pending_payment" ? tr("orders.055") : tr("orders.056")}</p>`
          }</div>`}
          ${fixPanel(o)}
          ${followUp(o)}
          <div class="pn"><h3>${tr("orders.070")}</h3><div class="tl">${timeline(o, role).map(
            (h) => html`<div><b>${h.label}</b><small>${dateText(h.at, true)}${h.byMe ? tr("orders.058") : ""}${h.reason ? ` · ${h.reason}` : ""}</small></div>`,
          )}</div></div>
        </div><aside class="stick"><div class="pn">
          <dl class="kv"><dt>${tr("orders.071")}</dt><dd style="font-size:12px">${o.id.slice(0, 8)}</dd>${o.discountKrw ? html`<dt>${tr("orders.059")}</dt><dd>${won(o.service?.priceKrw ?? o.amountKrw + o.discountKrw)}</dd><dt>${tr("orders.060")}</dt><dd>−${won(o.discountKrw)}</dd>` : ""}${o.service?.length?.extraKrw ? html`<dt>${tr("orders.061", { includedMin: o.service.length.includedMin })}</dt><dd>${won(o.service.priceKrw)}</dd><dt>${tr("orders.062", { extraMin: o.service.length.extraMin })}</dt><dd>+${won(o.service.length.extraKrw)}</dd>` : ""}${o.service?.length ? html`<dt>${tr("orders.063")}</dt><dd>${tr("orders.064", { durationSec: Math.floor(o.service.length.durationSec / 60), durationSec2: o.service.length.durationSec % 60 })}</dd>` : ""}<dt>${tr("orders.072")}</dt><dd>${won(o.amountKrw)}</dd>${o.dueAt ? html`<dt>${o.status === "submitted" ? tr("orders.065") : tr("orders.066")}</dt><dd>${dateText(o.dueAt, true)}</dd>` : ""}${o.paidAt ? html`<dt>${tr("orders.067")}</dt><dd>${dateText(o.paidAt, true)}</dd>` : ""}</dl>
          <div id="acts" style="margin-top:20px;display:grid;gap:8px">${actions(o, subs)}</div>
        </div></aside></div></div>`;
    },
  );
  if (!data) return;
  if (data.toSubmit) return go(`/orders/${data.order.id}/submit`, { replace: true });
  if (data.toMarket) return go(`/market/${data.order.noteId}?paid=${data.order.id}`, { replace: true });
  const o = data.order;
  if (o.lesson) renderMaterials(el.querySelector("#mats"), o);
  if (o.noResponse && o.myRole !== "expert") renderSimilar(el.querySelector("#similar .sim-list"), o);
  if (data.buyerCrit) {
    const cols = el.querySelector(".cols"); // 신청 완료 화면에는 없다
    const agrees = [...el.querySelectorAll("[data-agree]")]; // 결제 내용 확인: 둘 다 동의해야 결제할 수 있다
    for (const x of agrees) x.addEventListener("change", () => (el.querySelector('[data-act="pay"]').disabled = !agrees.every((y) => y.checked)));
    if (cols) bindFold(cols);
    mountReup(el, o, data.subs[data.subs.length - 1], () => reload());
  }

  el.querySelector("[data-img]")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const { url } = await api.mediaAccess(e.currentTarget.dataset.img);
      window.open(url, "_blank", "noopener");
    }),
  );
  const onAct = (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const run = {
      pay: () => startPayment(o.id),
      cancelask: async () => {
        if (!(await confirmDialog({ title: tr("w16c.cancel_title"), body: tr("w16c.cancel_body"), cancel: tr("w16c.cancel_keep"), ok: tr("w16c.cancel_ok") }))) return;
        await api.cancelOrder(o.id);
        toast(tr("orders.186"));
        reload();
      },
      cancel: async () => {
        const v = await confirmDialog({ title: tr("orders.073"), body: tr("orders.074"), fields: [{ key: "reason", label: tr("orders.075"), type: "textarea" }], ok: tr("orders.076"), danger: true });
        if (!v) return;
        await api.cancelOrder(o.id, v.reason || undefined);
        toast(tr("orders.077"));
        reload();
      },
      start: async () => {
        if (!(await confirmDialog({ title: tr("orders.078"), body: tr("orders.079"), ok: tr("orders.080") }))) return;
        await api.startReview(o.id);
        toast(tr("orders.081"));
        reload();
      },
      finish: async () => {
        // 코멘트가 없으면 확인 창 전에 바로 알린다(QA L-11)
        const last = data.subs?.[data.subs.length - 1];
        if (last) {
          const { comments } = await api.comments(last.id).catch(() => ({ comments: null }));
          if (comments && !comments.length) return toast(tr("orders.082"));
        }
        if (!(await confirmDialog({ title: tr("orders.083"), body: tr("orders.084"), ok: tr("orders.085") }))) return;
        await api.finishReview(o.id);
        toast(tr("orders.086"));
        reload();
      },
      complete: async () => {
        if (!(await confirmDialog({ title: tr("ov.confirm_title"), body: tr("ov.confirm_body"), ok: tr("ov.confirm_ok") }))) return;
        await api.completeOrder(o.id);
        toast(tr("ov.confirmed"));
        reload();
      },
      fix: async () => {
        const v = await confirmDialog({
          title: tr("orders.091"),
          body: tr("orders.092"),
          fields: [
            { key: "preset", label: tr("orders.093"), type: "select", value: "", options: [["", tr("orders.094")], ...REVISION_PRESETS.map((p, i) => [String(i), p[0]])] },
            { key: "reason", label: tr("orders.095"), type: "textarea" },
          ],
          ok: tr("orders.096"),
        });
        if (!v) return;
        const reason = v.reason?.trim() || (v.preset !== "" ? REVISION_PRESETS[Number(v.preset)][1] : "");
        if (!reason) return toast(tr("orders.097"));
        await api.requestFix(o.id, reason);
        toast(tr("orders.098"));
        reload();
      },
      extend: async () => {
        if (!(await confirmDialog({ title: tr("orders.099"), body: tr("orders.100", { deadlineExtendHours: extendLen(o.deadlineExtendHours) }), ok: tr("orders.101") }))) return;
        await api.extendDeadline(o.id);
        toast(tr("orders.102"));
        reload();
      },
      fixreq: async () => {
        const v = await confirmDialog({
          title: tr("orders.103"),
          body: tr("orders.104"),
          fields: [
            { key: "reasonCode", label: tr("orders.105"), type: "select", value: "position", options: FIX_REASONS },
            { key: "body", label: tr("orders.106"), type: "textarea" },
          ],
          ok: tr("orders.096"),
        });
        if (!v) return;
        if (v.reasonCode === "other" && !v.body?.trim()) return toast(tr("orders.107"));
        await api.fixRequest(o.id, { reasonCode: v.reasonCode, ...(v.body?.trim() ? { body: v.body.trim() } : {}) });
        toast(tr("orders.098"));
        reload();
      },
      fixescalate: async () => {
        if (await askEscalate(o)) reload();
      },
      fixreply: async () => {
        const v = await confirmDialog({ title: tr("orders.113"), body: tr("orders.114"), fields: [{ key: "body", label: tr("orders.115"), type: "textarea", required: true }], ok: tr("orders.113") });
        if (!v) return;
        await api.fixReply(o.id, v.body.trim());
        toast(tr("orders.116"));
        reload();
      },
      fixresend: async () => {
        if (!(await confirmDialog({ title: tr("orders.117"), body: tr("orders.118"), ok: tr("orders.119") }))) return;
        await api.fixResend(o.id);
        toast(tr("orders.120"));
        reload();
      },
      lconfirm: async () => {
        if (!(await confirmDialog({ title: tr("orders.121"), body: tr("orders.122"), ok: tr("orders.089") }))) return;
        await api.confirmLesson(o.id);
        toast(tr("orders.123"));
        reload();
      },
      lreject: async () => {
        const v = await confirmDialog({ title: tr("orders.124"), body: tr("orders.125"), fields: [{ key: "reason", label: tr("orders.126"), type: "textarea", required: true }], ok: tr("orders.127"), danger: true });
        if (!v) return;
        await api.rejectLesson(o.id, v.reason.trim());
        toast(tr("orders.128"));
        reload();
      },
      ldone: async () => {
        if (!(await confirmDialog({ title: tr("orders.129"), body: tr("orders.130"), ok: tr("orders.131") }))) return;
        await api.completeLesson(o.id);
        toast(tr("orders.132"));
        reload();
      },
      lcancel: async () => {
        const v = await cancelReasonDialog(won(o.amountKrw));
        if (!v) return;
        await api.cancelOrder(o.id, v.reason, v.reasonCode);
        toast(tr("orders.133"));
        reload();
      },
      lask: async () => {
        const v = await pickTimeDialog({
          title: tr("orders.134"),
          body: tr("orders.135"),
          expertId: o.expertId,
          serviceId: o.serviceId,
          optional: true,
          ok: tr("orders.136"),
          messageLabel: tr("orders.137"),
        });
        if (!v) return;
        await api.lessonChangeRequest(o.id, { ...(v.startsAt ? { startsAt: v.startsAt } : {}), ...(v.message ? { message: v.message } : {}) });
        toast(tr("orders.138"));
        reload();
      },
      lpropose: async () => {
        const v = await pickTimeDialog({ title: tr("orders.139"), body: tr("orders.140"), expertId: o.expertId, serviceId: o.serviceId, ok: tr("orders.141") });
        if (!v) return;
        await api.lessonChangeRequest(o.id, { startsAt: v.startsAt, ...(v.message ? { message: v.message } : {}) });
        toast(tr("orders.142"));
        reload();
      },
      laccept: async () => {
        const req = o.lesson?.changeRequests?.find((r) => r.status === "open") ?? null;
        let startsAt;
        if (o.myRole === "expert" && !req?.proposedStartsAt) {
          const v = await pickTimeDialog({ title: tr("orders.143"), body: tr("orders.144"), expertId: o.expertId, serviceId: o.serviceId, ok: tr("orders.145"), messageLabel: tr("orders.146") });
          if (!v) return;
          startsAt = v.startsAt;
        } else if (!(await confirmDialog({ title: tr("orders.147"), body: tr("orders.148", { proposedStarts: esc(kstText(req.proposedStartsAt)) }), ok: tr("orders.149") }))) return;
        await api.respondLessonChange(o.id, { accept: true, ...(startsAt ? { startsAt } : {}) });
        toast(tr("orders.150"));
        reload();
      },
      ldecline: async () => {
        if (!(await confirmDialog({ title: tr("orders.127"), body: tr("orders.151"), ok: tr("orders.152"), danger: true }))) return;
        await api.respondLessonChange(o.id, { accept: false });
        toast(tr("orders.153"));
        reload();
      },
      lxcancel: async () => {
        const v = await confirmDialog({
          title: tr("orders.154"),
          body: o.status === "scheduled" ? tr("orders.155", { amount: won(o.amountKrw) }) : tr("orders.156"),
          fields: [{ key: "reason", label: tr("orders.157"), type: "textarea", required: true }],
          ok: tr("orders.076"),
          danger: true,
        });
        if (!v) return;
        await api.expertCancelLesson(o.id, v.reason.trim());
        toast(tr("orders.158"));
        reload();
      },
      enter: async () => {
        if (!(await entryDialog(o.lesson?.room?.opensAt ? Math.round((Date.parse(o.lesson.startsAt) - Date.parse(o.lesson.room.opensAt)) / 60000) : null))) return;
        go(`/orders/${o.id}/room`);
      },
      ask: async () => {
        const v = await confirmDialog({ title: tr("orders.159"), body: tr("orders.160"), fields: [{ key: "q", label: tr("orders.161"), type: "textarea", required: true }], ok: tr("orders.085") });
        if (!v) return;
        await api.askFollowUp(o.id, v.q.trim());
        toast(tr("orders.162"));
        reload();
      },
      answer: async () => {
        const v = await confirmDialog({ title: tr("orders.163"), body: esc(o.question?.question ?? ""), fields: [{ key: "a", label: tr("orders.164"), type: "textarea", required: true }, { key: "img", label: tr("orders.165"), type: "file", accept: "image/jpeg,image/png,image/webp" }], ok: tr("orders.166"), validate: async (v) => {
          const f = v.img?.[0];
          const fileId = f ? await uploadOne(f, undefined, undefined, "feedback_page") : undefined;
          await api.answerFollowUp(o.id, v.a.trim(), fileId);
          return null;
        } });
        if (!v) return;
        toast(tr("orders.167"));
        reload();
      },
      reviewconfirm: async () => {
        const v = await reviewDialog();
        if (!v) return;
        await api.review(o.id, v);
        await api.completeOrder(o.id);
        toast(tr("ov.confirmed"));
        reload();
      },
      review: async () => {
        const v = await confirmDialog({
          title: tr("orders.168"),
          body: tr("orders.169"),
          fields: [
            { key: "stars", label: tr("orders.170"), type: "select", value: "5", options: [["5", "★★★★★ 5"], ["4", "★★★★ 4"], ["3", "★★★ 3"], ["2", "★★ 2"], ["1", "★ 1"]] },
            { key: "tags", label: tr("orders.171"), placeholder: tr("orders.172") },
            { key: "body", label: tr("orders.173"), type: "textarea" },
          ],
          ok: tr("orders.174"),
        });
        if (!v) return;
        const tags = (v.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 8);
        await api.review(o.id, { stars: Number(v.stars), tags, ...(v.body?.trim() ? { body: v.body.trim() } : {}) });
        toast(tr("orders.175"));
        reload();
      },
      issue: async () => {
        const v = await confirmDialog({ title: tr("orders.176"), body: tr("orders.177"), fields: [{ key: "reason", label: tr("orders.178"), type: "textarea", required: true }], ok: tr("orders.179"), danger: true });
        if (!v) return;
        await api.reportFeedback(o.id, v.reason.trim());
        toast(tr("orders.180"));
        reload();
      },
      refund: async () => {
        const v = await confirmDialog({ title: tr("orders.181"), body: tr("orders.184", { status: o.status === "waiting_submission" ? tr("orders.182") : tr("orders.183"), amount: won(o.amountKrw) }), fields: [{ key: "reason", label: tr("orders.075"), type: "textarea" }], ok: tr("orders.185"), danger: true });
        if (!v) return;
        await api.cancelOrder(o.id, v.reason || undefined);
        toast(tr("orders.186"));
        reload();
      },
    }[b.dataset.act];
    busy(b, run);
  };
  // 버튼이 오른쪽(#acts) · 보완 요청 · 시간 변경(#chg) 패널에 흩어져 있어서 .cols 하나로 받는다
  el.querySelector(".cols")?.addEventListener("click", onAct);
}
