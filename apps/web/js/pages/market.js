// 악보마켓(앱 v14 A안 목록 · B안 상세) — 검색(곡명 · 작곡가 · 선생님) · 클래식 해석/편곡 악보 · 악기 · 정렬,
// 한 줄 목록(HOT n · NEW · 지난주 대비 ▲▼), 상세 탭(악보 정보 · 선생님 · 리뷰). 맛보기 · 구매는 노트 화면(/notes/:id).
import { api } from "../api.js";
import { teacherName } from "../labels.js";
import { busy, dateText, html, raw, state, view, won } from "../shared/ui.js";
import { t as tr, td } from "../shared/i18n.js";
import { startPayment } from "../pay-flow.js";
import { session, whenReady } from "../session.js";
import { go } from "../router.js";

const SEG = [["annotated", tr("market.annotated")], ["arrangement", tr("market.arrangement")]];
const SORTS = [["popular", tr("market.popular")], ["rating", tr("sort.rating")], ["reviews", tr("sort.reviews")], ["recent", tr("market.recent")], ["price", tr("sort.price")], ["price_desc", tr("sort.price_desc")]];

const change = (n) =>
  n.isNew && n.rank == null ? ""
  : n.rankChange == null ? html`<span class="mk-ch">–</span>`
  : n.rankChange > 0 ? html`<span class="mk-ch up">▲${n.rankChange}</span>`
  : n.rankChange < 0 ? html`<span class="mk-ch dn">▼${-n.rankChange}</span>`
  : html`<span class="mk-ch">–</span>`;

function row(n) {
  return html`<a class="mk-row" href="/market/${n.id}">
    <span class="mk-cov" aria-hidden="true">${(n.composer ?? n.title)[0]}</span>
    <span class="mk-main"><span class="mk-badges">${n.hot ? html`<i class="tag hot">HOT ${n.rank}</i>` : ""}${n.isNew ? html`<i class="tag">NEW</i>` : ""}${change(n)}</span>
      <b>${n.title}</b><small>${n.composer ?? ""}</small>
      <small><b class="mk-tn">${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html` <span class="mk-ap">(${n.expert.careerLine})</span>` : ""}</small></span>
    <span class="mk-side"><b>${won(n.priceKrw)}</b><small>${n.reviewCount ? `★ ${n.rating} (${n.reviewCount})` : tr("market.no_reviews")}</small></span></a>`;
}

