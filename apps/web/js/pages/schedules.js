// 일정(웹 v17: 마이페이지 안) — 콩쿠르 · 입시 · 오디션 일정(운영팀 등록)과 내 목표 · 마감 알림. 틀(왼쪽 메뉴 · 팝업)은 my.js가 그린다.
import { api } from "../api.js";
import { session } from "../session.js";
import { busy, confirmDialog, html, raw, toast, view } from "../shared/ui.js";
import { lang, t, td } from "../shared/i18n.js";
import { go } from "../router.js";

// 묶음: 콩쿠르는 국제 · 국내로 나눈다(scope). 어느 쪽인지 정하지 않은 콩쿠르만 「콩쿠르」로 남는다
const secOf = (s, genre) => (s.kind !== "competition" || genre === "popular" ? s.kind : ({ international: "intl", domestic: "dom" })[s.scope] ?? "competition");
const KINDS = [["intl", t("schedule.intl")], ["dom", t("schedule.dom")], ["competition", t("schedule.competition")], ["admission", t("schedule.admission")], ["audition", t("v17b.k_aud")], ["other", t("media.other")]];
// 실용음악은 묶음 순서와 이름이 다르고, 경연은 국제 · 국내로 나누지 않는다(시안 v17)
const POP_KINDS = [["audition", t("v17e.pop_aud")], ["admission", t("v17e.pop_adm")], ["competition", t("v17e.pop_comp")], ["other", t("v17e.pop_stage")]];
const kindsOf = (genre) => (genre === "popular" ? POP_KINDS : KINDS);
const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
const BASIS = { intl: t("v17b.s_comp"), dom: t("v17e.s_dom"), competition: t("v17b.s_comp"), admission: t("v17b.s_adm"), audition: t("v17b.s_aud") }; // 묶음 제목 오른쪽 설명
const POP_BASIS = { audition: t("v17e.s_pop_aud"), admission: t("v17b.s_adm"), competition: t("v17e.s_dom"), other: t("v17e.s_pop_stage") };
const FIRST = 2; // 묶음마다 처음에 보이는 개수

