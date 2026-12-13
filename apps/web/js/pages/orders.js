// 내 코멘트(주문) 목록 · 주문 상세. 상세는 수강생 · 선생님 모두 쓴다(서버가 myRole을 알려 준다).
import { api } from "../api.js";
import { startPayment } from "../pay-flow.js";
import { uploadOne } from "../upload.js";
import { cancelReasonDialog, entryDialog, KST_NOTE, kstText, pickTimeDialog, renderMaterials } from "../lesson-ui.js";
import { go } from "../router.js";
import { ACTIVE, DONE, LESSON_STEPS, MEDIA_TYPE, NOTE_STEPS, ORDER_STEPS, ORDER_STATUS, awaitingAccept, statusChip, teacherName } from "../labels.js";
import { busy, bytesText, confirmDialog, dateText, esc, html, raw, state, toast, view, won } from "../shared/ui.js";

const TABS = [
  ["all", "전체", () => true],
  ["ing", "진행 중", (o) => ACTIVE.includes(o.status)],
  ["done", "도착", (o) => DONE.includes(o.status)],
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
  const doneLabel = kind === "lesson" ? "지난 레슨" : role === "expert" ? "보낸 코멘트" : "도착";
  const draw = () => {
    const pick = TABS.find((t) => t[0] === tab) ?? TABS[0];
    const show = orders.filter(pick[2]);
    return html`<div class="tabs" role="tablist">${TABS.map(
      (t) => html`<button type="button" data-tab="${t[0]}" class="${t[0] === tab ? "on" : ""}">${t[0] === "done" ? doneLabel : t[1]}<em>${orders.filter(t[2]).length}</em></button>`,
    )}</div><div style="padding-bottom:80px">${
      show.length
        ? show.map((o) => {
            const ls = o.lessonSummary;
            const who = role === "expert" ? (ls ? (ls.buyerName ? `${ls.buyerName} 님` : "수강생") : "수강생 요청") : `${teacherName(o.service?.expertDisplayName)}`;
            const when = ls ? `${kstText(ls.startsAt)} ${ls.mode === "offline" ? "대면" : "온라인"} 레슨` : `${dateText(o.createdAt)} 신청`;
            const flag = role === "expert" ? (o.fixRequestOpen ? html` <span class="chip">보완 요청 도착</span>` : o.resubmittedAfterRevision ? html` <span class="chip">보완 도착</span>` : "") : "";
            return html`<a class="ord" href="/orders/${o.id}"><span>${raw(statusChip(o.status, role, o.service?.kind, awaitingAccept(o)))}</span>
              <span><b>${o.service?.title ?? "코멘트"}</b>${flag}<small>${who} · ${ls ? "" : `${o.service?.category?.name ?? ""} · `}${when}</small></span>
              <span class="due">${won(o.amountKrw)}</span><span class="chev"></span></a>`;
          })
        : state.empty(
            role === "expert" ? "이 상태의 요청이 없어요" : "여기에는 아직 신청이 없어요",
            role === "expert" ? "" : kind === "lesson" ? "선생님 프로필에서 1:1 레슨을 요청해 보세요." : "선생님을 골라 연주와 악보를 보내 보세요.",
            role === "expert" ? "" : html`<a class="b" href="/">선생님 찾기</a>`,
          )
    }${cursor ? html`<p style="text-align:center;margin-top:16px"><button type="button" class="b" data-more>더 보기</button></p>` : ""}</div>`;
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
  ["all", "전체", () => true],
  ["comment", "코멘트", (o) => (o.service?.kind ?? "crit") === "crit"],
  ["online", "온라인", (o) => o.service?.kind === "lesson" && o.lessonSummary?.mode === "online"],
  ["offline", "대면", (o) => o.service?.kind === "lesson" && o.lessonSummary?.mode === "offline"],
];
const PAST = ["feedback_completed", "completed", "cancelled", "refunded"];

export async function ordersPage(el, { query }) {
  let tab = TYPE_TABS.some((t) => t[0] === query.tab) ? query.tab : "all";
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>내 수업</h1><p>코멘트 · 온라인 · 대면 레슨을 한곳에서 봐요.</p></div><div id="list"></div></div>`);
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
    const when = ls ? `${kstText(ls.startsAt)} ${ls.mode === "offline" ? "대면" : "온라인"} 레슨` : `${dateText(o.createdAt)} 신청`;
    return html`<a class="ord" href="/orders/${o.id}"><span>${raw(statusChip(o.status, "buyer", o.service?.kind, awaitingAccept(o)))}</span>
      <span><b>${o.service?.title ?? "코멘트"}</b><small>${teacherName(o.service?.expertDisplayName)} · ${when}</small></span>
      <span class="due">${won(o.amountKrw)}</span><span class="chev"></span></a>`;
  };
  const draw = () => {
    const pick = TYPE_TABS.find((t) => t[0] === tab) ?? TYPE_TABS[0];
    const show = orders.filter(pick[2]);
    const ing = show.filter((o) => !PAST.includes(o.status));
    const past = show.filter((o) => PAST.includes(o.status));
    return html`<div class="tabs" role="tablist">${TYPE_TABS.map((t) => html`<button type="button" data-tab="${t[0]}" class="${t[0] === tab ? "on" : ""}">${t[1]}<em>${orders.filter(t[2]).length}</em></button>`)}</div>
      <div style="padding-bottom:80px">${show.length
        ? html`<h3 class="grp">진행 중 <small>${ing.length}</small></h3>${ing.length ? ing.map(item) : html`<p class="sub">진행 중인 수업이 없어요.</p>`}
          <h3 class="grp" style="margin-top:24px">지난 내역 <small>${past.length}</small></h3>${past.length ? past.map(item) : html`<p class="sub">지난 내역이 없어요.</p>`}`
        : state.empty("아직 신청한 수업이 없어요", "선생님 프로필에서 코멘트나 레슨을 신청해 보세요.", html`<a class="b" href="/">선생님 찾기</a>`)}</div>`;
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
        ? html`<a class="back" href="/lessons${role === "expert" ? "?as=expert" : ""}">${role === "expert" ? "받은 레슨 요청" : "레슨"}</a>`
        : role === "expert" ? html`<a class="back" href="/pro/requests">받은 요청</a>` : html`<a class="back" href="/orders">내 코멘트</a>`;
      return html`<div class="wrap"><div class="pgh">${back}<div>${raw(statusChip(o.status, role, o.service?.kind, awaitingAccept(o)))}</div>
        <h1>${o.service?.title ?? "코멘트"}</h1>
        <p>${role === "expert" ? "수강생 요청" : `${teacherName(o.service?.expertDisplayName)}`} · ${o.service?.category?.name ?? ""} · ${dateText(o.createdAt)} 신청</p></div>
        <div class="cols af"><div>
          ${o.status === "cancelled" ? html`<div class="alert gd" style="margin-bottom:16px"><b>취소된 신청이에요</b></div>` : ""}
          ${o.status === "refunded" ? html`<div class="alert gd" style="margin-bottom:16px"><b>환불된 신청이에요</b><p style="margin-top:4px">${won(o.amountKrw)}${o.refundedAt ? ` · ${dateText(o.refundedAt, true)}` : ""}. 카드사에 따라 며칠 걸릴 수 있어요.</p></div>` : ""}
          ${o.noResponse && role !== "expert" ? html`<div class="pn" id="similar"><h3>비슷한 선생님 <small>${o.service?.category?.name ?? ""}</small></h3><p class="sub">${o.noResponse === "accept" ? "선생님이 기한 안에 수락하지 않아 전액 환불했어요." : "선생님이 마감 안에 코멘트를 보내지 못해 전액 환불했어요."} 같은 분야의 다른 선생님께 다시 신청해 보세요.</p><div class="sim-list"></div></div>` : ""}
          ${o.status === "refund_requested" ? html`<div class="alert" style="margin-bottom:16px"><b>환불을 처리하고 있어요</b><p style="margin-top:4px">결제사 취소가 끝나면 환불 완료로 바뀌어요.</p></div>` : ""}
          <div class="pn"><h3>진행 상태</h3><div class="steps">${STEPS.map((s, i) => html`<div class="${i <= idx ? "on" : ""}${i === idx ? " cur" : ""}">${s[0]}</div>`)}</div></div>
          ${o.lesson ? lessonPanel(o) : ""}
          ${o.lesson ? html`<div class="pn"><h3>미리 볼 자료 <small>악보 · 영상 · 메모 · 유튜브</small></h3><div id="mats"></div></div>` : ""}
          ${o.service?.kind === "note" ? html`<div class="pn"><h3>코멘트 노트</h3>${["paid", "completed"].includes(o.status) ? html`<a class="b dk" href="/notes/${o.noteId}">노트 보기</a>` : html`<p class="sub">결제하면 바로 모든 쪽이 열려요.</p>`}</div>` : ""}
          ${o.service?.kind === "lesson" || o.service?.kind === "note" ? "" : html`<div class="pn"><h3>올린 자료 <small>${MEDIA_TYPE[o.service?.mediaType] ?? ""}</small></h3>${
            subs.length
              ? html`<div>${subs.map(
                  (s) => html`<a class="up" href="/submissions/${s.id}" style="text-decoration:none"><div class="gr"><b>${s.seq}번째 제출 · ${MEDIA_TYPE[s.media.fileType] ?? s.media.fileType}</b>
                    <small>${s.youtube ? "유튜브 링크" : bytesText(s.media.fileSize)} · ${dateText(s.createdAt, true)}${s.media.expired ? " · 보관 기간이 지나 원본은 볼 수 없어요" : ""}</small>${s.piece?.title ? html`<small>${[s.piece.composer, s.piece.title, s.piece.movement].filter(Boolean).join(" · ")}${s.anonymous ? " · 익명" : ""}${s.wantScores ? " · 점수 요청" : ""}</small>` : ""}${s.note ? html`<small style="white-space:pre-line">질문: ${s.note}</small>` : ""}</div><span class="chev"></span></a>`,
                )}</div>`
              : html`<p class="sub">${o.myRole === "expert" && !o.reviewStartedAt && ["submitted", "revision_requested"].includes(o.status) ? "수락하면 수강생이 올린 영상 · 악보를 볼 수 있어요." : o.status === "waiting_submission" ? "아직 올린 자료가 없어요." : o.status === "pending_payment" ? "자료를 먼저 올리면 금액이 정해지고 결제할 수 있어요." : "올린 자료가 없어요."}</p>`
          }</div>`}
          ${fixPanel(o)}
          ${repeatPanel(o, repeat)}
          ${followUp(o)}
          <div class="pn"><h3>상태 기록</h3><div class="tl">${timeline(o, role).map(
            (h) => html`<div><b>${h.label}</b><small>${dateText(h.at, true)}${h.byMe ? " · 내가 함" : ""}${h.reason ? ` · ${h.reason}` : ""}</small></div>`,
          )}</div></div>
        </div><aside class="stick"><div class="pn">
          <dl class="kv"><dt>주문번호</dt><dd style="font-size:12px">${o.id.slice(0, 8)}</dd>${o.discountKrw ? html`<dt>정가</dt><dd>${won(o.service?.priceKrw ?? o.amountKrw + o.discountKrw)}</dd><dt>같은 곡 할인</dt><dd>−${won(o.discountKrw)}</dd>` : ""}${o.service?.length?.extraKrw ? html`<dt>기본 (${o.service.length.includedMin}분까지)</dt><dd>${won(o.service.priceKrw)}</dd><dt>길이 추가 ${o.service.length.extraMin}분</dt><dd>+${won(o.service.length.extraKrw)}</dd>` : ""}${o.service?.length ? html`<dt>올린 길이</dt><dd>${Math.floor(o.service.length.durationSec / 60)}분 ${o.service.length.durationSec % 60}초</dd>` : ""}<dt>결제 금액</dt><dd>${won(o.amountKrw)}</dd>${o.dueAt ? html`<dt>${o.status === "submitted" ? "수락 기한" : "완료 마감"}</dt><dd>${dateText(o.dueAt, true)}</dd>` : ""}${o.paidAt ? html`<dt>결제</dt><dd>${dateText(o.paidAt, true)}</dd>` : ""}</dl>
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
        const v = await confirmDialog({ title: "신청 취소", body: "결제 전이라 바로 취소돼요.", fields: [{ key: "reason", label: "취소 사유(선택)", type: "textarea" }], ok: "취소하기", danger: true });
        if (!v) return;
        await api.cancelOrder(o.id, v.reason || undefined);
        toast("신청을 취소했어요");
        reload();
      },
      start: async () => {
        if (!(await confirmDialog({ title: "요청 수락하기", body: "수락하면 이때부터 정해진 기간 안에 코멘트를 보내야 해요. 수락한 뒤에는 수강생이 직접 취소할 수 없어요.", ok: "수락하기" }))) return;
        await api.startReview(o.id);
        toast("수락했어요. 완료 마감 안에 코멘트를 보내 주세요.");
        reload();
      },
      finish: async () => {
        // 코멘트가 없으면 확인 창 전에 바로 알린다(QA L-11)
        const last = data.subs?.[data.subs.length - 1];
        if (last) {
          const { comments } = await api.comments(last.id).catch(() => ({ comments: null }));
          if (comments && !comments.length) return toast("코멘트를 하나 이상 남겨 주세요.");
        }
        if (!(await confirmDialog({ title: "작성 완료하고 보내기", body: "수강생에게 코멘트가 도착했다고 알려요. 보낸 뒤에는 수강생이 보완을 요청했을 때만 고칠 수 있어요.", ok: "보내기" }))) return;
        await api.finishReview(o.id);
        toast("코멘트를 보냈어요");
        reload();
      },
      complete: async () => {
        if (!(await confirmDialog({ title: "확정하기", body: "확정하면 선생님에게 정산돼요.", ok: "확정" }))) return;
        await api.completeOrder(o.id);
        toast("확정했어요");
        reload();
      },
      fix: async () => {
        const v = await confirmDialog({
          title: "자료 보완 요청",
          body: "수강생이 다시 올릴 때까지 마감이 멈추고, 다시 올리면 마감 기한이 이어져요.",
          fields: [
            { key: "preset", label: "자주 쓰는 사유", type: "select", value: "", options: [["", "직접 쓰기"], ...REVISION_PRESETS.map((p, i) => [String(i), p[0]])] },
            { key: "reason", label: "무엇을 보완하면 될까요? (자주 쓰는 사유를 고르면 비워 둬도 돼요)", type: "textarea" },
          ],
          ok: "보완 요청 보내기",
        });
        if (!v) return;
        const reason = v.reason?.trim() || (v.preset !== "" ? REVISION_PRESETS[Number(v.preset)][1] : "");
        if (!reason) return toast("보완할 내용을 적어 주세요");
        await api.requestFix(o.id, reason);
        toast("보완을 요청했어요");
        reload();
      },
      extend: async () => {
        if (!(await confirmDialog({ title: "마감 미루기", body: `마감을 ${extendLen(o.deadlineExtendHours)} 미뤄요. 주문마다 정해진 횟수만 미룰 수 있고, 수강생에게도 알려 드려요.`, ok: "미루기" }))) return;
        await api.extendDeadline(o.id);
        toast("마감을 미뤘어요");
        reload();
      },
      fixreq: async () => {
        const v = await confirmDialog({
          title: "코멘트 보완 요청",
          body: "선생님이 기한 안에 코멘트를 고치거나 답해 드려요. 그동안 자동 확정이 멈춰요.",
          fields: [
            { key: "reasonCode", label: "어떤 점이 이상한가요?", type: "select", value: "position", options: FIX_REASONS },
            { key: "body", label: "자세히 적어 주세요 (기타는 꼭 적어 주세요)", type: "textarea" },
          ],
          ok: "보완 요청 보내기",
        });
        if (!v) return;
        if (v.reasonCode === "other" && !v.body?.trim()) return toast("기타를 고르면 내용을 적어 주세요");
        await api.fixRequest(o.id, { reasonCode: v.reasonCode, ...(v.body?.trim() ? { body: v.body.trim() } : {}) });
        toast("보완을 요청했어요");
        reload();
      },
      fixescalate: async () => {
        const v = await confirmDialog({ title: "운영팀에 확인 요청", body: "선생님 답에 동의하지 않거나 답이 없으면 운영팀이 확인해요. 확인하는 동안 자동 확정이 멈춰요.", fields: [{ key: "note", label: "어떤 점이 아직 맞지 않나요? (선택)", type: "textarea" }], ok: "운영팀에 보내기" });
        if (!v) return;
        await api.fixEscalate(o.id, v.note?.trim() || undefined);
        toast("운영팀에 보냈어요");
        reload();
      },
      fixreply: async () => {
        const v = await confirmDialog({ title: "답장 보내기", body: "학생이 답장에 동의하지 않으면 운영팀이 확인해요.", fields: [{ key: "body", label: "답장", type: "textarea", required: true }], ok: "답장 보내기" });
        if (!v) return;
        await api.fixReply(o.id, v.body.trim());
        toast("답장을 보냈어요");
        reload();
      },
      fixresend: async () => {
        if (!(await confirmDialog({ title: "고친 코멘트 다시 보내기", body: "‘자료 보고 코멘트 쓰기’에서 코멘트를 고친 뒤 보내 주세요. 보내면 학생에게 알림이 가요.", ok: "다시 보내기" }))) return;
        await api.fixResend(o.id);
        toast("고친 코멘트를 다시 보냈어요");
        reload();
      },
      lconfirm: async () => {
        if (!(await confirmDialog({ title: "레슨 확정", body: "확정하면 수강생에게 결제 안내가 가요.", ok: "확정" }))) return;
        await api.confirmLesson(o.id);
        toast("레슨을 확정했어요");
        reload();
      },
      lreject: async () => {
        const v = await confirmDialog({ title: "예약 거절", body: "다른 시간이 괜찮다면 사유에 적어 주세요.", fields: [{ key: "reason", label: "사유", type: "textarea", required: true }], ok: "거절하기", danger: true });
        if (!v) return;
        await api.rejectLesson(o.id, v.reason.trim());
        toast("예약을 거절했어요");
        reload();
      },
      ldone: async () => {
        if (!(await confirmDialog({ title: "레슨 완료", body: "완료하면 정산이 확정돼요.", ok: "완료" }))) return;
        await api.completeLesson(o.id);
        toast("레슨을 완료했어요");
        reload();
      },
      lcancel: async () => {
        const v = await cancelReasonDialog(won(o.amountKrw));
        if (!v) return;
        await api.cancelOrder(o.id, v.reason, v.reasonCode);
        toast("레슨을 취소했어요. 환불은 카드사에 따라 3~5일 걸려요");
        reload();
      },
      lask: async () => {
        const v = await pickTimeDialog({
          title: "선생님께 시간 변경 부탁하기",
          body: "원하는 시간이 있으면 골라 주세요. 선생님이 받아 주면 시간이 바뀌어요.",
          expertId: o.expertId,
          serviceId: o.serviceId,
          optional: true,
          ok: "부탁 보내기",
          messageLabel: "선생님께 남길 말",
        });
        if (!v) return;
        await api.lessonChangeRequest(o.id, { ...(v.startsAt ? { startsAt: v.startsAt } : {}), ...(v.message ? { message: v.message } : {}) });
        toast("선생님께 시간 변경을 부탁했어요");
        reload();
      },
      lpropose: async () => {
        const v = await pickTimeDialog({ title: "시간 변경 제안", body: "내 가능 시간 중에서 골라 주세요. 수강생이 받아들이면 시간이 바뀌고, 거절하면 원래 시간 그대로예요.", expertId: o.expertId, serviceId: o.serviceId, ok: "제안 보내기" });
        if (!v) return;
        await api.lessonChangeRequest(o.id, { startsAt: v.startsAt, ...(v.message ? { message: v.message } : {}) });
        toast("수강생에게 새 시간을 제안했어요");
        reload();
      },
      laccept: async () => {
        let startsAt;
        if (o.myRole === "expert" && !req?.proposedStartsAt) {
          const v = await pickTimeDialog({ title: "새 레슨 시간", body: "수강생이 부탁한 대로 바꿀 시간을 내 가능 시간 중에서 골라 주세요.", expertId: o.expertId, serviceId: o.serviceId, ok: "이 시간으로 바꾸기", messageLabel: "남길 말(선택)" });
          if (!v) return;
          startsAt = v.startsAt;
        } else if (!(await confirmDialog({ title: "시간 바꾸기", body: `레슨을 ${esc(kstText(req.proposedStartsAt))}(한국 시간)로 바꿀까요?`, ok: "바꾸기" }))) return;
        await api.respondLessonChange(o.id, { accept: true, ...(startsAt ? { startsAt } : {}) });
        toast("레슨 시간을 바꿨어요");
        reload();
      },
      ldecline: async () => {
        if (!(await confirmDialog({ title: "거절하기", body: "원래 시간 그대로 레슨해요.", ok: "거절", danger: true }))) return;
        await api.respondLessonChange(o.id, { accept: false });
        toast("거절했어요");
        reload();
      },
      lxcancel: async () => {
        const v = await confirmDialog({
          title: "선생님 사정으로 취소",
          body: o.status === "scheduled" ? `수강생에게 ${won(o.amountKrw)} 전액 환불돼요. 수강생에게 알림이 가요.` : "결제 전 예약이라 바로 취소돼요. 수강생에게 알림이 가요.",
          fields: [{ key: "reason", label: "수강생에게 전할 이유", type: "textarea", required: true }],
          ok: "취소하기",
          danger: true,
        });
        if (!v) return;
        await api.expertCancelLesson(o.id, v.reason.trim());
        toast("레슨을 취소했어요");
        reload();
      },
      enter: async () => {
        if (!(await entryDialog(o.lesson?.room?.opensAt ? Math.round((Date.parse(o.lesson.startsAt) - Date.parse(o.lesson.room.opensAt)) / 60000) : null))) return;
        go(`/orders/${o.id}/room`);
      },
      ask: async () => {
        const v = await confirmDialog({ title: "추가 질문하기", body: "코멘트에 대해 한 번 더 물어볼 수 있어요. 질문은 한 번만 할 수 있어요.", fields: [{ key: "q", label: "질문", type: "textarea", required: true }], ok: "보내기" });
        if (!v) return;
        await api.askFollowUp(o.id, v.q.trim());
        toast("질문을 보냈어요. 답이 오면 알려 드려요");
        reload();
      },
      answer: async () => {
        const v = await confirmDialog({ title: "추가 질문에 답하기", body: esc(o.question?.question ?? ""), fields: [{ key: "a", label: "답변", type: "textarea", required: true }, { key: "img", label: "필기 이미지(선택)", type: "file", accept: "image/jpeg,image/png,image/webp" }], ok: "답 보내기", validate: async (v) => {
          const f = v.img?.[0];
          const fileId = f ? await uploadOne(f, undefined, undefined, "feedback_page") : undefined;
          await api.answerFollowUp(o.id, v.a.trim(), fileId);
          return null;
        } });
        if (!v) return;
        toast("답변을 보냈어요");
        reload();
      },
      review: async () => {
        const v = await confirmDialog({
          title: "리뷰 쓰기",
          body: "선생님 프로필에 이름 일부를 가리고 보여요.",
          fields: [
            { key: "stars", label: "별점", type: "select", value: "5", options: [["5", "★★★★★ 5"], ["4", "★★★★ 4"], ["3", "★★★ 3"], ["2", "★★ 2"], ["1", "★ 1"]] },
            { key: "tags", label: "태그(쉼표로 구분, 선택)", placeholder: "꼼꼼해요, 바로 써먹어요" },
            { key: "body", label: "후기(선택)", type: "textarea" },
          ],
          ok: "올리기",
        });
        if (!v) return;
        const tags = (v.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 8);
        await api.review(o.id, { stars: Number(v.stars), tags, ...(v.body?.trim() ? { body: v.body.trim() } : {}) });
        toast("리뷰를 올렸어요. 고마워요!");
        reload();
      },
      issue: async () => {
        const v = await confirmDialog({ title: "코멘트에 문제가 있어요", body: "운영팀이 확인하는 동안 자동 확정이 멈춰요.", fields: [{ key: "reason", label: "어떤 문제인가요?", type: "textarea", required: true }], ok: "알리기", danger: true });
        if (!v) return;
        await api.reportFeedback(o.id, v.reason.trim());
        toast("운영팀에 알렸어요");
        reload();
      },
      refund: async () => {
        const v = await confirmDialog({ title: "취소하고 환불받기", body: `${o.status === "waiting_submission" ? "자료를 올리기 전" : "선생님이 수락하기 전"}이라 ${won(o.amountKrw)} 전액 환불돼요.`, fields: [{ key: "reason", label: "취소 사유(선택)", type: "textarea" }], ok: "취소 · 환불", danger: true });
        if (!v) return;
        await api.cancelOrder(o.id, v.reason || undefined);
        toast("취소했어요. 환불은 카드사에 따라 며칠 걸릴 수 있어요");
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
  if (o.deadlineExtendedAt) rows.push({ at: o.deadlineExtendedAt, label: `마감 연장${o.deadlineExtensionCount > 1 ? ` (${o.deadlineExtensionCount}번)` : ""}` });
  const RES = { accepted: "받아들임", declined: "거절", replaced: "새 요청으로 바뀜", expired: "답 기한 지남", cancelled: "취소됨" };
  for (const r of o.lesson?.changeRequests ?? []) {
    const who = r.requestedBy === "expert" ? "선생님" : "수강생";
    const what = r.requestedBy === "expert" ? "시간 변경 제안" : "시간 변경 부탁";
    rows.push({ at: r.createdAt, label: `${who} ${what}`, reason: r.proposedStartsAt ? `${kstText(r.proposedStartsAt)}로` : "" });
    if (r.respondedAt && RES[r.status]) rows.push({ at: r.respondedAt, label: `${what} ${RES[r.status]}` });
  }
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function actions(o, subs) {
  const latest = subs[subs.length - 1];
  const expertLabel = o.status === "in_review" || o.fixRequest?.status === "waiting" ? "자료 보고 코멘트 쓰기" : ["submitted", "revision_requested"].includes(o.status) ? "올린 자료 보기" : "보낸 코멘트 보기";
  const buyerLabel = ["feedback_completed", "completed"].includes(o.status) ? "코멘트 보기" : "올린 자료 보기";
  const view = latest ? html`<a class="b w" href="/submissions/${latest.id}">${o.myRole === "expert" ? expertLabel : buyerLabel}</a>` : "";
  if (o.service?.kind === "lesson") return lessonActions(o);
  if (o.myRole === "expert") {
    const ext = deadlineBox(o);
    if (o.status === "submitted") return html`<button type="button" class="b dk w" data-act="start">수락하기</button><p class="note">수락하면 올린 자료가 열려요. 수락 기한이 지나면 자동으로 취소 · 전액 환불돼요.</p>${ext}`;
    if (o.status === "in_review") return html`${view}<button type="button" class="b dk w" data-act="finish">작성 완료하고 보내기</button><p class="note">코멘트를 하나 이상 남겨야 보낼 수 있어요.</p><button type="button" class="b w" data-act="fix">자료 보완 요청</button>${ext}`;
    if (o.status === "revision_requested") return html`${view}<p class="note">수강생이 자료를 다시 올리면 마감 기한이 이어져요.</p>${ext}`;
    if (o.fixRequest?.status === "waiting") return html`${view}<p class="note">학생 보완 요청에 답해 주세요(왼쪽).</p>`;
    if (o.question && !o.question.answer) return html`${view}<button type="button" class="b dk w" data-act="answer">추가 질문에 답하기</button>`;
    return view || html`<p class="note">지금 할 일이 없어요.</p>`;
  }
  const askBtn = o.question ? "" : html`<button type="button" class="b w" data-act="ask">추가 질문하기</button>`;
  switch (o.status) {
    case "pending_payment":
      // 코멘트는 영상을 먼저 올려야 금액이 정해진다
      if ((o.service?.kind ?? "crit") === "crit" && !subs.length) {
        return html`<a class="b dk w" href="/orders/${o.id}/submit">${MEDIA_TYPE[o.service?.mediaType] ?? "자료"} 올리기</a><p class="note">올린 뒤 금액을 확인하고 결제해요. 선생님에게는 결제한 뒤에 전달돼요.</p><button type="button" class="b rd w" data-act="cancel">신청 취소</button>`;
      }
      if ((o.service?.kind ?? "crit") === "crit") {
        return html`<button type="button" class="b dk w" data-act="pay">${won(o.amountKrw)} 결제하기</button><a class="b w" href="/orders/${o.id}/submit">올린 자료 바꾸기</a><p class="note">결제하면 바로 선생님에게 전달돼요.</p><button type="button" class="b rd w" data-act="cancel">신청 취소</button>`;
      }
      return html`<button type="button" class="b dk w" data-act="pay">${won(o.amountKrw)} 결제하기</button><button type="button" class="b rd w" data-act="cancel">신청 취소</button>`;
    case "waiting_submission":
      return html`<a class="b dk w" href="/orders/${o.id}/submit">자료 올리기</a><p class="note">자료를 올리기 전이라 전액 환불로 취소할 수 있어요.</p><button type="button" class="b w" data-act="refund">취소하고 환불받기</button>`;
    case "revision_requested":
      return html`<p class="note">선생님이 자료 보완을 요청했어요${fixReason(o) ? ` — “${fixReason(o).replace(/[.。]\s*$/, "")}”` : ""}. 다시 올리면 이어서 봐 드려요.</p><a class="b dk w" href="/orders/${o.id}/submit">자료 다시 올리기</a>${view}`;
    case "submitted":
      return html`<p class="note">선생님이 수락하기 전이라 전액 환불로 취소할 수 있어요. 수락 기한이 지나면 자동으로 전액 환불돼요.</p><button type="button" class="b w" data-act="refund">취소하고 환불받기</button>`;
    case "in_review":
      return html`<p class="note">선생님이 작성하고 있어요. 도착하면 알림으로 알려 드려요.</p>`;
    case "feedback_completed":
      // 보완 요청이 답을 기다리는 동안은 확정 · 신고 대신 기다림 안내
      if (o.fixRequest?.status === "waiting") return html`${view}<p class="note">보완 요청을 보냈어요. 선생님 답을 기다리는 중이에요.</p>`;
      return html`${view}<button type="button" class="b dk w" data-act="complete">확정하기</button>${askBtn}<button type="button" class="b w" data-act="issue">코멘트에 문제가 있어요</button>`;
    case "completed":
      return html`${view}${o.review ? "" : html`<button type="button" class="b dk w" data-act="review">리뷰 쓰기</button>`}${askBtn}`;
    case "refunded":
    case "refund_requested":
    case "cancelled":
      return html`<p class="note">진행이 끝난 신청이에요.</p>`;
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
        (t) => html`<a class="up" href="/teachers/${t.id}" style="text-decoration:none"><div class="gr"><b>${teacherName(t.displayName, "이름 없음")}</b><small>${[t.teachingSchool, t.headline].filter(Boolean).join(" · ") || (t.categories ?? []).map((c) => c.name).join(" · ")}</small></div><span class="chev"></span></a>`,
      )}</div>`.toString()
    : html`<a class="b w" href="/">선생님 둘러보기</a>`.toString();
}

// 선생님 자료 보완 요청의 자주 쓰는 사유 [고르는 이름, 보낼 문구] (웹 v4 #15)
// 앱 v14 사유 칩: 끊김 / 소리 안 남 / 파일 안 열림 / 악보 빠짐 / 다른 곡 섞임 (+ 악보 흐림은 웹에서 쓰던 것 유지)
const REVISION_PRESETS = [
  ["소리가 많이 끊겨요", "영상 · 소리가 중간중간 끊겨서 연주를 이어서 듣기 어려워요. 다시 녹화해 올려 주세요."],
  ["소리가 안 나요", "올린 파일에서 소리가 들리지 않아요. 소리가 녹음됐는지 확인하고 다시 올려 주세요."],
  ["파일이 안 열려요", "올린 파일이 열리지 않아요. 다른 형식(mp4 · mp3 등)으로 다시 올려 주세요."],
  ["악보가 빠졌어요", "악보가 없어 필기를 해 드리기 어려워요. 악보 PDF나 사진을 함께 올려 주세요."],
  ["다른 곡이 섞였어요", "한 영상에 다른 곡이 함께 들어 있어요. 이번 곡만 담아 다시 올려 주세요."],
  ["악보가 잘 안 보여요", "악보가 흐리거나 일부가 잘려 있어요. 전체가 잘 보이게 다시 올려 주세요."],
];

// 학생 코멘트 보완 요청 사유(서버 reason_code와 같다)
const FIX_REASONS = [
  ["position", "코멘트 위치가 안 맞아요"],
  ["answer", "질문 답이 빠졌어요"],
  ["marking", "악보 표시가 잘 안 보여요"],
  ["other", "기타 (직접 쓰기)"],
];
const FIX_REASON = Object.fromEntries(FIX_REASONS.map(([k, v]) => [k, k === "other" ? "기타" : v]));

const extendLen = (h) => (h % 24 === 0 ? (h === 24 ? "하루" : `${h / 24}일`) : `${h}시간`);

/** 마감 미루기(선생님): 미룰 수 있으면 버튼, 이미 미뤘으면 안내 */
function deadlineBox(o) {
  if (o.deadlineExtendHours) {
    return html`<button type="button" class="b w" data-act="extend">마감 ${extendLen(o.deadlineExtendHours)} 미루기</button><p class="note">주문마다 정해진 횟수만 미룰 수 있어요 · 수강생에게도 알려 드려요.</p>`;
  }
  if (o.deadlineExtendedAt) return html`<p class="note">이미 마감을 미뤘어요${o.dueAt ? ` · 새 마감 ${dateText(o.dueAt, true)}` : ""} · 더 미룰 수 없어요.</p>`;
  return "";
}

/** 학생 → 선생님 코멘트 보완 요청 상자(웹 v4 #20 #26) */
function fixPanel(o) {
  const f = o.fixRequest;
  if (o.service?.kind === "lesson" || o.service?.kind === "note") return "";
  const head = f ? html`<p><span class="chip">${FIX_REASON[f.reasonCode] ?? f.reasonCode}</span> <small class="note">${dateText(f.createdAt, true)} 요청</small></p>${f.body ? html`<p class="quote" style="margin-top:8px;white-space:pre-line;font-size:15px">${f.body}</p>` : ""}` : "";
  const reply = f?.replyBody ? html`<div style="margin-top:12px"><b>선생님 답장</b><p style="white-space:pre-line;margin-top:4px">${f.replyBody}</p></div>` : "";
  const overdue = f?.status === "waiting" && f.respondBy && Date.parse(f.respondBy) < Date.now();
  if (o.myRole === "expert") {
    if (!f) return "";
    if (f.status === "waiting") {
      return html`<div class="pn"><h3>학생 보완 요청 도착 <small>${f.respondBy ? `${dateText(f.respondBy, true)}까지 답해 주세요` : ""}</small></h3>${head}
        <p class="note" style="margin-top:10px">코멘트를 고쳐서 다시 보내거나, 답장을 보내 주세요. 기한이 지나면 운영팀이 확인해요.</p>
        <div style="display:grid;gap:8px;margin-top:12px"><button type="button" class="b dk w" data-act="fixresend">코멘트 고쳐서 다시 보내기</button><button type="button" class="b w" data-act="fixreply">답장 보내기</button></div>
        <p class="note" style="margin-top:6px">학생이 답장에 동의하지 않으면 운영팀이 확인해요.</p></div>`;
    }
    return html`<div class="pn"><h3>학생 보완 요청</h3>${head}${reply}<p class="note" style="margin-top:10px">${FIX_STATUS_TEXT[f.status] ?? ""}${f.closedNote ? ` · ${f.closedNote}` : ""}</p></div>`;
  }
  if (f && (f.status !== "closed" || !o.fixRequestOpenUntil)) {
    const canEscalate = o.status === "feedback_completed" && (["resent", "replied"].includes(f.status) || overdue);
    return html`<div class="pn"><h3>${f.status === "waiting" ? "보완을 요청했어요" : "코멘트 보완 요청"}</h3>${head}${reply}
      <p class="note" style="margin-top:10px">${f.status === "waiting" ? (overdue ? "선생님 답이 아직 없어요. 운영팀에 확인을 요청할 수 있어요." : `선생님 답을 기다려요${f.respondBy ? ` · ${dateText(f.respondBy, true)}까지` : ""}`) : (FIX_STATUS_BUYER[f.status] ?? "")}${f.closedNote ? ` · ${f.closedNote}` : ""}</p>
      ${canEscalate ? html`<button type="button" class="b w" style="margin-top:10px" data-act="fixescalate">운영팀에 확인 요청</button><p class="note" style="margin-top:6px">답이 없거나 의견이 다르면 운영팀이 확인해요.</p>` : ""}</div>`;
  }
  if (o.fixRequestOpenUntil) {
    return html`<div class="pn"><h3>코멘트가 이상한가요?</h3><p class="sub">${dateText(o.fixRequestOpenUntil, true)}까지 보완을 요청할 수 있어요. 선생님이 기한 안에 고치거나 답해 드려요.</p>
      <button type="button" class="b w" style="margin-top:12px" data-act="fixreq">보완 요청하기</button><p class="note" style="margin-top:6px">답이 없거나 의견이 다르면 운영팀이 확인해요.</p></div>`;
  }
  return "";
}
const FIX_STATUS_TEXT = { resent: "고친 코멘트를 다시 보냈어요.", replied: "답장을 보냈어요.", escalated: "운영팀이 확인하고 있어요.", closed: "운영팀 확인을 마쳤어요." };
const FIX_STATUS_BUYER = { resent: "선생님이 코멘트를 고쳐 다시 보냈어요. 코멘트 보기에서 확인해 보세요.", replied: "선생님이 답장을 보냈어요.", escalated: "운영팀이 확인하고 있어요. 그동안 자동 확정이 멈춰요.", closed: "운영팀 확인을 마쳤어요." };

/** 같은 곡 다시 받기(선생님이 할인을 켜 두었을 때, 웹 v4 #21) */
function repeatPanel(o, offer) {
  if (!offer) return "";
  return html`<div class="pn"><h3>같은 곡 다시 받기 <small>선생님이 켜 둔 할인</small></h3>
    <p class="sub">연습한 뒤 같은 곡을 다시 올리면 <b>${offer.pct}% 할인</b>돼요 · 같은 선생님 · 같은 곡일 때만</p>
    <p style="margin-top:8px"><s class="note">${won(offer.priceKrw)}</s> <b>${won(offer.amountKrw)}</b></p>
    <a class="b w" style="margin-top:12px" href="/request/${offer.serviceId}?t=${o.expertId}&repeat=${o.id}">같은 곡 다시 신청</a></div>`;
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
    ? html`<div class="pn"><h3>추가 질문</h3><div class="tl"><div><b>Q. ${q.question}</b><small>${dateText(q.askedAt, true)}</small></div>${
        q.answer
          ? html`<div><b style="white-space:pre-line">A. ${q.answer}</b><small>${dateText(q.answeredAt, true)}</small>${q.answerFileId ? html`<p><button type="button" class="lnk" data-img="${q.answerFileId}" style="background:none;border:0;padding:0;color:var(--ink);text-decoration:underline">필기 이미지 보기</button></p>` : ""}</div>`
          : html`<div><small>${o.myRole === "expert" ? "답을 기다리고 있어요." : "선생님 답을 기다리고 있어요."}</small></div>`
      }</div></div>`
    : ""}${r
    ? html`<div class="pn"><h3>${o.myRole === "expert" ? "받은 리뷰" : "내 리뷰"}</h3><p><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)}</b> ${r.tags.map((t) => html`<span class="chip">${t}</span> `)}</p>${r.body ? html`<p class="quote" style="white-space:pre-line">${r.body}</p>` : ""}</div>`
    : ""}`;
}

