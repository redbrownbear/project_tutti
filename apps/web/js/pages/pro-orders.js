// 선생님 주문 관리 — 웹 v15 ⑧(2026-12-20 시안). 「받은 요청」 화면을 여기로 합쳤다.
//  - 위: 흰 히어로 + 숫자 카드 4개(진행 중 · 마감 임박 · 보완 요청 · 이번 달 정산 확정). 누르면 아래 목록이 그 탭으로.
//  - 탭: 전체 · 수락 대기 · 진행 중 · 마감 임박 · 자료 보완 요청 · 학생 확인 중 · 정산 확정 + 상품 칩 · 검색 · 정렬 · 엑셀(CSV)
//  - 카드 진행 막대: 결제 완료 → 수락 → 코멘트 쓰기 → 학생 확인 → 정산 확정. 수락 대기 카드에는 「수락하기」.
//  - 악보마켓 판매는 결제 즉시 정산 확정이라 한 줄 목록으로만.
// 상태 판단은 서버 값(status · reviewStartedAt · dueAt · fixRequestOpen)만 쓴다.
import { api } from "../api.js";
import { go } from "../router.js";
import { session } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, dateText, html, state, toast, view, won } from "../shared/ui.js";
import { tutorialDialog } from "../onboarding.js";

const SOON_MS = 24 * 3600 * 1000;
const awaitingAccept = (o) => o.status === "submitted" && !o.reviewStartedAt;
const running = (o) => ["waiting_submission", "in_review"].includes(o.status) || (o.status === "submitted" && !!o.reviewStartedAt) || o.fixRequestOpen;
const dueSoon = (o) => (awaitingAccept(o) || o.status === "in_review" || (o.status === "submitted" && o.reviewStartedAt)) && o.dueAt && new Date(o.dueAt).getTime() - Date.now() < SOON_MS;
const TABS = [
  ["all", t("po.tab_all"), (o) => !["cancelled", "refunded"].includes(o.status) || !!o.paidAt],
  ["accept", t("po.tab_accept"), awaitingAccept],
  ["ing", t("po.tab_ing"), running],
  ["soon", t("po.tab_soon"), dueSoon],
  ["fix", t("po.tab_fix"), (o) => o.status === "revision_requested"],
  ["check", t("po.tab_check"), (o) => o.status === "feedback_completed"],
  ["done", t("po.tab_done"), (o) => o.status === "completed"],
];
const STEPS = [t("po.st_paid"), t("po.st_accept"), t("po.st_write"), t("po.st_check"), t("po.st_done")];
/** 진행 막대에서 지금 단계(0~4, 5 = 모두 끝) */
function stepOf(o) {
  if (o.status === "completed") return 5;
  if (o.status === "feedback_completed") return 3;
  if (o.status === "in_review" || o.status === "revision_requested" || (o.status === "submitted" && o.reviewStartedAt)) return 2;
  return 1;
}
const SORTS = [["due", t("po.sort_due")], ["paid", t("po.sort_paid")], ["amount", t("po.sort_amount")]];
const when = (iso) => (iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "");

