// 내 코멘트(주문) 목록 · 주문 상세. 상세는 수강생 · 선생님 모두 쓴다(서버가 myRole을 알려 준다).
import { api } from "../api.js";
import { startPayment } from "../pay-flow.js";
import { uploadOne } from "../upload.js";
import { cancelReasonDialog, entryDialog, KST_NOTE, kstText, pickTimeDialog, renderMaterials } from "../lesson-ui.js";
import { go } from "../router.js";
import { ACTIVE, DONE, LESSON_STEPS, MEDIA_TYPE, NOTE_STEPS, ORDER_STEPS, ORDER_STATUS, awaitingAccept, statusChip, teacherName } from "../labels.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, bytesText, confirmDialog, dateText, esc, html, raw, state, toast, view, won } from "../shared/ui.js";

const TABS = [
  ["all", tr("orders.001"), () => true],
  ["ing", tr("orders.002"), (o) => ACTIVE.includes(o.status)],
  ["done", tr("orders.003"), (o) => DONE.includes(o.status)],
];

/** 주문 목록 — role: buyer(내 코멘트) / expert(받은 요청) */
export async function renderOrderList(el, { role, tab = "all", base, kind }) {
  let orders = [];
  let cursor = null;
  const load = async () => {
    const r = await api.orders({ role, kind, cursor: cursor ?? undefined, limit: 50 });
    // 선생님 목록에는 결제 전에 취소된 신청(선생님이 할 일이 없었던 것)을 빼서 어지럽지 않게 한다
    orders = orders.concat((r.orders ?? []).filter((o) => !(role === "expert" && o.status === "cancelled" && !o.paidAt)));
    cursor = r.nextCursor;
  };
  const listEl = document.createElement("div");
  el.append(listEl);
  const doneLabel = kind === "lesson" ? tr("orders.004") : role === "expert" ? tr("orders.005") : tr("orders.003");
  const draw = () => {
    const pick = TABS.find((t) => t[0] === tab) ?? TABS[0];
    const show = orders.filter(pick[2]);
    return html`<div class="tabs" role="tablist">${TABS.map(
      (t) => html`<button type="button" data-tab="${t[0]}" class="${t[0] === tab ? "on" : ""}">${t[0] === "done" ? doneLabel : t[1]}<em>${orders.filter(t[2]).length}</em></button>`,
    )}</div><div style="padding-bottom:80px">${
      show.length
        ? show.map((o) => {
            const ls = o.lessonSummary;
            const who = role === "expert" ? (ls ? (ls.buyerName ? tr("orders.006", { buyerName: ls.buyerName }) : tr("orders.007")) : tr("orders.008")) : `${teacherName(o.service?.expertDisplayName)}`;
            const when = ls ? tr("orders.011", { starts: kstText(ls.startsAt), mode: ls.mode === "offline" ? tr("orders.009") : tr("orders.010") }) : tr("orders.012", { created: dateText(o.createdAt) });
            const flag = role === "expert" ? (o.fixRequestOpen ? html` <span class="chip">${tr("orders.013")}</span>` : o.resubmittedAfterRevision ? html` <span class="chip">${tr("orders.014")}</span>` : "") : "";
            return html`<a class="ord" href="/orders/${o.id}"><span>${raw(statusChip(o.status, role, o.service?.kind, awaitingAccept(o)))}</span>
              <span><b>${o.service?.title ?? tr("orders.015")}</b>${flag}<small>${who} · ${ls ? "" : `${td(o.service?.category?.name) ?? ""} · `}${when}</small></span>
              <span class="due">${won(o.amountKrw)}</span><span class="chev"></span></a>`;
          })
        : state.empty(
            role === "expert" ? tr("orders.016") : tr("orders.017"),
            role === "expert" ? "" : kind === "lesson" ? tr("orders.018") : tr("orders.019"),
            role === "expert" ? "" : html`<a class="b" href="/">${tr("orders.020")}</a>`,
          )
    }${cursor ? html`<p style="text-align:center;margin-top:16px"><button type="button" class="b" data-more>${tr("orders.021")}</button></p>` : ""}</div>`;
  };
  await view(listEl, load, draw);
  listEl.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) {
      tab = t.dataset.tab;
      history.replaceState(null, "", `${base}${base.includes("?") ? "&" : "?"}tab=${tab}`);
      listEl.innerHTML = String(draw());
    }
    if (e.target.closest("[data-more]")) {
      await load().catch((err) => toast(err.message));
      listEl.innerHTML = String(draw());
    }
  });
}

