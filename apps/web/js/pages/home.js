// 홈 · 선생님 찾기 — 장르(상위 분야) → 악기(하위 분야) → 선생님 카드. 목록 · 분야는 모두 서버 값.
import { api } from "../api.js";
import { html, raw, state, view } from "../shared/ui.js";

const P2 = (n) => String(n).padStart(2, "0");

export async function homePage(el, ctx) {
  el.innerHTML = String(html`<section class="hero"><div class="wrap"><div>
      <div class="eyebrow">Masterclass Notes</div>
      <h1>마스터의 한마디를,<br><em>내 악보 위에</em></h1>
      <p>연주 영상과 악보를 보내 두면, 선생님이 내 악보 위에 직접 필기해 돌려줘요. 선생님과 시간을 맞출 필요가 없어요.</p></div>
      <ol class="hsteps">
        <li><b>01</b><div>선생님 고르기<small>장르 · 악기로 찾아요</small></div></li>
        <li><b>02</b><div>연주 영상(또는 녹음)과 악보 보내기<small>결제한 뒤 주문에서 올려요</small></div></li>
        <li><b>03</b><div>선생님 코멘트 받기<small>도착하면 알림으로 알려 드려요</small></div></li>
      </ol></div></section>
    <section class="wrap fbar" id="find"><div id="gen"></div><div id="list"></div></section>
    <section class="how"><div class="wrap"><div class="eyebrow">How it works</div><h2>시간 맞출 필요 없이 받는 코멘트</h2>
      <ol><li><b>01</b><strong>선생님 고르기</strong>분야를 고르고 선생님 프로필에서 경력과 상품을 확인해요.</li>
      <li><b>02</b><strong>연주와 악보 보내기</strong>영상이 없으면 녹음만 올려도 돼요.</li>
      <li><b>03</b><strong>코멘트 받기</strong>선생님이 연주를 끝까지 보고 남긴 코멘트가 도착해요.</li></ol></div></section>`);

  const genEl = el.querySelector("#gen");
  const listEl = el.querySelector("#list");
  const data = await view(genEl, () => api.categories(), () => null);
  if (!data) return;
  const all = data.categories ?? [];
  const genres = all.filter((c) => !c.parentId);
  if (!genres.length) {
    genEl.innerHTML = String(state.empty("아직 열린 분야가 없어요", "운영팀이 분야를 열면 여기에 보여요."));
    return;
  }
  const sel = { gen: ctx.query.gen && genres.some((g) => g.id === ctx.query.gen) ? ctx.query.gen : genres[0].id, inst: ctx.query.inst ?? "" };

  function drawFilters() {
    const kids = all.filter((c) => c.parentId === sel.gen);
    genEl.innerHTML = String(html`<div class="gseg" role="tablist" aria-label="장르">${genres.map(
      (g) => html`<button type="button" role="tab" data-gen="${g.id}" class="${g.id === sel.gen ? "on" : ""}" aria-selected="${g.id === sel.gen}">${g.name}${g.isOpen === false ? html` <small class="note">오픈 예정</small>` : ""}</button>`,
    )}</div>
    ${kids.length ? html`<div class="itabs" role="tablist" aria-label="악기"><button type="button" data-inst="" class="${sel.inst ? "" : "on"}">전체</button>${kids.map(
      (k) => html`<button type="button" data-inst="${k.id}" class="${sel.inst === k.id ? "on" : ""}">${k.name}</button>`,
    )}</div>` : ""}`);
  }

  async function drawList() {
    const categoryId = sel.inst || sel.gen;
    if (genres.find((g) => g.id === sel.gen)?.isOpen === false) {
      listEl.onclick = null;
      listEl.innerHTML = String(state.empty("곧 열리는 분야예요", "지금은 음악 분야부터 선생님을 만날 수 있어요."));
      return;
    }
    let experts = [];
    let cursor = null;
    const more = async () => {
      const r = await api.experts({ categoryId, cursor: cursor ?? undefined, limit: 24 });
      experts = experts.concat(r.experts ?? []);
      cursor = r.nextCursor;
    };
    await view(listEl, more, () => render());
    function render() {
      const n = experts.length;
      if (!n) return state.empty("조건에 맞는 선생님이 아직 없어요", "다른 분야를 골라 보세요.");
      return html`<div class="mlabel"><span>THE MASTERS</span><b>${P2(n)}<em>명${cursor ? "+" : ""}</em></b></div>
        <div class="tgrid">${experts.map((t, k) => card(t, k, n))}</div>
        ${cursor ? html`<p style="text-align:center;margin-top:20px"><button type="button" class="b" data-more>더 보기</button></p>` : ""}`;
    }
    listEl.onclick = async (e) => {
      const btn = e.target.closest("[data-more]");
      if (!btn) return;
      btn.disabled = true;
      await more().catch(() => {});
      listEl.innerHTML = String(render());
    };
  }

  genEl.addEventListener("click", (e) => {
    const g = e.target.closest("[data-gen]");
    const i = e.target.closest("[data-inst]");
    if (g) {
      sel.gen = g.dataset.gen;
      sel.inst = "";
    } else if (i) sel.inst = i.dataset.inst;
    else return;
    history.replaceState(null, "", `#/?gen=${sel.gen}${sel.inst ? `&inst=${sel.inst}` : ""}`);
    drawFilters();
    drawList();
  });
  drawFilters();
  drawList();
}

function card(t, k, n) {
  const name = t.displayName || "이름 없음";
  const cats = (t.categories ?? []).map((c) => c.name);
  return html`<a class="tc" href="#/teachers/${t.id}" aria-label="${name} 선생님 프로필">
    <span class="gl" aria-hidden="true">${name[0]}</span>
    <div class="tp"><span>${cats[0] ?? ""}</span><span>${P2(k + 1)} / ${P2(n)}</span></div>
    <div><div class="nm">${name}</div><i class="ln"></i>
    ${cats.length > 1 ? html`<div class="affl">${cats.slice(1, 4).map((c) => html`<span class="aff">${c}</span>`)}</div>` : raw("")}
    <div class="cr">${t.headline ?? ""}</div>
    <div class="ft">프로필 보기 ›</div></div></a>`;
}
