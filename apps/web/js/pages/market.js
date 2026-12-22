// 악보마켓 — 웹 v6 시안(흰 띠 머리 · 탭 2개(클래식 해석 / 편곡) · 선생님 중심 한 줄 목록 · 검색은 아이콘을 눌러 연다),
// 상세는 시안 B안(악보 정보 · 선생님 · 리뷰 탭 + 오른쪽 구매 상자 + 첫 쪽 맛보기).
import { closedButton, tradeOpen } from "../trade.js";
import { api } from "../api.js";
import { teacherName } from "../labels.js";
import { busy, confirmDialog, dateText, esc, html, raw, view, won } from "../shared/ui.js";
import { t as tr, td } from "../shared/i18n.js";
import { startPayment } from "../pay-flow.js";
import { session, whenReady } from "../session.js";
import { go } from "../router.js";

const SEG = [["annotated", tr("market.annotated")], ["arrangement", tr("market.arrangement")]];
const SORTS = [["popular", tr("market.popular")], ["rating", tr("sort.rating")], ["reviews", tr("sort.reviews")], ["recent", tr("market.recent")], ["price", tr("sort.price")], ["price_desc", tr("sort.price_desc")]];

const searchIc = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>');
const downIc = raw('<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>');
const badges = (n) => html`${n.hot ? html`<span class="hot">HOT ${n.rank}</span>` : ""}${n.isNew ? html`<span class="nw">NEW</span>` : ""}`;
const stars = (n) => html`<span class="mrv"><i>★</i>${n.reviewCount ? html`${n.rating} <small>(${n.reviewCount})</small>` : html`<small>${tr("market.no_reviews")}</small>`}</span>`;
const avatar = (e) => html`<span class="av0" aria-hidden="true">${e.anonymous ? "?" : (e.displayName ?? "?")[0]}</span>`;
const sel = (name, opts, cur, label) => html`<label class="w5so"><select name="${name}" aria-label="${label}">${opts.map(([k, n]) => html`<option value="${k}"${cur === k ? raw(" selected") : ""}>${n}</option>`)}</select>${downIc}</label>`;

/** 시안 .mkr 한 줄(웹 v15: 악보 왼쪽 · 선생님 오른쪽): 악기 · 쪽수 · 배지, 곡명, 작곡가, 한 줄 소개 | 선생님(이름 · 확인된 대표 경력) | 가격 · 평점 · 구매 수 */
function row(n) {
  return html`<a class="mkr" href="/market/${n.id}">
    <span class="sc"><span class="kd">${td(n.category?.name) ?? ""} · ${tr("market.pages_n", { n: n.pageCount })}${badges(n)}</span><b>${n.title}</b><small>${n.composer ?? ""}</small>${n.tagline ? html`<q>${n.tagline}</q>` : ""}</span>
    <span class="who">${avatar(n.expert)}<span class="wi w6wi"><b>${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html`<em class="w6apx">(${n.expert.careerLine})</em>` : ""}</span></span>
    <span class="pr"><em>${won(n.priceKrw)}</em>${stars(n)}<small>${tr("market.purchases_n", { n: n.purchaseCount })}</small></span><span class="go" aria-hidden="true">›</span></a>`;
}

