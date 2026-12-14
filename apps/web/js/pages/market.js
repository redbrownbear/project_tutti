// 악보마켓(앱 v14 A안 목록 · B안 상세) — 검색(곡명 · 작곡가 · 선생님) · 클래식 해석/편곡 악보 · 악기 · 정렬,
// 한 줄 목록(HOT n · NEW · 지난주 대비 ▲▼), 상세 탭(악보 정보 · 선생님 · 리뷰). 맛보기 · 구매는 노트 화면(/notes/:id).
import { api } from "../api.js";
import { busy, dateText, html, raw, state, view, won } from "../shared/ui.js";
import { startPayment } from "../pay-flow.js";
import { session, whenReady } from "../session.js";
import { go } from "../router.js";

const SEG = [["annotated", "클래식 해석"], ["arrangement", "편곡 악보"]];
const SORTS = [["popular", "인기"], ["rating", "평점 높은"], ["reviews", "리뷰 많은"], ["recent", "최신"], ["price", "가격 낮은"], ["price_desc", "가격 높은"]];

const change = (n) =>
  n.isNew && n.rank == null ? html`<span class="mk-ch new">NEW</span>`
  : n.rankChange == null ? html`<span class="mk-ch">–</span>`
  : n.rankChange > 0 ? html`<span class="mk-ch up">▲${n.rankChange}</span>`
  : n.rankChange < 0 ? html`<span class="mk-ch dn">▼${-n.rankChange}</span>`
  : html`<span class="mk-ch">–</span>`;

function row(n) {
  return html`<a class="mk-row" href="/market/${n.id}">
    <span class="mk-cov" aria-hidden="true">${(n.composer ?? n.title)[0]}</span>
    <span class="mk-main"><span class="mk-badges">${n.hot ? html`<i class="tag hot">HOT ${n.rank}</i>` : ""}${n.isNew ? html`<i class="tag">NEW</i>` : ""}${change(n)}</span>
      <b>${n.title}</b><small>${n.composer ?? ""}</small>
      <small><b class="mk-tn">${n.expert.displayName ?? "선생님"} 선생님</b>${n.expert.careerLine ? html` <span class="mk-ap">(${n.expert.careerLine})</span>` : ""}</small></span>
    <span class="mk-side"><b>${won(n.priceKrw)}</b><small>${n.reviewCount ? `★ ${n.rating} (${n.reviewCount})` : "리뷰 없음"}</small></span></a>`;
}

