// 운영 메뉴 — 분야(카테고리) · 학교 목록 관리.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, html, state, toast, view } from "../shared/ui.js";

const GENRE = { classical: "클래식", popular: "실용음악", gugak: "국악" };
export async function categoriesPage(el) {
  el.innerHTML = String(html`<div class="bar"><span class="cnt">장르 · 악기를 추가하고 노출 순서 · 오픈 여부를 바꿔요. 오픈 예정 분야는 오픈 알림 신청을 받아요.</span><button type="button" class="btn p" id="add" style="margin-left:auto">+ 분야 추가</button></div><div id="list"></div>`);
  const listEl = el.querySelector("#list");
  let cats = [];
  const draw = () =>
    view(listEl, () => api.categories(), ({ categories }) => {
      cats = categories;
      const roots = categories.filter((c) => !c.parentId);
      const line = (c, depth) => html`<tr data-id="${c.id}"><td style="padding-left:${10 + depth * 18}px"><b>${c.name}</b> <small style="color:var(--dim)">${c.slug}</small></td><td>${c.genre ? GENRE[c.genre] ?? c.genre : ""}</td><td>${c.sortOrder}</td>
        <td><span class="chip ${c.isActive ? (c.isOpen ? "g" : "a") : ""}">${!c.isActive ? "숨김" : c.isOpen ? "오픈" : "오픈 예정"}</span></td><td>${c.expertCount}</td><td>${c.waitlistCount ? html`<button type="button" class="btn" data-wait="${c.id}">${c.waitlistCount}명</button>` : "0"}</td></tr>`;
      return html`<div class="tw"><table class="t"><thead><tr><th>분야</th><th>장르</th><th>순서</th><th>상태</th><th>선생님</th><th>오픈 알림</th></tr></thead><tbody>${roots.map(
        (r) => html`${line(r, 0)}${categories.filter((c) => c.parentId === r.id).map((c) => line(c, 1))}`,
      )}</tbody></table></div>`;
    });
  await draw();
  el.querySelector("#add").addEventListener("click", async () => {
    const v = await confirmDialog({
      title: "분야 추가",
      fields: [
        { key: "parentId", label: "상위 분야", type: "select", options: [["", "(장르로 추가)"], ...cats.filter((c) => !c.parentId).map((c) => [c.id, c.name])], value: "" },
        { key: "name", label: "이름", required: true },
        { key: "slug", label: "주소용 이름(영문 소문자 · 숫자 · -)", required: true },
        { key: "sortOrder", label: "순서", type: "number", value: 0 },
        { key: "isOpen", label: "상태", type: "select", options: [["1", "오픈"], ["0", "오픈 예정"]], value: "1" },
        { key: "genre", label: "장르(음악 악기만)", type: "select", options: [["", "없음"], ...Object.entries(GENRE)], value: "" },
      ],
      ok: "추가",
    });
    if (!v) return;
    await busy(null, async () => {
      await api.createCategory({ ...(v.parentId ? { parentId: v.parentId } : {}), name: v.name, slug: v.slug, sortOrder: v.sortOrder ?? 0, isOpen: v.isOpen === "1", ...(v.genre ? { genre: v.genre } : {}) });
      toast("추가했어요");
      draw();
    });
  });
  listEl.onclick = async (e) => {
    const w = e.target.closest("[data-wait]");
    if (w) {
      e.stopPropagation();
      busy(w, async () => {
        const { waitlist } = await api.categoryWaitlist(w.dataset.wait);
        await confirmDialog({ title: "오픈 알림 신청", body: waitlist.map((x) => `${x.phone} · ${dateText(x.createdAt)}`).join("<br>") || "없어요", ok: "닫기" });
      });
      return;
    }
    const tr = e.target.closest("tr[data-id]");
    const c = tr && cats.find((x) => x.id === tr.dataset.id);
    if (!c) return;
    const v = await confirmDialog({
      title: `${c.name} 바꾸기`,
      fields: [
        { key: "name", label: "이름", required: true, value: c.name },
        { key: "sortOrder", label: "순서", type: "number", value: c.sortOrder },
        { key: "state", label: "상태", type: "select", options: [["open", "오픈"], ["soon", "오픈 예정"], ["hidden", "숨김"]], value: !c.isActive ? "hidden" : c.isOpen ? "open" : "soon" },
        ...(c.parentId ? [{ key: "genre", label: "장르(음악 악기만)", type: "select", options: [["", "없음"], ...Object.entries(GENRE)], value: c.genre ?? "" }] : []),
      ],
      ok: "저장",
    });
    if (!v) return;
    await busy(null, async () => {
      await api.updateCategory(c.id, { name: v.name, sortOrder: v.sortOrder ?? 0, isActive: v.state !== "hidden", isOpen: v.state === "open", ...(c.parentId ? { genre: v.genre || null } : {}) });
      toast("저장했어요");
      draw();
    });
  };
}

