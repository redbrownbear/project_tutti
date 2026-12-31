// 악보마켓 — 웹 v6 시안(흰 띠 머리 · 탭 2개(클래식 해석 / 편곡) · 선생님 중심 한 줄 목록 · 검색은 아이콘을 눌러 연다),
// 상세는 시안 B안(악보 정보 · 선생님 · 리뷰 탭 + 오른쪽 구매 상자 + 첫 쪽 맛보기).
import { closedButton, tradeOpen } from "../trade.js";
import { api } from "../api.js";
import { teacherName } from "../labels.js";
import { busy, html, raw, toast, view, won } from "../shared/ui.js";
import { t as tr, td } from "../shared/i18n.js";
import { ensureAge } from "../login-flow.js";
import { startPayment } from "../pay-flow.js";
import { session, whenReady } from "../session.js";
import { go } from "../router.js";
import { bindNotePdf } from "../note-pdf.js";
import { facePhoto, noteCover } from "./v6-parts.js";
import { specLines } from "./teacher-view.js";
import { longDate } from "./schedules.js";
import { md } from "./order-buyer.js";

const SEG = [["annotated", tr("market.annotated")], ["arrangement", tr("market.arrangement")]];
const SORTS = [["popular", tr("market.popular")], ["rating", tr("sort.rating")], ["reviews", tr("v17.mk_sort_reviews")], ["recent", tr("market.recent")], ["price", tr("sort.price")], ["price_desc", tr("sort.price_desc")]];

const searchIc = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>');
const downIc = raw('<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>');
const okIc = raw('<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="3.6"><path d="M4.5 12.5l5 5L19.5 7"/></svg>');
const badges = (n) => (n.hot || n.isNew ? html`<span class="bg">${n.hot ? html`<span class="hot">HOT ${n.hotRank}</span>` : ""}${n.isNew ? html`<span class="nw">NEW</span>` : ""}</span>` : "");
const stars = (n) => html`<span class="mrv"><i>★</i>${n.reviewCount ? html`${Number(n.rating).toFixed(1)} <small>(${n.reviewCount})</small>` : html`<small>${tr("market.no_reviews")}</small>`}</span>`;
const avatar = (e) => html`<span class="av0" aria-hidden="true">${e.anonymous ? "?" : (e.displayName ?? "?")[0]}${e.anonymous ? "" : facePhoto(e.id)}</span>`;
const sel = (name, opts, cur, label) => html`<label class="w5so"><select name="${name}" aria-label="${label}">${opts.map(([k, n]) => html`<option value="${k}"${cur === k ? raw(" selected") : ""}>${n}</option>`)}</select>${downIc}</label>`;

