// 홈 · 선생님 찾기(앱 v14 A안) — 큰 분류 → (음악) 장르 → 악기 → 검색(이름 · 학교 · 수상 · 경력) → "선생님 N명" · 필터 · 정렬 → 목록.
// 필터는 모두 기본 "무관"(2026-12-12 회의). 가입 질문에서 고른 대상 · 지역은 처음 한 번 필터로 채운다.
// 학교 · 국제 콩쿠르 필터와 큐레이션 줄(엘리트/일반 구분)은 뺐다. 목록 · 순서는 서버가 정한다.
import { teacherName } from "../labels.js";
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, html, raw, state, toast, view } from "../shared/ui.js";
import { go } from "../router.js";
import { maybeOnboard } from "../onboarding.js";

const P2 = (n) => String(n).padStart(2, "0");
const GENRES = [["classical", "클래식"], ["popular", "실용음악"], ["gugak", "국악"]];
const SORTS = [["", "추천순"], ["rating", "평점 높은 순"], ["reviews", "후기 많은 순"], ["price", "가격 낮은 순"], ["price_desc", "가격 높은 순"]];
export const SIDOS = ["서울", "경기", "인천", "부산", "대구", "광주", "대전", "울산", "세종", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"];
const GOALS = [["major", "전공"], ["hobby", "취미 초보"], ["hadv", "취미 심화"]];
const METHODS = [["comment", "코멘트"], ["online", "온라인"], ["offline", "대면"]];
const DEGREES = [["un", "학사 이상"], ["ms", "석사 이상"], ["dr", "박사"]];
const CAREERS = [["professor", "교수"], ["teaching", "음대 · 예고 출강"], ["judge", "입시 · 콩쿠르 심사"], ["performer", "현역 연주자"]];
const PRICES = [["", "무관"], ["-50000", "5만 원 이하"], ["50000-100000", "5~10만 원"], ["100000-", "10만 원 이상"]];

export async function homePage(el, ctx) {
  el.innerHTML = String(html`<section class="hero"><div class="wrap"><div>
      <div class="eyebrow">LessonLink</div>
      <h1>전 세계 검증된 교수진에게<br><em>1:1 레슨</em>을 받아보세요</h1>
      <p>서류로 확인한 학력 · 경력만 보여 드려요.</p></div>
      <ol class="hsteps">
        <li><b>01</b><div>온라인 연주 피드백<small>연주 영상과 악보를 보내면 선생님이 악보 위에 코멘트를 남겨요</small></div></li>
        <li><b>02</b><div>대면 · 온라인 1:1 레슨<small>먼저 결제하고 선생님이 시간을 확정해요</small></div></li>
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
  };
  const f = { q: "", goal: "", sido: "", method: "", degree: "", career: "", gender: "", ageBand: "", price: "", sort: "", favorites: "" };
  await whenReady();
  let favCount = 0;
  if (session.user) {
    favCount = ((await api.favoriteIds().catch(() => ({ ids: [] }))).ids ?? []).length;
    // 가입 질문에서 고른 조건(대상 · 대면 지역)으로 처음 한 번 채운다. 바꾸면 그대로 둔다
    const st = (await api.myProfile().catch(() => null))?.profile?.student;
    if (st?.onboardedAt) {
      if (st.goals?.length === 1 && GOALS.some(([k]) => k === st.goals[0])) f.goal = st.goals[0];
      if (st.region && SIDOS.includes(st.region) && (st.methods ?? []).includes("offline")) f.sido = st.region;
    }
  }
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
    <div class="gline">${isMusic() ? html`<div class="gtabs" role="tablist" aria-label="장르"><button type="button" data-genre="" class="${sel.genre ? "" : "on"}">전체</button>${GENRES.map(
      ([key, name]) => html`<button type="button" data-genre="${key}" class="${sel.genre === key ? "on" : ""}">${name}</button>`,
    )}</div>` : ""}
    ${k.length ? html`<label class="isel"><select id="instSel" aria-label="${isMusic() ? "악기" : "분야"}">
      <option value="">${isMusic() ? "악기" : "분야"}</option>${
        isMusic() && !sel.genre
          ? GENRES.map(([key, name]) => {
              const list = k.filter((c) => c.genre === key);
              return list.length ? html`<optgroup label="${name}">${list.map((c) => html`<option value="${c.id}"${sel.inst === c.id ? raw(" selected") : ""}>${c.name}</option>`)}</optgroup>` : "";
            })
          : k.map((c) => html`<option value="${c.id}"${sel.inst === c.id ? raw(" selected") : ""}>${c.name}</option>`)
      }</select></label>` : ""}</div>`);
  }

  const activeChips = () => {
    const out = [];
    const name = (list, v) => list.find(([k]) => k === v)?.[1];
    if (f.goal) out.push(["goal", "", name(GOALS, f.goal)]);
    if (f.sido) out.push(["sido", "", `대면 ${f.sido}`]);
    for (const m of f.method ? f.method.split(",") : []) out.push(["method", m, name(METHODS, m)]);
    if (f.degree) out.push(["degree", "", name(DEGREES, f.degree)]);
    for (const c of f.career ? f.career.split(",") : []) out.push(["career", c, name(CAREERS, c)]);
    if (f.ageBand) out.push(["ageBand", "", `${f.ageBand}대`]);
    if (f.gender) out.push(["gender", "", f.gender === "female" ? "여성" : "남성"]);
    if (f.price) out.push(["price", "", name(PRICES, f.price)]);
    return out;
  };
  const radio = (key, list, label) => html`<fieldset class="fgrp"><legend>${label}</legend><div class="chips">
      <label class="chip ${f[key] ? "" : "on"}"><input type="radio" name="${key}" value=""${f[key] ? "" : raw(" checked")} hidden>무관</label>
      ${list.filter(([k]) => k).map(([k, n]) => html`<label class="chip ${f[key] === k ? "on" : ""}"><input type="radio" name="${key}" value="${k}"${f[key] === k ? raw(" checked") : ""} hidden>${n}</label>`)}</div></fieldset>`;
  const multi = (key, list, label) => {
    const on = f[key] ? f[key].split(",") : [];
    return html`<fieldset class="fgrp"><legend>${label} <small class="note">여러 개 고르면 모두 만족</small></legend><div class="chips">
      <label class="chip ${on.length ? "" : "on"}"><input type="checkbox" data-none="${key}" hidden>무관</label>
      ${list.map(([k, n]) => html`<label class="chip ${on.includes(k) ? "on" : ""}"><input type="checkbox" name="${key}" value="${k}"${on.includes(k) ? raw(" checked") : ""} hidden>${n}</label>`)}</div></fieldset>`;
  };
  let sheetOpen = false;
  function drawBar() {
    if (top()?.isOpen === false) return void (barEl.innerHTML = "");
    const chips = activeChips();
    barEl.innerHTML = String(html`<form class="w4bar v14" id="w4">
      <input class="inp" name="q" type="search" placeholder="선생님 이름 · 학교 · 수상 · 경력으로 찾기" value="${f.q}" style="flex-basis:100%">
      <div class="row" style="gap:8px;align-items:center;flex-basis:100%">
        <b id="cnt">선생님</b><span class="sp" style="flex:1"></span>
        ${session.user ? html`<button type="button" class="b sm ${f.favorites ? "on" : ""}" data-fav>♡ 찜 ${favCount}</button>` : ""}
        <button type="button" class="b sm ${chips.length ? "on" : ""}" data-sheet>필터${chips.length ? ` ${chips.length}` : ""}</button>
        <select class="inp" name="sort" style="width:auto">${SORTS.map(([k, n]) => html`<option value="${k}"${f.sort === k ? raw(" selected") : ""}>${n}</option>`)}</select>
      </div>
      ${chips.length ? html`<div class="chips" style="flex-basis:100%">${chips.map(([k, v, n]) => html`<button type="button" class="chip on" data-unset="${k}" data-val="${v}">${n} ✕</button>`)}<button type="button" class="lnk" data-clear style="background:none;border:0">초기화</button></div>` : ""}
      <div class="fsheet" ${sheetOpen ? "" : raw("hidden")} style="flex-basis:100%">
        <h4>가입할 때 고른 조건</h4>
        ${radio("goal", GOALS, "레슨 대상")}
        <fieldset class="fgrp"><legend>대면 지역</legend><select class="inp" name="sido" style="width:auto"><option value="">무관</option>${SIDOS.map((x) => html`<option value="${x}"${f.sido === x ? raw(" selected") : ""}>${x}</option>`)}</select></fieldset>
        <h4>선생님 조건</h4>
        ${multi("method", METHODS, "레슨 방식")}
        ${radio("degree", DEGREES, "최종 학위")}
        ${multi("career", CAREERS, "경력")}
        ${radio("ageBand", [["30", "30대"], ["40", "40대"], ["50", "50대"], ["60", "60대 이상"]], "나이대")}
        ${radio("gender", [["female", "여성"], ["male", "남성"]], "성별")}
        ${radio("price", PRICES, "코멘트 가격")}
        <div class="row" style="gap:8px;margin-top:12px"><button type="button" class="b" data-clear>초기화</button><button type="button" class="b dk" data-close id="showN">선생님 보기</button></div>
      </div></form>`);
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
      const query = { ...baseQuery(), cursor: cursor ?? undefined, limit: 24 };
      for (const [k, v] of Object.entries(f)) if (v && k !== "price") query[k] = v;
      if (f.price) {
        const [lo, hi] = f.price.split("-");
        if (lo) query.priceMin = lo;
        if (hi) query.priceMax = hi;
      }
      const r = await api.experts(query);
      experts = experts.concat(r.experts ?? []);
      cursor = r.nextCursor;
    };
    await view(listEl, more, () => render());
    function render() {
      const n = experts.length;
      const label = `선생님 ${n}${cursor ? "+" : ""}명`;
      const cnt = barEl.querySelector("#cnt");
      if (cnt) cnt.textContent = label;
      const showN = barEl.querySelector("#showN");
      if (showN) showN.textContent = `${label} 보기`;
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
    fitEl.innerHTML = "";
    rowsEl.innerHTML = "";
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
    if (g) Object.assign(sel, { gen: g.dataset.gen, genre: "", inst: "" });
    else if (gr) Object.assign(sel, { genre: gr.dataset.genre, inst: "" });
    else if (i) sel.inst = i.dataset.inst;
    else return;
    syncUrl();
    drawAll();
  });
  genEl.addEventListener("change", (e) => {
    if (e.target.id !== "instSel") return;
    sel.inst = e.target.value;
    syncUrl();
    drawAll();
  });
  let qTimer;
  const readBar = () => {
    const form = barEl.querySelector("#w4");
    const fd = new FormData(form);
    for (const k of ["q", "goal", "sido", "degree", "gender", "ageBand", "price", "sort"]) f[k] = String(fd.get(k) ?? "").trim();
    for (const k of ["method", "career"]) f[k] = fd.getAll(k).join(",");
  };
  barEl.addEventListener("submit", (e) => e.preventDefault());
  barEl.addEventListener("change", (e) => {
    if (e.target.name === "q") return;
    if (e.target.dataset.none) {
      f[e.target.dataset.none] = "";
    } else readBar();
    drawBar();
    drawList();
  });
  barEl.addEventListener("input", (e) => {
    if (e.target.name !== "q") return;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => (readBar(), drawList()), 350);
  });
  barEl.addEventListener("click", (e) => {
    const un = e.target.closest("[data-unset]");
    if (e.target.closest("[data-fav]")) {
      f.favorites = f.favorites ? "" : "1";
    } else if (e.target.closest("[data-sheet]")) {
      sheetOpen = !sheetOpen;
      return void barEl.querySelector(".fsheet")?.toggleAttribute("hidden", !sheetOpen);
    } else if (e.target.closest("[data-close]")) {
      sheetOpen = false;
      return void barEl.querySelector(".fsheet")?.setAttribute("hidden", "");
    } else if (un) {
      const k = un.dataset.unset;
      f[k] = un.dataset.val ? f[k].split(",").filter((x) => x !== un.dataset.val).join(",") : "";
    } else if (e.target.closest("[data-clear]")) {
      for (const k of Object.keys(f)) if (k !== "q" && k !== "sort") f[k] = "";
    } else return;
    drawBar();
    drawList();
  });
  drawAll();
  // 처음 온 학생: 가입 질문 4단계 → 이용 안내(앱 v14). 선생님은 선생님 가입 뒤에 따로 본다
  if (session.user && !session.expert) {
    maybeOnboard().then((changed) => changed && location.reload()).catch(() => {});
  }
}