export async function marketPage(el, ctx) {
  const q = ctx.query;
  const f = { q: q.q ?? "", kind: SEG.some(([k]) => k === q.kind) ? q.kind : "annotated", categoryId: q.cat ?? "", sort: SORTS.some(([k]) => k === q.sort) ? q.sort : "popular" };
  const cats = ((await api.categories().catch(() => ({ categories: [] }))).categories ?? []).filter((c) => c.parentId);
  el.innerHTML = String(html`<div class="w5 w5F"><div class="w5fh mkh"><div class="fin"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px"><div><h1>${tr("nav.market")}</h1><p class="mks">${tr("market.intro")}</p></div><a class="b sm" id="mine" href="/my/notes" hidden></a></div>
      <div class="mktab" role="tablist">${SEG.map(([k, n]) => html`<button type="button" role="tab" data-seg="${k}" class="${f.kind === k ? "act" : ""}" aria-selected="${f.kind === k}">${n}<i data-segn="${k}" hidden></i></button>`)}</div></div></div>
    <div class="fin"><form id="mf" class="mklh"><h2 id="cnt"></h2><span id="tools"></span></form>
    <div id="ml"></div><p class="mkn">${tr("market.personal_use")}</p></div><div class="fsp"></div></div>`);
  const listEl = el.querySelector("#ml");
  const form = el.querySelector("#mf");
  const toolsEl = el.querySelector("#tools");
  const drawTools = () => {
    toolsEl.innerHTML = String(html`${html`<label class="w5q mkq">${searchIc}<input type="search" name="q" value="${f.q}" placeholder="${tr("mk.search")}" autocomplete="off" aria-label="${tr("market.search")}"></label>`}
      ${sel("categoryId", [["", tr("market.all_instruments")], ...cats.map((c) => [c.id, td(c.name)])], f.categoryId, tr("home.instrument"))}${sel("sort", SORTS, f.sort, tr("find.sort"))}`);
  };
  const draw = () =>
    view(listEl, () => api.market({ ...(f.q ? { q: f.q } : {}), kind: f.kind, ...(f.categoryId ? { categoryId: f.categoryId } : {}), sort: f.sort }), ({ notes }) => {
      el.querySelector("#cnt").innerHTML = String(f.q ? html`${tr("mk.results", { n: notes.length })}` : html`${SEG.find(([k]) => k === f.kind)[1]} <em>${notes.length}</em>`);
      const pill = el.querySelector(`[data-segn="${f.kind}"]`);
      for (const i of el.querySelectorAll("[data-segn]")) i.hidden = i !== pill;
      if (pill) pill.textContent = notes.length;
      return notes.length
        ? html`<div class="mkl"><div class="mklt"><span>${tr("market.score")}</span><span>${tr("common.teacher")}</span><span>${tr("market.price")}</span></div>${notes.map(row)}</div>`
        : html`<div class="w5e"><b>${tr("market.no_match")}</b><span>${tr("market.no_match_sub")}</span></div>`;
    });
  const sync = () => history.replaceState(null, "", `/market?kind=${f.kind}${f.q ? `&q=${encodeURIComponent(f.q)}` : ""}${f.categoryId ? `&cat=${f.categoryId}` : ""}${f.sort !== "popular" ? `&sort=${f.sort}` : ""}`);
  let t;
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    if (e.target.name !== "q") return;
    clearTimeout(t);
    t = setTimeout(() => ((f.q = e.target.value.trim()), sync(), draw()), 350);
  });
  form.addEventListener("change", (e) => {
    if (e.target.name === "q") return;
    f[e.target.name] = e.target.value;
    sync();
    draw();
  });
  // 내가 산 악보 N
  whenReady().then(() => session.user && api.purchasedNotes().then(({ notes }) => {
    const a = el.querySelector("#mine");
    a.textContent = tr("mk.mine", { n: notes.length });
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
  drawTools();
  draw();
}

export async function marketDetailPage(el, { params, query }) {
  let tab = ["info", "teacher", "review"].includes(query.tab) ? query.tab : "info";
  const data = await view(el, () => Promise.all([api.marketNote(params.id), tradeOpen()]).then(([d, open]) => ({ ...d, open })), (d) => render(d));
  if (!data) return;
  function render({ note: n, samePiece, teacher, reviews, open }) {
    const kind = SEG.find(([k]) => k === n.kind)?.[1] ?? "";
    return html`<div class="w5 w5F"><div class="fin mkd w6md"><a class="bk" href="/market">‹ ${tr("nav.market")}</a><div class="w6mg"><div class="w6mc">
      <div class="bgs"><span>${kind} · ${td(n.category?.name) ?? ""}</span>${badges(n)}</div><h1>${n.title}</h1>${n.composer ? html`<p class="cp">${n.composer}</p>` : ""}
      <div class="rl">${stars(n)}<span>${tr("market.reviews_n", { n: n.reviewCount })}</span><span>${tr("market.purchases_n", { n: n.purchaseCount })}</span></div>
      <a class="w6by" href="/teachers/${n.expert.id}">${avatar(n.expert)}<span><b>${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html`<em>(${n.expert.careerLine})</em>` : ""}</span><i aria-hidden="true">›</i></a>
      <div class="w6tabs" role="tablist">${[["info", tr("market.tab_info")], ["teacher", tr("common.teacher")], ["review", html`${tr("market.review")} <i>${reviews.length}</i>`]].map(([k, l]) => html`<button type="button" role="tab" data-tab="${k}" class="${tab === k ? "on" : ""}" aria-selected="${tab === k}">${l}</button>`)}</div>
      <section class="w6p">${tab === "info" ? info(n, samePiece) : tab === "teacher" ? teacherTab(n, teacher) : reviewTab(reviews)}</section>
      </div><aside class="w6buy"><small>${tr("market.one_piece")}</small><b>${won(n.priceKrw)}</b>${open ? html`<button type="button" class="fbt or" data-buy>${tr("market.buy")}</button>` : closedButton("fbt or")}<button type="button" class="fbt ol" data-pv>${tr("market.preview_btn")}</button>
        <dl class="kv"><dt>${tr("market.amount")}</dt><dd>${tr("market.pages_pdf", { n: n.pageCount })}</dd><dt>${tr("market.how_get")}</dt><dd>${tr("market.after_pay")}</dd></dl><p class="mkn">${tr("market.pay_opens")}</p><p class="mkn"><b>${tr("mk.no_refund")}</b></p></aside></div></div><div class="fsp"></div></div>`;
  }
  function info(n, samePiece) {
    return html`${n.tagline ? html`<blockquote>“${n.tagline}”</blockquote>` : ""}
      ${n.includes.length ? html`<div class="w6inc"><p>${tr("market.includes")}</p><ul>${n.includes.map((x) => html`<li>${x}</li>`)}</ul><small>${tr("market.after_pay")}</small></div>` : ""}
      <div class="ms"><div class="mh"><h2>${tr("market.same_piece")}</h2></div>${samePiece.length ? html`<div class="mkl">${samePiece.map(row)}</div>` : html`<p class="nr">${tr("market.no_same")}</p>`}</div>`;
  }
  function teacherTab(n, t) {
    return html`<div class="w6tc"><div class="hd">${avatar(n.expert)}<div><b>${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html`<span class="ap">${n.expert.careerLine}</span>` : ""}<small>${td(n.category?.name)} · ${tr("market.count", { n: t.noteCount })} · ${tr("market.total_purchases", { n: t.totalPurchases })}</small></div></div>
      <a class="fbt or" href="/teachers/${n.expert.id}">${tr("market.view_profile")} ›</a><p class="nt">${tr("market.lessons_too")}</p></div>
      <div class="ms"><div class="mh"><h2>${tr("market.other_scores")}</h2></div>${t.otherNotes.length ? html`<div class="mkl">${t.otherNotes.map(row)}</div>` : html`<p class="nr">${tr("market.no_other")}</p>`}</div>`;
  }
  function reviewTab(reviews) {
    const avg = reviews.length ? (reviews.reduce((s, r) => s + r.stars, 0) / reviews.length).toFixed(1) : null;
    return html`<div class="ms"><div class="mh"><h2>${tr("market.review")} <em>${reviews.length}</em></h2>${avg ? html`<span class="mrv lg"><i>★</i>${avg}</span>` : ""}</div>
      ${reviews.length ? reviews.map((r) => html`<div class="rr"><span class="fst">${[1, 2, 3, 4, 5].map((i) => html`<i class="${i <= r.stars ? "on" : ""}">★</i>`)}</span>${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}<div class="who"><span><small>${dateText(r.createdAt)}</small></span></div></div>`) : html`<p class="nr">${tr("teacher.no_reviews")}</p>`}</div>`;
  }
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
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/market/${params.id}`)}`);
    // 구매 창: 결제 수단 안내 · 환불 없음 동의 → 결제창
    const ok = await confirmDialog({
      title: tr("mk.buy_title"),
      body: esc(`${data.note.title} · ${won(data.note.priceKrw)}`) + "<br>" + esc(tr("mk.methods")),
      fields: [{ key: "agree", type: "checkbox", text: tr("mk.agree") }],
      ok: tr("mk.pay", { amount: won(data.note.priceKrw) }),
      validate: (v) => (v.agree ? null : tr("mk.need_agree")),
    });
    if (!ok) return;
    busy(b, async () => {
      const { order } = await api.purchaseNote(params.id);
      await startPayment(order.id);
    });
  });
}