/** 왼쪽 악보 미리보기: 서버가 만든 맛보기 이미지(위쪽만 선명 · 워터마크). 없으면(404) 지워서 악보 그림만 남긴다 */
const thumb = (n, i) => html`<span class="mp" aria-hidden="true">${noteCover(i)}${n.id ? html`<img src="${window.APP_CONFIG?.apiBaseUrl ?? ""}/market/notes/${n.id}/thumb?w=320" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>`;

/**
 * 한 줄 목록(12.27 ⑯): 왼쪽 악보 미리보기 | 배지 · 곡명(가장 크게) · 작곡가 · 해석 한 줄 · 선생님(작게: 이름 + 경력) | 가격 · 별점 · 악기와 쪽수.
 * HOT 숫자는 서버가 탭마다 따로 매긴 순위(hotRank)다
 */
export function row(n, i = 0) {
  return html`<a class="mki" href="/market/${n.id}">${thumb(n, i)}
    <span class="tx">${badges(n)}<b>${n.title}</b><small class="cm">${n.composer ?? ""}</small>${n.tagline ? html`<q>${n.tagline}</q>` : ""}
      <span class="mw">${avatar(n.expert)}<span>${teacherName(n.expert.displayName)}${n.expert.careerLine ? html`<small>${n.expert.careerLine}</small>` : ""}</span></span></span>
    <span class="rg"><em>${won(n.priceKrw)}</em>${stars(n)}<span class="mm">${td(n.category?.name) ?? ""} · ${tr("market.pages_n", { n: n.pageCount })}</span></span></a>`;
}

/** 상세 아래 목록의 한 줄(시안 .mkr): 악기 · 쪽수 · 배지, 곡명, 작곡가, 해석 한 줄 | 가격 · 별점 · 구매 수 | 선생님(경력 · 코멘트 후기). ex = 공개 프로필 */
function rowWide(n, ex) {
  const st = ex?.stats;
  const creds = ex ? specLines(ex).slice(0, 2).join(" · ") : "";
  return html`<a class="mkr" href="/market/${n.id}"><span class="sc"><span class="kd">${td(n.category?.name) ?? ""} · ${tr("market.pages_n", { n: n.pageCount })}${n.hot ? html`<span class="hot">HOT ${n.hotRank}</span>` : ""}${n.isNew ? html`<span class="nw">NEW</span>` : ""}</span><b>${n.title}</b><small>${n.composer ?? ""}</small>${n.tagline ? html`<q>${n.tagline}</q>` : ""}</span>
    <span class="pr"><em>${won(n.priceKrw)}</em>${stars(n)}<small>${tr("market.purchases_n", { n: n.purchaseCount.toLocaleString("ko-KR") })}</small></span>
    <span class="who">${avatar(n.expert)}<span class="wi"><b>${n.expert.anonymous ? teacherName(n.expert.displayName) : html`${n.expert.displayName} <i>${tr("common.teacher")}</i>`}</b>${n.expert.careerLine ? html`<em>(${n.expert.careerLine})</em>` : ""}${creds ? html`<small>${creds}</small>` : ""}${st?.reviewCount ? html`<small class="rt"><i>★</i>${Number(st.averageStars ?? 0).toFixed(1)} (${st.reviewCount}) · ${tr("v17b.mk_cmt_rv")}</small>` : ""}</span></span></a>`;
}
/** 상세의 「같은 곡, 다른 해석」 한 줄 */
const rowSame = (n) => html`<a href="/market/${n.id}"><span><b>${n.tagline ? `“${n.tagline}”` : n.title}</b><small>${teacherName(n.expert.displayName)}${n.expert.careerLine ? ` (${n.expert.careerLine})` : ""} · ${tr("market.pages_n", { n: n.pageCount })} · ${tr("v17b.mk_bought", { n: n.purchaseCount.toLocaleString("ko-KR") })}</small></span><em>${won(n.priceKrw)}</em></a>`;

// 검색어가 있으면 같은 말로 IMSLP(저작권이 끝난 악보를 모아 둔 외부 사이트)를 새 창에서 찾아볼 수 있게 한다(2026-12-23 사용자).
// 누를 때만 검색어가 그 사이트로 간다.
const imslpUrl = (q) => `https://imslp.org/index.php?title=Special:Search&search=${encodeURIComponent(q)}`;
const imslpLink = (q) =>
  q
    ? html`<a class="mkim" href="${imslpUrl(q)}" target="_blank" rel="noopener noreferrer"><span><b>${tr("mk.imslp_find", { q })}</b><small>${tr("mk.imslp_note")}</small></span><i aria-hidden="true">↗</i></a>`
    : "";