// ── 학교
export async function schoolsPage(el) {
  el.innerHTML = String(html`<div class="bar"><span class="cnt">선생님이 출신 · 출강 학교로 고르는 목록이에요. 줄을 누르면 고치거나 숨길 수 있어요(선생님 프로필에 이어져 있어 지우지 않고 숨겨요).</span><button type="button" class="btn p" id="add" style="margin-left:auto">+ 학교 추가</button></div><div id="list"></div>`);
  const listEl = el.querySelector("#list");
  let rows = [];
  const form = (s = {}) =>
    confirmDialog({
      title: s.id ? "학교 바꾸기" : "학교 추가",
      fields: [
        { key: "name", label: "이름", required: true, value: s.name ?? "" },
        { key: "shortName", label: "약칭", value: s.shortName ?? "" },
        { key: "nameEn", label: "영문", value: s.nameEn ?? "" },
        { key: "region", label: "구분", type: "select", options: [["domestic", "국내"], ["overseas", "해외"]], value: s.region ?? "domestic" },
        ...(s.id ? [{ key: "isActive", label: "목록에 보이기", type: "select", options: [["1", "보이기"], ["0", "숨기기"]], value: s.isActive ? "1" : "0" }] : []),
      ],
      ok: "저장",
    });
  const draw = () =>
    view(listEl, () => api.schools(), ({ schools }) => {
      rows = schools;
      return schools.length
        ? html`<div class="tw"><table class="t"><thead><tr><th>이름</th><th>약칭</th><th>영문</th><th>구분</th><th>상태</th></tr></thead><tbody>${schools.map(
            (s) => html`<tr data-id="${s.id}"><td><b>${s.name}</b></td><td>${s.shortName ?? ""}</td><td>${s.nameEn ?? ""}</td><td>${s.region === "overseas" ? "해외" : "국내"}</td><td><span class="chip ${s.isActive ? "g" : ""}">${s.isActive ? "보임" : "숨김"}</span></td></tr>`,
          )}</tbody></table></div>`
        : state.empty("등록된 학교가 없어요", "선생님이 학교를 고를 수 있게 먼저 추가해 주세요.");
    });
  await draw();
  const body = (v) => ({ name: v.name, shortName: v.shortName || null, nameEn: v.nameEn || null, region: v.region, ...(v.isActive !== undefined ? { isActive: v.isActive === "1" } : {}) });
  el.querySelector("#add").addEventListener("click", async () => {
    const v = await form();
    if (v) await busy(null, async () => (await api.createSchool(body(v)), toast("추가했어요"), draw()));
  });
  listEl.onclick = async (e) => {
    const tr = e.target.closest("tr[data-id]");
    const s = tr && rows.find((x) => x.id === tr.dataset.id);
    if (!s) return;
    const v = await form(s);
    if (v) await busy(null, async () => (await api.updateSchool(s.id, body(v)), toast("저장했어요"), draw()));
  };
}

/** 분야 고르기: 숨긴 분야는 빼고(지금 고른 것은 남김) '큰 분류 › 분야'로 보여 같은 이름이 섞이지 않게(QA L-12) */
export function catOptions(cats, keep) {
  const by = Object.fromEntries(cats.map((c) => [c.id, c]));
  const path = (c) => (c.parentId && by[c.parentId] ? `${path(by[c.parentId])} › ${c.name}` : c.name);
  return cats
    .filter((c) => c.isActive || c.id === keep)
    .map((c) => [c.id, path(c)])
    .sort((a, b) => a[1].localeCompare(b[1], "ko"));
}

// ── 일정
