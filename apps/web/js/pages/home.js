// 홈 · 선생님 찾기(웹 v4) — 큰 분류 → (음악) 장르 → 악기 → 큐레이션 줄 · 맞춤 추천 → 필터 막대 → 선생님 목록.
// 목록 · 분야 · 줄 조건 · 추천 순서는 모두 서버가 정한다. 숨긴 줄 · 맞춤 추천 답은 이 기기에만 둔다.
import { teacherName } from "../labels.js";
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, html, raw, state, toast, view } from "../shared/ui.js";
import { go } from "../router.js";

const P2 = (n) => String(n).padStart(2, "0");
const GENRES = [["classical", "클래식"], ["popular", "실용음악"], ["gugak", "국악"]];
const ROWS = [
  ["major", "입시 · 콩쿠르 · 유학 준비", "전공 레슨을 하는 선생님"],
  ["new", "새로 합류한 선생님", "첫 코멘트를 기다려요 · 순서가 매일 바뀌어요"],
  ["offline", "대면 레슨도 가능해요", "직접 만나서 배울 수 있어요"],
  ["loved", "후기가 많은 선생님", "수강생 후기가 많이 쌓였어요"],
  ["beginner", "초보자에게 잘 맞는 선생님", "취미로 배우는 분께"],
];
const SORTS = [["", "추천순"], ["rating", "평점 높은 순"], ["reviews", "후기 많은 순"], ["reply_fast", "회신 빠른 순"], ["price", "가격 낮은 순"], ["price_desc", "가격 높은 순"]];
const LEVEL = { major: "전공생 · 현역", prep: "전공 준비 중", hobby: "취미로 배워요" };
const MODE = { comment: "악보 코멘트", online: "온라인 레슨", offline: "대면 레슨" };
const HIDE_KEY = "ll-hidden-rows";
const FIT_KEY = "ll-fit";

const load = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "") ?? d;
  } catch {
    return d;
  }
};
const save = (k, v) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* 저장 못 해도 화면은 그대로 */
  }
};
const fitQuery = (fit) => (fit ? { ...(fit.level ? { level: fit.level } : {}), ...(fit.piece ? { piece: fit.piece } : {}), ...(fit.modes?.length ? { modes: fit.modes.join(",") } : {}) } : {});
const fitText = (fit) => [fit.level ? LEVEL[fit.level] : "", fit.piece ? `「${fit.piece}」` : "", (fit.modes ?? []).map((m) => MODE[m]).join(" · ")].filter(Boolean).join(" · ");