export async function marketPage(el, ctx) {
  const q = ctx.query;
  const f = { q: q.q ?? "", kind: SEG.some(([k]) => k === q.kind) ? q.kind : "annotated", categoryId: q.cat ?? "", sort: SORTS.some(([k]) => k === q.sort) ? q.sort : "popular" };
  // 웹 v16: 검색은 머리 띠 안(지우기 ×), 탭마다 개수, 악기는 지금 탭에 악보가 있는 것만 고른다
  el.innerHTML = String(html`<div class="w5 w5F"><div class="w5fh mkh"><div class="fin"><a class="mkownb" id="mine" href="/my/notes" hidden></a><h1>${tr("nav.market")}</h1><p class="mks">${tr("market.intro")}</p>
      <div class="mksw"><form id="mq" class="mksr" role="search">${searchIc}<input type="search" name="q" value="${f.q}" placeholder="${tr("market.search")}" autocomplete="off" aria-label="${tr("mk.search")}"><button type="button" class="mksx" data-qx aria-label="${tr("mk.search_clear")}"${f.q ? "" : raw(" hidden")}>×</button><button type="submit" class="mkgo" data-go hidden>${tr("mk.imslp_go")} ↗</button></form>
        <div class="mkwh" role="radiogroup" aria-label="${tr("mk.where_label")}"><button type="button" role="radio" data-where="site" class="act" aria-checked="true">${tr("mk.where_site")}</button><button type="button" role="radio" data-where="imslp" aria-checked="false">${tr("mk.where_imslp")}</button></div></div>
      <div class="mktab" role="tablist">${SEG.map(([k, n]) => html`<button type="button" role="tab" data-seg="${k}" class="${f.kind === k ? "act" : ""}" aria-selected="${String(f.kind === k)}">${tr(k === "annotated" ? "v17.mk_tab_classic" : "v17.mk_tab_arr")}<i data-segn="${k}" hidden></i></button>`)}</div></div></div>
    <div class="fin"><form id="mf" class="mklh"><h2 id="cnt"></h2><span id="tools"></span></form>
    <div id="ml"></div><p class="mkn">${tr("market.personal_use")}</p></div><div class="fsp"></div></div>`);
  const listEl = el.querySelector("#ml");
  const form = el.querySelector("#mf");
  const search = el.querySelector("#mq");
  const toolsEl = el.querySelector("#tools");
  // 두 탭을 함께 받아 탭마다 개수를 보여 준다. 악기는 받은 목록 안에서 고른다(서버 정렬은 그대로)
  const load = () => Promise.all(SEG.map(([k]) => api.market({ ...(f.q ? { q: f.q } : {}), kind: k, sort: f.sort }).then((r) => [k, r.notes]))).then(Object.fromEntries);
  const draw = () =>
    view(listEl, load, (byKind) => {
      for (const i of el.querySelectorAll("[data-segn]")) {
        i.textContent = byKind[i.dataset.segn].length;
        i.hidden = false;
      }
      const all = byKind[f.kind];
      const insts = [...new Map(all.map((n) => [n.category.id, td(n.category.name)])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
      if (f.categoryId && !insts.some(([id]) => id === f.categoryId)) f.categoryId = "";
      const notes = f.categoryId ? all.filter((n) => n.category.id === f.categoryId) : all;
      toolsEl.innerHTML = String(html`${sel("categoryId", [["", tr("market.all_instruments")], ...insts], f.categoryId, tr("home.instrument"))}${sel("sort", SORTS, f.sort, tr("find.sort"))}`);
      el.querySelector("#cnt").innerHTML = String(html`${f.q ? tr("mk.results_h") : tr(f.kind === "annotated" ? "mk.h_annotated" : "mk.h_arrangement")} ${raw(tr("mk.count_n", { n: `<em>${notes.length}</em>` }))}`);
      return html`${notes.length
        ? html`<div class="mkl">${notes.map(row)}</div>`
        : html`<div class="w5e"><b>${tr("mk.no_match")}</b><span>${f.q ? `“${f.q}” · ` : ""}${tr("mk.no_match_sub")}</span></div>`}${imslpLink(f.q)}`;
    });
  const sync = () => history.replaceState(null, "", `/market?kind=${f.kind}${f.q ? `&q=${encodeURIComponent(f.q)}` : ""}${f.categoryId ? `&cat=${f.categoryId}` : ""}${f.sort !== "popular" ? `&sort=${f.sort}` : ""}`);
  let t;
  const setQ = (v) => {
    f.q = v.trim();
    search.querySelector("[data-qx]").hidden = !v;
    sync();
    draw();
  };
  form.addEventListener("submit", (e) => e.preventDefault());
  // 찾을 곳: 레슨링크(목록을 바로 거른다) 또는 IMSLP(엔터 · 버튼을 누르면 새 창으로 그 사이트의 검색 결과를 연다)
  let where = "site";
  search.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = search.elements.q.value.trim();
    if (where === "imslp" && v) window.open(imslpUrl(v), "_blank", "noopener");
  });
  search.addEventListener("input", (e) => {
    clearTimeout(t);
    search.querySelector("[data-qx]").hidden = !e.target.value;
    if (where === "site") t = setTimeout(() => setQ(e.target.value), 350);
  });
  el.querySelector(".mkwh").addEventListener("click", (e) => {
    const b = e.target.closest("[data-where]");
    if (!b || b.dataset.where === where) return;
    where = b.dataset.where;
    for (const x of el.querySelectorAll("[data-where]")) {
      x.classList.toggle("act", x === b);
      x.setAttribute("aria-checked", String(x === b));
    }
    search.querySelector("[data-go]").hidden = where !== "imslp";
    search.elements.q.placeholder = tr(where === "imslp" ? "mk.imslp_ph" : "market.search");
    search.elements.q.focus();
    // 레슨링크로 돌아오면 적어 둔 말로 목록을 다시 거른다
    if (where === "site" && search.elements.q.value.trim() !== f.q) setQ(search.elements.q.value);
  });
  search.querySelector("[data-qx]").addEventListener("click", () => {
    clearTimeout(t);
    search.elements.q.value = "";
    setQ("");
    search.elements.q.focus();
  });
  form.addEventListener("change", (e) => {
    f[e.target.name] = e.target.value;
    sync();
    draw();
  });
  // 내가 산 악보 N(산 것이 있을 때만)
  whenReady().then(() => session.user && api.purchasedNotes().then(({ notes }) => {
    if (!notes.length) return;
    const a = el.querySelector("#mine");
    a.innerHTML = String(html`${tr("mk.mine_btn")} <i>${notes.length}</i>`);
    a.hidden = false;
  })).catch(() => {});
  el.querySelector(".mktab").addEventListener("click", (e) => {
    const s = e.target.closest("[data-seg]");
    if (!s) return;
    f.kind = s.dataset.seg;
    for (const b of el.querySelectorAll("[data-seg]")) {
      b.classList.toggle("act", b === s);
      b.setAttribute("aria-selected", String(b === s));
    }
    sync();
    draw();
  });
  draw();
}

