// 내 코멘트(주문) 목록 · 주문 상세. 상세는 수강생 · 선생님 모두 쓴다(서버가 myRole을 알려 준다).
import { api } from "../api.js";
import { startPayment } from "../pay-flow.js";
import { ACTIVE, DONE, MEDIA_TYPE, ORDER_STEPS, ORDER_STATUS, statusChip } from "../labels.js";
import { busy, bytesText, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";

const TABS = [
  ["all", "전체", () => true],
  ["ing", "진행 중", (o) => ACTIVE.includes(o.status)],
  ["done", "도착", (o) => DONE.includes(o.status)],
];

/** 주문 목록 — role: buyer(내 코멘트) / expert(받은 요청) */
export async function renderOrderList(el, { role, tab = "all", base }) {
  let orders = [];
  let cursor = null;
  const load = async () => {
    const r = await api.orders({ role, cursor: cursor ?? undefined, limit: 50 });
    orders = orders.concat(r.orders ?? []);
    cursor = r.nextCursor;
  };
  const listEl = document.createElement("div");
  el.append(listEl);
  const draw = () => {
    const pick = TABS.find((t) => t[0] === tab) ?? TABS[0];
    const show = orders.filter(pick[2]);
    return html`<div class="tabs" role="tablist">${TABS.map(
      (t) => html`<button type="button" data-tab="${t[0]}" class="${t[0] === tab ? "on" : ""}">${t[1]}<em>${orders.filter(t[2]).length}</em></button>`,
    )}</div><div style="padding-bottom:80px">${
      show.length
        ? show.map((o) => {
            const who = role === "expert" ? "수강생 요청" : `${o.service?.expertDisplayName ?? "선생님"} 선생님`;
            return html`<a class="ord" href="#/orders/${o.id}"><span>${raw(statusChip(o.status, role))}</span>
              <span><b>${o.service?.title ?? "코멘트"}</b><small>${who} · ${o.service?.category?.name ?? ""} · ${dateText(o.createdAt)} 신청</small></span>
              <span class="due">${won(o.amountKrw)}</span><span class="chev"></span></a>`;
          })
        : state.empty(
            role === "expert" ? "이 상태의 요청이 없어요" : "여기에는 아직 신청이 없어요",
            role === "expert" ? "" : "선생님을 골라 연주와 악보를 보내 보세요.",
            role === "expert" ? "" : html`<a class="b" href="#/">선생님 찾기</a>`,
          )
    }${cursor ? html`<p style="text-align:center;margin-top:16px"><button type="button" class="b" data-more>더 보기</button></p>` : ""}</div>`;
  };
  await view(listEl, load, draw);
  listEl.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) {
      tab = t.dataset.tab;
      history.replaceState(null, "", `#${base}?tab=${tab}`);
      listEl.innerHTML = String(draw());
    }
    if (e.target.closest("[data-more]")) {
      await load().catch((err) => toast(err.message));
      listEl.innerHTML = String(draw());
    }
  });
}

export async function ordersPage(el, { query }) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">My Notes</div><h1>내 코멘트</h1><p>신청한 순서대로 보여요. 눌러서 진행 상황을 확인해 보세요.</p></div><div id="list"></div></div>`);
  await renderOrderList(el.querySelector("#list"), { role: "buyer", tab: query.tab, base: "/orders" });
}