/** 레슨 예약 정보(시간은 한국 시간) · 시간 변경 요청 · 취소 사유 */
const CANCEL_REASON = { schedule_changed: "일정이 바뀌었어요", other_teacher: "다른 선생님과 하기로 했어요", other: "기타", expert: "선생님 사정" };
const openChange = (o) => o.lesson?.changeRequests?.find((r) => r.status === "open") ?? null;
function lessonPanel(o) {
  const l = o.lesson;
  const req = openChange(o);
  const mine = req && req.requestedBy === o.myRole;
  return html`<div class="pn"><h3>레슨 예약</h3><dl class="kv"><dt>방식</dt><dd>${l.mode === "offline" ? "대면" : "온라인 · 앱 · 웹 안에서 화상"}</dd><dt>시간</dt><dd>${kstText(l.startsAt)} · ${l.durationMin}분</dd>
    ${l.location ? html`<dt>장소</dt><dd>${l.location}</dd>` : ""}${l.respondBy && (o.status === "awaiting_confirmation" || awaitingAccept(o)) ? html`<dt>${awaitingAccept(o) ? "수락 기한" : "답변 기한"}</dt><dd>${kstText(l.respondBy)}${awaitingAccept(o) ? " · 지나면 전액 환불" : ""}</dd>` : ""}
    ${["awaiting_confirmation", "pending_payment", "scheduled"].includes(o.status) && (l.lateAckAt || l.freeCancelUntil)
      ? html`<dt>무료 취소</dt><dd>${l.lateAckAt ? "없음(환불 불가 확인 후 예약)" : Date.parse(l.freeCancelUntil) > Date.now() ? `${kstText(l.freeCancelUntil)}까지` : "기한이 지났어요"}</dd>`
      : ""}
    ${l.lateAckAt ? html`<dt>환불 불가 확인</dt><dd>${dateText(l.lateAckAt, true)}</dd>` : ""}
    ${l.rejectReason ? html`<dt>거절 사유</dt><dd>${l.rejectReason}</dd>` : ""}
    ${l.cancelledBy ? html`<dt>취소</dt><dd>${l.cancelledBy === "expert" ? "선생님 사정" : l.cancelledBy === "buyer" ? "수강생" : "운영"}${l.cancelReasonCode && l.cancelReasonCode !== "expert" ? ` · ${CANCEL_REASON[l.cancelReasonCode]}` : ""}${l.cancelReasonText ? ` · ${l.cancelReasonText}` : ""}</dd>` : ""}</dl>
    <p class="note" style="margin-top:8px">${KST_NOTE}</p>
    ${l.buyerNote ? html`<p class="quote" style="margin-top:12px;white-space:pre-line">${l.buyerNote}</p>` : ""}
    ${req ? html`<div class="alert gd" id="chg" style="margin-top:14px"><b>${mine ? (o.myRole === "expert" ? "새 시간을 제안했어요" : "시간 변경을 부탁했어요") : req.requestedBy === "buyer" ? "수강생이 시간 변경을 부탁했어요" : "선생님이 새 시간을 제안했어요"}</b>
      <p style="margin-top:4px">${req.proposedStartsAt ? `${kstText(req.previousStartsAt)} → ${kstText(req.proposedStartsAt)}` : "원하는 시간은 선생님과 정해요"}${req.respondBy ? ` · ${kstText(req.respondBy)}까지 답해 주세요` : ""}</p>
      ${req.message ? html`<p class="quote" style="margin-top:6px;white-space:pre-line">${req.message}</p>` : ""}
      ${req.refundOnExpire && req.respondBy && !mine ? html`<p class="note">답이 없으면 레슨이 취소되고 전액 환불돼요.</p>` : ""}
      ${mine ? html`<p class="note" style="margin-top:6px">답을 기다리고 있어요.</p>` : html`<p style="margin-top:10px;display:flex;gap:8px"><button type="button" class="b sm dk" data-act="laccept">${o.myRole === "expert" && !req.proposedStartsAt ? "새 시간 정하기" : "받아들이기"}</button><button type="button" class="b sm" data-act="ldecline">거절</button></p>`}</div>` : ""}</div>`;
}

