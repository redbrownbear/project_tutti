// 홈 · 선생님 찾기(앱 v14 A안) — 큰 분류 → (음악) 장르 → 악기 → 검색(이름 · 학교 · 수상 · 경력) → "선생님 N명" · 필터 · 정렬 → 목록.
// 필터는 모두 기본 "무관"(2026-12-12 회의). 가입 질문에서 고른 대상 · 지역은 처음 한 번 필터로 채운다.
// 학교 · 국제 콩쿠르 필터와 큐레이션 줄(엘리트/일반 구분)은 뺐다. 목록 · 순서는 서버가 정한다.
import { teacherName } from "../labels.js";
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, html, raw, state, toast, view } from "../shared/ui.js";
import { go } from "../router.js";
import { maybeOnboard } from "../onboarding.js";
import { t, td } from "../shared/i18n.js";

const P2 = (n) => String(n).padStart(2, "0");
const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
const SORTS = [["", t("sort.recommended")], ["rating", t("sort.rating")], ["reviews", t("sort.reviews")], ["price", t("sort.price")], ["price_desc", t("sort.price_desc")]];
// 서버에 보내는 값은 한국어 시 · 도 이름 그대로, 화면 글자만 sidoName()으로 바꾼다
export const SIDOS = ["서울", "경기", "인천", "부산", "대구", "광주", "대전", "울산", "세종", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"];
const SIDO_KEYS = ["seoul", "gyeonggi", "incheon", "busan", "daegu", "gwangju", "daejeon", "ulsan", "sejong", "gangwon", "chungbuk", "chungnam", "jeonbuk", "jeonnam", "gyeongbuk", "gyeongnam", "jeju"];
export const sidoName = (x) => (SIDOS.includes(x) ? t(`region.${SIDO_KEYS[SIDOS.indexOf(x)]}`) : x);
const GOALS = [["major", t("goal.major")], ["hobby", t("goal.hobby")], ["hadv", t("goal.hadv")]];
const METHODS = [["comment", t("method.comment")], ["online", t("method.online")], ["offline", t("method.offline")]];
const DEGREES = [["un", t("filter.degree_un")], ["ms", t("filter.degree_ms")], ["dr", t("filter.degree_dr")]];
const CAREERS = [["professor", t("filter.career_professor")], ["teaching", t("filter.career_teaching")], ["judge", t("filter.career_judge")], ["performer", t("filter.career_performer")]];
const PRICES = [["", t("filter.any")], ["-50000", t("filter.price_low")], ["50000-100000", t("filter.price_mid")], ["100000-", t("filter.price_high")]];

export async function homePage(el, ctx) {
  el.innerHTML = String(html`<section class="hero"><div class="wrap"><div>
      <div class="eyebrow">LessonLink</div>
      <h1>${t("home.hero_title_1")}<br><em>${t("home.hero_title_em")}</em>${t("home.hero_title_2")}</h1>
      <p>${t("home.hero_sub")}</p></div>
      <ol class="hsteps">
        <li><b>01</b><div>${t("home.step1")}<small>${t("home.step1_sub")}</small></div></li>
        <li><b>02</b><div>${t("home.step2")}<small>${t("home.step2_sub")}</small></div></li>
      </ol></div></section>
    <section class="wrap fbar" id="find"><div id="gen"></div><div id="fit"></div><div id="rows"></div><div id="bar"></div><div id="list"></div></section>
    <section class="how"><div class="wrap"><div class="eyebrow">How it works</div><h2>${t("home.how_title")}</h2>
      <ol><li><b>01</b><strong>${t("home.how1")}</strong>${t("home.how1_sub")}</li>
      <li><b>02</b><strong>${t("home.how2")}</strong>${t("home.how2_sub")}</li>
      <li><b>03</b><strong>${t("home.how3")}</strong>${t("home.how3_sub")}</li></ol></div></section>`);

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
    genEl.innerHTML = String(state.empty(t("home.no_fields"), t("home.no_fields_sub")));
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
    genEl.innerHTML = String(html`<div class="gseg" role="tablist" aria-label="${t("home.top_category")}">${tops.map(
      (g) => html`<button type="button" role="tab" data-gen="${g.id}" class="${g.id === sel.gen ? "on" : ""}" aria-selected="${g.id === sel.gen}">${td(g.name)}${g.isOpen === false ? html` <small class="note">${t("home.coming_soon")}</small>` : ""}</button>`,
    )}</div>
    <div class="gline">${isMusic() ? html`<div class="gtabs" role="tablist" aria-label="${t("home.genre")}"><button type="button" data-genre="" class="${sel.genre ? "" : "on"}">${t("home.all")}</button>${GENRES.map(
      ([key, name]) => html`<button type="button" data-genre="${key}" class="${sel.genre === key ? "on" : ""}">${name}</button>`,
    )}</div>` : ""}
    ${k.length ? html`<label class="isel"><select id="instSel" aria-label="${isMusic() ? t("home.instrument") : t("home.field")}">
      <option value="">${isMusic() ? t("home.instrument") : t("home.field")}</option>${
        isMusic() && !sel.genre
          ? GENRES.map(([key, name]) => {
              const list = k.filter((c) => c.genre === key);
              return list.length ? html`<optgroup label="${name}">${list.map((c) => html`<option value="${c.id}"${sel.inst === c.id ? raw(" selected") : ""}>${td(c.name)}</option>`)}</optgroup>` : "";
            })
          : k.map((c) => html`<option value="${c.id}"${sel.inst === c.id ? raw(" selected") : ""}>${td(c.name)}</option>`)
      }</select></label>` : ""}</div>`);
  }

  const activeChips = () => {
    const out = [];
    const name = (list, v) => list.find(([k]) => k === v)?.[1];
    if (f.goal) out.push(["goal", "", name(GOALS, f.goal)]);
    if (f.sido) out.push(["sido", "", t("filter.offline_in", { region: sidoName(f.sido) })]);
    for (const m of f.method ? f.method.split(",") : []) out.push(["method", m, name(METHODS, m)]);
    if (f.degree) out.push(["degree", "", name(DEGREES, f.degree)]);
    for (const c of f.career ? f.career.split(",") : []) out.push(["career", c, name(CAREERS, c)]);
    if (f.ageBand) out.push(["ageBand", "", t("filter.age_n", { n: f.ageBand })]);
    if (f.gender) out.push(["gender", "", f.gender === "female" ? t("filter.female") : t("filter.male")]);
    if (f.price) out.push(["price", "", name(PRICES, f.price)]);
    return out;
  };
  const radio = (key, list, label) => html`<fieldset class="fgrp"><legend>${label}</legend><div class="chips">
      <label class="chip ${f[key] ? "" : "on"}"><input type="radio" name="${key}" value=""${f[key] ? "" : raw(" checked")} hidden>${t("filter.any")}</label>
      ${list.filter(([k]) => k).map(([k, n]) => html`<label class="chip ${f[key] === k ? "on" : ""}"><input type="radio" name="${key}" value="${k}"${f[key] === k ? raw(" checked") : ""} hidden>${n}</label>`)}</div></fieldset>`;
  const multi = (key, list, label) => {
    const on = f[key] ? f[key].split(",") : [];
    return html`<fieldset class="fgrp"><legend>${label} <small class="note">${t("filter.multi_hint")}</small></legend><div class="chips">
      <label class="chip ${on.length ? "" : "on"}"><input type="checkbox" data-none="${key}" hidden>${t("filter.any")}</label>
      ${list.map(([k, n]) => html`<label class="chip ${on.includes(k) ? "on" : ""}"><input type="checkbox" name="${key}" value="${k}"${on.includes(k) ? raw(" checked") : ""} hidden>${n}</label>`)}</div></fieldset>`;
  };
  let sheetOpen = false;
  function drawBar() {
    if (top()?.isOpen === false) return void (barEl.innerHTML = "");
    const chips = activeChips();
    const keepScroll = barEl.querySelector(".fs-body")?.scrollTop ?? 0;
    barEl.innerHTML = String(html`<form class="w4bar v14" id="w4">
      <input class="inp" name="q" type="search" placeholder="${t("home.search_placeholder")}" value="${f.q}" style="flex-basis:100%">
      <div class="row" style="gap:8px;align-items:center;flex-basis:100%">
        <b id="cnt">${t("common.teacher")}</b><span class="sp" style="flex:1"></span>
        ${session.user ? html`<button type="button" class="b sm ${f.favorites ? "on" : ""}" data-fav>♡ ${t("home.favorites")} ${favCount}</button>` : ""}
        <button type="button" class="b sm ${chips.length ? "on" : ""}" data-sheet>${t("filter.title")}${chips.length ? ` ${chips.length}` : ""}</button>
        <select class="inp" name="sort" style="width:auto">${SORTS.map(([k, n]) => html`<option value="${k}"${f.sort === k ? raw(" selected") : ""}>${n}</option>`)}</select>
      </div>
      ${chips.length ? html`<div class="chips" style="flex-basis:100%">${chips.map(([k, v, n]) => html`<button type="button" class="chip on" data-unset="${k}" data-val="${v}">${n} ✕</button>`)}<button type="button" class="lnk" data-clear style="background:none;border:0">${t("filter.reset")}</button></div>` : ""}
      <div class="fsheet" ${sheetOpen ? "" : raw("hidden")}>
        <div class="fs-bd" data-close></div>
        <div class="fs-pn" role="dialog" aria-label="${t("filter.title")}">
        <div class="fs-hd"><b>${t("filter.title")}${chips.length ? html` <i>${chips.length}</i>` : ""}</b><button type="button" class="fs-x" data-close aria-label="${t("common.close")}">✕</button></div>
        <div class="fs-body">
        <section class="fs-sec"><h4>${t("filter.my_conditions")}</h4>
        ${radio("goal", GOALS, t("filter.goal"))}
        <fieldset class="fgrp"><legend>${t("filter.region")}</legend><select class="inp" name="sido" style="width:auto"><option value="">${t("filter.any")}</option>${SIDOS.map((x) => html`<option value="${x}"${f.sido === x ? raw(" selected") : ""}>${sidoName(x)}</option>`)}</select></fieldset>
        </section><section class="fs-sec"><h4>${t("filter.teacher_conditions")}</h4>
        ${multi("method", METHODS, t("filter.method"))}
        ${radio("degree", DEGREES, t("filter.degree"))}
        ${multi("career", CAREERS, t("filter.career"))}
        ${radio("ageBand", [["30", t("filter.age_n", { n: 30 })], ["40", t("filter.age_n", { n: 40 })], ["50", t("filter.age_n", { n: 50 })], ["60", t("filter.age_60_plus")]], t("filter.age"))}
        ${radio("gender", [["female", t("filter.female")], ["male", t("filter.male")]], t("filter.gender"))}
        ${radio("price", PRICES, t("filter.price"))}
        </section></div>
        <div class="fs-ft"><button type="button" class="b" data-clear>${t("filter.reset")}</button><button type="button" class="b dk" data-close id="showN">${t("filter.show_teachers")}</button></div>
      </div></div></form>`);
    if (keepScroll) barEl.querySelector(".fs-body").scrollTop = keepScroll;
    lockScroll();
  }
  // 좁은 화면에서는 필터가 아래에서 올라오는 시트라 뒤 페이지가 같이 스크롤되지 않게 막는다
  const lockScroll = () => document.documentElement.classList.toggle("fs-lock", sheetOpen && matchMedia("(max-width: 640px)").matches);
  const setSheet = (open) => {
    sheetOpen = open;
    barEl.querySelector(".fsheet")?.toggleAttribute("hidden", !open);
    lockScroll();
    if (open) barEl.querySelector(".fs-x")?.focus({ preventScroll: true });
  };
  const onKey = (e) => { if (e.key === "Escape" && sheetOpen) setSheet(false); };
  document.addEventListener("keydown", onKey);
  const leave = () => {
    document.removeEventListener("keydown", onKey);
    document.documentElement.classList.remove("fs-lock");
    removeEventListener("popstate", leave);
    removeEventListener("app:navigate", leave);
  };
  addEventListener("popstate", leave);
  addEventListener("app:navigate", leave);

  async function drawList() {
    const g = top();
    if (g?.isOpen === false) {
      const soon = g.slug === "consult" ? t("home.consult_soon") : t("home.notify_soon");
      listEl.innerHTML = String(state.empty(t("home.field_soon"), soon, html`<button type="button" class="b dk" data-notify="${g.id}">${t("home.notify_button", { name: td(g.name) })}</button>`));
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
      const label = cursor ? t("home.teacher_count", { n: `${n}+` }) : t("home.teacher_count", { n });
      const cnt = barEl.querySelector("#cnt");
      if (cnt) cnt.textContent = label;
      const showN = barEl.querySelector("#showN");
      if (showN) showN.textContent = t("home.show_n", { label });
      if (!n) return state.empty(t("home.no_match"), t("home.no_match_sub"));
      return html`<div class="mlabel"><span>THE MASTERS</span><b>${P2(n)}<em>${t("home.count_unit")}${cursor ? "+" : ""}</em></b></div>
        <div class="tgrid">${experts.map((x, k) => card(x, k, n))}</div>
        ${cursor ? html`<p style="text-align:center;margin-top:20px"><button type="button" class="b" data-more>${t("common.more")}</button></p>` : ""}`;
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
    const v = await confirmDialog({ title: t("home.notify_title", { name: td(g.name) }), body: t("home.notify_body"), fields: [{ key: "phone", label: t("home.phone"), type: "tel", required: true, placeholder: "010-0000-0000" }, { key: "agree", label: t("home.privacy_agree"), type: "checkbox", required: true, text: t("home.notify_privacy") }], ok: t("home.notify_submit") });
    if (!v) return;
    busy(b, async () => {
      await api.notifyOpen(g.id, v.phone);
      toast(t("home.notify_done"));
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
      return void setSheet(!sheetOpen);
    } else if (e.target.closest("[data-close]")) {
      return void setSheet(false);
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

function card(tc, k, n) {
  const name = tc.displayName || t("home.no_name");
  const s = tc.stats ?? { reviewCount: 0 };
  const c = tc.career ?? {};
  const schools = (c.education ?? []).filter((e) => e.level !== "hs").map((e) => e.school);
  const teaching = (c.teaching ?? []).map((x) => x.school);
  const awards = (c.awards ?? []).map((x) => x.title);
  const professor = tc.professorType === "professor" || (c.teaching ?? []).some((x) => x.role === "full" || x.role === "assoc");
  const intl = (c.awards ?? []).some((x) => x.intl);
  return html`<a class="tc v14" href="/teachers/${tc.id}" aria-label="${t("home.card_label", { name: teacherName(name) })}">
    <span class="gl" aria-hidden="true">${tc.anonymous ? "?" : name[0]}</span>
    <div class="tp"><span>${td((tc.categories ?? [])[0]?.name) ?? ""}</span><span>${s.reviewCount ? `★ ${s.averageStars ?? "-"} (${s.reviewCount})` : t("home.no_reviews")}</span></div>
    <div><div class="nm">${name}${professor ? html`<i class="tag">${t("home.tag_professor")}</i>` : ""}${intl ? html`<i class="tag">${t("home.tag_intl")}</i>` : ""}${tc.isNew ? html`<i class="tag">NEW</i>` : ""}</div><i class="ln"></i>
    ${tc.headline ? html`<div class="cr">${tc.headline}</div>` : ""}
    ${chipRow(t("home.row_school"), schools)}${chipRow(t("home.row_teaching"), teaching.length ? teaching : tc.teachingSchool ? [tc.teachingSchool] : [])}${chipRow(t("home.row_awards"), awards)}
    <div class="ft">${tc.minCritPriceKrw ? `${t("home.card_price", { price: tc.minCritPriceKrw.toLocaleString() })} · ` : ""}${tc.offlineRegion ? `${t("filter.offline_in", { region: sidoName(tc.offlineRegion.sido) })} · ` : ""}${t("home.view_profile")} ›</div></div></a>`;
}
