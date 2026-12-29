// 선생님 찾기 — 웹 v17 시안: 화면 위에 붙는 머리(악기 버튼 + 검색) → 내 맞춤 · 인기 · 최근 등록 줄 → 모두 보기 격자.
// 로그인 전 "/"는 소개(랜딩, landing.js), 로그인 뒤 "/"와 "/find"는 이 화면(로그인 전 /find도 같은 화면). 소개는 /about에서도 본다.
// 「내 맞춤」 필터는 가입할 때 고른 목적 · 단계 · 음악이 미리 골라져 있고 실제로 거른다. 바꾼 값은 이 탭에서만 기억하고 가입 때 답은 고치지 않는다.
// 걸러내기 · 순서는 모두 서버가 한다. 정렬을 안 고르면 관리자가 악기마다 정한 순서(sort=default)다.
import { api } from "../api.js";
import { FIND_KEY, session, whenReady } from "../session.js";
import { busy, html, raw, state, toast } from "../shared/ui.js";
import { go } from "../router.js";
import { STUDENT_LEVELS, TYPES, ageOf, asksLevel, asksMusicStyle, fitMusicStyle, instGroups, isEtcLevel, levelName, levelValue, musicStyleHtml, musicStylesFor, styleName, toggleMusicStyle } from "../onboarding.js";
import { t, td } from "../shared/i18n.js";
import { IC, bindCards, markFav, teacherCard } from "./v6-parts.js";
import { RAIL_BAR, bindRails, drawRail } from "../rail.js";

const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
const PAGE = 48;
const RAIL = 8;

// 필터 알약(목적 · 음악 · 단계 뒤에 오는 것들). multi는 하나라도 맞으면 나온다. 값은 GET /experts의 같은 이름 칸으로 간다
const FILTERS = [
  { k: "degrees", n: t("filter.degree"), multi: true, list: [["un", t("v17a.deg_un")], ["ms", t("v17a.deg_ms")], ["dr", t("v17a.deg_dr")]] },
  { k: "careerAny", n: t("filter.career"), multi: true, list: [["professor", t("filter.career_professor")], ["teaching", t("filter.career_teaching")], ["performer", t("filter.career_performer")]] },
  { k: "ageBands", n: t("filter.age"), multi: true, list: [["20", t("filter.age_n", { n: 20 })], ["30", t("filter.age_n", { n: 30 })], ["40", t("filter.age_n", { n: 40 })], ["50", t("v17a.age_50_plus")]] },
  { k: "gender", n: t("filter.gender"), list: [["female", t("filter.female")], ["male", t("filter.male")]] },
  // 값 = 최저-최고(원, 양끝 포함)
  { k: "price", n: t("filter.price"), list: [["-30000", t("v17a.price_1")], ["30001-50000", t("v17a.price_2")], ["50001-99999", t("v17a.price_3")], ["100000-", t("v17a.price_4")]] },
];
const SORTS = [["popular", t("v17a.sort_popular")], ["reviews", t("sort.reviews")], ["recent", t("v17a.sort_recent")]];
const SORT_ICON = raw('<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 3.5v11M2.8 11.8l2.7 2.7 2.7-2.7M12.5 14.5v-11M9.8 6.2l2.7-2.7 2.7 2.7"/></svg>');
const CHECK = raw('<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5"/></svg>');

/** 배우는 사람의 만 나이 → 선생님 「학생 나이」 칸 값들(수업하는 나이를 안 적은 선생님은 서버가 빼지 않는다) */
const agesFor = (age) => (age == null || age < 0 ? [] : age < 8 ? ["kid"] : age < 14 ? ["ele"] : age < 20 ? ["teen"] : age < 25 ? ["univ", "adult"] : age < 60 ? ["adult"] : ["senior", "adult"]);

const MEM = "ll-find17";
function remembered() {
  try {
    return JSON.parse(sessionStorage.getItem(MEM)) ?? {};
  } catch {
    return {};
  }
}

