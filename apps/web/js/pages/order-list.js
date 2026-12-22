// 주문 목록(수강생 · 선생님 공용 renderOrderList, /orders 화면).
import { api } from "../api.js";
import { kstText } from "../lesson-ui.js";
import { ACTIVE, DONE, awaitingAccept, statusChip, teacherName } from "../labels.js";
import { t as tr, td } from "../shared/i18n.js";
import { dateText, html, raw, state, toast, view, won } from "../shared/ui.js";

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
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${tr("v15.nav_my_comments")}</h1><p>${tr("v15.orders_sub")}</p></div><div id="list"></div></div>`);
  const listEl = el.querySelector("#list");
  let orders = [];
  const load = async () => {
    let cursor;
    do {
      const r = await api.orders({ role: "buyer", cursor, limit: 50 });
      orders = orders.concat((r.orders ?? []).filter((o) => (o.service?.kind ?? "crit") === "crit"));
      cursor = r.nextCursor ?? undefined;
    } while (cursor && orders.length < 300);
  };
  const item = (o) => {
    const when = tr("orders.012", { created: dateText(o.createdAt) });
    return html`<a class="ord" href="/orders/${o.id}"><span>${raw(statusChip(o.status, "buyer", o.service?.kind, awaitingAccept(o)))}</span>
      <span><b>${o.service?.title ?? tr("orders.015")}</b>${o.fixRequestOpen ? html` <span class="chip">${tr("ov.tab_fix")}</span>` : ""}<small>${teacherName(o.service?.expertDisplayName)} · ${when}</small></span>
      <span class="due">${won(o.amountKrw)}</span><span class="chev"></span></a>`;
  };
  const draw = () => {
    const f = MY_TABS.find(([k]) => k === tab)[2];
    const show = orders.filter(f);
    return html`<div class="gtabs" role="tablist">${MY_TABS.map(([k, n, g]) => html`<button type="button" data-tab="${k}" class="${k === tab ? "on" : ""}">${n} ${orders.filter(g).length}</button>`)}</div>
      <div style="padding-bottom:80px">${orders.length
        ? show.length ? show.map(item) : html`<p class="sub">${tr("v15.orders_none_ing")}</p>`
        : state.empty(tr("v15.orders_empty"), tr("v15.orders_empty_sub"), html`<a class="b" href="/">${tr("orders.020")}</a>`)}</div>`;
  };
  await view(listEl, load, draw);
  listEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    tab = b.dataset.tab;
    history.replaceState(null, "", `/orders${tab === "all" ? "" : `?tab=${tab}`}`);
    listEl.innerHTML = String(draw());
  });
}