/** 내 수업(앱 v14): 전체 · 코멘트 · 온라인 · 대면 탭(개수) + 진행 중 / 지난 내역. 악보 구매는 마이 › 구매한 악보에 */
const TYPE_TABS = [
  ["all", tr("orders.001"), () => true],
  ["comment", tr("orders.015"), (o) => (o.service?.kind ?? "crit") === "crit"],
  ["online", tr("orders.010"), (o) => o.service?.kind === "lesson" && o.lessonSummary?.mode === "online"],
  ["offline", tr("orders.009"), (o) => o.service?.kind === "lesson" && o.lessonSummary?.mode === "offline"],
];
const PAST = ["feedback_completed", "completed", "cancelled", "refunded"];

export async function ordersPage(el, { query }) {
  let tab = TYPE_TABS.some((t) => t[0] === query.tab) ? query.tab : "all";
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${tr("orders.022")}</h1><p>${tr("orders.023")}</p></div><div id="list"></div></div>`);
  const listEl = el.querySelector("#list");
  let orders = [];
  const load = async () => {
    let cursor;
    do {
      const r = await api.orders({ role: "buyer", cursor, limit: 50 });
      orders = orders.concat((r.orders ?? []).filter((o) => o.service?.kind !== "note"));
      cursor = r.nextCursor ?? undefined;
    } while (cursor && orders.length < 300);
  };
  const item = (o) => {
    const ls = o.lessonSummary;
    const when = ls ? tr("orders.011", { starts: kstText(ls.startsAt), mode: ls.mode === "offline" ? tr("orders.009") : tr("orders.010") }) : tr("orders.012", { created: dateText(o.createdAt) });
    return html`<a class="ord" href="/orders/${o.id}"><span>${raw(statusChip(o.status, "buyer", o.service?.kind, awaitingAccept(o)))}</span>
      <span><b>${o.service?.title ?? tr("orders.015")}</b><small>${teacherName(o.service?.expertDisplayName)} · ${when}</small></span>
      <span class="due">${won(o.amountKrw)}</span><span class="chev"></span></a>`;
  };
  const draw = () => {
    const pick = TYPE_TABS.find((t) => t[0] === tab) ?? TYPE_TABS[0];
    const show = orders.filter(pick[2]);
    const ing = show.filter((o) => !PAST.includes(o.status));
    const past = show.filter((o) => PAST.includes(o.status));
    return html`<div class="tabs" role="tablist">${TYPE_TABS.map((t) => html`<button type="button" data-tab="${t[0]}" class="${t[0] === tab ? "on" : ""}">${t[1]}<em>${orders.filter(t[2]).length}</em></button>`)}</div>
      <div style="padding-bottom:80px">${show.length
        ? html`<h3 class="grp">${tr("orders.002")} <small>${ing.length}</small></h3>${ing.length ? ing.map(item) : html`<p class="sub">${tr("orders.024")}</p>`}
          <h3 class="grp" style="margin-top:24px">${tr("orders.026")} <small>${past.length}</small></h3>${past.length ? past.map(item) : html`<p class="sub">${tr("orders.025")}</p>`}`
        : state.empty(tr("orders.027"), tr("orders.028"), html`<a class="b" href="/">${tr("orders.020")}</a>`)}</div>`;
  };
  await view(listEl, load, draw);
  listEl.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (!t) return;
    tab = t.dataset.tab;
    history.replaceState(null, "", `/orders?tab=${tab}`);
    listEl.innerHTML = String(draw());
  });
}

export async function orderPage(el, { params }) {
  const reload = () => orderPage(el, { params });
  const data = await view(
    el,
    async () => {
      const { order } = await api.order(params.id);
      const subs = ["paid", "waiting_submission"].includes(order.status) || ["lesson", "note"].includes(order.service?.kind)
        ? []
        : ((await api.submissions(order.id)).submissions ?? []);
      // 같은 곡 다시 신청(선생님이 할인을 켜 두었을 때만 서버가 금액을 준다)
      const repeat = order.myRole === "buyer" && order.deliveredAt && ["feedback_completed", "completed"].includes(order.status)
        ? await api.repeatOffer(order.id).then((r) => r.offer).catch(() => null)
        : null;
      return { order, subs, repeat };
    },
    ({ order: o, subs, repeat }) => {
      const role = o.myRole;
      window.dispatchEvent(new CustomEvent("lessonlink:role", { detail: { role, lesson: o.service?.kind === "lesson" } }));
      const STEPS = o.service?.kind === "lesson" ? LESSON_STEPS : o.service?.kind === "note" ? NOTE_STEPS : ORDER_STEPS;
      let idx = STEPS.reduce((n, s, i) => (s[1].includes(o.status) ? i : n), -1);
      // 먼저 결제한 레슨: 결제(1) → 선생님 확정(2) → 레슨 완료(3)
      if (o.service?.kind === "lesson" && o.status === "scheduled") idx = awaitingAccept(o) ? 1 : 2;
      const lesson = o.service?.kind === "lesson";
      const back = lesson
        ? html`<a class="back" href="/lessons${role === "expert" ? "?as=expert" : ""}">${role === "expert" ? tr("orders.029") : tr("orders.030")}</a>`
        : role === "expert" ? html`<a class="back" href="/pro/requests">${tr("orders.031")}</a>` : html`<a class="back" href="/orders">${tr("orders.032")}</a>`;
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
          ${o.service?.kind === "note" ? html`<div class="pn"><h3>${tr("orders.046")}</h3>${["paid", "completed"].includes(o.status) ? html`<a class="b dk" href="/notes/${o.noteId}">${tr("orders.044")}</a>` : html`<p class="sub">${tr("orders.045")}</p>`}</div>` : ""}
          ${o.service?.kind === "lesson" || o.service?.kind === "note" ? "" : html`<div class="pn"><h3>${tr("orders.057")} <small>${MEDIA_TYPE[o.service?.mediaType] ?? ""}</small></h3>${
            subs.length
              ? html`<div>${subs.map(
                  (s) => html`<a class="up" href="/submissions/${s.id}" style="text-decoration:none"><div class="gr"><b>${tr("orders.052", { seq: s.seq, fileType: MEDIA_TYPE[s.media.fileType] ?? s.media.fileType })}</b>
                    <small>${s.youtube ? tr("orders.047") : bytesText(s.media.fileSize)} · ${dateText(s.createdAt, true)}${s.media.expired ? tr("orders.048") : ""}</small>${s.piece?.title ? html`<small>${[s.piece.composer, s.piece.title, s.piece.movement].filter(Boolean).join(" · ")}${s.anonymous ? tr("orders.049") : ""}${s.wantScores ? tr("orders.050") : ""}</small>` : ""}${s.note ? html`<small style="white-space:pre-line">${tr("orders.051", { note: s.note })}</small>` : ""}</div><span class="chev"></span></a>`,
                )}</div>`
              : html`<p class="sub">${o.myRole === "expert" && !o.reviewStartedAt && ["submitted", "revision_requested"].includes(o.status) ? tr("orders.053") : o.status === "waiting_submission" ? tr("orders.054") : o.status === "pending_payment" ? tr("orders.055") : tr("orders.056")}</p>`
          }</div>`}
          ${fixPanel(o)}
          ${repeatPanel(o, repeat)}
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
  const o = data.order;
  if (o.lesson) renderMaterials(el.querySelector("#mats"), o);
  if (o.noResponse && o.myRole !== "expert") renderSimilar(el.querySelector("#similar .sim-list"), o);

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
        if (!(await confirmDialog({ title: tr("orders.087"), body: tr("orders.088"), ok: tr("orders.089") }))) return;
        await api.completeOrder(o.id);
        toast(tr("orders.090"));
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
        const v = await confirmDialog({ title: tr("orders.108"), body: tr("orders.109"), fields: [{ key: "note", label: tr("orders.110"), type: "textarea" }], ok: tr("orders.111") });
        if (!v) return;
        await api.fixEscalate(o.id, v.note?.trim() || undefined);
        toast(tr("orders.112"));
        reload();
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

/**
 * 상태 기록: 주문 상태 + 마감 연장 · 레슨 시간 변경(QA L-5). 결제 직후 거쳐 가는 내부 상태(결제 완료 → 자료 올리기 전)는
 * 바로 다음 단계로 넘어갔으면 숨긴다(QA L-6). 최신이 위.
 */
function timeline(o, role) {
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

function actions(o, subs) {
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
  const askBtn = o.question ? "" : html`<button type="button" class="b w" data-act="ask">${tr("orders.159")}</button>`;
  switch (o.status) {
    case "pending_payment":
      // 코멘트는 영상을 먼저 올려야 금액이 정해진다
      if ((o.service?.kind ?? "crit") === "crit" && !subs.length) {
        return html`<a class="b dk w" href="/orders/${o.id}/submit">${tr("orders.206", { mediaType: MEDIA_TYPE[o.service?.mediaType] ?? tr("orders.205") })}</a><p class="note">${tr("orders.207")}</p><button type="button" class="b rd w" data-act="cancel">${tr("orders.073")}</button>`;
      }
      if ((o.service?.kind ?? "crit") === "crit") {
        return html`<button type="button" class="b dk w" data-act="pay">${tr("orders.208", { amount: won(o.amountKrw) })}</button><a class="b w" href="/orders/${o.id}/submit">${tr("orders.209")}</a><p class="note">${tr("orders.210")}</p><button type="button" class="b rd w" data-act="cancel">${tr("orders.073")}</button>`;
      }
      return html`<button type="button" class="b dk w" data-act="pay">${tr("orders.208", { amount: won(o.amountKrw) })}</button><button type="button" class="b rd w" data-act="cancel">${tr("orders.073")}</button>`;
    case "waiting_submission":
      return html`<a class="b dk w" href="/orders/${o.id}/submit">${tr("orders.211")}</a><p class="note">${tr("orders.212")}</p><button type="button" class="b w" data-act="refund">${tr("orders.181")}</button>`;
    case "revision_requested":
      return html`<p class="note">${tr("orders.213")}${fixReason(o) ? ` — “${fixReason(o).replace(/[.。]\s*$/, "")}”` : ""}${tr("orders.214")}</p><a class="b dk w" href="/orders/${o.id}/submit">${tr("orders.215")}</a>${view}`;
    case "submitted":
      return html`<p class="note">${tr("orders.216")}</p><button type="button" class="b w" data-act="refund">${tr("orders.181")}</button>`;
    case "in_review":
      return html`<p class="note">${tr("orders.217")}</p>`;
    case "feedback_completed":
      // 보완 요청이 답을 기다리는 동안은 확정 · 신고 대신 기다림 안내
      if (o.fixRequest?.status === "waiting") return html`${view}<p class="note">${tr("orders.218")}</p>`;
      return html`${view}<button type="button" class="b dk w" data-act="complete">${tr("orders.087")}</button>${askBtn}<button type="button" class="b w" data-act="issue">${tr("orders.176")}</button>`;
    case "completed":
      return html`${view}${o.review ? "" : html`<button type="button" class="b dk w" data-act="review">${tr("orders.168")}</button>`}${askBtn}`;
    case "refunded":
    case "refund_requested":
    case "cancelled":
      return html`<p class="note">${tr("orders.219")}</p>`;
    default:
      return view || html`<p class="note">—</p>`;
  }
}

/** 무응답으로 환불된 주문: 같은 분야의 다른 선생님 추천(회의 2026-12-10) */
async function renderSimilar(box, o) {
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
const REVISION_PRESETS = [
  [tr("orders.222"), tr("orders.223")],
  [tr("orders.224"), tr("orders.225")],
  [tr("orders.226"), tr("orders.227")],
  [tr("orders.228"), tr("orders.229")],
  [tr("orders.230"), tr("orders.231")],
  [tr("orders.232"), tr("orders.233")],
];

// 학생 코멘트 보완 요청 사유(서버 reason_code와 같다)
const FIX_REASONS = [
  ["position", tr("orders.234")],
  ["answer", tr("orders.235")],
  ["marking", tr("orders.236")],
  ["other", tr("orders.237")],
];
const FIX_REASON = Object.fromEntries(FIX_REASONS.map(([k, v]) => [k, k === "other" ? tr("orders.238") : v]));

const extendLen = (h) => (h % 24 === 0 ? (h === 24 ? tr("orders.239") : tr("orders.240", { h: h / 24 })) : tr("orders.241", { h: h }));

/** 마감 미루기(선생님): 미룰 수 있으면 버튼, 이미 미뤘으면 안내 */
function deadlineBox(o) {
  if (o.deadlineExtendHours) {
    return html`<button type="button" class="b w" data-act="extend">${tr("orders.242", { deadlineExtendHours: extendLen(o.deadlineExtendHours) })}</button><p class="note">${tr("orders.243")}</p>`;
  }
  if (o.deadlineExtendedAt) return html`<p class="note">${tr("orders.245")}${o.dueAt ? ` ${tr("orders.244", { due: dateText(o.dueAt, true) })}` : ""} ${tr("orders.246")}</p>`;
  return "";
}

/** 학생 → 선생님 코멘트 보완 요청 상자(웹 v4 #20 #26) */
function fixPanel(o) {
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
function repeatPanel(o, offer) {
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
function followUp(o) {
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
function lessonPanel(o) {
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
