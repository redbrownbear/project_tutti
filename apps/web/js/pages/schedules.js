// 일정(웹 v17: 마이페이지 안) — 콩쿠르 · 입시 · 오디션 일정(운영팀 등록)과 내 목표 일정. 틀(왼쪽 메뉴 · 팝업)은 my.js가 그린다.
import { api } from "../api.js";
import { session } from "../session.js";
import { busy, confirmDialog, html, raw, toast, view } from "../shared/ui.js";
import { lang, t, td } from "../shared/i18n.js";
import { go } from "../router.js";

// 묶음: 콩쿠르는 국제 · 국내로 나눈다(scope). 어느 쪽인지 정하지 않은 콩쿠르만 「콩쿠르」로 남는다
const secOf = (s) => (s.kind !== "competition" ? s.kind : ({ international: "intl", domestic: "dom" })[s.scope] ?? "competition");
const KINDS = [["intl", t("schedule.intl")], ["dom", t("schedule.dom")], ["competition", t("schedule.competition")], ["admission", t("schedule.admission")], ["audition", t("v17b.k_aud")], ["other", t("media.other")]];
const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
const BASIS = { intl: t("v17b.s_comp"), dom: t("v17b.s_comp"), competition: t("v17b.s_comp"), admission: t("v17b.s_adm"), audition: t("v17b.s_aud") }; // 묶음 제목 오른쪽 설명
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
const left = (s) => {
  const n = dday(s.startsOn);
  if (n > 0) return `D-${n}`;
  if (n === 0) return "D-DAY";
  return s.endsOn && dday(s.endsOn) >= 0 ? t("v17b.on_now") : "";
};

/** 가장 가까운 내 목표: 「내 목표로」 고른 일정과, 신청할 때 적은 대회 · 오디션(서버 goal) 가운데 */
export const nearestGoal = (mine) => {
  const cand = [...(mine?.schedules ?? []).filter((s) => dday(s.startsOn) >= 0), ...(mine?.goal ? [{ ...mine.goal, asked: true }] : [])];
  return cand.sort((a, b) => (a.startsOn < b.startsOn ? -1 : a.startsOn > b.startsOn ? 1 : 0))[0] ?? null;
};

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
    return html`<div class="w2ev"><div class="w2evd"><b>${span(s.startsOn, s.endsOn)}</b><small>${s.startsOn.slice(0, 4)}</small></div>
      <div class="w2evb"><b>${s.title}</b><small>${[s.place, s.categoryName ? td(s.categoryName) : t("v17b.all_fields")].filter(Boolean).join(" · ")}</small>${s.note ? html`<small class="nt">${s.note}</small>` : ""}
        <div class="w2evt">${dd ? html`<span class="dd">${dd}</span>` : ""}${s.applyEndsOn ? html`<span>${t("schedule.apply_ends", { date: span(s.applyEndsOn) })}</span>` : ""}</div></div>
      <div class="w2eva">${s.url ? html`<a class="b sm" href="${s.url}" target="_blank" rel="noopener noreferrer">${t("v17b.official")} ↗</a>` : ""}<button type="button" class="b sm${on ? " on" : ""}" data-follow="${s.id}" aria-pressed="${String(on)}">${on ? `${t("v17b.my_goal")} ✓` : t("schedule.add_goal")}</button><a class="lnk m" href="/find">${t("v17b.prep")} ›</a></div></div>`;
  };
  const render = () => {
    const goal = d.goal;
    const src = st.kind === "goal" ? d.follow : d.list.filter((s) => !d.genreOf(s) || d.genreOf(s) === st.genre);
    const list = st.mine ? src.filter(d.isMine) : src;
    const secs = KINDS.filter(([k]) => (st.kind === "all" || st.kind === "goal" ? list.some((s) => secOf(s) === k) : st.kind === k));
    const chip = (k, n) => html`<button type="button" class="chip${st.kind === k ? " on" : ""}" data-kind="${k}" aria-pressed="${String(st.kind === k)}">${n}</button>`;
    return html`<div class="my17sc"><div class="tp"><p>${t("v17b.sched_sub")}</p><div class="seg" role="group" aria-label="${t("home.genre")}">${d.genres.map(([k, n]) => html`<button type="button" class="${k === st.genre ? "on" : ""}" data-genre="${k}" aria-pressed="${String(k === st.genre)}">${n}</button>`)}</div></div>
      ${goal ? html`<div class="w2goal"><small>${t("v17b.my_goal")}</small><b>${goal.title}</b><p>${[longDate(goal.startsOn), goal.asked ? t("v17b.goal_asked") : goal.place].filter(Boolean).join(" · ")}</p><em>${left(goal)}</em></div>` : ""}
      <div class="w2cf"><div class="chips">${chip("all", t("orders.001"))}${KINDS.filter(([k]) => !["other", "competition"].includes(k) || d.list.some((s) => secOf(s) === k)).map(([k, n]) => chip(k, n))}${d.follow.length ? chip("goal", `${t("schedule.mine")} ${d.follow.length}`) : ""}</div>
        ${d.ids.length ? html`<label class="chk"><input type="checkbox" data-mine${st.mine ? raw(" checked") : ""}><span>${t("v17b.only_mine")}</span></label>` : ""}</div>
      ${secs.length
        ? secs.map(([k, n]) => {
            const L = list.filter((s) => secOf(s) === k);
            const open = st.open.has(k);
            return html`<section class="w2cs"><div class="wsh"><h3>${n}</h3><span>${[BASIS[k], t("v17b.count", { n: L.length })].filter(Boolean).join(" · ")}</span></div>${L.length ? (open ? L : L.slice(0, FIRST)).map(row) : html`<p class="note">${t("v17b.sched_none")}</p>`}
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
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.kind) (st.kind = b.dataset.kind), redraw();
    else if (b.dataset.genre) (st.genre = b.dataset.genre), redraw();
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
        toast(t(on ? "schedule.removed" : "schedule.added"));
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