export async function marketPage(el, ctx) {
  const q = ctx.query;
  const f = { q: q.q ?? "", kind: SEG.some(([k]) => k === q.kind) ? q.kind : "annotated", categoryId: q.cat ?? "", sort: SORTS.some(([k]) => k === q.sort) ? q.sort : "popular" };
  const cats = ((await api.categories().catch(() => ({ categories: [] }))).categories ?? []).filter((c) => c.parentId);
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>악보마켓</h1><p>선생님이 직접 필기한 해석 악보 · 편곡 악보를 곡 단위로 사요.</p></div>
    <form id="mf" class="w4bar v14">
      <input class="inp" type="search" name="q" placeholder="곡명 · 작곡가 · 선생님 이름" value="${f.q}" style="flex-basis:100%">
      <div class="gseg" role="tablist">${SEG.map(([k, n]) => html`<button type="button" data-seg="${k}" class="${f.kind === k ? "on" : ""}">${n}</button>`)}</div>
      <div class="row" style="gap:8px;align-items:center;flex-basis:100%"><b id="cnt">악보</b><span style="flex:1"></span>
        <select class="inp" name="categoryId" style="width:auto"><option value="">악기 전체</option>${cats.map((c) => html`<option value="${c.id}"${f.categoryId === c.id ? raw(" selected") : ""}>${c.name}</option>`)}</select>
        <select class="inp" name="sort" style="width:auto">${SORTS.map(([k, n]) => html`<option value="${k}"${f.sort === k ? raw(" selected") : ""}>${n}</option>`)}</select></div>
    </form><div id="ml" style="margin-top:12px"></div>
    <p class="note" style="margin:20px 0 60px">개인 연습용이에요. 복제 · 공유 · 재판매는 할 수 없어요.</p></div>`);
  const listEl = el.querySelector("#ml");
  const form = el.querySelector("#mf");
  const draw = () =>
    view(listEl, () => api.market({ ...(f.q ? { q: f.q } : {}), kind: f.kind, ...(f.categoryId ? { categoryId: f.categoryId } : {}), sort: f.sort }), ({ notes }) => {
      el.querySelector("#cnt").textContent = `악보 ${notes.length}개`;
      return notes.length ? html`<div class="mk-list">${notes.map(row)}</div>` : state.empty("조건에 맞는 악보가 없어요", "다른 검색어나 악기를 골라 보세요.");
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
    return html`<div class="wrap"><div class="pgh"><a class="back" href="/market">악보마켓</a>
      <p class="mk-badges">${n.hot ? html`<i class="tag hot">HOT ${n.rank}</i>` : ""}${n.isNew ? html`<i class="tag">NEW</i>` : ""}</p>
      <h1>${n.title}</h1><p>${n.composer ?? ""} · ${n.reviewCount ? `★ ${n.rating} · 리뷰 ${n.reviewCount}` : "리뷰 없음"} · 구매 ${n.purchaseCount}</p>
      ${n.tagline ? html`<p class="quote" style="margin-top:10px">“${n.tagline}”</p>` : ""}
      <a class="mk-by" href="/teachers/${n.expert.id}"><span class="av">${(n.expert.displayName ?? "선")[0]}</span><span><b>${n.expert.displayName ?? "선생님"} 선생님</b>${n.expert.careerLine ? html` <em>(${n.expert.careerLine})</em>` : ""}</span><i aria-hidden="true">›</i></a></div>
      <div class="cols af"><div>
        <div class="tabs" role="tablist">${[["info", "악보 정보"], ["teacher", "선생님"], ["review", `리뷰 ${reviews.length}`]].map(([k, l]) => html`<button type="button" data-tab="${k}" class="${tab === k ? "on" : ""}">${l}</button>`)}</div>
        <div id="tb">${tab === "info" ? info(n, samePiece) : tab === "teacher" ? teacherTab(n, teacher) : reviewTab(reviews)}</div>
      </div><aside class="stick"><div class="prod"><div class="pt"><span>${n.pageCount}쪽 악보</span><b>${won(n.priceKrw)}</b></div>
        <p class="note">결제하면 바로 모든 쪽이 열려요. 디지털 악보라 구매 뒤 환불이 어려워요.</p>
        <button type="button" class="b dk w" data-buy>구매하기</button><button type="button" class="b w" style="margin-top:6px" data-pv>첫 쪽 맛보기</button></div></aside></div></div>`;
  }
  function info(n, samePiece) {
    return html`${n.includes.length ? html`<div class="pn"><h3>담긴 것</h3><p class="chips">${n.includes.map((x) => html`<span class="chip">${x}</span>`)}</p></div>` : ""}
      <div class="pn"><h3>첫 쪽 맛보기 <small>전체 ${n.pageCount}쪽 중 첫 쪽 · LessonLink 맛보기</small></h3><button type="button" class="b" data-pv>맛보기 열기</button></div>
      <div class="pn"><h3>같은 곡 다른 해석</h3>${samePiece.length ? html`<div class="mk-list">${samePiece.map(row)}</div>` : html`<p class="sub">아직 다른 선생님의 해석이 없어요.</p>`}</div>`;
  }
  function teacherTab(n, t) {
    return html`<div class="pn"><h3>${n.expert.displayName ?? "선생님"} <small>${n.expert.careerLine ?? ""}</small></h3>
      <p class="sub">${n.category.name} · 악보 ${t.noteCount}개 · 누적 구매 ${t.totalPurchases}</p>
      <p style="margin-top:10px"><a class="b" href="/teachers/${n.expert.id}">선생님 프로필 보기</a></p></div>
      <div class="pn"><h3>이 선생님의 다른 악보</h3>${t.otherNotes.length ? html`<div class="mk-list">${t.otherNotes.map(row)}</div>` : html`<p class="sub">레슨도 받을 수 있어요. 프로필에서 확인해 보세요.</p>`}</div>`;
  }
  function reviewTab(reviews) {
    return reviews.length
      ? html`<div class="tl">${reviews.map((r) => html`<div><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)} <small style="display:inline">${dateText(r.createdAt)}</small></b>${r.body ? html`<p style="white-space:pre-line">${r.body}</p>` : ""}</div>`)}</div>`
      : state.empty("아직 리뷰가 없어요");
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
  ov.innerHTML = String(html`<div class="pn" role="dialog" aria-modal="true" aria-label="첫 쪽 맛보기"><div class="mk-pvh"><b>${n.title}</b><small>${first ? `${first.pageNo}쪽 · 맛보기` : "맛보기"} · 전체 ${n.pageCount}쪽</small><button type="button" data-x aria-label="닫기">✕</button></div>
    <div class="pg">${url ? html`<img src="${url}" alt="${first.pageNo}쪽 맛보기">` : html`<p class="sub" style="padding:40px;text-align:center">맛보기 쪽이 아직 없어요.</p>`}<span class="wm" aria-hidden="true">LessonLink 맛보기</span></div>
    <p class="nt">구매하면 모든 쪽을 깨끗하게 볼 수 있어요.</p></div>`);
  const close = () => {
    document.removeEventListener("keydown", onKey);
    ov.remove();
  };
  const onKey = (e) => e.key === "Escape" && close();
  ov.addEventListener("click", (e) => (e.target === ov || e.target.closest("[data-x]")) && close());
  document.addEventListener("keydown", onKey);
  document.body.append(ov);
}