export async function homePage(el, ctx) {
  el.innerHTML = String(html`<section class="hero"><div class="wrap"><div>
      <div class="eyebrow">Masterclass Notes</div>
      <h1>마스터의 한마디를,<br><em>내 악보 위에</em></h1>
      <p>연주 영상과 악보를 보내 두면, 선생님이 내 악보 위에 직접 필기해 돌려줘요. 선생님과 시간을 맞출 필요가 없어요.</p></div>
      <ol class="hsteps">
        <li><b>01</b><div>선생님 고르기<small>분야 · 장르 · 악기로 찾아요</small></div></li>
        <li><b>02</b><div>연주 영상(또는 녹음)과 악보 보내기<small>결제한 뒤 주문에서 올려요</small></div></li>
        <li><b>03</b><div>선생님 코멘트 받기<small>도착하면 알림으로 알려 드려요</small></div></li>
      </ol></div></section>
    <section class="wrap fbar" id="find"><div id="gen"></div><div id="fit"></div><div id="rows"></div><div id="bar"></div><div id="list"></div></section>
    <section class="how"><div class="wrap"><div class="eyebrow">How it works</div><h2>시간 맞출 필요 없이 받는 코멘트</h2>
      <ol><li><b>01</b><strong>선생님 고르기</strong>분야를 고르고 선생님 프로필에서 경력과 상품을 확인해요.</li>
      <li><b>02</b><strong>연주와 악보 보내기</strong>영상이 없으면 녹음만 올려도 돼요.</li>
      <li><b>03</b><strong>코멘트 받기</strong>선생님이 연주를 끝까지 보고 남긴 코멘트가 도착해요.</li></ol></div></section>`);

  const genEl = el.querySelector("#gen");
  const fitEl = el.querySelector("#fit");
  const rowsEl = el.querySelector("#rows");
  const barEl = el.querySelector("#bar");
  const listEl = el.querySelector("#list");
  const data = await view(genEl, () => api.categories(), () => null);
  if (!data) return;
  const all = data.categories ?? [];
  const tops = all.filter((c) => !c.parentId);
  if (!tops.length) {
    genEl.innerHTML = String(state.empty("아직 열린 분야가 없어요", "운영팀이 분야를 열면 여기에 보여요."));
    return;
  }
  const q = ctx.query;
  const sel = {
    gen: q.gen && tops.some((g) => g.id === q.gen) ? q.gen : tops[0].id,
    genre: GENRES.some(([k]) => k === q.genre) ? q.genre : "",
    inst: q.inst ?? "",
    segment: "",
  };
  const f = { q: "", schoolId: "", gender: "", ageBand: "", professor: "", verified: "", sort: "", sido: "", favorites: "" };
  let fit = load(FIT_KEY, null);
  let hidden = load(HIDE_KEY, []);
  await whenReady();
  let favCount = 0;
  if (session.user) favCount = ((await api.favoriteIds().catch(() => ({ ids: [] }))).ids ?? []).length;
  const [schools, regions] = await Promise.all([
    api.schools().then((r) => r.schools ?? []).catch(() => []),
    api.expertRegions().then((r) => r.regions ?? []).catch(() => []),
  ]);
  const top = () => tops.find((g) => g.id === sel.gen);
  const isMusic = () => top()?.slug === "music";
  const kids = () => all.filter((c) => c.parentId === sel.gen && (!sel.genre || !isMusic() || c.genre === sel.genre));
  const baseQuery = () => ({ categoryId: sel.inst || sel.gen, ...(isMusic() && sel.genre && !sel.inst ? { genre: sel.genre } : {}) });
  const syncUrl = () => history.replaceState(null, "", `/?gen=${sel.gen}${sel.genre ? `&genre=${sel.genre}` : ""}${sel.inst ? `&inst=${sel.inst}` : ""}`);

  function drawGen() {
    const k = kids();
    genEl.innerHTML = String(html`<div class="gseg" role="tablist" aria-label="큰 분류">${tops.map(
      (g) => html`<button type="button" role="tab" data-gen="${g.id}" class="${g.id === sel.gen ? "on" : ""}" aria-selected="${g.id === sel.gen}">${g.name}${g.isOpen === false ? html` <small class="note">오픈예정</small>` : ""}</button>`,
    )}</div>
    ${isMusic() ? html`<div class="gtabs" role="tablist" aria-label="장르"><button type="button" data-genre="" class="${sel.genre ? "" : "on"}">전체</button>${GENRES.map(
      ([key, name]) => html`<button type="button" data-genre="${key}" class="${sel.genre === key ? "on" : ""}">${name}</button>`,
    )}</div>` : ""}
    ${k.length ? html`<div class="itabs" role="tablist" aria-label="악기"><button type="button" data-inst="" class="${sel.inst ? "" : "on"}">전체</button>${k.map(
      (c) => html`<button type="button" data-inst="${c.id}" class="${sel.inst === c.id ? "on" : ""}">${c.name}</button>`,
    )}</div>` : ""}`);
  }

  function drawFit() {
    if (top()?.isOpen === false) return void (fitEl.innerHTML = "");
    fitEl.innerHTML = String(
      fit
        ? html`<div class="fitb"><div><b>맞춤 추천 중</b> <small>${fitText(fit)}</small></div><div class="row" style="gap:6px"><button type="button" class="b sm" data-fit="edit">다시 고르기</button><button type="button" class="b sm" data-fit="off">해제</button></div></div>`
        : html`<div class="fitb"><div><b>맞춤 추천 받기</b> <small>단계 · 곡 · 방식 · 모두 선택 · 1분이면 돼요</small></div><button type="button" class="b dk sm" data-fit="edit">맞춤 추천 받기</button></div>`,
    );
  }

  async function askFit() {
    const v = await confirmDialog({
      title: "맞춤 추천",
      body: "모두 고르지 않아도 돼요. 답은 이 기기에만 저장되고, 선생님 순서를 정하는 데만 써요.",
      fields: [
        { key: "level", label: "지금 단계", type: "select", options: [["", "고르지 않음"], ...Object.entries(LEVEL)], value: fit?.level ?? "" },
        { key: "piece", label: "지금 치는 곡(30자)", placeholder: "예) 쇼팽 발라드 1번", value: fit?.piece ?? "" },
        ...Object.entries(MODE).map(([k, label]) => ({ key: `m_${k}`, label: `${label}${k === "comment" ? "만" : "도"} 원해요`, type: "checkbox", value: fit?.modes?.includes(k) })),
      ],
      ok: "추천 보기",
    });
    if (!v) return;
    const next = { level: v.level || undefined, piece: v.piece ? v.piece.slice(0, 30) : undefined, modes: Object.keys(MODE).filter((k) => v[`m_${k}`]) };
    fit = next.level || next.piece || next.modes.length ? next : null;
    save(FIT_KEY, fit);
    drawAll();
  }

  function rowCard(t) {
    const name = t.displayName || "이름 없음";
    const role = [t.teachingSchool, t.headline].filter(Boolean).join(" · ") || (t.categories?.[0]?.name ?? "");
    return html`<a class="cc" href="/teachers/${t.id}"><div class="ph" aria-hidden="true">${t.isNew ? html`<i>NEW</i>` : ""}${name[0]}</div>
      <b>${name}</b><small>${role}</small><small>${t.stats.reviewCount ? `★ ${t.stats.averageStars ?? "-"} · 후기 ${t.stats.reviewCount}` : "첫 후기 전"}</small></a>`;
  }

  async function drawRows() {
    if (top()?.isOpen === false) return void (rowsEl.innerHTML = "");
    // 전공을 고르면 '초보자' 줄은 뺀다
    const rows = ROWS.filter(([k]) => !(k === "beginner" && (fit?.level === "major" || fit?.level === "prep")));
    const shown = rows.filter(([k]) => !hidden.includes(k));
    rowsEl.innerHTML = String(html`${shown.map(([k, t, sub]) => html`<div class="crow" data-row="${k}"><div class="hd"><h4>${t}</h4><small>${sub}</small><span class="sp"></span>
      <button type="button" data-all="${k}">모두 보기</button><button type="button" data-hide="${k}">줄 숨기기</button></div><div class="cscroll" data-body></div></div>`)}
      ${hidden.length ? html`<p class="note" style="margin-top:10px">숨긴 줄 ${hidden.length}개 · <button type="button" class="lnk" data-unhide style="background:none;border:0;padding:0;text-decoration:underline">다시 보기</button></p>` : ""}`);
    await Promise.all(
      shown.map(async ([k]) => {
        const box = rowsEl.querySelector(`[data-row="${k}"]`);
        const r = await api.experts({ ...baseQuery(), segment: k, limit: 12, ...fitQuery(fit) }).catch(() => null);
        const list = r?.experts ?? [];
        if (!list.length) return void box.remove();
        box.querySelector("[data-body]").innerHTML = String(html`${list.map(rowCard)}`);
      }),
    );
  }

  function drawBar() {
    if (top()?.isOpen === false) return void (barEl.innerHTML = "");
    const seg = ROWS.find(([k]) => k === sel.segment);
    barEl.innerHTML = String(html`<form class="w4bar" id="w4">
      <select class="inp" name="sido" style="width:auto"><option value="">대면 지역 전체</option>${[...new Set(regions.map((r) => r.sido))].map((s) => html`<option value="${s}"${f.sido === s ? raw(" selected") : ""}>${s}</option>`)}</select>
      <select class="inp" name="sort" style="width:auto">${SORTS.map(([k, n]) => html`<option value="${k}"${f.sort === k ? raw(" selected") : ""}>${n}</option>`)}</select>
      ${session.user ? html`<button type="button" class="b sm ${f.favorites ? "on" : ""}" data-fav>♡ 찜 ${favCount}</button>` : ""}
      ${seg ? html`<span class="chip on">${seg[1]}</span>` : ""}
      <button type="button" class="b sm" data-clear>조건 지우기</button>
      <details style="flex-basis:100%"><summary class="note" style="cursor:pointer">상세 필터</summary>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;align-items:center">
        <input class="inp" name="q" placeholder="선생님 이름" value="${f.q}" style="flex:1;min-width:140px;width:auto">
        <select class="inp" name="schoolId" style="width:auto"><option value="">학교 전체</option>${schools.map((s) => html`<option value="${s.id}"${f.schoolId === s.id ? raw(" selected") : ""}>${s.name}</option>`)}</select>
        <select class="inp" name="gender" style="width:auto"><option value="">성별</option><option value="female"${f.gender === "female" ? raw(" selected") : ""}>여성</option><option value="male"${f.gender === "male" ? raw(" selected") : ""}>남성</option></select>
        <select class="inp" name="ageBand" style="width:auto"><option value="">나이대</option>${[20, 30, 40, 50, 60].map((a) => html`<option value="${a}"${f.ageBand === String(a) ? raw(" selected") : ""}>${a}대</option>`)}</select>
        <label class="note" style="display:flex;gap:4px;align-items:center"><input type="checkbox" name="professor" value="1"${f.professor ? raw(" checked") : ""}>교수진</label>
        <label class="note" style="display:flex;gap:4px;align-items:center"><input type="checkbox" name="verified" value="1"${f.verified ? raw(" checked") : ""}>경력 확인됨</label></div></details></form>`);
  }

  async function drawList() {
    const g = top();
    if (g?.isOpen === false) {
      const soon = g.slug === "consult" ? "입시컨설팅은 오픈예정이에요. 학교 · 전형 · 포트폴리오를 전문 컨설턴트에게 봐 달라고 할 수 있게 준비하고 있어요." : "오픈하면 문자로 알려 드릴게요.";
      listEl.innerHTML = String(state.empty("곧 열리는 분야예요", soon, html`<button type="button" class="b dk" data-notify="${g.id}">${g.name} 오픈 알림 받기</button>`));
      return;
    }
    let experts = [];
    let cursor = null;
    const more = async () => {
      const query = { ...baseQuery(), cursor: cursor ?? undefined, limit: 24, ...fitQuery(fit) };
      for (const [k, v] of Object.entries(f)) if (v) query[k] = v;
      if (sel.segment) query.segment = sel.segment;
      const r = await api.experts(query);
      experts = experts.concat(r.experts ?? []);
      cursor = r.nextCursor;
    };
    await view(listEl, more, () => render());
    function render() {
      const n = experts.length;
      if (!n) return state.empty("조건에 맞는 선생님이 아직 없어요", "다른 분야나 조건을 골라 보세요.");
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

  function drawAll() {
    drawGen();
    drawFit();
    drawRows();
    drawBar();
    drawList();
  }

  // 오픈 알림(오픈예정 분야)
  listEl.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-notify]");
    if (!b) return;
    const g = top();
    if (!session.user) return void go(`/login?next=${encodeURIComponent(`/?gen=${g.id}`)}`);
    const v = await confirmDialog({ title: `${g.name} 오픈 알림`, body: "분야가 열리면 이 번호로 한 번 알려 드려요.", fields: [{ key: "phone", label: "휴대폰 번호", type: "tel", required: true, placeholder: "010-0000-0000" }, { key: "agree", label: "개인정보 수집 · 이용 동의", type: "checkbox", required: true, text: "수집 항목: 휴대폰 번호 · 이용 목적: 이 분야가 열릴 때 알림 1회 · 보관: 오픈 알림을 보낼 때까지. 동의하지 않을 수 있고, 그때는 알림을 받을 수 없어요." }], ok: "신청하기" });
    if (!v) return;
    busy(b, async () => {
      await api.notifyOpen(g.id, v.phone);
      toast("오픈 알림을 신청했어요");
    });
  });
  genEl.addEventListener("click", (e) => {
    const g = e.target.closest("[data-gen]");
    const gr = e.target.closest("[data-genre]");
    const i = e.target.closest("[data-inst]");
    if (g) Object.assign(sel, { gen: g.dataset.gen, genre: "", inst: "", segment: "" });
    else if (gr) Object.assign(sel, { genre: gr.dataset.genre, inst: "" });
    else if (i) sel.inst = i.dataset.inst;
    else return;
    syncUrl();
    drawAll();
  });
  fitEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fit]");
    if (!b) return;
    if (b.dataset.fit === "off") {
      fit = null;
      save(FIT_KEY, null);
      return void drawAll();
    }
    askFit();
  });
  rowsEl.addEventListener("click", (e) => {
    const h = e.target.closest("[data-hide]");
    const a = e.target.closest("[data-all]");
    if (h) {
      hidden = [...new Set([...hidden, h.dataset.hide])];
      save(HIDE_KEY, hidden);
      drawRows();
    } else if (a) {
      sel.segment = a.dataset.all;
      drawBar();
      drawList();
      barEl.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (e.target.closest("[data-unhide]")) {
      hidden = [];
      save(HIDE_KEY, hidden);
      drawRows();
    }
  });
  let qTimer;
  const readBar = () => {
    const form = barEl.querySelector("#w4");
    const fd = new FormData(form);
    for (const k of ["q", "schoolId", "gender", "ageBand", "professor", "verified", "sort", "sido"]) f[k] = String(fd.get(k) ?? "").trim();
  };
  barEl.addEventListener("submit", (e) => e.preventDefault());
  barEl.addEventListener("change", (e) => {
    if (e.target.name === "q") return;
    readBar();
    drawList();
  });
  barEl.addEventListener("input", (e) => {
    if (e.target.name !== "q") return;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => (readBar(), drawList()), 350);
  });
  barEl.addEventListener("click", (e) => {
    if (e.target.closest("[data-fav]")) {
      f.favorites = f.favorites ? "" : "1";
      drawBar();
      drawList();
    } else if (e.target.closest("[data-clear]")) {
      for (const k of Object.keys(f)) f[k] = "";
      sel.segment = "";
      drawBar();
      drawList();
    }
  });
  drawAll();
}