export async function marketDetailPage(el, { params, query }) {
  let tab = ["info", "teacher", "review"].includes(query.tab) ? query.tab : "info";
  // 산 악보인지(구매 정보) · 내가 올린 악보인지에 따라 구매 상자가 달라진다
  const owned = () => whenReady().then(() => (session.user ? api.purchasedNotes().then(({ notes }) => notes.find((x) => x.id === params.id)?.purchase ?? null, () => null) : null));
  const data = await view(el, () => Promise.all([api.marketNote(params.id), tradeOpen(), owned()]).then(async ([d, open, own]) => {
    // 이 선생님의 다른 악보, 없으면 같은 악기 악보 4개. 목록의 선생님 경력 · 후기는 공개 프로필에서 받는다(못 받으면 빼고 보인다)
    const other = d.teacher.otherNotes;
    const rel = other.length ? other : await api.market({ kind: d.note.kind, categoryId: d.note.category?.id }).then((r) => r.notes.filter((x) => x.id !== d.note.id).slice(0, 4), () => []);
    const ids = [...new Set([d.note, ...rel].filter((x) => !x.expert.anonymous).map((x) => x.expert.id))];
    const ex = new Map(await Promise.all(ids.map(async (id) => [id, await api.expert(id).then((r) => r.expert ?? r, () => null)])));
    return { ...d, rel, relMine: !!other.length, ex, open, own, mine: d.note.expert.id === session.me?.id };
  }), (d) => render(d));
  if (!data) return;
  function buyBox(n, { open, own, mine }) {
    if (own) return html`<button type="button" class="fbt or" data-pdf="${n.id}">${tr("mk.dl_pdf")}</button><p class="mkn mkown1">${tr("mk.bought_on", { date: md(own.paidAt) })}</p><a class="fbt ol" href="/notes/${n.id}">${tr("mk.view_score")}</a>`;
    if (mine) return html`<a class="fbt ol" href="/pro/notes/${n.id}">${tr("mk.manage_mine")}</a>`;
    return open ? html`<button type="button" class="fbt or" data-buy>${tr("market.buy")}</button>` : closedButton("fbt or");
  }
  function render({ note: n, samePiece, teacher, reviews, rel, relMine, ex, open, own, mine }) {
    const kind = SEG.find(([k]) => k === n.kind)?.[1] ?? "";
    return html`<div class="w5 w5F"><div class="fin mkd w6md"><a class="bk" href="/market">‹ ${tr("nav.market")}</a><div class="w6mg"><div class="w6mc">
      <div class="bgs"><span>${kind} · ${td(n.category?.name) ?? ""}</span>${n.hot ? html`<span class="hot">${tr("v17b.mk_hot", { n: n.hotRank })}</span>` : ""}${n.isNew ? html`<span class="nw">NEW</span>` : ""}</div><h1>${n.title}</h1>${n.composer ? html`<p class="cp">${n.composer}</p>` : ""}
      <div class="rl"><span class="mrv"><i>★</i>${n.reviewCount ? Number(n.rating).toFixed(1) : html`<small>${tr("market.no_reviews")}</small>`}</span><span>${tr("market.reviews_n", { n: n.reviewCount.toLocaleString("ko-KR") })}</span><span>${tr("market.purchases_n", { n: n.purchaseCount.toLocaleString("ko-KR") })}</span></div>
      <button type="button" class="w6by" data-tab="teacher">${avatar(n.expert)}<span><b>${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html`<em>(${n.expert.careerLine})</em>` : ""}</span><i aria-hidden="true">›</i></button>
      <div class="w6tabs" role="tablist">${[["info", tr("market.tab_info")], ["teacher", tr("common.teacher")], ["review", html`${tr("market.review")} <i>${reviews.length}</i>`]].map(([k, l]) => html`<button type="button" role="tab" data-tab="${k}" class="${tab === k ? "on" : ""}" aria-selected="${String(tab === k)}">${l}</button>`)}</div>
      <section class="w6p">${tab === "info" ? info(n, samePiece, rel, relMine, ex) : tab === "teacher" ? teacherTab(n, teacher, ex.get(n.expert.id)) : reviewTab(reviews)}</section>
      </div><aside class="w6buy"><small>${tr("market.one_piece")}</small><b>${won(n.priceKrw)}</b>${buyBox(n, { open, own, mine })}${own ? "" : html`<button type="button" class="fbt ol" data-pv>${tr("mk.preview_btn", { bars: bars(n) })}</button>`}
        <dl class="kv"><dt>${tr("market.amount")}</dt><dd>${tr("market.pages_pdf", { n: n.pageCount })}</dd><dt>${tr("market.preview")}</dt><dd>${tr("mk.preview_kv", { bars: bars(n) })}</dd><dt>${tr("market.how_get")}</dt><dd>${tr("market.after_pay")}</dd></dl><p class="mkn">${tr("mk.notice_use")} <b>${tr("mk.notice_refund")}</b></p></aside></div></div><div class="fsp"></div></div>`;
  }
  function info(n, samePiece, rel, relMine, ex) {
    return html`${n.tagline ? html`<blockquote>“${n.tagline}”</blockquote>` : ""}
      ${n.includes.length ? html`<div class="w6inc"><p>${tr("market.includes")}</p><ul>${n.includes.map((x) => html`<li>${x}</li>`)}</ul><small>${tr("v17b.mk_get")}</small></div>` : ""}
      ${samePiece.length ? html`<div class="ms"><div class="mh"><h2>${tr("market.same_piece")}</h2><small>${tr("v17.mk_same_sub", { title: n.title })}</small></div><div class="msg">${samePiece.map(rowSame)}</div></div>` : ""}
      ${rel.length ? html`<div class="ms"><div class="mh"><h2>${relMine ? tr("v17b.mk_other_h", { name: teacherName(n.expert.displayName) }) : tr("v17b.mk_same_inst")}</h2></div><div class="mkl">${rel.map((x) => rowWide(x, ex.get(x.expert.id)))}</div></div>` : ""}`;
  }
  function teacherTab(n, t, ex) {
    const st = ex?.stats;
    const lines = ex ? specLines(ex) : [];
    return html`<div class="w6tc"><div class="hd">${avatar(n.expert)}<div><b>${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html`<span class="ap">${n.expert.careerLine}</span>` : ""}<small>${[td(n.category?.name), tr("v17b.mk_scores_n", { n: t.noteCount }), tr("market.total_purchases", { n: t.totalPurchases.toLocaleString("ko-KR") }), st?.reviewCount ? `${tr("v17b.mk_cmt_rv")} ★${Number(st.averageStars ?? 0).toFixed(1)} (${st.reviewCount})` : ""].filter(Boolean).join(" · ")}</small></div></div>
      ${lines.length ? html`<ul class="cr">${lines.map((x) => html`<li>${x}</li>`)}</ul>` : ""}<a class="fbt or" href="/teachers/${n.expert.id}">${tr("market.view_profile")} ›</a><p class="nt">${tr("market.lessons_too")}</p></div>`;
  }
  function reviewTab(reviews) {
    const avg = reviews.length ? (reviews.reduce((s, r) => s + r.stars, 0) / reviews.length).toFixed(1) : null;
    return html`<div class="ms"><div class="mh"><h2>${tr("market.review")} <em>${reviews.length}</em></h2>${avg ? html`<span class="mrv lg"><i>★</i>${avg}</span>` : ""}</div>
      ${reviews.length ? reviews.map((r) => html`<div class="rr"><span class="fst">${[1, 2, 3, 4, 5].map((i) => html`<i class="${i <= r.stars ? "on" : ""}">★</i>`)}</span>${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}<div class="who"><span><small>${r.author ? `${r.author} · ` : ""}${longDate(r.createdAt)} · ${tr("v17b.mk_buy_rv")}</small></span></div></div>`) : html`<p class="nr">${tr("teacher.no_reviews")}</p>`}</div>`;
  }
  bindNotePdf(el);
  el.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) {
      tab = t.dataset.tab;
      history.replaceState(null, "", `/market/${params.id}?tab=${tab}`);
      el.innerHTML = String(render(data));
      return;
    }
    const pv = e.target.closest("[data-pv]");
    if (pv) {
      // 맛보기 쪽은 로그인한 회원에게만 열린다(쪽 이미지 접근은 서버가 사용자별로 확인)
      await whenReady();
      if (!session.user) return void go(`/login?next=${encodeURIComponent(`/market/${params.id}`)}`);
      return void busy(pv, () => openPreview(data.note));
    }
    const b = e.target.closest("[data-buy]");
    if (!b) return;
    await whenReady();
    if (!session.user) {
      go(`/login?next=${encodeURIComponent(`/market/${params.id}`)}`);
      return void toast(tr("v17e.login_buy"));
    }
    if (data.own) return void toast(tr("mk.already"));
    // 고객정보가 없으면 그 창부터(적으면 이어서 구매 창이 뜬다)
    if (!(await ensureAge())) return;
    openBuy(data.note);
  });
  // 결제를 마치고 돌아왔으면(주문 화면이 ?paid=주문으로 보낸다) 완료 창을 띄운다
  if (query.paid && data.own?.orderId === query.paid) {
    history.replaceState(null, "", `/market/${params.id}`);
    openDone(data.note, data.own);
  }
}

