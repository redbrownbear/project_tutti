// 운영 메뉴 — 분야(카테고리) · 학교 목록 관리.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { instGroups } from "../inst-groups.js";
import { GENRE, TEACHING_ROLE } from "../labels.js";
import { busy, confirmDialog, esc, html, state, toast, view } from "../shared/ui.js";
import { countTabs, fillCounts, link, maxText, mini, onFilter, onTabs, reasonFields, select, tabsHtml } from "./kit.js";
import { closePanel, openPanel } from "./panel.js";

const GOALS = ["전공 레슨", "취미 초보", "취미 심화"];
const stateChip = (c) => html`<span class="chip ${c.isActive ? (c.isOpen ? "g" : "a") : ""}">${!c.isActive ? "숨김" : c.isOpen ? "오픈" : "오픈예정"}</span>`;
/** 노출 켜고 끄기 단추 */
const sw = (on, id, name) => html`<button type="button" class="sw${on ? " on" : ""}" role="switch" aria-checked="${on ? "true" : "false"}" data-sw="${id}" aria-label="${name} 노출"></button>`;

export async function categoriesPage(el, { query }) {
  const q = query.q ?? "";
  const asList = query.view === "list";
  const only = query.empty === "1";
  let cats = [];
  try {
    ({ categories: cats } = await api.categories());
  } catch (e) {
    return void (el.innerHTML = String(state.error(e)));
  }
  const roots = cats.filter((c) => !c.parentId);
  let root = roots.find((r) => r.id === query.root) ?? roots.find((r) => r.slug === "music") ?? roots[0];
  const isMusic = root?.slug === "music";
  const genre = !isMusic ? "" : query.genre === "all" ? "" : GENRE[query.genre] ? query.genre : "classical";
  const keep = { root: isMusic ? "" : root?.id, genre: isMusic ? genre || "all" : "", q, view: asList ? "list" : "", empty: only ? "1" : "" };
  const go = (n) => (location.hash = link("/categories", { ...keep, ...n }));
  el.innerHTML = String(html`${isMusic ? tabsHtml([...Object.entries(GENRE), ["all", "전체"]], q ? "" : genre || "all") : ""}
    <div class="bar"><form id="s" style="display:contents"><input class="in q" name="q" value="${q}" placeholder="악기 검색" aria-label="악기 검색">${select("root", "큰 분류", roots.map((r) => [r.id, r.name]), root?.id)}</form>
      <span class="sg"><button type="button" class="${asList ? "" : "on"}" data-view="">카드</button><button type="button" class="${asList ? "on" : ""}" data-view="list">목록</button></span>
      <button type="button" class="btn em17${only ? " on" : ""}" id="empty" aria-pressed="${only ? "true" : "false"}"></button><span class="sp"></span><button type="button" class="btn p" id="add">+ ${isMusic ? "악기" : "분야"} 추가</button></div><div id="list"></div>`);
  if (isMusic) onTabs(el, (k) => go({ genre: k, q: "" }));
  onFilter(el.querySelector("#s"), (v) => (v.root === root?.id ? go({ q: v.q }) : (location.hash = link("/categories", { root: v.root }))));
  const listEl = el.querySelector("#list");
  const barEl = el.querySelector(".bar");
  // 같은 장르 안에서는 순서대로(순서를 바꿀 때 이 배열을 쓴다)
  const G = [...Object.keys(GENRE), null];
  let rows = [];
  let first = { categories: cats };
  const draw = () =>
    view(listEl, async () => first ?? api.categories(), ({ categories }) => {
      first = null;
      cats = categories;
      root = cats.find((c) => c.id === root.id) ?? root;
      rows = cats.filter((c) => c.parentId === root.id).sort((a, b) => G.indexOf(a.genre ?? null) - G.indexOf(b.genre ?? null) || a.sortOrder - b.sortOrder);
      if (isMusic) fillCounts(el, { ...Object.fromEntries(Object.keys(GENRE).map((g) => [g, rows.filter((c) => c.genre === g).length])), all: rows.length });
      const bare = (c) => c.isActive && !c.expertCount;
      el.querySelector("#empty").textContent = `선생님 없이 켜진 ${isMusic ? "악기" : "분야"} ${rows.filter(bare).length}`;
      const ok = (c) => (!q || c.name.includes(q)) && (!only || bare(c));
      const gs = isMusic ? (q || !genre ? [...Object.keys(GENRE), null] : [genre]) : [null];
      if (asList) return listTable(rows.filter((c) => (!isMusic || q || !genre || c.genre === genre) && ok(c)), rows);
      const many = gs.length > 1;
      const out = gs.map((g) => {
        const all = rows.filter((c) => (c.genre ?? null) === g);
        const groups = (g ? instGroups(all, g) : [[root.name, all]]).map(([n, l]) => [n, l, l.filter(ok)]).filter(([, , l]) => l.length);
        if (!groups.length) return "";
        return html`${isMusic && !q ? html`<div class="g17">${many ? html`<div><b>${GENRE[g] ?? "그 밖에"}</b></div>` : ""}<div><small>목표</small>${GOALS.map((x) => html`<span class="chip o">${x}</span>`)}</div></div>` : many ? html`<div class="gt17">${GENRE[g] ?? "그 밖에"}</div>` : ""}
          ${groups.map(([n, l, shown]) => html`<div class="ig17"><span>${n}<small>${shown.length}개</small></span><div class="ic17">${shown.map((c) => card(c, l.indexOf(c), l))}</div></div>`)}`;
      });
      return out.some(Boolean) ? html`${out}` : state.empty(q || only ? "맞는 악기가 없어요" : "등록한 분야가 없어요");
    });
  const card = (c, i, l) => html`<div class="c${c.isActive ? "" : " of"}" data-id="${c.id}"><div class="r"><b>${c.name}</b>${c.isActive && !c.isOpen ? html`<span class="chip a">오픈예정</span>` : ""}${sw(c.isActive, c.id, c.name)}</div>
    <div class="r">${c.expertCount ? "" : html`<span class="chip r">선생님 없음</span>`}<small>${[c.expertCount ? `선생님 ${c.expertCount}명` : "", c.waitlistCount ? `알림 ${c.waitlistCount}명` : ""].filter(Boolean).join(" · ")}</small>
      <button type="button" class="mv" data-c="${c.id}" data-to="${l[i - 1]?.id ?? ""}" aria-label="${c.name} 앞으로"${i ? "" : html` disabled`}>◀</button><button type="button" class="mv" data-c="${c.id}" data-to="${l[i + 1]?.id ?? ""}" aria-label="${c.name} 뒤로"${i < l.length - 1 ? "" : html` disabled`}>▶</button></div></div>`;
  const listTable = (list, all) =>
    list.length
      ? html`<div class="tw"><table class="t"><colgroup><col style="width:100px"><col style="width:140px"><col><col style="width:100px"><col style="width:120px"><col style="width:110px"><col style="width:90px"></colgroup><thead><tr><th>장르</th><th>순서</th><th>${isMusic ? "악기" : "분야"}</th><th class="num">선생님</th><th>오픈 알림</th><th>상태</th><th class="c">노출</th></tr></thead><tbody>${list.map((c) => {
          const same = all.filter((n) => (n.genre ?? "") === (c.genre ?? ""));
          const i = same.indexOf(c);
          return html`<tr data-id="${c.id}"><td>${GENRE[c.genre] ?? "—"}</td><td><b style="display:inline-block;min-width:20px">${i + 1}</b> <button type="button" class="btn s" data-c="${c.id}" data-to="${same[i - 1]?.id ?? ""}" aria-label="${c.name} 위로"${i ? "" : html` disabled`}>▲</button> <button type="button" class="btn s" data-c="${c.id}" data-to="${same[i + 1]?.id ?? ""}" aria-label="${c.name} 아래로"${i < same.length - 1 ? "" : html` disabled`}>▼</button></td>
            <td><b>${c.name}</b></td><td class="num">${c.expertCount}명</td><td>${c.waitlistCount}명</td><td>${stateChip(c)}</td><td class="c">${sw(c.isActive, c.id, c.name)}</td></tr>`;
        })}</tbody></table></div>`
      : state.empty("맞는 악기가 없어요");
  await draw();
  barEl.addEventListener("click", (e) => {
    const v = e.target.closest("[data-view]");
    if (v) go({ view: v.dataset.view });
    if (e.target.closest("#empty")) go({ empty: only ? "" : "1" });
  });
  barEl.addEventListener("click", async (e) => {
    if (!e.target.closest("#add")) return;
    const v = await confirmDialog({
      title: isMusic ? "악기 추가" : "분야 추가",
      body: "추가하면 앱 · 웹의 악기 고르기와 선생님 가입의 분야 선택에 나타나요.",
      fields: [
        { key: "parentId", label: "상위 분야", type: "select", options: [["", "(큰 분류로 추가)"], ...cats.filter((c) => !c.parentId).map((c) => [c.id, c.name])], value: root?.id ?? "" },
        { key: "name", label: "이름", required: true },
        { key: "slug", label: "주소용 이름(영문 소문자 · 숫자 · -)", required: true },
        { key: "sortOrder", label: "순서", type: "number", value: 0 },
        { key: "isOpen", label: "상태", type: "select", options: [["1", "오픈"], ["0", "오픈예정"]], value: "1" },
        { key: "genre", label: "장르(음악 악기만)", type: "select", options: [["", "없음"], ...Object.entries(GENRE)], value: genre },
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
  const edit = async (c) => {
    const v = await confirmDialog({
      title: `${c.name} 수정`,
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
      closePanel();
      draw();
    });
  };
  /** 노출 켜고 끄기. 숨기면 학생 · 선생님 화면에서 바로 빠지므로 한 번 묻는다 */
  const show = async (b, c) => {
    if (c.isActive && !(await confirmDialog({ title: `${c.name} 숨기기`, body: "앱 · 웹의 악기 고르기와 선생님 가입에서 빠져요. 이미 고른 선생님의 정보는 지우지 않아요.", ok: "숨기기", danger: true }))) return;
    await busy(b, async () => {
      await api.updateCategory(c.id, { isActive: !c.isActive });
      toast(`${c.name} — ${c.isActive ? "숨겼어요" : "다시 보여요"}`);
      closePanel();
      draw();
    });
  };
  const open = (c) => {
    const p = openPanel();
    p.innerHTML = String(html`<div class="ph"><div><small>분야 · ${GENRE[c.genre] ?? root.name}</small><h2>${c.name}${stateChip(c)}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
      <div class="pb"><div class="sec"><h4>신청 양식</h4><dl class="kv">${c.genre ? html`<dt>장르</dt><dd>${GENRE[c.genre]}</dd>` : ""}<dt>${isMusic ? "악기" : "분야"}</dt><dd>${c.name}</dd>
          ${isMusic ? html`<dt>목표 태그</dt><dd>${GOALS.map((x) => html`<span class="chip o">${x}</span> `)}<small style="display:block">학생이 신청할 때 고르는 목표</small></dd><dt>받는 것</dt><dd>선생님이 학생 악보에 쓴 코멘트 노트 <small>점수 · 한마디는 학생이 신청할 때 고른 경우에만</small></dd><dt>악보</dt><dd>필수 <small>악보에 필기하는 방식이라 모든 분야에서 받음</small></dd>` : ""}
          <dt>노출</dt><dd>${c.isActive ? "노출 중" : "숨김"}</dd><dt>주소용 이름</dt><dd class="mono">${c.slug}</dd></dl></div>
        <div class="sec"><h4>선생님</h4><dl class="kv"><dt>고른 선생님</dt><dd>${c.expertCount}명${isMusic ? html` · <a href="${link("/users", { tab: "experts", category: c.id })}">회원에서 보기</a>` : ""}</dd></dl></div>
        <div class="sec"><h4>오픈 알림 신청 (${c.waitlistCount}명)</h4><div id="wait"></div></div></div>
      <div class="pf"><button type="button" class="btn p" data-edit>수정</button><button type="button" class="btn${c.isActive ? " d" : ""}" data-show>${c.isActive ? "숨김" : "다시 노출"}</button></div>`);
    if (c.waitlistCount) view(p.querySelector("#wait"), () => api.categoryWaitlist(c.id), ({ waitlist }) => mini(["휴대폰", "신청일"], waitlist.map((x) => html`<tr><td>${x.phone}</td><td>${dateText(x.createdAt)}</td></tr>`)));
    else p.querySelector("#wait").innerHTML = `<p class="note keep">신청한 사람이 없어요.</p>`;
    p.querySelector("[data-edit]").addEventListener("click", () => edit(c));
    p.querySelector("[data-show]").addEventListener("click", (e) => show(e.currentTarget, c));
  };
  listEl.onclick = async (e) => {
    const s = e.target.closest("[data-sw]");
    if (s) return show(s, rows.find((c) => c.id === s.dataset.sw));
    const mv = e.target.closest("[data-to]");
    if (mv) {
      const at = (id) => rows.findIndex((c) => c.id === id);
      return busy(mv, async () => (await swapOrder(rows, at(mv.dataset.c), at(mv.dataset.to)), draw()));
    }
    const c = rows.find((x) => x.id === e.target.closest("[data-id]")?.dataset.id);
    if (c) open(c);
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
const TEACHING_TIER = [["prof", "교수"], ["adj", "겸임 · 초빙"], ["lec", "강사"]];

export async function schoolsPage(el, { query }) {
  const unlisted = query.tab === "unlisted";
  el.innerHTML = String(html`${tabsHtml([["list", "학교 목록"], ["unlisted", "목록에 없는 학교"]], unlisted ? "unlisted" : "list")}<div id="body"></div>`);
  onTabs(el, (k) => (location.hash = link("/schools", { tab: k === "list" ? "" : k })));
  const count = (k) => (n) => fillCounts(el, { [k]: n });
  const body = el.querySelector("#body");
  if (unlisted) {
    // 추가하고 연결하면 학교 목록 수도 바뀐다
    return unlistedSchools(body, (n) => (count("unlisted")(n), countTabs(el, { list: () => api.schools() }, "schools", 500)));
  }
  countTabs(el, { unlisted: () => api.unlistedSchools() }, "schools");
  return schoolList(body, query, count("list"));
}

/** 학교 추가 · 수정 창. s에 id가 없으면 추가(적힌 값은 미리 채운다). typed = 선생님이 적어 낸 이름(추가하고 연결) */
const schoolForm = (s = {}, typed = "") =>
  confirmDialog({
    title: s.id ? `${s.shortName || s.name} 수정` : typed ? "학교 목록에 추가" : "학교 추가",
    body: s.id ? "" : typed ? `적어 낸 「${esc(typed)}」을(를) 학교 목록에 새로 넣고, 적은 선생님의 출강 학교로 연결해요. 정식 이름과 약칭을 다듬어 주세요.` : "추가하면 선생님 가입 · 프로필 수정의 학교 선택에 나타나요.",
    fields: [
      { key: "name", label: "정식 이름", required: true, placeholder: "예: 경희대학교", value: s.name ?? "" },
      { key: "shortName", label: "약칭", placeholder: "예: 경희대", value: s.shortName ?? "" },
      { key: "nameEn", label: "영문 표기(선택)", placeholder: "예: KHU", value: s.nameEn ?? "" },
      { key: "region", label: "묶음", type: "select", options: [["domestic", "국내"], ["overseas", "해외"]], value: s.region ?? "domestic" },
      ...(s.id ? [{ key: "isActive", label: "목록에 보이기", type: "select", options: [["1", "보이기"], ["0", "숨기기"]], value: s.isActive ? "1" : "0" }] : []),
    ],
    ok: typed ? "추가하고 연결" : "저장",
  });
const schoolBody = (v) => ({ name: v.name, shortName: v.shortName || null, nameEn: v.nameEn || null, region: v.region, ...(v.isActive !== undefined ? { isActive: v.isActive === "1" } : {}) });

/** 선생님이 가입 · 프로필에 적었는데 목록에 없는 학교. 목록에 더하거나 이미 있는 학교 이름으로 맞춘다 */
async function unlistedSchools(el, onCount) {
  let rows = [];
  const draw = () =>
    view(el, () => api.unlistedSchools(), ({ schools }) => {
      rows = schools;
      onCount(rows.length);
      return html`<p class="note">선생님이 가입 · 프로필 수정에서 직접 적은 학교 가운데 목록에 없는 것이에요. <b>목록에 추가</b>하거나 <b>있는 학교로 연결</b>하면 그 선생님의 출강 학교로 세어져요. 재직 확인은 선생님 심사 · 경력 서류에서 따로 해요.</p>
        ${rows.length
          ? html`<div class="tw"><table class="t"><colgroup><col><col style="width:16%"><col style="width:22%"><col style="width:320px"></colgroup><thead><tr><th>적어 낸 학교 이름</th><th>교수 형태</th><th>적은 선생님</th><th>처리</th></tr></thead><tbody>${rows.map(
              (s, i) => html`<tr><td class="wr"><b>${s.name}</b></td><td class="wr">${[...new Set(s.teachers.map((x) => TEACHING_ROLE[x.role] ?? x.role))].join(" · ")}</td><td class="wr">${s.teachers.map((x, j) => html`${j ? ", " : ""}<a href="#/users?tab=experts&q=${x.id}">${x.displayName ?? "-"}</a> <small>${x.status === "approved" ? "활동 중" : "가입 심사 중"}</small>`)}</td><td><button type="button" class="btn s p" data-add="${i}">목록에 추가</button> <button type="button" class="btn s" data-link="${i}">있는 학교로 연결</button> <button type="button" class="btn s d" data-no="${i}">반려</button></td></tr>`,
            )}</tbody></table></div>`
          : state.empty("목록에 없는 학교가 없어요")}`;
    });
  await draw();
  el.onclick = async (e) => {
    const add = e.target.closest("[data-add]");
    if (add) {
      const { name } = rows[add.dataset.add];
      const v = await schoolForm({ name }, name);
      if (v) await busy(add, async () => (await api.createSchool({ ...schoolBody(v), linkName: name }), toast("추가하고 연결했어요"), draw()));
      return;
    }
    const no = e.target.closest("[data-no]");
    if (no) {
      const s = rows[no.dataset.no];
      const v = await confirmDialog({
        title: "학교 신청 반려",
        body: `「${esc(s.name)}」을(를) 학교 목록에 넣지 않아요. 사유가 ${s.teachers.map((x) => esc(x.displayName ?? "-")).join(", ")} 님에게 전달돼요.`,
        fields: reasonFields(["학교를 확인할 수 없음", "증빙이 부족함", "대학 · 음악원이 아님", "기타"], { label: "사유 선택", note: "신청한 사람에게 보낼 글", required: true }),
        ok: "반려",
        danger: true,
        validate: maxText(500, (x) => x.note),
      });
      if (v) await busy(no, async () => (await api.rejectSchool({ name: s.name, reason: v.why, note: v.note }), toast("반려했어요"), draw()));
      return;
    }
    const to = e.target.closest("[data-link]");
    if (!to) return;
    const { name, teachers } = rows[to.dataset.link];
    const { schools } = await api.schools();
    const v = await confirmDialog({
      title: "있는 학교로 연결",
      body: `「${esc(name)}」을(를) 적은 선생님 ${teachers.length}명의 출강 학교 이름이 고른 학교의 정식 이름으로 바뀌어요.`,
      fields: [{ key: "id", label: "학교", type: "select", options: schools.map((s) => [s.id, s.name]) }],
      ok: "연결",
    });
    if (v) await busy(to, async () => (await api.linkSchool(v.id, name), toast("연결했어요"), draw()));
  };
}

async function schoolList(el, query, onCount) {
  const region = ["domestic", "overseas"].includes(query.region) ? query.region : "";
  const q = query.q ?? "";
  el.innerHTML = String(html`<div class="bar"><form id="f" style="display:contents"><input class="in q" name="q" value="${q}" placeholder="학교 이름 · 약칭 검색" aria-label="학교 이름 · 약칭 검색">${select("region", "묶음", [["", "묶음 전체"], ["domestic", "국내"], ["overseas", "해외"]], region)}</form><span class="sp"></span><span class="cnt" id="n"></span><button type="button" class="btn p" id="add">+ 학교 추가</button></div><div id="list"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/schools", v)));
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.schools(), ({ schools }) => {
      rows = schools.filter((s) => (!region || s.region === region) && (!q || [s.name, s.shortName, s.nameEn].some((t) => (t ?? "").toLowerCase().includes(q.toLowerCase()))));
      onCount(schools.length);
      el.querySelector("#n").textContent = `${rows.length}곳`;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:80px"><col><col style="width:15%"><col style="width:16%"><col style="width:100px"><col style="width:66px"><col style="width:100px"><col style="width:66px"><col style="width:90px"><col style="width:112px"></colgroup><thead><tr><th>묶음</th><th>정식 이름</th><th>약칭</th><th>영문 표기</th><th class="num">출강 선생님</th>${TEACHING_TIER.map(([, n]) => html`<th class="num">${n}</th>`)}<th class="c">노출</th><th>등록일</th></tr></thead><tbody>${rows.map(
            (s) => html`<tr data-id="${s.id}"><td>${s.region === "overseas" ? "해외" : "국내"}</td><td class="wr"><b>${s.name}</b></td><td>${s.shortName || "—"}</td><td class="wr">${s.nameEn || "—"}</td><td class="num">${s.teachers.total}명</td>${TEACHING_TIER.map(([k]) => html`<td class="num">${s.teachers[k]}명</td>`)}<td class="c">${sw(s.isActive, s.id, s.name)}</td><td>${dateText(s.createdAt)}</td></tr>`,
          )}</tbody></table></div>`
        : state.empty("등록된 학교가 없어요", "선생님이 학교를 고를 수 있게 먼저 추가해 주세요.");
    });
  await draw();
  el.querySelector("#add").addEventListener("click", async () => {
    const v = await schoolForm();
    if (v) await busy(null, async () => (await api.createSchool(schoolBody(v)), toast("추가했어요"), draw()));
  });
  listEl.onclick = async (e) => {
    const tr = e.target.closest("tr[data-id]");
    const s = tr && rows.find((x) => x.id === tr.dataset.id);
    if (!s) return;
    const b = e.target.closest("[data-sw]");
    if (b) return busy(b, async () => (await api.updateSchool(s.id, { isActive: !s.isActive }), toast(`${s.name} — ${s.isActive ? "학교 선택에서 숨겼어요" : "학교 선택에 다시 보여요"}`), draw()));
    const v = await schoolForm(s);
    if (v) await busy(null, async () => (await api.updateSchool(s.id, schoolBody(v)), toast("저장했어요"), draw()));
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