export async function marketPage(el, ctx) {
  const q = ctx.query;
  const f = { q: q.q ?? "", kind: SEG.some(([k]) => k === q.kind) ? q.kind : "annotated", categoryId: q.cat ?? "", sort: SORTS.some(([k]) => k === q.sort) ? q.sort : "popular" };
  const cats = ((await api.categories().catch(() => ({ categories: [] }))).categories ?? []).filter((c) => c.parentId);
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${tr("nav.market")}</h1><p>${tr("market.intro")}</p></div>
    <form id="mf" class="w4bar v14">
      <input class="inp" type="search" name="q" placeholder="${tr("market.search")}" value="${f.q}" style="flex-basis:100%">
      <div class="gseg" role="tablist">${SEG.map(([k, n]) => html`<button type="button" data-seg="${k}" class="${f.kind === k ? "on" : ""}">${n}</button>`)}</div>
      <div class="row" style="gap:8px;align-items:center;flex-basis:100%"><b id="cnt">${tr("market.score")}</b><span style="flex:1"></span>
        <select class="inp" name="categoryId" style="width:auto"><option value="">${tr("market.all_instruments")}</option>${cats.map((c) => html`<option value="${c.id}"${f.categoryId === c.id ? raw(" selected") : ""}>${td(c.name)}</option>`)}</select>
        <select class="inp" name="sort" style="width:auto">${SORTS.map(([k, n]) => html`<option value="${k}"${f.sort === k ? raw(" selected") : ""}>${n}</option>`)}</select></div>
    </form><div id="ml" style="margin-top:12px"></div>
    <p class="note" style="margin:20px 0 60px">${tr("market.personal_use")}</p></div>`);
  const listEl = el.querySelector("#ml");
  const form = el.querySelector("#mf");
  const draw = () =>
    view(listEl, () => api.market({ ...(f.q ? { q: f.q } : {}), kind: f.kind, ...(f.categoryId ? { categoryId: f.categoryId } : {}), sort: f.sort }), ({ notes }) => {
      el.querySelector("#cnt").textContent = tr("market.count", { n: notes.length });
      return notes.length ? html`<div class="mk-list">${notes.map(row)}</div>` : state.empty(tr("market.no_match"), tr("market.no_match_sub"));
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
  form.addEventListener("click", (e) => {
    const s = e.target.closest("[data-seg]");
    if (!s) return;
    f.kind = s.dataset.seg;
    for (const b of form.querySelectorAll("[data-seg]")) b.classList.toggle("on", b === s);
    sync();
    draw();
  });
  draw();
}

export async function marketDetailPage(el, { params, query }) {
  let tab = ["info", "teacher", "review"].includes(query.tab) ? query.tab : "info";
  const data = await view(el, () => api.marketNote(params.id), (d) => render(d));
  if (!data) return;
  function render({ note: n, samePiece, teacher, reviews }) {
    return html`<div class="wrap"><div class="pgh"><a class="back" href="/market">${tr("nav.market")}</a>
      <p class="mk-badges">${n.hot ? html`<i class="tag hot">HOT ${n.rank}</i>` : ""}${n.isNew ? html`<i class="tag">NEW</i>` : ""}</p>
      <h1>${n.title}</h1><p>${n.composer ?? ""} · ${n.reviewCount ? `★ ${n.rating} · ${tr("market.reviews_n", { n: n.reviewCount })}` : tr("market.no_reviews")} · ${tr("market.purchases_n", { n: n.purchaseCount })}</p>
      ${n.tagline ? html`<p class="quote" style="margin-top:10px">“${n.tagline}”</p>` : ""}
      <a class="mk-by" href="/teachers/${n.expert.id}"><span class="av">${(n.expert.displayName ?? "?")[0]}</span><span><b>${teacherName(n.expert.displayName)}</b>${n.expert.careerLine ? html` <em>(${n.expert.careerLine})</em>` : ""}</span><i aria-hidden="true">›</i></a></div>
      <div class="cols af"><div>
        <div class="tabs" role="tablist">${[["info", tr("market.tab_info")], ["teacher", tr("common.teacher")], ["review", tr("market.reviews_n", { n: reviews.length })]].map(([k, l]) => html`<button type="button" data-tab="${k}" class="${tab === k ? "on" : ""}">${l}</button>`)}</div>
        <div id="tb">${tab === "info" ? info(n, samePiece) : tab === "teacher" ? teacherTab(n, teacher) : reviewTab(reviews)}</div>
      </div><aside class="stick"><div class="prod"><div class="pt"><span>${tr("market.pages_sheet", { n: n.pageCount })}</span><b>${won(n.priceKrw)}</b></div>
        <p class="note">${tr("market.pay_opens")}</p>
        <button type="button" class="b dk w" data-buy>${tr("market.buy")}</button><button type="button" class="b w" style="margin-top:6px" data-pv>${tr("market.preview_btn")}</button></div></aside></div></div>`;
  }
  function info(n, samePiece) {
    return html`${n.includes.length ? html`<div class="pn"><h3>${tr("market.includes")}</h3><p class="chips">${n.includes.map((x) => html`<span class="chip">${x}</span>`)}</p></div>` : ""}
      <div class="pn"><h3>${tr("market.preview_first")} <small>${tr("market.preview_of", { n: n.pageCount })}</small></h3><button type="button" class="b" data-pv>${tr("market.open_preview")}</button></div>
      <div class="pn"><h3>${tr("market.same_piece")}</h3>${samePiece.length ? html`<div class="mk-list">${samePiece.map(row)}</div>` : html`<p class="sub">${tr("market.no_same")}</p>`}</div>`;
  }
  function teacherTab(n, t) {
    return html`<div class="pn"><h3>${n.expert.displayName ?? tr("common.teacher")} <small>${n.expert.careerLine ?? ""}</small></h3>
      <p class="sub">${td(n.category.name)} · ${tr("market.count", { n: t.noteCount })} · ${tr("market.total_purchases", { n: t.totalPurchases })}</p>
      <p style="margin-top:10px"><a class="b" href="/teachers/${n.expert.id}">${tr("market.view_profile")}</a></p></div>
      <div class="pn"><h3>${tr("market.other_scores")}</h3>${t.otherNotes.length ? html`<div class="mk-list">${t.otherNotes.map(row)}</div>` : html`<p class="sub">${tr("market.lessons_too")}</p>`}</div>`;
  }
  function reviewTab(reviews) {
    return reviews.length
      ? html`<div class="tl">${reviews.map((r) => html`<div><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)} <small style="display:inline">${dateText(r.createdAt)}</small></b>${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}</div>`)}</div>`
      : state.empty(tr("teacher.no_reviews"));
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
    <p class="nt">${tr("market.buy_clean")}</p></div>`);
  const close = () => {
    document.removeEventListener("keydown", onKey);
    ov.remove();
  };
  const onKey = (e) => e.key === "Escape" && close();
  ov.addEventListener("click", (e) => (e.target === ov || e.target.closest("[data-x]")) && close());
  document.addEventListener("keydown", onKey);
  document.body.append(ov);
}