/** 시안 .w16mb: 가운데 뜨는 창(결제 · 결제 완료). 닫기 · 바깥 · Esc로 닫힌다 */
function box(inner) {
  const ov = document.createElement("div");
  ov.className = "w16mb";
  ov.innerHTML = String(html`<div class="pn" role="dialog" aria-modal="true"><button type="button" class="x" data-x aria-label="${tr("common.close")}">✕</button>${inner}</div>`);
  const close = () => {
    document.removeEventListener("keydown", onKey);
    ov.remove();
  };
  const onKey = (e) => e.key === "Escape" && close();
  ov.addEventListener("click", (e) => (e.target === ov || e.target.closest("[data-x]")) && close());
  document.addEventListener("keydown", onKey);
  document.body.append(ov);
  return { ov, close };
}
/** 맛보기 구절 말: 1~8마디 */
const bars = (n) => tr("mk.bars", { n: n.previewBars ?? 8 });
const kindWord = (n) => tr(n.kind === "arrangement" ? "mk.kind_arr" : "mk.kind_ann");

/** 구매 창(웹 v16): 받는 것 · 받는 법 · 결제 금액 · 결제 수단 → 개인 연습용 · 환불 없음 동의 → 결제창. 동의는 서버가 주문에 남긴다 */
function openBuy(n) {
  const { ov } = box(html`<div class="eb">${tr("mk.buy_eyebrow")}</div><h3>${n.title}</h3><p class="by">${teacherName(n.expert.displayName)} · ${kindWord(n)} · ${tr("v17b.mk_pdf_n", { n: n.pageCount })}</p>
    <dl class="kv"><dt>${tr("mk.get")}</dt><dd>${tr(n.kind === "arrangement" ? "mk.get_arr" : "mk.get_ann", { n: n.pageCount })}</dd><dt>${tr("market.how_get")}</dt><dd>${tr("mk.get_how")}</dd><dt>${tr("mk.pay_amount")}</dt><dd><b>${won(n.priceKrw)}</b></dd><dt>${tr("mk.pay_method")}</dt><dd>${tr("mk.pay_method_v")}</dd></dl>
    <button type="button" class="ag" role="checkbox" aria-checked="false" data-ag><i aria-hidden="true"></i><span>${tr("mk.agree_use")} <b>${tr("v17b.mk_agree_b")}</b>${tr("v17b.mk_agree_t")}</span></button>
    <button type="button" class="b dk w pay" data-pay disabled>${tr("mk.pay", { amount: won(n.priceKrw) })}</button><p class="nt">${tr("mk.pay_note")}</p>`);
  const pay = ov.querySelector("[data-pay]");
  ov.addEventListener("click", (e) => {
    const ag = e.target.closest("[data-ag]");
    if (ag) {
      const on = ag.classList.toggle("on");
      ag.setAttribute("aria-checked", String(on));
      pay.disabled = !on;
      return;
    }
    if (!e.target.closest("[data-pay]")) return;
    // 실패하면 창은 그대로 두고 안내만 띄운다(다시 누를 수 있게)
    busy(pay, async () => {
      const { order } = await api.purchaseNote(n.id, { agreed: ov.querySelector("[data-ag]").classList.contains("on") });
      await startPayment(order.id);
    });
  });
}

