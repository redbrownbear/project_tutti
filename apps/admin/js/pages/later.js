// 출시 뒤 메뉴(어드민 v8) — 오픈예정 사전 등록 · 선생님 프로필 항목.
import { api } from "../api.js";
import { stampText } from "../dates.js";
import { AGE, EXPERT_STATUS } from "../labels.js";
import { html, state, view } from "../shared/ui.js";
import { EXPERT_CHIP, instruments, openExpert } from "./experts.js";
import { fillCounts, onTabs, select, tabsHtml } from "./kit.js";

export async function preregisterPage(el, { query }) {
  const tab = query.tab === "student" ? "student" : "teacher";
  el.innerHTML = String(html`${tabsHtml([["teacher", "선생님 미리 등록"], ["student", "학생 오픈 알림"]], tab)}
<div id="list"></div>`);
  onTabs(el, (k) => (location.hash = k === "student" ? "#/preregister?tab=student" : "#/preregister"));
  const listEl = el.querySelector("#list");
  if (tab === "teacher") {
    let rows = [];
    const draw = () =>
      view(listEl, () => Promise.all(["draft", "pending", "approved", "rejected"].map((s) => api.experts(s, true))).then((r) => r.flatMap((x) => x.experts)), (list) => {
        rows = list;
        fillCounts(el, { teacher: rows.length });
        return rows.length
          ? html`<div class="bar"><span class="sp"></span><span class="cnt">${rows.length}건</span></div><div class="tw"><table class="t"><colgroup><col style="width:26%"><col><col style="width:160px"><col style="width:120px"></colgroup><thead><tr><th>이름</th><th>세부 분야</th><th>등록</th><th>상태</th></tr></thead><tbody>${rows.map((x) => html`<tr data-id="${x.id}"><td><b>${x.displayName || "(이름 없음)"}</b></td><td class="wr">${instruments(x)}</td><td>${stampText(x.preregisteredAt ?? x.createdAt)}</td><td><span class="chip ${EXPERT_CHIP[x.status] ?? ""}">${EXPERT_STATUS[x.status] ?? x.status}</span></td></tr>`)}</tbody></table></div>`
          : state.empty("미리 등록한 선생님이 없어요");
      });
    await draw();
    listEl.onclick = (e) => {
      const x = rows.find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
      if (x) openExpert(x, draw);
    };
    return;
  }
  await view(listEl, async () => {
    const { categories } = await api.categories();
    const waits = categories.filter((c) => c.waitlistCount);
    const lists = await Promise.all(waits.map((c) => api.categoryWaitlist(c.id)));
    return waits.flatMap((c, i) => lists[i].waitlist.map((w) => ({ ...w, root: categories.find((r) => r.id === c.parentId)?.name ?? c.name, name: c.parentId ? c.name : "—" }))).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, (rows) => rows.length
    ? html`<div class="bar"><span class="sp"></span><span class="cnt">${rows.length}건 · 번호는 오픈 알림에만 써요</span></div><div class="tw"><table class="t"><thead><tr><th>큰 분류</th><th>세부 분야</th><th>문자 받을 번호</th><th>등록</th></tr></thead><tbody>${rows.map((w) => html`<tr><td><b>${w.root}</b></td><td>${w.name}</td><td>${w.phone}</td><td>${stampText(w.createdAt)}</td></tr>`)}</tbody></table></div>`
    : state.empty("오픈 알림을 남긴 사람이 없어요"));
}

export async function profileItemsPage(el, { query }) {
  const cur = query.filled === "1" ? "1" : "";
  el.innerHTML = String(html`<div class="bar">${select("filled", "커리큘럼", [["", "커리큘럼 전체"], ["1", "커리큘럼 쓴 선생님만"]], cur)}<span class="sp"></span><span class="cnt" id="n"></span></div><div id="list"></div>`);
  el.querySelector("select").addEventListener("change", (e) => (location.hash = `#/profile-items${e.target.value ? "?filled=1" : ""}`));
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.experts("approved"), ({ experts }) => {
      rows = experts.filter((x) => !cur || x.profileFields?.curriculum);
      el.querySelector("#n").textContent = `${rows.length}명 · 비운 칸은 프로필에 보이지 않아요`;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:22%"><col style="width:22%"><col><col style="width:20%"><col style="width:130px"></colgroup><thead><tr><th>선생님</th><th>커리큘럼</th><th>받는 나이</th><th>취미 카드</th><th>경력 서류</th></tr></thead><tbody>${rows.map((x) => {
            const f = x.profileFields ?? {};
            return html`<tr data-id="${x.id}"><td class="wr"><b>${x.displayName || "(이름 없음)"}</b><br><small>${(x.categories ?? []).map((c) => c.name).join(" · ")}</small></td><td class="wr">${f.curriculum ? `${f.curriculum.title} · ${f.curriculum.steps?.length ?? 0}단계` : html`<span class="cnt">비움</span>`}</td><td class="wr">${(f.teachAges ?? []).map((a) => AGE[a] ?? a).join(" · ") || "—"}</td><td class="wr">${f.hobbyCard?.message || (f.hobbyCard ? "씀" : "—")}</td><td>${x.documents?.total ? `확인 ${x.documents.verified} / ${x.documents.total}` : "없음"}</td></tr>`;
          })}</tbody></table></div>`
        : state.empty("해당하는 선생님이 없어요");
    });
  await draw();
  listEl.onclick = (e) => {
    const x = rows.find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (x) openExpert(x, draw);
  };
}