export async function orderPage(el, { params }) {
  const reload = () => orderPage(el, { params });
  const data = await view(
    el,
    async () => {
      const { order } = await api.order(params.id);
      const subs = ["pending_payment", "paid", "waiting_submission", "cancelled"].includes(order.status)
        ? []
        : ((await api.submissions(order.id)).submissions ?? []);
      return { order, subs };
    },
    ({ order: o, subs }) => {
      const role = o.myRole;
      const idx = ORDER_STEPS.reduce((n, s, i) => (s[1].includes(o.status) ? i : n), -1);
      const back = role === "expert" ? html`<a class="back" href="#/pro/requests">받은 요청</a>` : html`<a class="back" href="#/orders">내 코멘트</a>`;
      return html`<div class="wrap"><div class="pgh">${back}<div>${raw(statusChip(o.status, role))}</div>
        <h1>${o.service?.title ?? "코멘트"}</h1>
        <p>${role === "expert" ? "수강생 요청" : `${o.service?.expertDisplayName ?? ""} 선생님`} · ${o.service?.category?.name ?? ""} · ${dateText(o.createdAt)} 신청</p></div>
        <div class="cols"><div>
          ${o.status === "cancelled" ? html`<div class="alert gd" style="margin-bottom:16px"><b>취소된 신청이에요</b></div>` : ""}
          <div class="pn"><h3>진행 상태</h3><div class="steps">${ORDER_STEPS.map((s, i) => html`<div class="${i <= idx ? "on" : ""}${i === idx ? " cur" : ""}">${s[0]}</div>`)}</div></div>
          <div class="pn"><h3>올린 자료 <small>${MEDIA_TYPE[o.service?.mediaType] ?? ""}</small></h3>${
            subs.length
              ? html`<div>${subs.map(
                  (s) => html`<a class="up" href="#/submissions/${s.id}" style="text-decoration:none"><div class="gr"><b>${s.seq}번째 제출 · ${MEDIA_TYPE[s.media.fileType] ?? s.media.fileType}</b>
                    <small>${bytesText(s.media.fileSize)} · ${dateText(s.createdAt, true)}${s.media.expired ? " · 보관 기간이 지나 원본은 볼 수 없어요" : ""}</small></div><span class="chev"></span></a>`,
                )}</div>`
              : html`<p class="sub">${o.status === "waiting_submission" ? "아직 올린 자료가 없어요." : o.status === "pending_payment" ? "결제한 뒤에 자료를 올릴 수 있어요." : "올린 자료가 없어요."}</p>`
          }</div>
          <div class="pn"><h3>상태 기록</h3><div class="tl">${[...(o.history ?? [])].reverse().map(
            (h) => html`<div><b>${ORDER_STATUS[h.to]?.[role === "expert" ? 1 : 0] ?? h.to}</b><small>${dateText(h.at, true)}${h.byMe ? " · 내가 함" : ""}${h.reason ? ` · ${h.reason}` : ""}</small></div>`,
          )}</div></div>
        </div><aside class="stick"><div class="pn">
          <dl class="kv"><dt>주문번호</dt><dd style="font-size:12px">${o.id.slice(0, 8)}</dd><dt>결제 금액</dt><dd>${won(o.amountKrw)}</dd>${o.paidAt ? html`<dt>결제</dt><dd>${dateText(o.paidAt, true)}</dd>` : ""}</dl>
          <div id="acts" style="margin-top:20px;display:grid;gap:8px">${actions(o, subs)}</div>
        </div></aside></div></div>`;
    },
  );
  if (!data) return;
  const o = data.order;
  el.querySelector("#acts")?.addEventListener("click", (e) => {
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
        await api.startReview(o.id);
        toast("작성을 시작했어요. 이제 취소 · 환불은 운영팀을 거쳐요.");
        reload();
      },
      finish: async () => {
        if (!(await confirmDialog({ title: "작성 완료하고 보내기", body: "수강생에게 코멘트가 도착했다고 알려요. 보낸 뒤에는 고칠 수 없어요.", ok: "보내기" }))) return;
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
        const v = await confirmDialog({ title: "자료 보완 요청", body: "수강생이 다시 올릴 때까지 마감이 멈춰요.", fields: [{ key: "reason", label: "무엇을 보완하면 될까요?", type: "textarea", required: true }], ok: "요청하기" });
        if (!v) return;
        await api.requestFix(o.id, v.reason.trim());
        toast("보완을 요청했어요");
        reload();
      },
      ask: () => api.askFollowUp(o.id),
      review: () => api.review(o.id),
      issue: async () => {
        const v = await confirmDialog({ title: "코멘트에 문제가 있어요", body: "운영팀이 확인하는 동안 자동 확정이 멈춰요.", fields: [{ key: "reason", label: "어떤 문제인가요?", type: "textarea", required: true }], ok: "알리기", danger: true });
        if (!v) return;
        await api.reportFeedback(o.id, v.reason.trim());
        toast("운영팀에 알렸어요");
        reload();
      },
      refund: async () => {
        const v = await confirmDialog({ title: "취소하고 환불받기", body: `선생님이 작성을 시작하기 전이라 ${won(o.amountKrw)} 전액 환불돼요.`, fields: [{ key: "reason", label: "취소 사유(선택)", type: "textarea" }], ok: "취소 · 환불", danger: true });
        if (!v) return;
        await api.cancelOrder(o.id, v.reason || undefined);
        toast("취소했어요. 환불은 카드사에 따라 며칠 걸릴 수 있어요");
        reload();
      },
    }[b.dataset.act];
    busy(b, run);
  });
}

function actions(o, subs) {
  const latest = subs[subs.length - 1];
  const view = latest ? html`<a class="b w" href="#/submissions/${latest.id}">${o.myRole === "expert" ? "자료 보고 코멘트 쓰기" : "코멘트 보기"}</a>` : "";
  if (o.myRole === "expert") {
    if (o.status === "submitted") return html`<button type="button" class="b dk w" data-act="start">작성 시작</button>${view}<button type="button" class="b w" data-act="fix">자료 보완 요청</button>`;
    if (o.status === "in_review") return html`${view}<button type="button" class="b dk w" data-act="finish">작성 완료하고 보내기</button><p class="note">코멘트를 하나 이상 남겨야 보낼 수 있어요.</p>`;
    return view || html`<p class="note">지금 할 일이 없어요.</p>`;
  }
  switch (o.status) {
    case "pending_payment":
      return html`<button type="button" class="b dk w" data-act="pay">${won(o.amountKrw)} 결제하기</button><button type="button" class="b rd w" data-act="cancel">신청 취소</button>`;
    case "waiting_submission":
      return html`<a class="b dk w" href="#/orders/${o.id}/submit">자료 올리기</a>`;
    case "submitted":
      return html`<p class="note">선생님이 작성을 시작하기 전이라 전액 환불로 취소할 수 있어요.</p><button type="button" class="b w" data-act="refund">취소하고 환불받기</button>`;
    case "in_review":
      return html`<p class="note">선생님이 작성하고 있어요. 도착하면 알림으로 알려 드려요.</p>`;
    case "feedback_completed":
      return html`${view}<button type="button" class="b dk w" data-act="complete">확정하기</button><button type="button" class="b w" data-act="ask">추가 질문하기</button><button type="button" class="b w" data-act="issue">코멘트에 문제가 있어요</button>`;
    case "completed":
      return html`${view}<button type="button" class="b w" data-act="review">리뷰 쓰기</button>`;
    default:
      return view || html`<p class="note">—</p>`;
  }
}