/** 결제 완료 창(웹 v16): 주문번호 · 결제 금액 · 받기 → PDF 내려받기 · 악보 보기 · 내가 산 악보 */
function openDone(n, own) {
  const { ov } = box(html`<div class="ok" aria-hidden="true">${okIc}</div><h3 class="c">${tr("mk.done_title")}</h3><p class="by c">「${n.title}」 · ${teacherName(n.expert.displayName)}</p>
    <dl class="kv"><dt>${tr("orders.071")}</dt><dd>${own.orderId.slice(0, 8)}</dd><dt>${tr("mk.paid")}</dt><dd>${won(own.amountKrw)}</dd><dt>${tr("mk.receive")}</dt><dd>${tr("mk.receive_v")}</dd></dl>
    <button type="button" class="b dk w pay" data-pdf="${n.id}">${tr("mk.dl_pdf_n", { n: n.pageCount })}</button><a class="b w" href="/my/notes" data-x style="margin-top:8px">${tr("mk.view_mine")}</a><p class="nt">${tr("mk.done_note")}</p>`);
  bindNotePdf(ov);
}

/**
 * 맛보기(웹 v16): 서버가 만든 맛보기 이미지를 화면 가운데 크게 연다 — 첫 쪽의 위쪽(선생님이 고른 구절)만 선명하고
 * 나머지는 모자이크, 워터마크도 이미지 안에 들어 있다. 원본은 사기 전에는 받지 않는다. 닫기 · 바깥 · Esc로 닫힌다
 */
