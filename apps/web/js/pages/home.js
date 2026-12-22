// 선생님 찾기 — 웹 v6 시안(F안 · skillest 구조): 흰 띠 머리("클래식 · 피아노 ▾ 선생님") · 큰 검색 · 필터 알약 → 가로 줄(레일) → 전체 격자.
// 로그인 전 "/"는 소개(랜딩, landing.js), 로그인 뒤 "/"와 "/find"는 이 화면. 소개는 /about에서도 본다.
// 필터는 모두 기본 "무관"(2026-12-12 회의). 가입 질문에서 고른 대상 · 지역은 처음 한 번 필터로 채운다. 목록 · 순서는 서버가 정한다.
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, html, raw, state, toast } from "../shared/ui.js";
import { go } from "../router.js";
import { LEVELS, TYPES, levelName, levelValue, maybeOnboard } from "../onboarding.js";
import { t, td } from "../shared/i18n.js";
import { landingPage } from "./landing.js";
import { IC, bindCards, teacherCard } from "./v6-parts.js";
import { AGE_NAMES } from "./teacher-view.js";

const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
const SORTS = [["", t("sort.recommended")], ["rating", t("sort.rating")], ["reviews", t("sort.reviews")], ["price", t("sort.price")], ["price_desc", t("sort.price_desc")]];
// 서버에 보내는 값은 한국어 시 · 도 이름 그대로, 화면 글자만 sidoName()으로 바꾼다
export const SIDOS = ["서울", "경기", "인천", "부산", "대구", "광주", "대전", "울산", "세종", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"];
const SIDO_KEYS = ["seoul", "gyeonggi", "incheon", "busan", "daegu", "gwangju", "daejeon", "ulsan", "sejong", "gangwon", "chungbuk", "chungnam", "jeonbuk", "jeonnam", "gyeongbuk", "gyeongnam", "jeju"];
export const sidoName = (x) => (SIDOS.includes(x) ? t(`region.${SIDO_KEYS[SIDOS.indexOf(x)]}`) : x);
const DEGREES = [["un", t("filter.degree_un")], ["ms", t("filter.degree_ms")], ["dr", t("filter.degree_dr")]];
const CAREERS = [["professor", t("filter.career_professor")], ["teaching", t("filter.career_teaching")], ["judge", t("filter.career_judge")], ["performer", t("filter.career_performer")]];
const PRICES = [["", t("filter.any")], ["-50000", t("filter.price_low")], ["50000-100000", t("filter.price_mid")], ["100000-", t("filter.price_high")]];

/** "/": 로그인 전이면 소개, 로그인 뒤면 선생님 찾기 */
export async function homePage(el, ctx) {
  await whenReady();
  return session.user ? findPage(el, ctx) : landingPage(el, ctx);
}

// 필터 알약(시안 .w5pp) 차례(웹 v16): 최종 학위 · 경력 · 수업하는 나이 · 나이대 · 성별 · 코멘트 가격 · 배우는 목적 · 단계.
// 웹 v15(2026-12-19): 첫 출시는 악보 코멘트 + 악보마켓만이라 「레슨 방식」 · 「대면 지역」 필터는 뺐다.
// 「배우는 목적 · 단계」는 거르는 필터가 아니라 가입 질문에서 고른 조건이다(맞는 선생님을 먼저 보여 주는 데만 쓴다).
const AGES = [["30", t("filter.age_n", { n: 30 })], ["40", t("filter.age_n", { n: 40 })], ["50", t("filter.age_n", { n: 50 })], ["60", t("filter.age_60_plus")]];
const GENDERS = [["female", t("filter.female")], ["male", t("filter.male")]];
const GROUPS = [
  { k: "degree", n: t("filter.degree"), list: DEGREES },
  { k: "career", n: t("filter.career"), list: CAREERS, multi: true },
  // 웹 v15 ④: 수업하는 나이(가입 화면 이름 그대로)
  { k: "teachAge", n: t("tv.target_age"), list: Object.entries(AGE_NAMES) },
  { k: "ageBand", n: t("filter.age"), list: AGES },
  { k: "gender", n: t("filter.gender"), list: GENDERS },
  { k: "price", n: t("filter.price"), list: PRICES.filter(([k]) => k) },
];

export async function findPage(el, ctx) {
  el.innerHTML = String(html`<div class="w5 w5F fnd"><div class="w5fh fb1"><div class="fin" id="fhead"></div></div><div class="fin" id="fbody"></div><div class="fsp"></div></div>`);
  const headEl = el.querySelector("#fhead");
  const bodyEl = el.querySelector("#fbody");
  bodyEl.innerHTML = String(state.loading());
  const data = await api.categories().catch((err) => (bodyEl.innerHTML = String(state.error(err)), null));
  if (!data) return;
  const all = data.categories ?? [];
  const tops = all.filter((c) => !c.parentId);
  if (!tops.length) {
    bodyEl.innerHTML = String(state.empty(t("home.no_fields"), t("home.no_fields_sub")));
    return;
  }
  const q = ctx.query;
  const sel = {
    gen: q.gen && tops.some((g) => g.id === q.gen) ? q.gen : tops[0].id,
    genre: GENRES.some(([k]) => k === q.genre) ? q.genre : "",
    inst: q.inst ?? "",
  };
  const f = { q: "", degree: "", career: "", gender: "", ageBand: "", price: "", sort: "", favorites: "", teachAge: "" };
  // 배우는 목적 · 단계(가입 질문에서 고른 조건). 로그인 전에는 이 화면에서만 기억한다
  const pref = { type: "", level: "" };
  let open = ""; // 펼친 팝오버: "hg"(장르 · 악기) 또는 필터 키
  await whenReady();
  let favIds = new Set();
  if (session.user) {
    favIds = new Set((await api.favoriteIds().catch(() => ({ ids: [] }))).ids ?? []);
    // 가입 질문에서 고른 대상으로 처음 한 번 채운다. 바꾸면 그대로 둔다
    const st = (await api.myProfile().catch(() => null))?.profile?.student;
    const ty = (st?.goals ?? []).find((g) => LEVELS[g]);
    if (st?.onboardedAt && ty) Object.assign(pref, { type: ty, level: levelValue(ty, st.levels?.[ty] ?? "") });
    // 주소에 분야가 없으면 가입 질문에서 고른 악기부터 보여 준다(「고른 악기의 선생님이 먼저 나와요」)
    const mine = st?.onboardedAt && !q.gen && !q.genre && !q.inst ? all.find((c) => c.id === st.categoryIds?.[0] && c.parentId && c.isOpen !== false) : null;
    if (mine && tops.some((g) => g.id === mine.parentId)) Object.assign(sel, { gen: mine.parentId, genre: mine.genre ?? "", inst: mine.id });
  }
  const top = () => tops.find((g) => g.id === sel.gen);
  const isMusic = () => top()?.slug === "music";
  const kids = () => all.filter((c) => c.parentId === sel.gen && (!sel.genre || !isMusic() || c.genre === sel.genre));
  const baseQuery = () => ({ categoryId: sel.inst || sel.gen, ...(isMusic() && sel.genre && !sel.inst ? { genre: sel.genre } : {}) });
  // 줄(레일)에서 고른 대상에 맞는 선생님을 앞에 둔다(서버가 순서만 바꾼다. 거르지는 않는다)
  const fitQuery = () => (pref.type ? { level: pref.type } : {});
  const syncUrl = () => history.replaceState(null, "", `${location.pathname}?gen=${sel.gen}${sel.genre ? `&genre=${sel.genre}` : ""}${sel.inst ? `&inst=${sel.inst}` : ""}`);
  const nameOf = (list, v) => list.find(([k]) => k === v)?.[1] ?? "";
  const vals = (k) => (f[k] ? f[k].split(",") : []);
  const filtering = () => !!(f.q || f.favorites || GROUPS.some((g) => f[g.k]));

  // ---- 머리 띠: "클래식 · 피아노 ▾ 선생님" + 큰 검색 + 필터 알약 ----
  function fieldLabel() {
    const inst = all.find((c) => c.id === sel.inst);
    if (isMusic()) return inst ? `${nameOf(GENRES, inst.genre) || td(top()?.name)} · ${td(inst.name)}` : sel.genre ? nameOf(GENRES, sel.genre) : td(top()?.name);
    return inst ? `${td(top()?.name)} · ${td(inst.name)}` : td(top()?.name);
  }
  function fieldPop() {
    const k = kids();
    const sg = (cls, items) => html`<div class="sg ${cls}">${items}</div>`;
    return html`<div class="fhp w5pop" role="dialog" aria-label="${t("find.pick_field")}"><div class="fph"><b>${isMusic() ? `${t("home.genre")} · ${t("home.instrument")}` : t("home.field")}</b><button type="button" data-pop="hg" aria-label="${t("common.close")}">${IC.x}</button></div>
      ${tops.length > 1 ? sg(`n${Math.min(tops.length, 5)}`, tops.map((g) => html`<button type="button" data-gen="${g.id}" class="${g.id === sel.gen ? "act" : ""}">${td(g.name)}${g.isOpen === false ? html`<small>${t("home.coming_soon")}</small>` : ""}</button>`)) : ""}
      ${isMusic() ? sg("n4", [html`<button type="button" data-genre="" class="${sel.genre ? "" : "act"}">${t("home.all")}</button>`, ...GENRES.map(([key, name]) => html`<button type="button" data-genre="${key}" class="${sel.genre === key ? "act" : ""}">${name}</button>`)]) : ""}
      ${k.length ? html`<div class="iz"><button type="button" data-inst="" class="${sel.inst ? "" : "act"}">${t("home.all")}</button>${k.map((c) => html`<button type="button" data-inst="${c.id}" class="${sel.inst === c.id ? "act" : ""}">${td(c.name)}</button>`)}</div>` : ""}</div>`;
  }
  function pill(g) {
    const v = vals(g.k);
    const label = v.length ? `${g.n} · ${v.length > 1 ? t("find.n_picked", { n: v.length }) : nameOf(g.list, v[0])}` : g.n;
    let pop = "";
    if (open === g.k) {
      const opt = (val, text, on, type) => html`<label class="w5opt"><input type="${type}" name="${g.k}" value="${val}"${on ? raw(" checked") : ""}><span>${text}</span></label>`;
      pop = html`<div class="w5pop"><section class="w5fs"><h4>${g.n}${g.multi ? html`<small>${t("filter.multi_hint")}</small>` : ""}</h4>
          ${opt("", t("filter.any"), !v.length, g.multi ? "checkbox" : "radio")}${g.list.map(([k, n]) => opt(k, n, v.includes(k), g.multi ? "checkbox" : "radio"))}</section></div>`;
    }
    return html`<div class="w5pp"><button type="button" class="${v.length ? "on" : ""}${open === g.k ? " op" : ""}" data-pop="${g.k}" aria-expanded="${open === g.k}">${label}${IC.down}</button>${pop}</div>`;
  }
  function levelPill() {
    const label = pref.level && LEVELS[pref.type]?.includes(pref.level) ? levelName(pref.type, pref.level) : pref.type ? TYPES.find(([k]) => k === pref.type)?.[1] : t("find.level_pill");
    const pop = open !== "lv" ? "" : html`<div class="w5pop wide"><section class="w5fs sg"><h4>${t("find.level_pill")}${session.user ? html`<small>${t("find.level_hint")}</small>` : ""}</h4>
      ${TYPES.map(([k, n]) => html`<p class="gl">${n}</p>${LEVELS[k].map((l) => html`<label class="w5opt"><input type="radio" name="lv" value="${k}|${l}"${pref.type === k && pref.level === l ? raw(" checked") : ""}><span>${levelName(k, l)}</span></label>`)}`)}</section></div>`;
    return html`<div class="w5pp"><button type="button" class="${open === "lv" ? "op" : ""}" data-pop="lv" aria-expanded="${open === "lv"}">${label}${IC.down}</button>${pop}</div>`;
  }
  function drawHead() {
    const focused = document.activeElement?.name === "q";
    headEl.innerHTML = String(html`<div class="fht"><div class="fhg"><button type="button" class="fhc${open === "hg" ? " op" : ""}" data-pop="hg" aria-expanded="${open === "hg"}" aria-label="${t("find.pick_field")}"><span>${fieldLabel()}</span>${IC.down}</button>${open === "hg" ? fieldPop() : ""}</div><h1>${t("find.title")}</h1></div>
      ${top()?.isOpen === false ? "" : html`<label class="w5q big">${IC.search}<input type="search" name="q" value="${f.q}" placeholder="${t("home.search_placeholder")}" autocomplete="off" aria-label="${t("home.search_placeholder")}"></label>
      <div class="w5fr"><div class="w5pb">${GROUPS.map(pill)}${isMusic() ? levelPill() : ""}${filtering() && GROUPS.some((g) => f[g.k]) ? html`<button type="button" class="w5rs2" data-clear>${t("filter.reset")}</button>` : ""}</div></div>`}`);
    if (focused) {
      const inp = headEl.querySelector("[name=q]");
      inp?.focus();
      inp?.setSelectionRange(inp.value.length, inp.value.length);
    }
  }

  // ---- 본문: 줄(레일) · 격자 ----
  // 웹 v15: 첫 화면은 「인기 선생님」 · 「최근 등록한 선생님」 두 줄만. 전체 격자는 「모두 보기」나 필터를 쓸 때만
  let experts = [];
  let cursor = null;
  let seq = 0;
  let showAll = false;
  let rails = { pop: [], recent: [] };
  const card = (x) => teacherCard(x, { fav: favIds.has(x.id), loggedIn: !!session.user });
  function rail(id, title, list, all = false) {
    if (!list.length) return "";
    return html`<section class="w5rl"><div class="rh"><h2>${title}</h2><span>${all ? html`<button type="button" class="al" data-all>${t("v15.see_all")} ›</button>` : ""}<button type="button" class="ar" data-rl="${id}|-1" aria-label="${t("find.prev")}">‹</button><button type="button" class="ar" data-rl="${id}|1" aria-label="${t("find.next")}">›</button></span></div><div class="rt" id="rl-${id}">${list.slice(0, 15).map(card)}</div></section>`;
  }
  const sortSel = () => html`<label class="w5so"><select name="sort" aria-label="${t("find.sort")}">${SORTS.map(([k, n]) => html`<option value="${k}"${f.sort === k ? raw(" selected") : ""}>${n}</option>`)}</select>${IC.down}</label>`;
  const moreBtn = () => (cursor ? html`<div class="w5more"><button type="button" class="fbt ol" data-more>${t("common.more")}</button></div>` : "");
  function activeChips() {
    const out = [];
    for (const g of GROUPS) for (const v of vals(g.k)) out.push(html`<button type="button" data-unset="${g.k}" data-val="${v}">${nameOf(g.list, v)}${IC.x}</button>`);
    return out.length ? html`<div class="w5act">${out}</div>` : "";
  }
  function renderBody() {
    const n = experts.length;
    const count = cursor ? `${n}+` : n;
    if (filtering()) {
      return html`<div class="w5rh"><div><h1>${f.q ? t("find.results_q", { q: f.q }) : f.favorites && !GROUPS.some((g) => f[g.k]) ? t("find.favorites") : t("find.results")}</h1><p>${t("home.teacher_count", { n: count })}</p></div><span class="w5fx">${sortSel()}</span></div>
        ${activeChips()}${n ? html`<div class="w5g4f">${experts.map(card)}</div>${moreBtn()}` : html`<div class="w5e"><b>${t("home.no_match")}</b><span>${t("home.no_match_sub")}</span></div>`}`;
    }
    if (!showAll) {
      if (!rails.pop.length && !rails.recent.length) return html`<div class="w5e"><b>${t("home.no_match")}</b><span>${t("home.no_match_sub")}</span></div>`;
      // 「모두 보기 ›」는 첫 줄 머리 오른쪽(웹 v16)
      return html`${rail("pop", t("find.rail_popular"), rails.pop, true)}${rail("new", t("v15.rail_recent"), rails.recent, !rails.pop.length)}`;
    }
    if (!n) return html`<div class="w5e"><b>${t("home.no_match")}</b><span>${t("home.no_match_sub")}</span></div>`;
    return html`<section class="w5rl"><div class="rh"><h2>${t("find.all")} <em>${count}</em></h2>${sortSel()}</div><div class="w5g4f">${experts.map(card)}</div>${moreBtn()}</section>`;
  }
  async function more() {
    const query = { ...baseQuery(), cursor: cursor ?? undefined, limit: 50 };
    for (const [k, v] of Object.entries(f)) if (v && k !== "price") query[k] = v;
    if (f.price) {
      const [lo, hi] = f.price.split("-");
      if (lo) query.priceMin = lo;
      if (hi) query.priceMax = hi;
    }
    const r = await api.experts(query);
    experts = experts.concat(r.experts ?? []);
    cursor = r.nextCursor;
  }
  async function drawBody() {
    const g = top();
    if (g?.isOpen === false) {
      const soon = g.slug === "consult" ? t("home.consult_soon") : t("home.notify_soon");
      bodyEl.innerHTML = String(html`<div class="w5e"><b>${t("home.field_soon")}</b><span>${soon}</span><p style="margin-top:18px"><button type="button" class="fbt or" data-notify="${g.id}">${t("home.notify_button", { name: td(g.name) })}</button></p></div>`);
      return;
    }
    const my = ++seq;
    experts = [];
    cursor = null;
    const keep = bodyEl.offsetHeight;
    if (keep) bodyEl.style.minHeight = `${keep}px`;
    if (!bodyEl.querySelector(".w5cf")) bodyEl.innerHTML = String(state.loading());
    try {
      if (filtering() || showAll) await more();
      else {
        const [p, r] = await Promise.all([api.experts({ ...baseQuery(), ...fitQuery(), sort: "reviews", limit: 15 }), api.experts({ ...baseQuery(), ...fitQuery(), sort: "recent", limit: 15 })]);
        // 인기: 후기 · 누적 코멘트가 있는 선생님만(출시 초기엔 비어 있을 수 있다)
        rails = { pop: (p.experts ?? []).filter((x) => x.stats?.reviewCount || x.stats?.commentCount), recent: r.experts ?? [] };
      }
      if (my !== seq) return;
      bodyEl.innerHTML = String(renderBody());
    } catch (err) {
      if (my === seq) bodyEl.innerHTML = String(state.error(err));
    } finally {
      bodyEl.style.minHeight = "";
    }
  }
  function drawAll() {
    open = "";
    showAll = false;
    drawHead();
    drawBody();
  }

  // ---- 동작 ----
  const closePop = (e) => {
    if (!open || e.target.closest(".w5pp, .fhg")) return;
    open = "";
    drawHead();
  };
  const onKey = (e) => {
    if (e.key === "Escape" && open) {
      open = "";
      drawHead();
    }
  };
  document.addEventListener("click", closePop);
  document.addEventListener("keydown", onKey);
  const leave = () => {
    document.removeEventListener("click", closePop);
    document.removeEventListener("keydown", onKey);
    removeEventListener("popstate", leave);
    removeEventListener("app:navigate", leave);
  };
  addEventListener("popstate", leave);
  addEventListener("app:navigate", leave);

  headEl.addEventListener("click", (e) => {
    const p = e.target.closest("[data-pop]");
    const g = e.target.closest("[data-gen]");
    const gr = e.target.closest("[data-genre]");
    const i = e.target.closest("[data-inst]");
    if (p) {
      open = open === p.dataset.pop ? "" : p.dataset.pop;
      return void drawHead();
    }
    if (g || gr || i) {
      if (g) Object.assign(sel, { gen: g.dataset.gen, genre: "", inst: "" });
      else if (gr) Object.assign(sel, { genre: gr.dataset.genre, inst: "" });
      else sel.inst = i.dataset.inst;
      syncUrl();
      // 장르만 바꿨으면 악기를 고르게 팝오버를 연 채로 둔다
      const keepOpen = !!(gr || g);
      drawAll();
      if (keepOpen && kids().length) {
        open = "hg";
        drawHead();
      }
      return;
    }
    if (e.target.closest("[data-clear]")) for (const g2 of GROUPS) f[g2.k] = "";
    else return;
    drawHead();
    drawBody();
  });
  headEl.addEventListener("change", (e) => {
    const k = e.target.name;
    if (k === "lv") {
      const [type, level] = e.target.value.split("|");
      Object.assign(pref, { type, level });
      open = "";
      // 로그인했으면 가입 질문에서 고른 조건을 이 값으로 바꿔 둔다(못 바꿔도 이 화면에서는 그대로 쓴다)
      if (session.user) api.updateMe({ goals: [type], levels: { [type]: level } }).catch(() => {});
      drawHead();
      return void drawBody();
    }
    const g = GROUPS.find((x) => x.k === k);
    if (!g) return;
    if (g.multi) {
      if (!e.target.value) f[k] = "";
      else f[k] = [...headEl.querySelectorAll(`input[name="${k}"]:checked`)].map((x) => x.value).filter(Boolean).join(",");
    } else {
      f[k] = e.target.value;
      open = "";
    }
    drawHead();
    drawBody();
  });
  let qTimer;
  headEl.addEventListener("input", (e) => {
    if (e.target.name !== "q") return;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      f.q = e.target.value.trim();
      drawBody();
    }, 350);
  });
  bodyEl.addEventListener("change", (e) => {
    if (e.target.name !== "sort") return;
    f.sort = e.target.value;
    drawBody();
  });
  bodyEl.addEventListener("click", async (e) => {
    const un = e.target.closest("[data-unset]");
    const rl = e.target.closest("[data-rl]");
    const mb = e.target.closest("[data-more]");
    const ab = e.target.closest("[data-all]");
    const nb = e.target.closest("[data-notify]");
    if (un) {
      const k = un.dataset.unset;
      f[k] = vals(k).filter((x) => x !== un.dataset.val).join(",");
      drawHead();
      drawBody();
    } else if (rl) {
      const [id, dir] = rl.dataset.rl.split("|");
      const row = bodyEl.querySelector(`#rl-${id}`);
      row?.scrollBy({ left: Number(dir) * row.clientWidth * 0.8, behavior: "smooth" });
    } else if (ab) {
      showAll = true;
      drawBody();
    } else if (mb) {
      mb.disabled = true;
      await more().catch(() => {});
      bodyEl.innerHTML = String(renderBody());
    } else if (nb) {
      const g = top();
      if (!session.user) return void go(`/login?next=${encodeURIComponent(`/find?gen=${g.id}`)}`);
      const v = await confirmDialog({ title: t("home.notify_title", { name: td(g.name) }), body: t("home.notify_body"), fields: [{ key: "phone", label: t("home.phone"), type: "tel", required: true, placeholder: "010-0000-0000" }, { key: "agree", label: t("home.privacy_agree"), type: "checkbox", required: true, text: t("home.notify_privacy") }], ok: t("home.notify_submit") });
      if (!v) return;
      busy(nb, async () => {
        await api.notifyOpen(g.id, v.phone);
        toast(t("home.notify_done"));
      });
    }
  });
  bindCards(bodyEl, {
    go,
    onFav: (id, on, btn) => {
      if (!session.user) return void toast(t("v15.fav_login"));
      busy(btn, async () => {
        await api.setFavorite(id, on);
        if (on) favIds.add(id);
        else favIds.delete(id);
        for (const b of bodyEl.querySelectorAll(`[data-fav="${id}"]`)) {
          b.classList.toggle("on", on);
          b.setAttribute("aria-pressed", String(on));
        }
        drawHead();
      });
    },
  });

  drawAll();
  // 처음 온 학생: 가입 질문 3단계(웹 v16). 선생님은 선생님 가입 뒤에 따로 본다
  if (session.user && !session.expert) {
    maybeOnboard().then((changed) => changed && location.reload()).catch(() => {});
  }
}