const TEACH_ROLE = { full: "정교수", assoc: "부교수 · 조교수", adjunct: "겸임교수", lecturer: "시간강사", arts_school: "예중 · 예고 출강" };
const chipRow = (label, items) =>
  items.length ? html`<div class="crow2"><span class="k">${label}</span>${items.slice(0, 2).map((x) => html`<span class="aff">${x}</span>`)}${items.length > 2 ? html`<span class="aff">+${items.length - 2}</span>` : ""}</div>` : "";

function card(t, k, n) {
  const name = t.displayName || "이름 없음";
  const s = t.stats ?? { reviewCount: 0 };
  const c = t.career ?? {};
  const schools = (c.education ?? []).filter((e) => e.level !== "hs").map((e) => e.school);
  const teaching = (c.teaching ?? []).map((x) => x.school);
  const awards = (c.awards ?? []).map((x) => x.title);
  const professor = t.professorType === "professor" || (c.teaching ?? []).some((x) => x.role === "full" || x.role === "assoc");
  const intl = (c.awards ?? []).some((x) => x.intl);
  return html`<a class="tc v14" href="/teachers/${t.id}" aria-label="${teacherName(name)} 프로필">
    <span class="gl" aria-hidden="true">${t.anonymous ? "?" : name[0]}</span>
    <div class="tp"><span>${(t.categories ?? [])[0]?.name ?? ""}</span><span>${s.reviewCount ? `★ ${s.averageStars ?? "-"} (${s.reviewCount})` : "첫 후기 전"}</span></div>
    <div><div class="nm">${name}${professor ? html`<i class="tag">교수</i>` : ""}${intl ? html`<i class="tag">국제 입상</i>` : ""}${t.isNew ? html`<i class="tag">NEW</i>` : ""}</div><i class="ln"></i>
    ${t.headline ? html`<div class="cr">${t.headline}</div>` : ""}
    ${chipRow("학교", schools)}${chipRow("출강", teaching.length ? teaching : t.teachingSchool ? [t.teachingSchool] : [])}${chipRow("수상", awards)}
    <div class="ft">${t.minCritPriceKrw ? `코멘트 ${t.minCritPriceKrw.toLocaleString()}원~ · ` : ""}${t.offlineRegion ? `대면 ${t.offlineRegion.sido} · ` : ""}프로필 보기 ›</div></div></a>`;
}