// 가입 때 고른 값 · 찜을 이 브라우저에 기억해, 다시 왔을 때 로그인 확인을 기다리지 않고 목록부터 그린다(로그아웃하면 session.js가 지운다)
function rememberedOwn() {
  try {
    const x = JSON.parse(localStorage.getItem(FIND_KEY));
    return x && session.user && x.uid === session.user.uid ? x.own : null;
  } catch {
    return null;
  }
}
function rememberOwn(own) {
  try {
    localStorage.setItem(FIND_KEY, JSON.stringify({ uid: session.user.uid, own }));
  } catch {
    // 저장소를 못 쓰면 매번 새로 받는다
  }
}
/** 내 정보에서 이 화면이 쓰는 값만: 찜한 선생님 · 내 맞춤의 처음 값 · 배우는 나이 칸 · 가입 때 고른 악기. 못 받았으면 null */
async function loadOwn() {
  const [fav, prof] = await Promise.all([api.favoriteIds().catch(() => null), api.myProfile().catch(() => null)]);
  if (!prof?.profile) return null;
  const me = prof.profile;
  const st = me.student;
  const own = { fav: fav?.ids ?? [], base: { type: "", level: "", style: null }, ages: agesFor(me.customer?.age ?? ageOf(me.customer?.birthDate)), cat: null };
  if (st?.onboardedAt) {
    const type = (st.goals ?? []).find((g) => TYPES.some(([k]) => k === g)) ?? "";
    own.base = { type, level: asksLevel(type) ? levelValue(type, st.levels?.[type] ?? "") : "", style: st.musicStyle ?? null };
    own.cat = st.categoryIds?.[0] ?? null;
  }
  return own;
}

