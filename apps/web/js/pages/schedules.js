// 일정 — 분야별 콩쿠르 · 입시 · 오디션 일정(운영팀 등록)과 내 목표 일정.
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { busy, dateText, html, state, toast, view } from "../shared/ui.js";
import { t } from "../shared/i18n.js";
import { go } from "../router.js";

export const SCHEDULE_KIND = { competition: [t("schedule.competition"), "k"], admission: [t("schedule.admission"), "y"], audition: [t("schedule.audition"), "g"], other: [t("media.other"), "m"] };

export async function schedulesPage(el, { query }) {
  await whenReady();
  const mineTab = query.tab === "mine" && session.user;
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Schedule</div><h1>${t("schedule.title")}</h1><p>${t("schedule.intro")}</p></div>
    <div class="tabs" role="tablist"><a href="/schedules" class="${mineTab ? "" : "on"}">${t("schedule.all")}</a>${session.user ? html`<a href="/schedules?tab=mine" class="${mineTab ? "on" : ""}">${t("schedule.mine")}</a>` : ""}</div>
    <div id="list" style="padding-bottom:80px"></div></div>`);
  const listEl = el.querySelector("#list");
  let followed = new Set();
  const draw = () =>
    view(
      listEl,
      async () => {
        const [all, mine] = await Promise.all([mineTab ? api.mySchedules() : api.schedules(), session.user ? api.mySchedules().catch(() => ({ schedules: [] })) : { schedules: [] }]);
        followed = new Set(mine.schedules.map((s) => s.id));
        return all;
      },
      ({ schedules }) =>
        schedules.length
          ? html`<div class="lst">${schedules.map((s) => {
              const k = SCHEDULE_KIND[s.kind] ?? SCHEDULE_KIND.other;
              const on = followed.has(s.id);
              return html`<div><span class="st ${k[1]}">${k[0]}</span><div class="gr"><b>${s.title}</b>
                <small>${dateText(s.startsOn)}${s.endsOn && s.endsOn !== s.startsOn ? ` ~ ${dateText(s.endsOn)}` : ""}${s.categoryName ? ` · ${s.categoryName}` : ""}${s.place ? ` · ${s.place}` : ""}${s.applyEndsOn ? ` · ${t("schedule.apply_ends", { date: dateText(s.applyEndsOn) })}` : ""}</small>
                ${s.note ? html`<small style="display:block">${s.note}</small>` : ""}</div>
                ${s.url ? html`<a class="b sm" href="${s.url}" target="_blank" rel="noopener">${t("schedule.info")}</a>` : ""}
                <button type="button" class="b sm ${on ? "dk" : ""}" data-follow="${s.id}" data-on="${on ? "1" : ""}">${on ? `${t("schedule.goal")} ✓` : t("schedule.add_goal")}</button></div>`;
            })}</div>`
          : state.empty(mineTab ? t("schedule.empty_mine") : t("schedule.empty_all"), mineTab ? t("schedule.empty_mine_sub") : t("schedule.empty_all_sub")),
    );
  await draw();
  listEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-follow]");
    if (!b) return;
    if (!session.user) return void go(`/login?next=${encodeURIComponent("/schedules")}`);
    busy(b, async () => {
      const on = b.dataset.on === "1";
      await api.followSchedule(b.dataset.follow, !on);
      toast(on ? t("schedule.removed") : t("schedule.added"));
      draw();
    });
  });
}
