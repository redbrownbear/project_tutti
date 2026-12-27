// 운영 메뉴 — 분야(카테고리) · 학교 목록 관리.
import { api } from "../api.js";
import { GENRE } from "../labels.js";
import { busy, confirmDialog, dateText, html, state, toast, view } from "../shared/ui.js";
import { link, select } from "./kit.js";

export async function categoriesPage(el, { query }) {
  el.innerHTML = String(html`<p class="note">장르 · 악기는 앱 · 웹의 모든 화면이 같은 목록을 써요. 순서를 바꾸면 고르는 창의 순서도 바뀌어요. 줄을 누르면 이름 · 상태를 고칠 수 있어요. 선생님이 고른 분야는 지우지 않고 숨겨요.</p>
    <div class="bar" id="f"></div><div id="list"></div>`);
  const listEl = el.querySelector("#list");
  const barEl = el.querySelector("#f");
  const genre = GENRE[query.genre] ? query.genre : "";
  let cats = [];
  let rows = [];
  let root;
  // 같은 큰 분류 안에서 장르 → 순서
  const G = [...Object.keys(GENRE), null];
  const draw = () =>
    view(listEl, () => api.categories(), ({ categories }) => {
      cats = categories;
      const roots = categories.filter((c) => !c.parentId);
      root = roots.find((r) => r.id === query.root) ?? roots.find((r) => r.slug === "music") ?? roots[0];
      const isMusic = categories.some((c) => c.parentId === root?.id && c.genre);
      barEl.innerHTML = String(html`${select("root", "큰 분류", roots.map((r) => [r.id, r.name]), root?.id)}${isMusic ? select("genre", "장르", [["", "장르 전체"], ...Object.entries(GENRE)], genre) : ""}<span class="sp"></span><button type="button" class="btn p" id="add">+ 분야 추가</button>`);
      rows = categories.filter((c) => c.parentId === root?.id && (!genre || c.genre === genre)).sort((a, b) => G.indexOf(a.genre ?? null) - G.indexOf(b.genre ?? null) || a.sortOrder - b.sortOrder);
      if (!rows.length) return state.empty("등록한 분야가 없어요");
      return html`<div class="tw"><table class="t"><colgroup><col style="width:110px"><col style="width:136px"><col><col style="width:110px"><col style="width:120px"><col style="width:110px"></colgroup><thead><tr><th>장르</th><th>순서</th><th>악기 · 분야</th><th class="num">선생님</th><th>오픈 알림</th><th>상태</th></tr></thead><tbody>${rows.map((c, i) => {
        const same = (n) => n && (n.genre ?? "") === (c.genre ?? "");
        const no = rows.slice(0, i + 1).filter(same).length;
        return html`<tr data-id="${c.id}"><td>${GENRE[c.genre] ?? "—"}</td><td><span class="mono" style="display:inline-block;min-width:20px">${no}</span> <button type="button" class="btn s" data-mv="-1" data-c="${c.id}" aria-label="${c.name} 위로"${same(rows[i - 1]) ? "" : html` disabled`}>↑</button> <button type="button" class="btn s" data-mv="1" data-c="${c.id}" aria-label="${c.name} 아래로"${same(rows[i + 1]) ? "" : html` disabled`}>↓</button></td>
          <td><b>${c.name}</b> <small>${c.slug}</small></td><td class="num">${c.expertCount}명</td><td>${c.waitlistCount ? html`<button type="button" class="btn s" data-wait="${c.id}">${c.waitlistCount}명</button>` : "0명"}</td><td><span class="chip ${c.isActive ? (c.isOpen ? "g" : "a") : ""}">${!c.isActive ? "숨김" : c.isOpen ? "오픈" : "오픈예정"}</span></td></tr>`;
      })}</tbody></table></div>`;
    });
  await draw();
  barEl.addEventListener("change", (e) => {
    const v = Object.fromEntries([...barEl.querySelectorAll("select")].map((x) => [x.name, x.value]));
    location.hash = link("/categories", { root: v.root, genre: e.target.name === "root" ? "" : v.genre });
  });
  barEl.addEventListener("click", async (e) => {
    if (!e.target.closest("#add")) return;
    const v = await confirmDialog({
      title: "분야 추가",
      fields: [
        { key: "parentId", label: "상위 분야", type: "select", options: [["", "(큰 분류로 추가)"], ...cats.filter((c) => !c.parentId).map((c) => [c.id, c.name])], value: root?.id ?? "" },
        { key: "name", label: "이름", required: true },
        { key: "slug", label: "주소용 이름(영문 소문자 · 숫자 · -)", required: true },
        { key: "sortOrder", label: "순서", type: "number", value: 0 },
        { key: "isOpen", label: "상태", type: "select", options: [["1", "오픈"], ["0", "오픈예정"]], value: "1" },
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
    const mv = e.target.closest("[data-mv]");
    if (mv) {
      const i = rows.findIndex((x) => x.id === mv.dataset.c);
      return busy(mv, async () => (await swapOrder(rows, i, i + Number(mv.dataset.mv)), draw()));
    }
    const tr = e.target.closest("tr[data-id]");
    const c = tr && cats.find((x) => x.id === tr.dataset.id);
    if (!c) return;
    const v = await confirmDialog({
      title: `${c.name} 바꾸기`,
      fields: [
        { key: "name", label: "이름", required: true, value: c.name },
        { key: "sortOrder", label: "순서", type: "number", value: c.sortOrder },
        { key: "state", label: "상태", type: "select", options: [["open", "오픈"], ["soon", "오픈예정"], ["hidden", "숨김"]], value: !c.isActive ? "hidden" : c.isOpen ? "open" : "soon" },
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

/** 이웃한 두 분야의 순서를 바꾼다. 같은 장르 안의 순서 값이 겹쳐 있으면 겹치지 않게 다시 매기고, 달라진 것만 저장한다 */
async function swapOrder(rows, i, j) {
  const g = rows.filter((c) => (c.genre ?? "") === (rows[i].genre ?? ""));
  const nums = [];
  for (const c of g) nums.push(Math.max(c.sortOrder, (nums.at(-1) ?? -1) + 1));
  const [a, b] = [g.indexOf(rows[i]), g.indexOf(rows[j])];
  [g[a], g[b]] = [g[b], g[a]];
  for (const [n, c] of g.entries()) if (c.sortOrder !== nums[n]) await api.updateCategory(c.id, { sortOrder: nums[n] });
}

// ── 학교
export async function schoolsPage(el, { query }) {
  const region = ["domestic", "overseas"].includes(query.region) ? query.region : "";
  el.innerHTML = String(html`<p class="note">선생님이 출신 · 출강 학교로 고르는 목록이에요. 학생 화면에는 약칭으로 보여요. 줄을 누르면 고치거나 숨길 수 있어요(선생님 프로필에 이어져 있어 지우지 않고 숨겨요).</p>
    <div class="bar">${select("region", "묶음", [["", "묶음 전체"], ["domestic", "국내"], ["overseas", "해외"]], region)}<button type="button" class="btn p" id="add" style="margin-left:auto">+ 학교 추가</button></div><div id="list"></div>`);
  el.querySelector("select").addEventListener("change", (e) => (location.hash = link("/schools", { region: e.target.value })));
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
      rows = schools.filter((s) => !region || s.region === region);
      return rows.length
        ? html`<div class="bar"><span class="cnt">${rows.length}곳</span></div><div class="tw"><table class="t"><colgroup><col style="width:96px"><col><col style="width:20%"><col style="width:26%"><col style="width:100px"></colgroup><thead><tr><th>묶음</th><th>정식 이름</th><th>약칭</th><th>영문 표기</th><th>노출</th></tr></thead><tbody>${rows.map(
            (s) => html`<tr data-id="${s.id}"><td>${s.region === "overseas" ? "해외" : "국내"}</td><td class="wr"><b>${s.name}</b></td><td>${s.shortName ?? ""}</td><td class="wr">${s.nameEn ?? ""}</td><td><span class="chip ${s.isActive ? "g" : ""}">${s.isActive ? "보임" : "숨김"}</span></td></tr>`,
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