const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 오늘(한국 시간)부터 그날까지 남은 날. 지났으면 음수 */
export const dday = (day) => Math.round((Date.parse(String(day).slice(0, 10)) - Date.parse(kstToday())) / 86400_000);
/** 2027년 3월 17일 */
export const longDate = (day) => new Intl.DateTimeFormat(lang, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${String(day).slice(0, 10)}T00:00:00Z`));
/** 2.21 ~ 28 */
function span(a, b) {
  const [, m1, d1] = a.split("-").map(Number);
  if (!b || b === a) return `${m1}.${d1}`;
  const [, m2, d2] = b.split("-").map(Number);
  return `${m1}.${d1} ~ ${m2 === m1 ? "" : `${m2}.`}${d2}`;
}
/** 2월 */
const monthOf = (day) => new Intl.DateTimeFormat(lang, { month: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
/** 마감 알림을 켤 수 있는가: 마감(없으면 시작일)이 아직 안 지났거나, 올해 날짜를 기다리는 일정 */
const canAlarm = (s) => s.isEstimate || dday(s.applyEndsOn ?? s.startsOn) >= 1;
const left = (s) => {
  if (s.isEstimate) return "";
  const n = dday(s.startsOn);
  if (n > 0) return `D-${n}`;
  if (n === 0) return "D-DAY";
  return s.endsOn && dday(s.endsOn) >= 0 ? t("v17b.on_now") : "";
};

/** 내 목표: 신청할 때 적은 대회 · 오디션(서버 goal). 없으면 마감 알림을 켠 일정 가운데 가장 가까운 것 */
export const nearestGoal = (mine) =>
  mine?.goal
    ? { ...mine.goal, asked: true }
    : ((mine?.schedules ?? []).filter((s) => !s.isEstimate && dday(s.startsOn) >= 0).sort((a, b) => (a.startsOn < b.startsOn ? -1 : a.startsOn > b.startsOn ? 1 : 0))[0] ?? null);

/** 클래시카서울 예약 카드(내 목표 옆). 예약은 클래시카서울 홈페이지에서 한다 */
const CLASSICA = "https://classicaseoul.com";
const recCard = (genre) => html`<div class="w2rec"><small>CLASSICA SEOUL · ${t("v17d.cs_go")}</small><b>${t(genre === "popular" ? "v17e.rec_pop" : "v17e.rec")}</b><p>${t(genre === "popular" ? "v17e.rec_pop_sub" : "v17e.rec_sub")}</p><a class="b dk sm" href="${CLASSICA}" target="_blank" rel="noopener noreferrer">${t("v17e.rec_go")}</a></div>`;

export async function schedulesBody(el) {
  const st = { kind: "all", mine: false, genre: "", open: new Set() };
  let d = null;
  const load = async () => {
    const logged = !!session.user;
    const [all, mine, me, cats] = await Promise.all([
      api.schedules(),
      logged ? api.mySchedules().catch(() => ({ schedules: [] })) : { schedules: [] },
      logged ? api.myProfile().then((r) => r.profile.student).catch(() => null) : null,
      api.categories().then((r) => r.categories).catch(() => []),
    ]);
    const cat = new Map(cats.map((c) => [c.id, c]));
    const ids = (me?.categoryIds ?? []).filter((id) => cat.has(id));
    // 장르가 정해진 악기의 일정만 장르로 나눈다. 분야가 없거나 「음악」 전체면 어느 장르에서나 보인다
    const genreOf = (s) => cat.get(s.categoryId)?.genre ?? null;
    d = { list: all.schedules, follow: mine.schedules, goal: nearestGoal(mine), ids, genreOf };
    // 내 악기: 내가 고른 악기이거나, 분야를 정하지 않은 일정(전 분야), 내 악기의 윗 분야(음악 전체)
    const up = new Set(ids.map((id) => cat.get(id).parentId));
    d.isMine = (s) => !s.categoryId || ids.includes(s.categoryId) || up.has(s.categoryId);
    const has = new Set(d.list.map(genreOf).filter(Boolean));
    const own = me?.genre ?? cat.get(ids[0])?.genre ?? "classical";
    d.genres = GENRES.filter(([k]) => k !== "gugak" || k === own || has.has(k));
    st.genre ||= own;
    return d;
  };
  const row = (s) => {
    const on = d.follow.some((x) => x.id === s.id);
    const dd = left(s);
    return html`<div class="w2ev"><div class="w2evd"><b>${s.isEstimate ? monthOf(s.startsOn) : span(s.startsOn, s.endsOn)}</b><small>${s.isEstimate ? t("v17e.last_year") : s.startsOn.slice(0, 4)}</small></div>
      <div class="w2evb"><b>${s.title}</b><small>${[s.place, s.categoryName ? td(s.categoryName) : t("v17b.all_fields")].filter(Boolean).join(" · ")}</small>${s.note ? html`<small class="nt">${s.note}</small>` : ""}
        <div class="w2evt">${s.videoScreening ? html`<span>${t("v17e.video")}</span>` : ""}${dd ? html`<span class="dd">${dd}</span>` : ""}${s.applyEndsOn && !s.isEstimate ? html`<span>${t("schedule.apply_ends", { date: span(s.applyEndsOn) })}</span>` : ""}</div></div>
      <div class="w2eva">${s.url ? html`<a class="b sm" href="${s.url}" target="_blank" rel="noopener noreferrer">${t("v17b.official")} ↗</a>` : ""}${on || canAlarm(s) ? html`<button type="button" class="b sm${on ? " on" : ""}" data-follow="${s.id}" aria-pressed="${String(on)}">${t(on ? "v17e.bell_on" : "v17e.bell")}</button>` : ""}${s.videoScreening ? html`<a class="b sm" href="${CLASSICA}" target="_blank" rel="noopener noreferrer">${t("v17e.rec_row")}</a>` : ""}<a class="lnk m" href="/find" data-prep>${t("v17b.prep")} ›</a></div></div>`;
  };
  const render = () => {
    const goal = d.goal;
    const src = st.kind === "goal" ? d.follow : d.list.filter((s) => !d.genreOf(s) || d.genreOf(s) === st.genre);
    const list = st.mine ? src.filter(d.isMine) : src;
    const kinds = kindsOf(st.genre);
    const sec = (s) => secOf(s, st.genre);
    const basis = st.genre === "popular" ? POP_BASIS : BASIS;
    const secs = kinds.filter(([k]) => (st.kind === "all" || st.kind === "goal" ? list.some((s) => sec(s) === k) : st.kind === k));
    const chip = (k, n) => html`<button type="button" class="chip${st.kind === k ? " on" : ""}" data-kind="${k}" aria-pressed="${String(st.kind === k)}">${n}</button>`;
    return html`<div class="my17sc"><div class="tp"><p>${t("v17b.sched_sub")}</p><div class="seg" role="group" aria-label="${t("home.genre")}">${d.genres.map(([k, n]) => html`<button type="button" class="${k === st.genre ? "on" : ""}" data-genre="${k}" aria-pressed="${String(k === st.genre)}">${n}</button>`)}</div></div>
      <div class="w2top">${goal ? html`<div class="w2goal"><small>${t("v17b.my_goal")}</small><b>${goal.title}</b><p>${[longDate(goal.startsOn), goal.asked ? t("v17b.goal_asked") : goal.place].filter(Boolean).join(" · ")}</p><em>${left(goal)}</em></div>` : ""}${st.genre === "gugak" ? "" : recCard(st.genre)}</div>
      <div class="w2cf"><div class="chips">${chip("all", t("orders.001"))}${kinds.filter(([k]) => st.genre === "popular" || !["other", "competition"].includes(k) || d.list.some((s) => sec(s) === k)).map(([k, n]) => chip(k, n))}${d.follow.length ? chip("goal", t("v17e.bell_n", { n: d.follow.length })) : ""}</div>
        ${d.ids.length ? html`<label class="chk"><input type="checkbox" data-mine${st.mine ? raw(" checked") : ""}><span>${t("v17b.only_mine")}</span></label>` : ""}</div>
      ${secs.length
        ? secs.map(([k, n]) => {
            const L = list.filter((s) => sec(s) === k);
            const open = st.open.has(k);
            return html`<section class="w2cs"><div class="wsh"><h3>${n}</h3><span>${[basis[k], t("v17b.count", { n: L.length })].filter(Boolean).join(" · ")}</span></div>${L.length ? (open ? L : L.slice(0, FIRST)).map(row) : html`<p class="note">${t("v17b.sched_none")}</p>`}
              ${L.length > FIRST ? html`<button type="button" class="w2more" data-more="${k}">${open ? t("v17b.fold") : t("v17b.more_plus", { n: L.length - FIRST })}</button>` : ""}</section>`;
          })
        : html`<p class="no one">${t(d.list.length ? "v17b.sched_none" : "schedule.empty_all")}</p>`}
      <div class="w2rep"><span>${t("v17b.missing")}</span><button type="button" class="b sm" data-report>${t("v17b.report")}</button></div><p class="note">${t("v17b.sched_note")}</p></div>`;
  };
  await view(el, load, render);
  if (!d) return;
  const redraw = () => (el.innerHTML = String(render()));
  const needLogin = () => !session.user && (go(`/login?next=${encodeURIComponent("/schedules")}`), true);
  el.addEventListener("change", (e) => {
    if (e.target.dataset?.mine === undefined) return;
    st.mine = e.target.checked;
    redraw();
    el.querySelector("[data-mine]")?.focus();
  });
  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-prep]")) toast(t("v17e.prep_toast"));
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.kind) (st.kind = b.dataset.kind), redraw();
    else if (b.dataset.genre) Object.assign(st, { genre: b.dataset.genre, kind: st.kind === "goal" ? "goal" : "all" }), redraw();
    else if (b.dataset.more) (st.open.has(b.dataset.more) ? st.open.delete(b.dataset.more) : st.open.add(b.dataset.more)), redraw();
    else if (b.dataset.follow) {
      if (needLogin()) return;
      const on = b.getAttribute("aria-pressed") === "true";
      busy(b, async () => {
        await api.followSchedule(b.dataset.follow, !on);
        const mine = await api.mySchedules();
        d.follow = mine.schedules;
        d.goal = nearestGoal(mine);
        if (st.kind === "goal" && !d.follow.length) st.kind = "all";
        const s = d.list.find((x) => x.id === b.dataset.follow);
        toast(t(on ? "v17e.bell_off_toast" : s?.isEstimate ? "v17e.bell_on_later" : "v17e.bell_on_toast"));
        redraw();
      });
    } else if (b.dataset.report !== undefined) {
      if (needLogin()) return;
      const v = await confirmDialog({ title: t("v17b.report"), body: t("v17b.report_sub"), fields: [{ key: "name", label: t("v17b.report_name"), required: true }, { key: "url", label: t("v17b.report_url"), placeholder: "https://" }], ok: t("lesson.send") });
      if (!v) return;
      // 제보는 1:1 문의로 들어가 운영팀이 보고 일정에 올린다
      busy(b, async () => {
        await api.createInquiry({ category: "etc", title: `[일정 제보] ${v.name.trim()}`.slice(0, 100), body: `${v.name.trim()}\n${v.url.trim()}`.trim() });
        toast(t("v17b.report_done"));
      });
    }
  });
}
