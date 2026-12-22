// 주문 목록(수강생 · 선생님 공용 renderOrderList, /orders 화면).
import { api } from "../api.js";
import { kstText } from "../lesson-ui.js";
import { ACTIVE, DONE, awaitingAccept, isCritDraft, statusChip, teacherName } from "../labels.js";
import { t as tr, td } from "../shared/i18n.js";
import { dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { orderCard } from "./order-buyer.js";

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

/** 내 코멘트(웹 v15 12-20): 탭 전체 · 진행 중 · 보완 요청 · 확인 기다림 · 확인 완료. 악보 구매는 악보마켓 › 내가 산 악보에 */
const MY_TABS = [
  ["all", tr("orders.001"), () => true],
  ["ing", tr("orders.002"), (o) => ["paid", "waiting_submission", "submitted", "in_review"].includes(o.status) && !o.fixRequestOpen],
  ["fix", tr("ov.tab_fix"), (o) => o.status === "revision_requested" || o.fixRequestOpen],
  ["wait", tr("ov.tab_wait"), (o) => o.status === "feedback_completed" && !o.fixRequestOpen],
  ["done", tr("ov.tab_done"), (o) => o.status === "completed"],
];

export async function ordersPage(el, { query = {} } = {}) {
  let tab = MY_TABS.some(([k]) => k === query.tab) ? query.tab : "all";
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${tr("v15.nav_my_comments")}</h1><p>${tr("w16c.list_sub")}</p></div><div id="list"></div></div>`);
  const listEl = el.querySelector("#list");
  let orders = [];
  // 카드에 쓰는 덧붙임: 가장 최근 제출(곡 이름 · 길이 · 결과 화면 주소), 정책 일수
  const subs = new Map();
  const x = { acceptHours: null, autoDays: null };
  const load = async () => {
    let cursor;
    do {
      const r = await api.orders({ role: "buyer", cursor, limit: 50 });
      // 결제 전 신청은 아직 주문이 아니다(선생님 프로필에서 이어서 한다)
      orders = orders.concat((r.orders ?? []).filter((o) => (o.service?.kind ?? "crit") === "crit" && !isCritDraft(o)));
      cursor = r.nextCursor ?? undefined;
    } while (cursor && orders.length < 300);
  };
  /** 목록 응답에 없는 것(곡 이름, 보완 요청 사유 · 기한, 자동 취소 여부)을 주문별로 채운다 — 화면에 먼저 그리고 뒤따라 고친다 */
  const enrich = async () => {
    const [policy, expert] = await Promise.all([api.refundPolicy().catch(() => null), orders[0] ? api.expert(orders[0].expertId).catch(() => null) : null]);
    x.acceptHours = policy?.orderAcceptHours ?? null;
    x.autoDays = expert?.expert?.policies?.order_auto_confirm_days ?? null;
    await Promise.all(orders.slice(0, 60).map(async (o, i) => {
      const needDetail = o.fixRequestOpen || ["revision_requested", "refunded", "refund_requested", "cancelled"].includes(o.status);
      const [s, d] = await Promise.all([
        ["paid", "waiting_submission"].includes(o.status) ? null : api.submissions(o.id).catch(() => null),
        needDetail ? api.order(o.id).catch(() => null) : null,
      ]);
      const last = s?.submissions?.[s.submissions.length - 1];
      if (last) subs.set(o.id, last);
      if (d?.order) orders[i] = { ...o, ...d.order };
    }));
  };
  const draw = () => {
    const f = MY_TABS.find(([k]) => k === tab)[2];
    const show = orders.filter(f);
    const acceptDays = x.acceptHours ? Math.max(1, Math.round(x.acceptHours / 24)) : null;
    return html`<div class="tabs oc" role="tablist">${MY_TABS.map(([k, n, g]) => html`<button type="button" data-tab="${k}" class="${k === tab ? "on" : ""}">${n}<em>${orders.filter(g).length}</em></button>`)}</div>
      <div class="sordl" style="padding-bottom:40px">${orders.length
        ? html`${show.length ? show.map((o) => orderCard(o, subs.get(o.id), x)) : html`<p class="sub" style="padding:28px 0">${tr("w16c.list_none")}</p>`}
          <p class="note" style="margin-top:16px">${acceptDays ? `${tr("w16c.list_note_accept", { n: acceptDays })} ` : ""}${x.autoDays ? `${tr("w16c.list_note_confirm", { n: x.autoDays })} ` : ""}${tr("w16c.list_note_fix")}</p>`
        : state.empty(tr("v15.orders_empty"), tr("v15.orders_empty_sub"), html`<a class="b" href="/">${tr("orders.020")}</a>`)}</div>`;
  };
  await view(listEl, load, draw);
  enrich().then(() => listEl.isConnected && (listEl.innerHTML = String(draw()))).catch(() => {});
  listEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    tab = b.dataset.tab;
    history.replaceState(null, "", `/orders${tab === "all" ? "" : `?tab=${tab}`}`);
    listEl.innerHTML = String(draw());
  });
}
