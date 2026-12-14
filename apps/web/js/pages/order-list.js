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