export async function proOrdersPage(el, { query = {} } = {}) {
  let tab = TABS.some(([k]) => k === query.tab) ? query.tab : "all";
  let kind = query.kind === "note" ? "note" : "crit";
  let product = "";
  let q = "";
  let sort = "due";
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 9 * 3600 * 1000);
  el.innerHTML = String(html`<section class="pohero"><div class="wrap"><div class="pgh" style="padding-bottom:6px"><h1>${t("nav.pro_orders")}</h1></div><div class="pokp" id="kpi"></div><p class="note" id="kpin"></p></div></section>
    <div class="wrap" style="padding-bottom:80px"><div class="gtabs" id="kind"></div><div id="body"></div></div>`);
  const body = el.querySelector("#body");
  // 승인 뒤 처음 온 선생님: 이용 안내(앱 v14 선생님 5장)를 한 번 보여 준다
  api.myProfile().then(({ profile }) => profile && !profile.tutorial?.teacher && tutorialDialog("teacher")).catch(() => {});
  const data = await view(body, async () => {
    const all = async (k) => {
      let out = [];
      let cursor;
      do {
        const r = await api.orders({ role: "expert", kind: k, cursor, limit: 50 });
        out = out.concat(r.orders ?? []);
        cursor = r.nextCursor ?? undefined;
      } while (cursor && out.length < 500);
      return out;
    };
    const [crit, notes, st] = await Promise.all([all("crit"), all("note"), api.settlements().catch(() => ({ settlements: [] }))]);
    return { crit: crit.filter((o) => o.paidAt), notes: notes.filter((o) => o.paidAt), settlements: st.settlements ?? [] };
  }, () => "");
  if (!data) return;
  const policy = session.expert?.id ? await api.expert(session.expert.id).then((r) => r.expert?.policies ?? {}).catch(() => ({})) : {};
  // 이번 달 1일 ~ 오늘 결제한 주문의 정산 확정 금액(수수료 뺀 값)
  const paidAt = new Map([...data.crit, ...data.notes].map((o) => [o.id, o.paidAt]));
  const monthNet = data.settlements.filter((s) => s.status !== "cancelled" && paidAt.get(s.orderId) && new Date(paidAt.get(s.orderId)) >= monthStart).reduce((a, s) => a + s.netKrw, 0);
  const kpis = [
    ["ing", t("po.tab_ing"), data.crit.filter(running).length],
    ["soon", t("po.tab_soon"), data.crit.filter(dueSoon).length],
    ["fixreq", t("po.kp_fix"), data.crit.filter((o) => o.fixRequestOpen).length],
    ["done", t("po.kp_month"), won(monthNet)],
  ];
  el.querySelector("#kpi").innerHTML = String(html`${kpis.map(([k, n, v]) => html`<button type="button" data-kp="${k}"><small>${n}</small><b>${v}</b></button>`)}`);
  el.querySelector("#kpin").textContent = t("po.kp_basis", { m: now.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric" }) });

  const card = (o) => {
    const cur = stepOf(o);
    const labels = [html`<span class="pol">${t("v15.sec_comment")}</span>`];
    if (o.fixRequestOpen) labels.push(html`<span class="pol or">${t("po.lb_student_fix")}</span>`);
    if (o.status === "revision_requested") labels.push(html`<span class="pol bl">${t("po.lb_teacher_fix")}</span>`);
    const due = awaitingAccept(o) ? t("po.accept_by", { at: when(o.dueAt) }) : o.dueAt && cur === 2 ? t("po.due", { at: when(o.dueAt) }) : o.status === "revision_requested" ? t("po.paused") : "";
    return html`<div class="pord${dueSoon(o) ? " soon" : ""}"><a href="/orders/${o.id}" class="pom">
        <div class="l1">${labels}<b>${o.service?.title ?? ""}</b></div>
        <div class="pbar">${STEPS.map((n, i) => html`<span class="${i < cur ? "dn" : i === cur ? "on" : ""}"><i></i>${n}</span>`)}</div>
        <div class="l3"><span>${t("po.paid_at", { at: dateText(o.paidAt) })}</span>${due ? html`<span class="${dueSoon(o) ? "rd" : ""}">${due}</span>` : ""}<span>${td(o.service?.category?.name) ?? ""}</span><b>${won(o.amountKrw)}</b></div></a>
      ${awaitingAccept(o) ? html`<button type="button" class="b dk sm" data-accept="${o.id}">${t("po.accept")}</button>` : ""}</div>`;
  };
  const shown = () => {
    const f = TABS.find(([k]) => k === tab)[2];
    const words = q.replace(/\s+/g, "").toLowerCase();
    const list = data.crit
      .filter(f)
      .filter((o) => !product || o.service?.title === product)
      .filter((o) => !words || `${o.service?.title ?? ""}${td(o.service?.category?.name) ?? ""}${o.id}`.replace(/\s+/g, "").toLowerCase().includes(words));
    const key = { due: (o) => (o.dueAt ? new Date(o.dueAt).getTime() : Infinity), paid: (o) => -new Date(o.paidAt).getTime(), amount: (o) => -o.amountKrw }[sort];
    return [...list].sort((a, b) => key(a) - key(b));
  };
  const draw = () => {
    el.querySelector("#kind").innerHTML = String(html`<button type="button" data-kind="crit" class="${kind === "crit" ? "on" : ""}">${t("v15.sec_comment")} ${data.crit.length}</button><button type="button" data-kind="note" class="${kind === "note" ? "on" : ""}">${t("nav.market")} ${data.notes.length}</button>`);
    if (kind === "note") {
      body.innerHTML = String(data.notes.length
        ? html`<p class="note" style="margin-bottom:10px">${t("po.note_info")}</p><div class="tblw"><table class="tbl stk"><thead><tr><th>${t("po.note_title")}</th><th>${t("po.paid")}</th><th class="r">${t("pro.099")}</th><th>${t("pro.043")}</th></tr></thead><tbody>${data.notes.map((o) => html`<tr><td class="ttl"><a href="/orders/${o.id}">${o.service?.title ?? ""}</a></td><td data-l="${t("po.paid")}">${dateText(o.paidAt)}</td><td class="r" data-l="${t("pro.099")}">${won(o.amountKrw)}</td><td data-l="${t("pro.043")}"><span class="st g">${t("status.completed.expert")}</span></td></tr>`)}</tbody></table></div>`
        : state.empty(t("po.note_empty")));
      return;
    }
    const products = [...new Set(data.crit.map((o) => o.service?.title).filter(Boolean))];
    const list = shown();
    body.innerHTML = String(html`<div class="potabs">${TABS.map(([k, n, f]) => html`<button type="button" data-tab="${k}" class="${k === tab ? "on" : ""}">${n} <em>${data.crit.filter(f).length}</em></button>`)}</div>
      <div class="pofl">${products.length > 1 ? html`<div class="chips">${["", ...products].map((p) => html`<button type="button" class="chip${p === product ? " on" : ""}" data-prod="${p}">${p || t("po.all_products")}</button>`)}</div>` : ""}
        <input class="inp" id="poq" placeholder="${t("po.search")}" value="${q}"><select class="inp" id="pos">${SORTS.map(([k, n]) => html`<option value="${k}"${k === sort ? " selected" : ""}>${n}</option>`)}</select><button type="button" class="b sm" id="csv">${t("po.excel")}</button></div>
      ${list.length ? list.map(card) : state.empty(t("pro.013"))}`);
    const qi = body.querySelector("#poq");
    qi.addEventListener("input", () => {
      clearTimeout(qi._t);
      qi._t = setTimeout(() => {
        q = qi.value;
        draw();
        const again = body.querySelector("#poq");
        again.focus();
        again.setSelectionRange(again.value.length, again.value.length);
      }, 300);
    });
    body.querySelector("#pos").addEventListener("change", (e) => ((sort = e.target.value), draw()));
  };
  draw();

  const acceptDialog = (o) =>
    new Promise((resolve) => {
      const hours = policy.order_feedback_deadline_hours;
      const deadline = typeof hours === "number" ? when(new Date(Date.now() + hours * 3600 * 1000).toISOString()) : null;
      const ov = document.createElement("div");
      ov.className = "dialog-ov";
      ov.innerHTML = String(html`<div class="dialog" role="dialog" aria-modal="true"><h3>${t("po.accept_title")}</h3>
        <dl class="kv" style="margin-top:14px"><dt>${t("po.accept_k_by")}</dt><dd>${when(o.dueAt)}</dd>${deadline ? html`<dt>${t("po.accept_k_due")}</dt><dd>${deadline}</dd>` : ""}<dt>${t("po.accept_k_amount")}</dt><dd>${won(o.amountKrw)}</dd></dl>
        <p class="note" style="margin-top:10px">${t("po.accept_note")}</p>
        <div class="acts" style="flex-wrap:wrap"><button type="button" class="b" data-x>${t("common.close")}</button><button type="button" class="b" data-v="only">${t("po.accept_only")}</button><button type="button" class="b dk" data-v="write">${t("po.accept_write")}</button></div></div>`);
      const close = (v) => (ov.remove(), resolve(v));
      ov.addEventListener("click", (e) => {
        if (e.target === ov || e.target.closest("[data-x]")) close(null);
        const b = e.target.closest("[data-v]");
        if (b) close(b.dataset.v);
      });
      document.body.append(ov);
    });

  el.addEventListener("click", async (e) => {
    const kp = e.target.closest("[data-kp]");
    if (kp) {
      kind = "crit";
      tab = kp.dataset.kp === "fixreq" ? "ing" : kp.dataset.kp;
      draw();
      return el.querySelector("#body").scrollIntoView({ behavior: "smooth" });
    }
    const k = e.target.closest("[data-kind]");
    if (k) return ((kind = k.dataset.kind), draw());
    const tb = e.target.closest("[data-tab]");
    if (tb) {
      tab = tb.dataset.tab;
      history.replaceState(null, "", `/pro?tab=${tab}`);
      return draw();
    }
    const pr = e.target.closest("[data-prod]");
    if (pr) return ((product = pr.dataset.prod), draw());
    if (e.target.closest("#csv")) return downloadCsv(shown());
    const ac = e.target.closest("[data-accept]");
    if (ac) {
      const o = data.crit.find((x) => x.id === ac.dataset.accept);
      const pick = await acceptDialog(o);
      if (!pick) return;
      busy(ac, async () => {
        await api.startReview(o.id);
        toast(t("po.accepted"));
        if (pick === "write") return go(`/orders/${o.id}`);
        proOrdersPage(el, { query: { tab } });
      });
    }
  });
}

function downloadCsv(list) {
  const rows = [[t("po.csv_id"), t("po.note_title"), t("pro.043"), t("po.paid"), t("po.csv_due"), t("pro.099")], ...list.map((o) => [o.id, o.service?.title ?? "", o.status, o.paidAt ?? "", o.dueAt ?? "", o.amountKrw])];
  const csv = rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `lessonlink-orders-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
