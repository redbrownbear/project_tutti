// 선생님 주문 관리 — 웹 시안 v16(2026-12-22).
//  - 위: 인사말 + 숫자 카드 4개(진행 중 · 마감 임박 · 자료 보완 요청 · 이번 달 정산 확정). 누르면 아래 목록이 그 탭으로.
//  - 새 코멘트 접수 켜고 끄기 → 주문 목록(검색 · 엑셀) → 탭 8개 → 상품 칩 + 정렬 버튼 → 주문 카드.
//  - 카드: D-day 배지 · 「악보 코멘트」 · 보완 요청 라벨 · 진행 막대(결제 완료 → 수락 → 코멘트 쓰기 → 학생 확인 → 정산 확정) · 금액 · 할 일 버튼.
//  - 악보마켓 판매는 결제 즉시 정산 확정이라 한 줄 카드.
// 상태 판단은 서버 값(status · reviewStartedAt · dueAt · fixRequestOpen · resubmittedAfterRevision · opsReview · endReason · completedBy)만 쓴다.
// 정산 금액: 확정된 주문은 정산 내역 값, 아직이면 서버가 지금 수수료로 계산해 준 예정 금액(expectedNetKrw). 화면에서 수수료를 계산하지 않는다.
import { api } from "../api.js";
import { go } from "../router.js";
import { session } from "../session.js";
import { t } from "../shared/i18n.js";
import { busy, html, raw, toast, view, won } from "../shared/ui.js";
import { pairAnswers } from "./order-info.js";
import { FIX_REASONS } from "./order-panels.js";
import { addDays, cancelWhy, dday, dleft, expectedRow, kmonth, kym, latestSubmission, md, mediaText, pieceTitle, pool, pop, popClose, popHead, sd, splitComments, whoText } from "./tv16.js";

const TABS = ["all", "acc", "run", "soon", "rv", "ck", "done", "cx"];
const SORTS = ["due", "amt", "amtl", "pg", "pgl"];
const FIX_LABEL = Object.fromEntries(FIX_REASONS);

/** 주문 → 화면 상태. NEW 수락 대기 · ACC 수락함 · ING 쓰는 중 · FIX 자료 요청함 · BACK 보완 자료 도착 · SENT 보냄 · DONE 정산 확정 · X 취소 · 환불 */
export function stateOf(o, draft) {
  if (o.status === "completed") return "DONE";
  if (o.status === "feedback_completed") return "SENT";
  if (o.status === "revision_requested") return "FIX";
  if (o.status === "submitted" && !o.reviewStartedAt) return "NEW";
  if (o.status === "in_review" || o.status === "submitted") return o.resubmittedAfterRevision && !draft ? "BACK" : draft ? "ING" : "ACC";
  if (["paid", "waiting_submission"].includes(o.status)) return "WAIT";
  return "X";
}

