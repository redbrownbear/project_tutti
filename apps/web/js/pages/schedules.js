// 일정 — 분야별 콩쿠르 · 입시 · 오디션 일정(운영팀 등록)과 내 목표 일정.
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { busy, dateText, html, state, toast, view } from "../shared/ui.js";
import { go } from "../router.js";

export const SCHEDULE_KIND = { competition: ["콩쿠르", "k"], admission: ["입시", "y"], audition: ["오디션", "g"], other: ["기타", "m"] };

export async function schedulesPage(el, { query }) {
  await whenReady();
  const mineTab = query.tab === "mine" && session.user;
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Schedule</div><h1>일정</h1><p>콩쿠르 · 입시 · 오디션 일정을 모아 두었어요. 목표로 담아 두면 내 일정에서 볼 수 있어요.</p></div>
    <div class="tabs" role="tablist"><a href="/schedules" class="${mineTab ? "" : "on"}">전체 일정</a>${session.user ? html`<a href="/schedules?tab=mine" class="${mineTab ? "on" : ""}">내 목표 일정</a>` : ""}</div>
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
                <small>${dateText(s.startsOn)}${s.endsOn && s.endsOn !== s.startsOn ? ` ~ ${dateText(s.endsOn)}` : ""}${s.categoryName ? ` · ${s.categoryName}` : ""}${s.place ? ` · ${s.place}` : ""}${s.applyEndsOn ? ` · 접수 마감 ${dateText(s.applyEndsOn)}` : ""}</small>
                ${s.note ? html`<small style="display:block">${s.note}</small>` : ""}</div>
                ${s.url ? html`<a class="b sm" href="${s.url}" target="_blank" rel="noopener">안내</a>` : ""}
                <button type="button" class="b sm ${on ? "dk" : ""}" data-follow="${s.id}" data-on="${on ? "1" : ""}">${on ? "목표 ✓" : "목표로 담기"}</button></div>`;
            })}</div>`
          : state.empty(mineTab ? "담아 둔 목표 일정이 없어요" : "다가오는 일정이 아직 없어요", mineTab ? "전체 일정에서 '목표로 담기'를 눌러 보세요." : "운영팀이 일정을 올리면 여기에 보여요."),
    );
  await draw();
  listEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-follow]");
    if (!b) return;
    if (!session.user) return void go(`/login?next=${encodeURIComponent("/schedules")}`);
    busy(b, async () => {
      const on = b.dataset.on === "1";
      await api.followSchedule(b.dataset.follow, !on);
      toast(on ? "목표에서 뺐어요" : "목표 일정에 담았어요");
      draw();
    });
  });
}