export async function findPage(el, ctx) {
  el.innerHTML = String(html`<div class="w5 w5F fnd"><div class="w5fh fb1 w17in"><div class="fin" id="fhead"></div></div><div class="fin w17bd" id="fbody"></div><div class="fsp"></div></div>`);
  const headEl = el.querySelector("#fhead");
  const bodyEl = el.querySelector("#fbody");
  bodyEl.innerHTML = String(state.loading());
  // 내 정보(찜 · 가입 때 고른 값)도 같이 부탁해 둔다 — 분야를 받은 뒤에 물으면 왕복 한 번만큼 늦어진다
  const ownSoon = whenReady().then(() => (session.user ? loadOwn() : null));
  // 악기별 선생님 수는 못 받아도 화면은 그린다
  const [data, counted] = await Promise.all([api.categories().catch((err) => (bodyEl.innerHTML = String(state.error(err)), null)), api.expertCategoryCounts().catch(() => null)]);
  if (!data) return;
  const teachers = new Map((counted?.counts ?? []).map((c) => [c.categoryId, c.expertCount]));
  const all = data.categories ?? [];
  const tops = all.filter((c) => !c.parentId);
  // 열려 있는 분야만 고를 수 있다(닫힌 분야는 「오픈 예정」)
  const opened = tops.filter((c) => c.isOpen !== false);
  if (!opened.length) {
    bodyEl.innerHTML = String(state.empty(t("home.no_fields"), t("home.no_fields_sub")));
    return;
  }
  const q = ctx.query;
  const sel = { gen: opened.some((g) => g.id === q.gen) ? q.gen : opened[0].id, genre: GENRES.some(([k]) => k === q.genre) ? q.genre : "", inst: q.inst ?? "" };
  await whenReady();
  const guess = rememberedOwn();
  const own = guess ?? (await ownSoon);
  if (own && !guess) rememberOwn(own);
  if (!ctx.isCurrent()) return;
  const favIds = new Set(own?.fav);
  // 가입할 때 고른 값(내 맞춤 필터의 처음 값 · 「초기화」가 돌아가는 값)
  const base = own?.base ?? { type: "", level: "", style: null };
  const learnerAges = own?.ages ?? [];
  // 주소에 분야가 없으면 가입 질문에서 고른 악기부터
  const first = own?.cat && !q.gen && !q.genre && !q.inst ? all.find((c) => c.id === own.cat && c.parentId) : null;
  if (first && opened.some((g) => g.id === first.parentId)) Object.assign(sel, { gen: first.parentId, genre: first.genre ?? "", inst: first.id });

  const clone = (x) => (x ? JSON.parse(JSON.stringify(x)) : x);
  const fresh = () => ({ ...clone(base), f: {} });
  // 필터는 이 탭에서 기억한다. 사람이 바뀌었거나 가입 때 답을 고쳤으면 새 값으로 시작한다
  const memKey = JSON.stringify([session.user?.uid ?? "", base]);
  const mem = remembered();
  let mine = mem.key === memKey && mem.mine ? mem.mine : fresh();
  const save = () => {
    try {
      sessionStorage.setItem(MEM, JSON.stringify({ key: memKey, mine }));
    } catch {
      // 저장소를 못 쓰면 이 화면에서만
    }
  };
  // 검색은 모든 선생님에서: 내 맞춤 필터와 따로 빈 필터로 시작한다
  const search = { q: String(q.q ?? "").trim(), f: {}, sort: "" };
  let popSort = "popular";
  const view = () => (search.q ? "q" : q.view === "mine" || q.view === "pop" ? q.view : "home");
  let open = ""; // 펼친 것: "hg"(악기) · "sort" · "mg" · "ml" · "sm" · "sw" · 필터 키

  const top = () => tops.find((g) => g.id === sel.gen);
  const isMusic = () => top()?.slug === "music";
  const kids = () => all.filter((c) => c.parentId === sel.gen);
  const inst = () => all.find((c) => c.id === sel.inst);
  const instsOf = (genre) => instGroups(kids(), genre).flatMap(([, items]) => items);
  // 음악은 늘 장르와 악기를 하나씩 고른 채로 본다
  function fillMusic() {
    if (!isMusic()) return;
    const cur = kids().find((c) => c.id === sel.inst);
    if (cur?.genre) return void (sel.genre = cur.genre);
    const keys = GENRES.map(([k]) => k);
    if (!sel.genre || !instsOf(sel.genre).length) sel.genre = keys.find((k) => instsOf(k).some((c) => teachers.get(c.id))) ?? keys.find((k) => instsOf(k).length) ?? "";
    const list = instsOf(sel.genre);
    sel.inst = (list.find((c) => teachers.get(c.id)) ?? list[0])?.id ?? "";
  }
  fillMusic();
  const urlOf = (v) => {
    const p = new URLSearchParams({ gen: sel.gen });
    if (sel.genre) p.set("genre", sel.genre);
    if (sel.inst) p.set("inst", sel.inst);
    if (search.q) p.set("q", search.q);
    else if (v) p.set("view", v);
    return `${location.pathname}?${p}`;
  };
  const syncUrl = () => history.replaceState(history.state, "", urlOf(q.view));
  const nameOf = (list, v) => list.find(([k]) => k === v)?.[1] ?? v;
  const genreName = () => nameOf(GENRES, sel.genre);
  const instName = () => td((inst() ?? top())?.name ?? "");
  const F = () => (search.q ? search.f : mine.f);
  const vals = (k) => F()[k] ?? [];
  const styleOn = () => isMusic() && asksMusicStyle(sel.genre, mine.type);
  const style = () => fitMusicStyle(mine.style, inst()?.slug);
  const isEtc = () => mine.level === "etc" || isEtcLevel(mine.type, mine.level);
  const changed = () => {
    const k = (x) => JSON.stringify([x.type, x.level, asksMusicStyle(sel.genre, x.type) ? fitMusicStyle(x.style, inst()?.slug) : null]);
    return Object.values(mine.f).some((v) => v.length) || k(mine) !== k(base);
  };

  // ---- 머리: 악기 버튼 + 검색 ----
  function fieldPop() {
    const btn = (c) => html`<button type="button" data-inst="${c.id}" class="${sel.inst === c.id ? "act" : counted && !teachers.get(c.id) ? "no" : ""}">${td(c.name)}</button>`;
    const groups = isMusic() ? instGroups(kids(), sel.genre) : [["", kids()]];
    return html`<div class="fhp w5pop" role="dialog" aria-label="${t("v17a.field_inst")}"><div class="fph"><b>${t("v17a.field_inst")}</b><button type="button" data-pop="hg" aria-label="${t("common.close")}">${IC.x}</button></div>
      <div class="fbig">${tops.map((g) => html`<button type="button" data-gen="${g.id}" class="${g.id === sel.gen ? "act" : ""}"${g.isOpen === false ? raw(" disabled") : ""}>${td(g.name)}${g.isOpen === false ? html`<small>${t("home.coming_soon")}</small>` : ""}</button>`)}</div>
      ${isMusic() ? html`<div class="sg">${GENRES.map(([key, name]) => html`<button type="button" data-genre="${key}" class="${sel.genre === key ? "act" : ""}">${name}</button>`)}</div>` : ""}
      <div class="figr">${groups.map(([name, items]) => html`<div class="r"><span>${name}</span><div class="iz">${items.map(btn)}</div></div>`)}</div></div>`;
  }
  function drawHead() {
    headEl.innerHTML = String(html`<h1 class="w17sr">${t("nav.find_teacher")}</h1><div class="fht"><div class="fhg" id="fhg"></div></div>
      <label class="w5q big">${IC.search}<input type="search" name="q" value="${search.q}" placeholder="${t("home.search_placeholder")}" autocomplete="off" enterkeyhint="search" aria-label="${t("home.search_placeholder")}"></label>`);
    drawField();
  }
  function drawField() {
    const host = headEl.querySelector("#fhg");
    const scroll = host.querySelector(".fhp")?.scrollTop ?? 0;
    host.innerHTML = String(html`<button type="button" class="fhc${open === "hg" ? " op" : ""}" data-pop="hg" aria-expanded="${open === "hg"}" aria-label="${t("v17a.change_inst", { name: `${td(top()?.name)} ${isMusic() ? `${genreName()} ` : ""}${instName()}` })}"><small>${td(top()?.name)}</small><span>${isMusic() ? `${genreName()} · ${instName()}` : instName()}</span>${IC.down}</button>${open === "hg" ? fieldPop() : ""}`);
    if (scroll) host.querySelector(".fhp").scrollTop = scroll;
  }

  // ---- 필터 줄 ----
  const opt = (k, val, text, on, multi, own) => html`<label class="w5opt"><input type="${multi ? "checkbox" : "radio"}" name="${k}" value="${val}"${on ? raw(" checked") : ""}><span>${text}${own ? html` <em class="w17mine">${t("v17a.own")}</em>` : ""}</span></label>`;
  function pill(k, name, picked, body, wide = "") {
    return html`<div class="w5pp"><button type="button" class="${picked ? "on" : ""}${open === k ? " op" : ""}" data-pop="${k}" aria-expanded="${open === k}">${name}${picked ? ` · ${picked}` : ""}${IC.down}</button>${open === k ? html`<div class="w5pop ${wide}"><section class="w5fs"><h4>${name}</h4>${body()}</section></div>` : ""}</div>`;
  }
  const short = (list) => (list.length > 1 ? t("v17a.and_more", { name: list[0], n: list.length - 1 }) : list[0] ?? "");
  function minePills() {
    const g = mine.type;
    const goal = pill("mg", t("v17a.f_goal"), g && nameOf(TYPES, g), () => html`${opt("mg", "", t("filter.any"), !g)}${TYPES.map(([k, n]) => opt("mg", k, n, g === k, false, base.type === k))}`);
    const levels = () => {
      const own = (k, l) => base.type === k && base.level === l;
      const list = Object.entries(STUDENT_LEVELS).filter(([k]) => !g || k === g);
      return html`${opt("ml", "", t("filter.any"), !mine.level)}${list.map(([k, ls]) => html`${g ? "" : html`<p class="w17gl">${nameOf(TYPES, k)}</p>`}${ls.map((l) => opt("ml", `${k}|${l}`, levelName(k, l), g === k && mine.level === l, false, own(k, l)))}`)}
        ${g ? html`${opt("ml", `${g}|etc`, t("v17a.lv_etc"), isEtc(), false, isEtcLevel(base.type, base.level) && base.type === g)}${isEtc() ? html`<input class="w17lx" data-lx maxlength="30" aria-label="${t("v17a.lv_etc_aria")}" placeholder="${t("v17a.lv_etc_ph")}" value="${mine.level === "etc" ? "" : mine.level}">` : ""}` : ""}`;
    };
    const lvText = isEtc() ? (mine.level === "etc" ? t("v17a.lv_etc") : mine.level) : mine.level && levelName(g, mine.level);
    let styles = "";
    if (styleOn()) {
      const s = style();
      const slug = inst()?.slug;
      const box = (part, hint) => () => html`<p class="w17syn">${hint}</p>${musicStyleHtml(s, slug, part)}`;
      styles = html`${musicStylesFor(slug).music.length ? pill("sm", t("v17a.style_music"), short([...s.music.map(styleName), s.other.trim()].filter(Boolean)), box("music", t("v17a.style_music_hint")), "wide") : ""}${pill("sw", t("v17a.style_wants"), short(s.wants.map(styleName)), box("wants", t("v17a.style_wants_hint")), "wide")}`;
    }
    return html`${goal}${styles}${g && !asksLevel(g) ? "" : pill("ml", t("v17a.f_level"), lvText, levels)}`;
  }
  function filterBar() {
    const pills = FILTERS.map((x) => {
      const v = vals(x.k);
      return pill(x.k, x.n, v.length > 1 ? t("find.n_picked", { n: v.length }) : v.length ? nameOf(x.list, v[0]) : "", () => html`${x.multi ? html`<p class="w17syn">${t("v17a.multi_any")}</p>` : ""}<div>${x.multi ? "" : opt(x.k, "", t("filter.any"), !v.length)}${x.list.map(([k, n]) => opt(x.k, k, n, v.includes(k), x.multi))}</div>`, x.cols ? "wide" : "");
    });
    const reset = search.q ? Object.values(search.f).some((v) => v.length) : changed();
    return html`<div class="w5fr w17fr"><div class="w5pb">${search.q ? "" : minePills()}${pills}${reset ? html`<button type="button" class="w5rs2" data-clear>${t("filter.reset")}</button>` : ""}</div></div>`;
  }
  function activeChips() {
    const out = FILTERS.flatMap((x) => vals(x.k).map((v) => html`<button type="button" data-unset="${x.k}" data-val="${v}" aria-label="${t("v17a.remove", { name: nameOf(x.list, v) })}">${nameOf(x.list, v)}${IC.x}</button>`));
    return out.length ? html`<div class="w5act">${out}</div>` : "";
  }

  // ---- 목록 ----
  const catQuery = () => ({ categoryId: sel.inst || sel.gen });
  function filterQuery() {
    const out = {};
    for (const [k, v] of Object.entries(F())) {
      if (!v.length) continue;
      if (k === "price") {
        const [lo, hi] = v[0].split("-");
        if (lo) out.priceMin = lo;
        if (hi) out.priceMax = hi;
      } else out[k] = v.join(",");
    }
    return out;
  }
  function mineQuery() {
    const out = { ...catQuery(), ...filterQuery(), sort: "default" };
    if (mine.type) out.goal = mine.type;
    // 직접 적은 단계로는 거르지 않는다(목적까지만)
    if (mine.level && !isEtc() && asksLevel(mine.type)) out.stages = mine.level;
    if (learnerAges.length) out.learnerAges = learnerAges.join(",");
    if (styleOn()) {
      const s = style();
      const list = [...s.music, s.other.replace(/,/g, " ").trim()].filter(Boolean);
      if (list.length) out.styles = list.join(",");
    }
    return out;
  }
  const lists = { mine: null, pop: null, recent: null, q: null }; // { experts, total, next }
  let seq = 0;
  async function load(key, query, offset = 0) {
    const r = await api.experts({ ...query, count: 1, ...(offset ? { offset } : {}) });
    const was = offset ? lists[key].experts : [];
    return { experts: was.concat(r.experts ?? []), total: r.total ?? (r.experts ?? []).length, next: r.nextOffset ?? null };
  }
  const queryOf = (key) => {
    if (key === "mine") return mineQuery();
    if (key === "q") return { ...catQuery(), ...filterQuery(), q: search.q, sort: search.sort || "default" };
    if (key === "pop") return { ...catQuery(), sort: view() === "pop" ? popSort : "popular" };
    return { ...catQuery(), sort: "recent" };
  };
  const hasTeachers = () => !counted || !sel.inst || !!teachers.get(sel.inst);
  /** 이 화면에 필요한 목록 중 only(없으면 전부)를 새로 받아 다시 그린다 */
  async function refresh(only) {
    const my = ++seq;
    const v = view();
    if (!hasTeachers()) return void renderBody();
    const keys = v === "home" ? ["mine", "pop", "recent"] : [v];
    bodyEl.classList.add("ld");
    try {
      const need = keys.filter((k) => !only || only === k || !lists[k]);
      const got = await Promise.all(need.map((k) => load(k, { ...queryOf(k), limit: v === "home" ? (k === "pop" ? 15 : RAIL) : PAGE })));
      if (my !== seq || !ctx.isCurrent()) return;
      need.forEach((k, i) => (lists[k] = got[i]));
      renderBody();
    } catch (err) {
      if (my === seq) bodyEl.innerHTML = String(state.error(err));
    } finally {
      if (my === seq) bodyEl.classList.remove("ld");
    }
  }
  const card = (x) => teacherCard(x, { fav: favIds.has(x.id), loggedIn: !!session.user });
  const row = (id, list) => html`<div class="rt" id="rl-${id}">${list.map(card)}</div>${raw(RAIL_BAR)}`;
  const rail = (id, title, all, list) => (list.length ? html`<section class="w5rl"><div class="rh"><h2>${title}</h2>${all}</div>${row(id, list)}</section>` : "");
  const noMatch = (tag = "w5e") => html`<div class="${tag}"><b>${t("v17a.no_match")}</b><span>${t(tag === "w5e" ? "v17a.no_match_q" : "v17a.no_match_sub")}</span></div>`;
  function sortMenu() {
    const q1 = !!search.q;
    const cur = q1 ? search.sort : popSort;
    const list = q1 ? [["", t("v17a.sort_default")], ...SORTS] : SORTS;
    return html`<span class="w17s"><button type="button" class="w17sb${open === "sort" ? " op" : ""}" data-pop="sort" aria-haspopup="menu" aria-expanded="${open === "sort"}">${SORT_ICON}${cur ? nameOf(SORTS, cur) : t("find.sort")}</button>${open === "sort" ? html`<span class="w5pop w17mn" role="menu">${list.map(([k, n]) => html`<button type="button" role="menuitemradio" aria-checked="${k === cur}" class="${k === cur ? "on" : ""}" data-sort="${k}">${n}${k === cur ? CHECK : ""}</button>`)}</span>` : ""}</span>`;
  }
  function grid(title, data, { back, sort, filter }) {
    return html`<div class="w5rh w17rh"><div><h1>${title}</h1><p>${t("v17a.n_people", { n: data.total })}</p></div><span class="w5fx">${back ? html`<button type="button" class="w17bk" data-back>‹ ${t("v17a.back")}</button>` : ""}${sort ? sortMenu() : ""}</span></div>
      ${filter ? html`<div id="fbar">${filterBar()}</div>${activeChips()}` : ""}${data.experts.length ? html`<div class="w5g4f">${data.experts.map(card)}</div>${data.next !== null ? html`<div class="w5more"><button type="button" class="fbt ol" data-more>${t("common.more")}</button></div>` : ""}` : noMatch()}`;
  }
  function renderBody() {
    const v = view();
    let out;
    if (!hasTeachers()) out = html`<div class="w5e"><b>${t("v17a.no_inst", { name: instName() })}</b><span>${t("v17a.no_inst_sub")}</span></div>`;
    else if (v !== "home" && !lists[v]) return;
    else if (v === "q") out = grid(t("find.results_q", { q: search.q }), lists.q, { sort: true, filter: true });
    else if (v === "mine") out = grid(t("v17a.mine"), lists.mine, { back: true, filter: true });
    else if (v === "pop") out = grid(t("v17a.inst_teachers", { name: isMusic() ? `${genreName()} ${instName()}` : instName() }), lists.pop, { back: true, sort: true });
    else {
      const m = lists.mine;
      out = html`<section class="w5rl w17me"><div class="rh"><h2>${t("v17a.mine")}</h2>${m.experts.length ? html`<button type="button" class="al" data-view="mine">${t("v17a.see_all_n", { n: m.total })} ›</button>` : ""}</div>
          <div id="fbar">${filterBar()}</div>${m.experts.length ? row("me", m.experts) : noMatch("w17no")}</section>
        ${rail("pop", t("find.rail_popular"), html`<button type="button" class="al" data-view="pop">${t("v15.see_all")} ›</button>`, lists.pop.experts)}${rail("new", t("v15.rail_recent"), "", lists.recent.experts)}`;
    }
    const keep = bodyEl.offsetHeight;
    bodyEl.style.minHeight = `${keep}px`; // 다시 그리는 동안 화면이 위로 튀지 않게
    bodyEl.innerHTML = String(out);
    bodyEl.style.minHeight = "";
    drawRails();
  }
  // 넘치는 줄에만 아래 막대
  function drawRails() {
    for (const r of bodyEl.querySelectorAll(".rt[id]")) drawRail(r);
  }
  /** 필터 줄만 다시 그린다(펼침 · 고른 표시). 누르던 칸의 초점은 그대로 둔다 */
  function drawBar() {
    const bar = bodyEl.querySelector("#fbar");
    if (!bar) return;
    const a = document.activeElement;
    const focus = bar.contains(a) ? (a.name ? `[name="${a.name}"][value="${CSS.escape(a.value)}"]` : a.dataset.pop ? `[data-pop="${a.dataset.pop}"]` : a.dataset.msy ? `[data-msy="${CSS.escape(a.dataset.msy)}"]` : "") : "";
    bar.innerHTML = String(filterBar());
    if (focus) bar.querySelector(focus)?.focus({ preventScroll: true });
    fitPop(bar);
  }
  // 오른쪽 끝 필터의 창이 화면 밖으로 나가지 않게 당긴다(좁은 화면은 css가 줄 폭에 맞춘다)
  function fitPop(root) {
    const p = root.querySelector(".w5pp .w5pop");
    if (!p || matchMedia("(max-width:760px)").matches) return;
    const over = p.getBoundingClientRect().right - (document.documentElement.clientWidth - 16);
    if (over > 0) p.style.left = `${-over}px`;
  }
  function drawSort() {
    const s = bodyEl.querySelector(".w17s");
    if (s) s.outerHTML = String(sortMenu());
  }
  const redraw = (k) => (k === "hg" ? drawField() : k === "sort" ? drawSort() : drawBar());
  function setOpen(k) {
    const was = open;
    open = k;
    if (was && was !== k) redraw(was);
    if (k) redraw(k);
  }
  /** 펼친 것을 닫고 연 버튼으로 초점을 돌려준다 */
  function shut(focus) {
    const was = open;
    if (!was) return;
    setOpen("");
    if (focus) el.querySelector(`[data-pop="${was}"]`)?.focus();
  }

  // ---- 동작 ----
  const closePop = (e) => {
    if (open && e.target.isConnected && !e.target.closest(".w5pp, .fhg, .w17s")) shut(false);
  };
  const onKey = (e) => {
    if (e.key === "Escape" && open) return shut(true);
    // 정렬 메뉴는 위아래 화살표로 옮겨 다닌다
    if (open !== "sort" || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
    const items = [...bodyEl.querySelectorAll(".w17mn button")];
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement);
    items[(i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + items.length) % items.length].focus();
  };
  // 머리는 머리줄(.fnav) 바로 아래에 붙는다
  const setTop = () => el.style.setProperty("--w17nav", `${document.querySelector(".fnav")?.offsetHeight ?? 76}px`);
  const onSize = () => (setTop(), drawRails());
  document.addEventListener("click", closePop);
  document.addEventListener("keydown", onKey);
  addEventListener("resize", onSize);
  let qTimer;
  const leave = () => {
    clearTimeout(qTimer);
    document.removeEventListener("click", closePop);
    document.removeEventListener("keydown", onKey);
    removeEventListener("resize", onSize);
    removeEventListener("popstate", leave);
    removeEventListener("app:navigate", leave);
    unbindRails();
  };
  addEventListener("popstate", leave);
  addEventListener("app:navigate", leave);

  headEl.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.pop) return setOpen(open === d.pop ? "" : d.pop);
    if (d.gen) Object.assign(sel, { gen: d.gen, genre: "", inst: "" });
    else if (d.genre) Object.assign(sel, { genre: d.genre, inst: "" });
    else if (d.inst) sel.inst = d.inst;
    else return;
    fillMusic();
    syncUrl();
    // 악기를 고르면 닫고, 분야 · 장르만 바꿨으면 이어서 악기를 고르게 열어 둔다
    if (d.inst) open = "";
    drawField();
    if (d.inst) headEl.querySelector('[data-pop="hg"]').focus();
    for (const k of Object.keys(lists)) lists[k] = null;
    toTop();
    refresh();
  });
  // 내려간 채로 악기 · 검색 · 화면을 바꾸면 목록 처음으로
  const toTop = () => scrollY > 0 && scrollTo(0, 0);
  function runSearch(v) {
    clearTimeout(qTimer);
    v = v.trim();
    if (v === search.q) return;
    if (!search.q || !v) Object.assign(search, { f: {}, sort: "" }); // 검색을 시작하거나 지우면 검색용 필터는 비운다
    search.q = v;
    lists.q = null;
    open = "";
    syncUrl();
    toTop();
    refresh(v ? "q" : "none");
  }
  headEl.addEventListener("input", (e) => {
    if (e.target.name !== "q" || e.isComposing) return;
    clearTimeout(qTimer);
    const v = e.target.value;
    qTimer = setTimeout(() => runSearch(v), v.trim() ? 350 : 0);
  });
  headEl.addEventListener("compositionend", (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => runSearch(e.target.value), 350);
  });
  headEl.addEventListener("keydown", (e) => e.key === "Enter" && e.target.name === "q" && !e.isComposing && runSearch(e.target.value));

  const applied = () => {
    if (!search.q) save();
    drawBar();
    refresh(search.q ? "q" : "mine");
  };
  let sTimer;
  // 고른 음악은 내 정보에도 남긴다(찾기에서 고친 것이 신청 · 내 정보와 어긋나지 않게)
  function setStyle(s) {
    mine.style = s;
    save();
    clearTimeout(sTimer);
    if (session.user) sTimer = setTimeout(() => api.updateMe({ musicStyle: fitMusicStyle(s, inst()?.slug) }).catch(() => {}), 600);
  }
  let xTimer;
  bodyEl.addEventListener("input", (e) => {
    const isLevel = "lx" in e.target.dataset;
    if (!isLevel && !("msx" in e.target.dataset)) return;
    if (isLevel) mine.level = e.target.value.trim() ? e.target.value : "etc";
    else setStyle({ music: [], wants: [], ...mine.style, other: e.target.value });
    save();
    clearTimeout(xTimer);
    // 적는 칸은 다시 그리지 않고(커서가 튄다) 목록만 새로 받는다. 직접 적은 단계는 목록을 거르지 않는다
    if (!isLevel) xTimer = setTimeout(() => !composing && refreshRow(), 500);
  });
  // 한글을 조합하는 동안에는 목록을 다시 그리지 않는다(입력 칸이 새로 만들어지면 글자가 끊긴다) — 조합이 끝나면 그때 받는다
  let composing = false;
  bodyEl.addEventListener("compositionstart", () => (composing = true));
  bodyEl.addEventListener("compositionend", (e) => {
    composing = false;
    if (!("msx" in e.target.dataset)) return;
    clearTimeout(xTimer);
    xTimer = setTimeout(() => !composing && refreshRow(), 500);
  });
  /** 필터 창을 연 채로 내 맞춤 목록만 바꾼다 */
  async function refreshRow() {
    const inp = document.activeElement;
    const at = inp?.selectionStart;
    await refresh("mine");
    const again = "msx" in (inp?.dataset ?? {}) ? bodyEl.querySelector("[data-msx]") : null;
    if (again) {
      again.focus({ preventScroll: true });
      again.setSelectionRange(at, at);
    }
  }
  bodyEl.addEventListener("change", (e) => {
    const { name, value } = e.target;
    if (name === "mg") {
      if (mine.type !== value) mine.level = "";
      mine.type = value;
      open = "";
    } else if (name === "ml") {
      const [type, level] = value.split("|");
      if (type) mine.type = type;
      mine.level = level ?? "";
      if (level !== "etc") open = "";
    } else {
      const x = FILTERS.find((f) => f.k === name);
      if (!x) return;
      const list = x.multi ? [...bodyEl.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value) : value ? [value] : [];
      F()[name] = list;
      if (!x.multi) open = "";
    }
    applied();
    if (name === "ml" && isEtc()) bodyEl.querySelector("[data-lx]")?.focus();
    else if (!open) bodyEl.querySelector(`[data-pop="${name}"]`)?.focus({ preventScroll: true });
  });
  bodyEl.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.pop) {
      setOpen(open === d.pop ? "" : d.pop);
      if (open === "sort") bodyEl.querySelector(".w17mn .on")?.focus();
    } else if (d.msy) {
      setStyle(toggleMusicStyle(style(), d.msy));
      applied();
    } else if (d.unset) {
      F()[d.unset] = vals(d.unset).filter((x) => x !== d.val);
      applied();
    } else if ("clear" in d) {
      if (search.q) search.f = {};
      else {
        const styled = JSON.stringify(mine.style) !== JSON.stringify(base.style);
        mine = fresh();
        if (styled) setStyle(mine.style);
      }
      open = "";
      applied();
    } else if ("sort" in d) {
      if (search.q) search.sort = d.sort;
      else popSort = d.sort;
      shut(true);
      refresh(view()).then(() => bodyEl.querySelector('[data-pop="sort"]')?.focus());
    } else if (d.view) {
      // 모두 보기는 주소에 남겨 뒤로 가기로 돌아올 수 있게 한다
      go(urlOf(d.view));
    } else if ("back" in d) {
      go(urlOf(""));
    } else if ("more" in d) {
      const v = view();
      const my = seq;
      busy(b, async () => {
        const next = await load(v, { ...queryOf(v), limit: PAGE }, lists[v].next);
        if (my !== seq) return;
        lists[v] = next;
        renderBody();
      });
    }
  });
  const unbindRails = bindRails(bodyEl);
  bindCards(bodyEl, {
    go,
    onFav: (id, on, btn) => {
      if (!session.user) return void toast(t("v15.fav_login"));
      busy(btn, async () => {
        await api.setFavorite(id, on);
        if (on) favIds.add(id);
        else favIds.delete(id);
        if (own) rememberOwn({ ...own, fav: [...favIds] });
        markFav(bodyEl, id, on);
      });
    },
  });

  // 기억해 둔 값으로 먼저 그렸으면 새로 받은 값과 맞춘다. 찜만 다르면 하트만, 고른 값이 바뀌었으면 화면을 다시 그린다
  if (guess)
    ownSoon.then((now) => {
      if (!now || !ctx.isCurrent()) return;
      rememberOwn(now);
      const prefs = (x) => JSON.stringify([x.base, x.ages, x.cat]);
      if (prefs(now) !== prefs(guess)) {
        leave();
        return findPage(el, ctx);
      }
      for (const id of new Set([...favIds, ...now.fav])) {
        const on = now.fav.includes(id);
        if (on) favIds.add(id);
        else favIds.delete(id);
        for (const b of bodyEl.querySelectorAll(`[data-fav="${id}"]`)) {
          b.classList.toggle("on", on);
          b.setAttribute("aria-pressed", String(on));
        }
      }
    });

  setTop();
  drawHead();
  await refresh();
}