async function openPreview(n) {
  const { pages } = await api.notePages(n.id);
  const first = pages.find((p) => p.preview && p.mediaId);
  const url = first ? (await api.mediaAccess(first.mediaId)).url : null;
  const ov = document.createElement("div");
  ov.className = "mk-pvw";
  ov.innerHTML = String(html`<div class="pn" role="dialog" aria-modal="true" aria-label="${tr("market.preview")}"><div class="mk-pvh"><b>${tr("market.preview")} · ${bars(n)}</b><small>${n.title} · ${teacherName(n.expert.displayName)}</small><button type="button" data-x aria-label="${tr("common.close")}">✕</button></div>
    <div class="pg">${url ? html`<img src="${url}" alt="${tr("market.preview")}" draggable="false">` : html`<p class="sub" style="padding:40px;text-align:center">${tr("market.no_preview")}</p>`}</div>
    <p class="nt">${tr("mk.preview_note", { bars: bars(n), n: n.pageCount })}</p></div>`);
  const close = () => {
    document.removeEventListener("keydown", onKey);
    ov.remove();
  };
  const onKey = (e) => e.key === "Escape" && close();
  ov.addEventListener("click", (e) => (e.target === ov || e.target.closest("[data-x]")) && close());
  ov.addEventListener("contextmenu", (e) => e.target.closest("img") && e.preventDefault());
  document.addEventListener("keydown", onKey);
  document.body.append(ov);
}