/** 화상 레슨 입장 버튼(온라인 · 결제 완료). 입장 시간 전이면 언제부터인지 알려 준다 */
function roomButton(o) {
  const w = o.lesson?.room ?? {};
  if (o.lesson?.mode !== "online" || w.testMode || o.status !== "scheduled") return "";
  const now = Date.now();
  if (w.opensAt && now < Date.parse(w.opensAt)) return html`<button type="button" class="b dk w" disabled>레슨 입장</button><p class="note">${dateText(w.opensAt, true)}부터 입장할 수 있어요.</p>`;
  if (w.closesAt && now > Date.parse(w.closesAt)) return html`<p class="note">화상 레슨 입장 시간이 지났어요.</p>`;
  return html`<button type="button" class="b dk w" data-act="enter">레슨 입장</button>`;
}

/** 테스트 모드(관리자 정책): 결제 · 확정과 상관없이 맨 아래에 '테스트 영상으로 입장' — 수강생 · 선생님 각자 */
function testRoomButton(o) {
  if (!o.lesson?.room?.testMode || !["awaiting_confirmation", "pending_payment", "scheduled"].includes(o.status)) return "";
  const who = o.myRole === "expert" ? "선생님" : "수강생";
  return html`<div style="margin-top:8px;padding-top:14px;border-top:1px dashed var(--line2)"><a class="b dk w" href="/orders/${o.id}/room">테스트 영상으로 입장(${who})</a>
    <p class="note" style="margin-top:6px">테스트 중이라 결제 없이 바로 들어가요. 상대도 이 레슨 화면에서 같은 버튼으로 들어오면 만나요.</p></div>`;
}