/** 첫 쪽 맛보기(웹 v6): 첫 맛보기 쪽을 화면 가운데 크게 열고 워터마크를 얹는다. 닫기 · 바깥 · Esc로 닫힌다 */
async function openPreview(n) {
  const { pages } = await api.notePages(n.id);
  const first = pages.find((p) => p.preview && p.mediaId) ?? pages.find((p) => p.mediaId);
  const url = first ? (await api.mediaAccess(first.mediaId)).url : null;
  const ov = document.createElement("div");
  ov.className = "mk-pvw";
  ov.innerHTML = String(html`<div class="pn" role="dialog" aria-modal="true" aria-label="${tr("market.preview_first")}"><div class="mk-pvh"><b>${n.title}</b><small>${first ? tr("market.page_preview", { n: first.pageNo }) : tr("market.preview")} · ${tr("market.total_pages", { n: n.pageCount })}</small><button type="button" data-x aria-label="${tr("common.close")}">✕</button></div>
    <div class="pg">${url ? html`<img src="${url}" alt="${tr("market.page_preview", { n: first.pageNo })}">` : html`<p class="sub" style="padding:40px;text-align:center">${tr("market.no_preview")}</p>`}<span class="wm" aria-hidden="true">${tr("market.wm")}</span></div>
    <p class="nt">${tr("mk.preview_bars")} · ${tr("market.buy_clean")}</p></div>`);
  const close = () => {
    document.removeEventListener("keydown", onKey);
    ov.remove();
  };
  const onKey = (e) => e.key === "Escape" && close();
  ov.addEventListener("click", (e) => (e.target === ov || e.target.closest("[data-x]")) && close());
  document.addEventListener("keydown", onKey);
  document.body.append(ov);
}