export async function proOrdersPage(el, { query = {} } = {}) {
  const f = { tab: TABS.includes(query.tab) ? query.tab : "all", typ: "all", sort: "due", q: "" };
  el.className = "tv";
  el.innerHTML = `<div id="opv"></div>`;
  const root = el.querySelector("#opv");
  const data = await view(root, async () => {
    const all = async (k) => {
      let out = [];
      let cursor;
      do {
        const r = await api.orders({ role: "expert", kind: k, cursor, limit: 50 });
        out = out.concat(r.orders ?? []);
        cursor = r.nextCursor ?? undefined;
      } while (cursor && out.length < 500);
      return out.filter((o) => o.paidAt);
    };
    const [crit, notes, st, intake, pol, svc, accH] = await Promise.all([
      all("crit"),
      all("note"),
      api.settlements().catch(() => ({ settlements: [] })),
      api.acceptQuota().then((r) => r.intake).catch(() => null),
      session.expert?.id ? api.expert(session.expert.id).then((r) => r.expert?.policies ?? {}).catch(() => ({})) : {},
      api.myServices().then((r) => (r.services ?? []).find((s) => s.kind === "crit" && s.status !== "deleted") ?? null).catch(() => null),
      api.refundPolicy().then((r) => r.orderAcceptHours).catch(() => null),
    ]);
    // 수락한 주문은 곡 · 익명 · 점수 요청을 제출에서, 쓰는 중이면 임시 저장 수를, 학생 보완 요청이 있으면 그 내용을 받는다
    // 주문이 하나도 없으면 올린 악보가 있는지만 본다(없으면 악보마켓 안내)
    const scores = crit.length || notes.length ? null : await api.myNotes().then((r) => (r.notes ?? []).length, () => null);
    const need = crit.filter((o) => o.reviewStartedAt && !["cancelled", "refunded"].includes(o.status)).slice(0, 80);
    const extra = new Map();
    await pool(need, 6, async (o) => {
      const sub = await latestSubmission(o.id);
      const x = { sub };
      if (sub && o.status === "in_review") x.draft = splitComments((await api.comments(sub.id)).comments);
      if (o.fixRequestOpen) x.fix = (await api.order(o.id)).order?.fixRequest ?? null;
      extra.set(o.id, x);
    });
    return { crit, notes, scores, settlements: st.settlements ?? [], intake, pol, svc, extra, accDays: typeof accH === "number" ? Math.round(accH / 24) : 0 };
  }, () => "");
  if (!data) return;
  const net = new Map(data.settlements.filter((s) => s.status !== "cancelled").map((s) => [s.orderId, s]));
  const autoDays = data.pol.order_auto_confirm_days;
  const L = [
    ...data.crit.map((o) => {
      const x = data.extra.get(o.id) ?? {};
      const draft = x.draft && (x.draft.pages.length || x.draft.answers.length) ? x.draft : null;
      const st = stateOf(o, draft);
      const sec = o.service?.length?.durationSec ?? (x.sub?.media?.durationMs ? x.sub.media.durationMs / 1000 : 0);
      return { o, id: o.id, type: "crit", st, sub: x.sub, draft, fix: o.fixRequestOpen ? x.fix ?? {} : null, ops: o.opsReview, ti: pieceTitle(o, x.sub), who: whoText(o, x.sub), sec, amt: o.amountKrw, share: net.get(o.id)?.netKrw ?? null, exp: o.expectedNetKrw ?? null };
    }),
    ...data.notes.map((o) => ({ o, id: o.id, type: "mk", st: ["cancelled", "refunded"].includes(o.status) ? "X" : "DONE", ti: o.service?.title ?? "", who: o.studentName ?? "", sec: 0, amt: o.amountKrw, share: net.get(o.id)?.netKrw ?? null })),
  ];
  const done = (x) => x.st === "DONE";
  const run = (x) => !done(x) && x.st !== "X";
  const soon = (x) => ["ACC", "ING", "BACK"].includes(x.st) && x.o.dueAt && dleft(x.o.dueAt) <= 1;
  const ck = (x) => x.st === "SENT" && !x.fix && !x.ops;
  const rvT = (x) => x.st === "FIX" || x.st === "BACK" || !!x.fix || !!x.ops;
  const IN = { all: () => true, acc: (x) => x.st === "NEW", run, soon, rv: rvT, ck, done, cx: (x) => x.st === "X" };
  // D-day순: 선생님이 할 일의 기한이 가까운 것부터. 기한이 없는 것(학생 · 운영팀을 기다림)은 그 뒤에 최근 결제 순
  const ddD = (x) => { const d = x.fix ? x.fix.respondBy : ["NEW", "ACC", "ING", "BACK"].includes(x.st) ? x.o.dueAt : null; return d ? Date.parse(d) : Infinity; };
  const metaOf = (x) => [x.who, mediaText(x.sub?.media?.fileType === "audio" ? "audio" : x.o.service?.mediaType, x.sec), x.sub?.score?.pageCount ? t("po.score_pages", { n: x.sub.score.pageCount }) : "", x.sub?.wantScores ? t("po.want_scores") : ""].filter(Boolean).join(" · ");

  const act = (x) => {
    if (x.st === "X") return html`<span class="st m">${t("po.cancelled")}</span>`;
    if (x.type === "mk") return html`<span class="st g">${t("po.tab_done")}</span>`;
    if (x.ops) return html`<a class="b sm" href="/orders/${x.id}${x.o.lastFix ? "?v=rv" : ""}">${t("v17c.po_view")}</a>`;
    if (x.fix) return html`<a class="b sm opred" href="/orders/${x.id}?v=rv">${t("po.fix_view")}</a>`;
    if (x.st === "SENT") return html`<span class="st y">${t("po.tab_check")}</span>`;
    if (x.st === "DONE") return html`<span class="st g">${t("po.tab_done")}</span>`;
    if (x.st === "FIX") return html`<a class="b sm" href="/orders/${x.id}?v=fx">${t("po.req_view")}</a>`;
    if (x.st === "BACK") return html`<a class="b sm dk" href="/orders/${x.id}?v=fx">${t("po.back_check")}</a>`;
    if (x.st === "NEW") return html`<button type="button" class="b sm dk" data-op-acc="${x.id}">${t("po.accept")}</button>`;
    if (x.st === "WAIT") return html`<span class="st m">${t("po.wait_material")}</span>`;
    return html`<a class="b sm dk" href="/submissions/${x.sub?.id ?? ""}" data-op-w="${x.id}">${x.st === "ING" ? t("po.write_more") : t("po.st_write")}</a>`;
  };
  const bar = (x) => {
    const o = x.o;
    const sent = x.st === "SENT";
    const cf = x.st === "DONE";
    const nw = x.st === "NEW" || x.st === "WAIT";
    const s = cf ? 5 : sent ? 3 : nw ? 1 : 2;
    const from = [o.deliveredAt, o.lastFix?.resolvedAt, o.issueClosedAt].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
    const auto = sent && !x.fix && !x.ops && (!o.issueReportedAt || o.issueClosedAt) && from && typeof autoDays === "number" ? addDays(from, autoDays) : null;
    const noFile = o.completedBy === "no_material";
    const subs = [
      sd(o.paidAt),
      nw ? (o.dueAt ? t("po.until", { d: sd(o.dueAt) }) : "—") : sd(o.reviewStartedAt ?? o.paidAt),
      nw ? "—" : x.st === "FIX" ? t("po.b_wait") : x.st === "BACK" ? t("po.b_back") : noFile ? t("v17c.po_nofile") : sent || cf ? (o.deliveredAt ? t("po.b_sent", { d: sd(o.deliveredAt) }) : "—") : o.dueAt ? t("po.until", { d: sd(o.dueAt) }) : "—",
      noFile ? t("v17c.po_nocomment") : cf ? t("po.b_checked", { d: sd(o.completedAt) }) : sent ? (auto ? t("po.b_auto", { d: sd(auto) }) : x.fix || x.ops ? t("po.b_paused") : "—") : "—",
      x.share != null ? won(x.share) : "—",
    ];
    const N = [t("po.st_paid"), t("po.st_accept"), t("po.st_write"), t("po.st_check"), t("po.st_done")];
    return html`<ol class="opbar">${N.map((n, i) => html`<li class="${i < s ? "dn" : i === s ? "cur" : ""}${i === 2 && x.st === "FIX" ? " wt" : ""}"><i></i><b>${n}</b><small>${subs[i]}</small></li>`)}</ol>`;
  };
  const ddB = (x) => {
    if (x.type === "mk" || !["NEW", "ACC", "ING"].includes(x.st) || !x.o.dueAt) return "";
    return html`<span class="opdd${dleft(x.o.dueAt) <= 1 ? " hot" : ""}">${x.st === "NEW" ? `${t("po.st_accept")} ` : ""}${dday(x.o.dueAt)}</span>`;
  };
  const amount = (x) => html`<span class="am">${won(x.amt)}${x.share != null ? html`<small>${t("po.net", { amount: won(x.share) })}</small>` : x.exp != null ? html`<small>${t("po.net_exp", { amount: won(x.exp) })}</small>` : ""}</span>`;
  const row = (x) => {
    if (x.type === "mk") return html`<div class="oprow mk"><span class="st g">${t("nav.market")}</span><div class="t"><b>${x.ti}</b><small>${[x.who, t("po.mk_sub", { d: md(x.o.paidAt) })].filter(Boolean).join(" · ")}</small></div>${amount(x)}${act(x)}</div>`;
    const o = x.o;
    if (x.st === "X") {
      const [chip, why] = cancelWhy(o);
      return html`<div class="oprow w17cx odk" data-od="${x.id}" title="${t("po.row_tip")}"><div class="t"><span class="st y">${t("po.crit")}</span><b>${x.ti}</b><small>${[x.who, t("v17c.po_cx_sub", { paid: md(o.paidAt), at: md(o.refundedAt ?? o.cancelledAt) })].filter(Boolean).join(" · ")}</small></div><p>${why}</p><span class="am">${t("v17c.po_nosettle")}<small>${t("v17c.po_nosettle_sub")}</small></span><span class="st m">${chip}</span></div>`;
    }
    const lb = x.ops ? html`<span class="oplb s">${t("v17c.po_ops")}</span>` : x.st === "FIX" || x.st === "BACK" ? html`<span class="oplb t">${t("po.lb_t")}</span>` : x.fix ? html`<span class="oplb s">${t("po.lb_s")}</span>` : "";
    const qa = pairAnswers(x.sub, x.draft?.answers ?? []);
    const marks = [
      x.ops === "late" ? html`<em class="opdr">${t("v17c.po_over")}</em>` : "",
      o.resubmittedAfterRevision && x.st === "ING" ? html`<em class="opdr g">${t("po.m_new")}</em>` : "",
      x.st === "BACK" ? html`<em class="opdr g">${t("po.m_back")}</em>` : "",
      x.st === "FIX" ? html`<em class="opdr">${o.materialDueAt ? t("v17c.po_m_wait_due", { d: md(o.materialDueAt) }) : t("po.m_wait")}</em>` : "",
      x.st === "NEW" && o.dueAt ? html`<em class="opdr">${t("po.m_cancel", { d: md(o.dueAt) })}</em>` : "",
      x.st === "ING" && x.draft ? html`<em class="opdr">${t("po.m_draft", { n: x.draft.pages.length })}${qa.pairs.length ? ` · ${t("po.m_ans", { a: qa.numbered ? qa.pairs.filter((p) => p.a).length : Math.min(1, qa.loose.length), b: qa.pairs.length })}` : ""}</em>` : "",
    ];
    return html`<div class="oprow odk${done(x) ? "" : " run"}" data-od="${x.id}" title="${t("po.row_tip")}"><div class="t">${ddB(x)}<span class="st y">${t("po.crit")}</span>${lb}<b>${x.ti}</b><small>${metaOf(x)}</small>${marks}</div>${bar(x)}${amount(x)}${act(x)}</div>`;
  };
  const rvRow = (x) => {
    const v = x.fix;
    const l = v.respondBy ? dleft(v.respondBy) : 9;
    const steps = [
      [t("od.f_sent"), "dn", md(x.o.deliveredAt)],
      [t("od.f_sfix"), "dn", md(v.createdAt)],
      [t("od.f_thandle"), "cur", v.respondBy ? t("po.until", { d: md(v.respondBy) }) : ""],
      [t("po.st_check"), "", "—"],
      [t("po.st_done"), "", "—"],
    ];
    return html`<div class="oprow rvr run"><div class="t">${v.respondBy ? html`<span class="opdd${l <= 1 ? " hot" : ""}">${t("po.reply_d", { d: dday(v.respondBy) })}</span>` : ""}<span class="st y">${t("po.crit")}</span><span class="oplb s">${t("po.lb_s")}</span><b>${x.ti}</b><small>${[x.who, FIX_LABEL[v.reasonCode] ?? ""].filter(Boolean).join(" · ")}</small>${v.body ? html`<p class="rvm">“${v.body}”</p>` : ""}</div>
      <ol class="opbar">${steps.map(([n, c, s]) => html`<li class="${c}"><i></i><b>${n}</b><small>${s}</small></li>`)}</ol>
      <span class="dl${l <= 1 ? " hot" : ""}">${v.respondBy ? raw(`${t("po.reply_by", { d: md(v.respondBy) })}<br>${dday(v.respondBy)}`) : ""}</span><a class="b sm dk" href="/orders/${x.id}?v=rv">${t("po.handle")}</a></div>`;
  };
  const matches = (x) => !f.q.trim() || `${x.ti} ${x.who}`.toLowerCase().includes(f.q.trim().toLowerCase());
  const listed = () => {
    // 취소 · 환불 탭은 상품 칩 · 정렬 없이 최근 것부터
    if (f.tab === "cx") return L.filter((x) => IN.cx(x) && matches(x)).sort((a, b) => Date.parse(b.o.refundedAt ?? b.o.cancelledAt ?? b.o.paidAt) - Date.parse(a.o.refundedAt ?? a.o.cancelledAt ?? a.o.paidAt));
    const by = {
      due: (a, b) => done(a) - done(b) || (a.st === "X") - (b.st === "X") || (ddD(a) === ddD(b) ? 0 : ddD(a) - ddD(b)) || Date.parse(b.o.paidAt) - Date.parse(a.o.paidAt),
      amt: (a, b) => b.amt - a.amt,
      amtl: (a, b) => a.amt - b.amt,
      pg: (a, b) => (b.sec || -1) - (a.sec || -1),
      pgl: (a, b) => (a.sec || 1e9) - (b.sec || 1e9),
    }[f.sort];
    return L.filter((x) => (f.typ === "all" || x.type === f.typ) && IN[f.tab](x) && matches(x)).sort(by);
  };
  const days = typeof data.pol.order_feedback_deadline_hours === "number" ? Math.round(data.pol.order_feedback_deadline_hours / 24) : null;
  const listHtml = () => {
    if (f.tab === "rv") {
      const A = L.filter((x) => rvT(x) && matches(x));
      const open = A.filter((x) => x.fix).sort((a, b) => Date.parse(a.fix.respondBy ?? 0) - Date.parse(b.fix.respondBy ?? 0));
      return html`${A.length ? [A.filter((x) => x.st === "BACK").map(row), open.map(rvRow), A.filter((x) => x.st === "FIX" || x.ops).map(row)] : html`<div class="w15em"><b>${t("po.rv_empty")}</b></div>`}<p class="note" style="margin-top:12px">${raw(t("po.rv_note"))}</p>`;
    }
    const list = listed();
    if (f.tab === "cx" && !list.length) return html`<div class="w15em"><b>${t("v17c.po_cx_none")}</b></div>`;
    const fx = f.tab === "acc" ? html`<p class="note" style="margin-top:12px">${days && data.accDays ? t("po.acc_note", { a: data.accDays, n: days }) : t("po.acc_note_plain")}</p>` : "";
    return html`${list.length ? list.map(row) : L.length ? html`<div class="w15em"><b>${t("po.empty")}</b><span>${t("po.empty_sub")}</span></div>` : html`<div class="w15em"><b>${t("v17c.po_none")}</b><span>${t("v17c.po_none_sub")}</span></div>`}${fx}`;
  };

  const now = new Date();
  const ym = kym(now);
  const monthL = L.filter((x) => kym(x.o.paidAt) === ym);
  const draw = () => {
    const runL = L.filter(run);
    const dn = L.filter(done);
    const soonL = L.filter(soon);
    const O = L.filter((x) => x.fix);
    const nFX = L.filter((x) => x.st === "FIX" || x.st === "BACK").length;
    const nBK = L.filter((x) => x.st === "BACK").length;
    const minRv = O.map((x) => x.fix.respondBy).filter(Boolean).sort()[0];
    const dnM = dn.filter((x) => net.get(x.id)?.confirmedAt && kym(net.get(x.id).confirmedAt) === ym);
    const sa = dnM.reduce((a, x) => a + (x.share ?? 0), 0);
    const payAt = dnM.map((x) => net.get(x.id)?.payableAt).filter(Boolean).sort()[0];
    const on = data.intake ? !data.intake.paused : true;
    const nc = monthL.filter((x) => x.type === "crit").length;
    const m = kmonth(now);
    const card = (k, lb, big, sub, cls = "") => html`<button type="button" class="opk${f.tab === k ? " on" : ""}${cls ? ` ${cls}` : ""}" data-op-tab="${k}" data-jump><span>${lb}</span><b>${raw(big)}</b><small>${sub}</small></button>`;
    const cnt = (n) => `${n}<small>${t("po.unit")}</small>`;
    const tab = (k, n, c) => html`<button type="button" class="${f.tab === k ? "on" : ""}" data-op-tab="${k}">${n}<em>${c}</em></button>`;
    const name = session.expert?.displayName ?? "";
    root.innerHTML = String(html`<section class="ophero"><div class="wrap"><div class="h"><h1>${raw(L.length ? t("po.hero", { name: html`${name}`, m, n: monthL.length }) : t("po.hero0", { name: html`${name}` }))}</h1><p>${!L.length ? t("po.hero0_sub") : t("po.hero_sub", { m, d: now.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", day: "numeric" }).replace(/\D/g, ""), c: nc, k: monthL.length - nc })}</p></div>
      <div class="opks">${card("run", t("po.tab_ing"), cnt(runL.length), t("po.k_run_sub", { amount: won(runL.reduce((a, x) => a + (x.exp ?? 0), 0)) }))}${card("soon", t("po.tab_soon"), cnt(soonL.length), t("po.k_soon_sub"), soonL.length ? "hot" : "")}${card("rv", t("po.tab_fix"), cnt(L.filter(rvT).length), O.length ? (minRv ? t("po.k_rv_due", { d: dday(minRv) }) : t("po.k_rv_open")) : nFX ? t("po.k_rv_wait") : t("po.k_rv_none"), O.length || nBK ? "hot" : "")}${card("done", t("po.k_done", { m }), won(sa).replace(/원$/, "<small>원</small>"), payAt ? t("po.k_done_sub", { n: dnM.length, d: md(payAt) }) : t("st.n_items", { n: dnM.length }), "dk")}</div></div></section>
      <div class="wrap opw">
      ${!L.length && data.scores === 0 ? html`<div class="pn oprcv w17tip"><div><b>${t("po.tip_mk")} <em>${t("po.tip_opt")}</em></b><small>${t("po.tip_mk_sub")}</small></div><a class="b sm" href="/pro/notes/new">＋ ${t("po.tip_go")}</a></div>` : ""}
      ${data.intake ? html`<div class="pn oprcv"><div><b>${on ? t("po.rcv_on") : t("po.rcv_off")}</b><small>${on ? t("po.rcv_on_sub") : t("po.rcv_off_sub")}</small></div><button type="button" class="opsw${on ? " on" : ""}" data-op-on role="switch" aria-checked="${String(on)}" aria-label="${t("po.rcv_label")}"><i></i></button></div>` : ""}
      <div class="ophd" id="opls"><h2>${t("po.list")}</h2><div class="optools"><label class="opq"><span>⌕</span><input id="opq" value="${f.q}" placeholder="${t("po.search_ph")}"></label><button type="button" class="b sm" data-op-xl>${t("po.excel_dl")}</button></div></div>
      <div class="tabs optabs">${tab("all", t("po.tab_all"), L.length)}${tab("acc", t("po.tab_accept"), L.filter(IN.acc).length)}${tab("run", t("po.tab_ing"), runL.length)}${tab("soon", t("po.tab_soon"), soonL.length)}${tab("rv", t("po.tab_fix"), L.filter(rvT).length)}${tab("ck", t("po.tab_check"), L.filter(ck).length)}${tab("done", t("po.tab_done"), dn.length)}${tab("cx", t("v17c.po_tab_cx"), L.filter(IN.cx).length)}</div>
      ${["rv", "cx"].includes(f.tab) ? "" : html`<div class="opfrow"><div class="tkc">${[["all", t("po.all_products")], ["crit", t("po.crit")], ["mk", t("nav.market")]].map(([k, n]) => html`<button type="button" class="${f.typ === k ? "on" : ""}" data-op-typ="${k}">${n}</button>`)}</div><div class="opsrt" role="group" aria-label="${t("po.sort")}"><span>${t("po.sort")}</span>${SORTS.map((k) => html`<button type="button" class="${f.sort === k ? "on" : ""}" data-op-sort="${k}">${t(`po.sort_${k}`)}</button>`)}</div></div>`}
      <div id="oplist">${listHtml()}</div>
      ${data.svc?.perMinuteKrw && typeof data.pol.crit_included_minutes === "number" ? html`<p class="note" style="margin-top:14px">${t("po.price_note", { min: data.pol.crit_included_minutes, base: won(data.svc.priceKrw), per: won(data.svc.perMinuteKrw) })}</p>` : ""}</div>`);
  };
  draw();

  const acceptPop = (x) => {
    const o = x.o;
    const due = days ? addDays(new Date().toISOString(), days) : null;
    const box = pop(String(html`${popHead(t("po.accept_title"))}<div class="bd"><dl class="oddl"><dt>${t("po.acc_piece")}</dt><dd>${x.ti}</dd><dt>${t("po.acc_student")}</dt><dd>${metaOf(x)}</dd>
      ${o.dueAt ? html`<dt>${t("po.accept_k_by")}</dt><dd>${md(o.dueAt)} · ${dday(o.dueAt)}</dd>` : ""}
      ${days ? html`<dt>${t("po.accept_k_due")}</dt><dd>${t("po.acc_days", { n: days })}<br><small>${t("po.acc_if_today", { d: md(due) })}</small></dd>` : ""}
      <dt>${t("po.acc_paid")}</dt><dd>${won(o.amountKrw)}</dd>${expectedRow(o)}</dl><p class="nt">${t("po.acc_note2")}</p>
      <button type="button" class="b dk w" data-acc2="w">${t("po.accept_write")}</button><button type="button" class="b w" data-acc2="">${t("po.accept_only")}</button></div>`));
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-acc2]");
      if (!b) return;
      busy(b, async () => {
        await api.startReview(o.id);
        popClose();
        toast(t("po.accepted_toast"));
        if (b.dataset.acc2 === "w") {
          const sub = await latestSubmission(o.id).catch(() => null);
          return go(sub ? `/submissions/${sub.id}` : `/orders/${o.id}`);
        }
        proOrdersPage(el, { query: { tab: f.tab } });
      });
    });
  };

  el.addEventListener("input", (e) => {
    if (e.target.id !== "opq") return;
    f.q = e.target.value;
    el.querySelector("#oplist").innerHTML = String(listHtml());
  });
  el.addEventListener("click", async (e) => {
    const sw = e.target.closest("[data-op-on]");
    if (sw) {
      return busy(sw, async () => {
        const paused = !data.intake.paused;
        await api.setAcceptQuota({ paused });
        data.intake = (await api.acceptQuota()).intake;
        toast(t(data.intake?.paused ? "ps.rcv_off" : "ps.rcv_on"));
        draw();
      });
    }
    const tb = e.target.closest("[data-op-tab]");
    if (tb) {
      f.tab = tb.dataset.opTab;
      history.replaceState(null, "", f.tab === "all" ? "/pro" : `/pro?tab=${f.tab}`);
      draw();
      if (tb.hasAttribute("data-jump")) el.querySelector("#opls").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const ty = e.target.closest("[data-op-typ]");
    if (ty) return ((f.typ = ty.dataset.opTyp), draw());
    const so = e.target.closest("[data-op-sort]");
    if (so) return ((f.sort = so.dataset.opSort), draw());
    if (e.target.closest("[data-op-xl]")) return downloadCsv(f.tab === "rv" ? L.filter(rvT) : listed());
    const ac = e.target.closest("[data-op-acc]");
    if (ac) return acceptPop(L.find((x) => x.id === ac.dataset.opAcc));
    if (e.target.closest("a, button")) return;
    const od = e.target.closest("[data-od]");
    if (od) go(`/orders/${od.dataset.od}`);
  });
}

function downloadCsv(list) {
  const rows = [
    [t("po.csv_id"), t("po.note_title"), t("po.acc_piece"), t("po.acc_student"), t("pro.043"), t("po.paid"), t("po.csv_due"), t("pro.099"), t("po.csv_net"), t("po.accept_k_amount")],
    ...list.map((x) => [x.id, x.type === "mk" ? t("nav.market") : t("po.crit"), x.ti, x.who, x.o.status, x.o.paidAt ?? "", x.o.dueAt ?? "", x.amt, x.share ?? "", x.share == null ? (x.exp ?? "") : ""]),
  ];
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `lessonlink-orders-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