function lessonActions(o) {
  return html`${lessonActionsMain(o)}${testRoomButton(o)}`;
}

function lessonActionsMain(o) {
  if (o.myRole === "expert") {
    const future = Date.parse(o.lesson.startsAt) > Date.now();
    const propose = future ? html`<button type="button" class="b w" data-act="lpropose">시간 변경 제안</button>` : "";
    const more = future ? html`${propose}<button type="button" class="b rd w" data-act="lxcancel">선생님 사정으로 취소</button>` : "";
    // 확정 전에는 '거절'이 곧 취소라 '선생님 사정으로 취소'를 따로 두지 않는다
    if (o.status === "awaiting_confirmation") return html`${roomButton(o)}${future && openChange(o)?.requestedBy === "expert" ? html`<button type="button" class="b dk w" disabled>레슨 확정</button><p class="note">시간 변경 제안에 수강생이 답하면 확정할 수 있어요.</p>` : future ? html`<button type="button" class="b dk w" data-act="lconfirm">레슨 확정</button>` : html`<p class="note">레슨 시각이 지나 확정할 수 없어요. 거절하고 새 시간으로 다시 받아 주세요.</p>`}${propose}<button type="button" class="b rd w" data-act="lreject">거절</button>`;
    if (o.status === "pending_payment") return html`${roomButton(o)}<p class="note">수강생 결제를 기다리고 있어요.</p>${more}`;
    if (awaitingAccept(o)) {
      // 먼저 결제한 레슨(앱 v14): 확정하기 · 다른 시간 제안(채팅에서도) · 거절(전액 환불)
      return html`${future && openChange(o)?.requestedBy === "expert"
        ? html`<button type="button" class="b dk w" disabled>확정하기</button><p class="note">제안한 시간에 수강생이 답하면 확정돼요.</p>`
        : future ? html`<button type="button" class="b dk w" data-act="lconfirm">확정하기</button>` : html`<p class="note">레슨 시각이 지났어요. 거절하면 전액 환불돼요.</p>`}
        ${propose}<a class="b w" href="/chat?with=${o.buyerId}">채팅으로 시간 맞추기</a><button type="button" class="b rd w" data-act="lreject">거절(전액 환불)</button>
        <p class="note">${o.lesson.respondBy ? `${kstText(o.lesson.respondBy)}까지 답이 없으면 수강생에게 전액 환불돼요.` : ""}</p>`;
    }
    if (o.status === "scheduled") {
      const done = future
        ? html`<button type="button" class="b w" disabled>레슨 완료</button><p class="note">레슨 시작 시각이 지난 뒤에 완료할 수 있어요.</p>`
        : html`<button type="button" class="b ${o.lesson?.mode === "online" ? "" : "dk "}w" data-act="ldone">레슨 완료</button>`;
      return html`${roomButton(o)}${done}${more}${future ? html`<p class="note">선생님 사정 취소는 늘 전액 환불돼요.</p>` : ""}`;
    }
    return html`<p class="note">지금 할 일이 없어요.</p>`;
  }
  switch (o.status) {
    case "awaiting_confirmation":
      return html`${roomButton(o)}<p class="note">선생님 확정을 기다리고 있어요. 확정되면 결제할 수 있어요.</p><button type="button" class="b rd w" data-act="cancel">요청 취소</button>`;
    case "pending_payment":
      return html`${roomButton(o)}<button type="button" class="b dk w" data-act="pay">${won(o.amountKrw)} 결제하기</button><button type="button" class="b rd w" data-act="cancel">취소</button>`;
    case "scheduled": {
      if (awaitingAccept(o)) {
        return html`<div class="alert gd" style="margin-bottom:4px"><b>선생님의 수락을 기다리고 있어요</b><p style="margin-top:4px">고른 시간은 희망 시간이에요. 바꿀 일이 있으면 채팅에서 맞춰요.${o.lesson.respondBy ? ` ${kstText(o.lesson.respondBy)}까지 답이 없으면 전액 환불돼요.` : ""}</p></div>
          <a class="b w" href="/chat?with=${o.expertId}">채팅 열기</a><button type="button" class="b rd w" data-act="lcancel">요청 취소(전액 환불)</button>`;
      }
      const until = o.lesson?.freeCancelUntil;
      const started = Date.parse(o.lesson.startsAt) <= Date.now();
      if (started) return html`${roomButton(o)}<p class="note">레슨 시간이에요.</p>`;
      const ask = openChange(o) ? "" : html`<button type="button" class="b w" data-act="lask">선생님께 시간 변경 부탁하기</button>`;
      if (until && Date.now() < Date.parse(until)) {
        return html`${roomButton(o)}<p class="note">레슨이 예정돼 있어요. ${kstText(until)}까지 무료로 취소할 수 있어요.</p><button type="button" class="b w" data-act="lcancel">레슨 취소</button>${ask}`;
      }
      return html`${roomButton(o)}<div class="alert" style="margin-bottom:4px"><b>지금은 취소할 수 없어요</b><p style="margin-top:4px">${until ? "무료 취소 기한이 지났어요. " : ""}선생님께 시간 변경을 부탁해 보세요.</p></div>${ask}`;
    }
    case "completed":
      return o.review ? html`<p class="note">레슨을 마쳤어요.</p>` : html`<button type="button" class="b dk w" data-act="review">리뷰 쓰기</button>`;
    default:
      return html`<p class="note">—</p>`;
  }
}