function card(t, k, n) {
  const name = t.displayName || "이름 없음";
  const cats = (t.categories ?? []).map((c) => c.name);
  const s = t.stats ?? { reviewCount: 0 };
  return html`<a class="tc" href="/teachers/${t.id}" aria-label="${teacherName(name)} 프로필">
    <span class="gl" aria-hidden="true">${name[0]}</span>
    <div class="tp"><span>${cats[0] ?? ""}</span><span>${P2(k + 1)} / ${P2(n)}</span></div>
    <div><div class="nm">${name}${t.isNew ? html`<i class="tag">NEW</i>` : ""}</div><i class="ln"></i>
    ${cats.length > 1 ? html`<div class="affl">${cats.slice(1, 4).map((c) => html`<span class="aff">${c}</span>`)}</div>` : raw("")}
    <div class="cr">${[t.teachingSchool, t.headline].filter(Boolean).join(" · ")}</div>
    <div class="cr" style="margin-top:6px">${s.reviewCount ? `★ ${s.averageStars ?? "-"} · 후기 ${s.reviewCount}` : "첫 후기 전"}${s.replyAvgHours != null ? ` · 평균 회신 ${s.replyAvgHours < 24 ? `${Math.max(1, Math.round(s.replyAvgHours))}시간` : `${Math.round(s.replyAvgHours / 24)}일`}` : ""}</div>
    ${t.verified ? html`<div style="margin-top:8px"><span class="st g">경력 확인됨</span></div>` : ""}
    <div class="ft">${t.offlineRegion ? `대면 ${t.offlineRegion.sido}${t.offlineRegion.sigungu ? ` ${t.offlineRegion.sigungu}` : ""} · ` : ""}프로필 보기 ›</div></div></a>`;
}
