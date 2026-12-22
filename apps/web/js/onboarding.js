// 가입 질문(학생 3단계, 웹 v16 시안)과 이용 안내. 홈에서 처음 한 번 띄우고, 마이 › 이용 안내에서 다시 본다.
//  1) 무엇을 배우고 싶어요?(장르 · 악기 하나)  2) 어떤 코멘트가 필요해요?(전공 레슨 · 취미 초보 · 취미 심화 중 하나)  3) 지금 어느 단계예요?
//  첫 출시는 악보 코멘트 + 악보마켓만이라 방식은 코멘트로 저장한다. 고른 악기 · 대상은 선생님 찾기의 처음 값이 된다.
import { api } from "./api.js";
import { sheet } from "./lesson-ui.js";
import { html } from "./shared/ui.js";
import { t, td } from "./shared/i18n.js";

const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
// [값, 이름, 선생님 「가르치는 학생」 칸의 설명]
export const TYPES = [["major", t("qw.goal_major"), t("qw.t_major_sub")], ["hobby", t("goal.hobby"), t("qw.t_hobby_sub")], ["hadv", t("goal.hadv"), t("qw.t_hadv_sub")]];
// 레벨 값은 서버에 한국어 그대로 저장한다. 화면 글자만 levelName()으로 바꾼다(문구 키 qw.lv_<유형>_<순서>. level.* 키는 앱이 예전 단계 이름으로 쓴다)
export const LEVELS = {
  major: ["예중 · 예고 입시", "음대 입시", "음대생 · 졸업 연주", "콩쿠르 · 유학"],
  hobby: ["완전 처음", "다시 시작", "기초는 있음"],
  hadv: ["꾸준히 하는 중", "수준급 곡 도전", "발표회 · 연주회"],
};
// 웹 v16에서 단계 이름이 바뀌었다. 예전에 저장한 값은 가까운 새 단계로 읽는다(다시 저장하면 새 값으로 남는다)
const OLD_LEVELS = {
  major: { "예중 입시": "예중 · 예고 입시", "예고 입시": "예중 · 예고 입시", "음대 재학": "음대생 · 졸업 연주", "대학원 · 유학 준비": "콩쿠르 · 유학", 현역: "콩쿠르 · 유학" },
  hobby: { 처음이에요: "완전 처음", "1년 미만": "기초는 있음", "1~3년": "기초는 있음" },
  hadv: { "3~5년": "꾸준히 하는 중", "5년 이상": "수준급 곡 도전", "연주회 · 대회 준비": "발표회 · 연주회" },
};
/** 저장된 단계 값을 지금 쓰는 값으로(예전 이름이면 새 이름) */
export const levelValue = (type, value) => OLD_LEVELS[type]?.[value] ?? value;
/** 저장된 단계 목록을 지금 쓰는 값으로 바꾸고 겹치는 것은 하나로 */
export const levelValues = (type, list) => [...new Set((list ?? []).map((v) => levelValue(type, v)))];
export function levelName(type, value) {
  const i = LEVELS[type]?.indexOf(levelValue(type, value)) ?? -1;
  return i < 0 ? value : t(`qw.lv_${type}_${i + 1}`);
}
// 악기 묶음(분야 이름은 서버에 한국어로 있다). 여기에 없는 악기는 「그 밖에」에 모은다
const INST_GROUPS = {
  classical: [["qw.g_keys", ["피아노", "오르간", "반주"]], ["qw.g_strings", ["바이올린", "비올라", "첼로", "더블베이스", "하프", "클래식 기타"]], ["qw.g_wood", ["플루트", "오보에", "클라리넷", "바순", "색소폰"]], ["qw.g_brass", ["호른", "트럼펫", "트롬본", "튜바"]], ["qw.g_perc", ["타악기"]], ["qw.g_voice_theory", ["성악", "작곡", "지휘", "음악 이론"]]],
  popular: [["qw.g_vocal", ["보컬", "랩", "싱어송라이터", "뮤지컬 보컬"]], ["qw.g_keys", ["피아노 · 키보드", "재즈 피아노"]], ["qw.g_band", ["일렉 기타", "어쿠스틱 기타", "베이스", "드럼", "재즈 색소폰"]], ["qw.g_write", ["작곡", "편곡", "미디 · 프로듀싱"]]],
  gugak: [["qw.g_strings", ["가야금", "거문고", "해금", "아쟁"]], ["qw.g_wind", ["대금", "소금", "피리", "단소"]], ["qw.g_perc", ["장구", "북"]], ["qw.g_voice", ["판소리", "민요", "정가"]]],
};
const DISMISS_KEY = "ll-onboard-later";

/** 학생 가입 질문을 아직 안 했으면 띄운다(건너뛰기를 누르면 이 기기에서는 다시 안 띄움) */
export async function maybeOnboard() {
  try {
    if (localStorage.getItem(DISMISS_KEY)) return false;
  } catch {
    /* 저장소 없음 */
  }
  const me = (await api.myProfile().catch(() => null))?.profile;
  if (!me) return false;
  // 정보를 받는 사이 다른 화면(선생님 가입 등)으로 갔으면 띄우지 않는다 — 가입 질문은 선생님 찾기에서만
  if (!["/", "/find"].includes(location.pathname)) return false;
  // 웹 v16: 질문을 마치면 바로 선생님 찾기로 간다(이용 안내는 마이에서 직접 연다)
  return me.student?.onboardedAt ? false : onboardingDialog(me);
}

export async function onboardingDialog(me) {
  const all = (await api.categories().catch(() => ({ categories: [] }))).categories ?? [];
  // 악기는 음악 분야의 하위 분야만(체육 · 아나운서 등은 빼고)
  const music = all.find((c) => !c.parentId && c.slug === "music");
  const cats = all.filter((c) => c.parentId && (!music || c.parentId === music.id));
  const old = me?.student ?? {};
  const type0 = (old.goals ?? []).find((g) => TYPES.some(([k]) => k === g)) ?? "";
  const st = {
    genre: GENRES.some(([k]) => k === old.genre) ? old.genre : "classical",
    inst: (old.categoryIds ?? []).find((id) => cats.some((c) => c.id === id)) ?? "",
    type: type0,
    level: type0 ? levelValue(type0, old.levels?.[type0] ?? "") : "",
  };
  const ofGenre = () => cats.filter((c) => !c.genre || c.genre === st.genre);
  if (!ofGenre().some((c) => c.id === st.inst)) st.inst = ofGenre()[0]?.id ?? "";
  let step = 0; // 0 ~ 2: 질문, 3: 마침
  let saving = false;
  let drawn = -1; // 마지막에 그린 단계(같은 단계를 다시 그릴 때만 스크롤 위치를 지킨다)
  const root = document.createElement("div");
  root.id = "w5qw";
  root.innerHTML = String(html`<div class="dim"></div><div class="pn" role="dialog" aria-modal="true" aria-label="${t("qw.aria")}"></div>`);
  document.body.appendChild(root);
  const pn = root.querySelector(".pn");
  const radio = (on, attr, name, sub = "") => html`<button type="button" class="${on ? "on" : ""}" ${attr} aria-pressed="${on}"><i></i><span><b>${name}</b>${sub ? html`<small>${sub}</small>` : ""}</span></button>`;
  function groups() {
    const list = ofGenre();
    const left = new Set(list.map((c) => c.id));
    const out = [];
    for (const [key, names] of INST_GROUPS[st.genre] ?? []) {
      const items = names.map((n) => list.find((c) => c.name === n && left.has(c.id))).filter(Boolean);
      items.forEach((c) => left.delete(c.id));
      if (items.length) out.push([t(key), items]);
    }
    const rest = list.filter((c) => left.has(c.id));
    if (rest.length) out.push([t("qw.g_etc"), rest]);
    return out;
  }
  const summary = () => [GENRES.find(([k]) => k === st.genre)?.[1], td(cats.find((c) => c.id === st.inst)?.name ?? ""), TYPES.find(([k]) => k === st.type)?.[1], levelName(st.type, st.level)].filter(Boolean).join(" · ");
  function draw() {
    if (step === 3) {
      pn.innerHTML = String(html`<div class="qwd"><div class="ok" aria-hidden="true">✓</div><h3>${t("qw.ready")}</h3><p>${summary()}</p><small>${t("qw.ready_sub")}</small><button type="button" class="fbt or lg" data-qwdone>${t("qw.go")}</button></div>`);
      pn.querySelector("[data-qwdone]").focus();
      return;
    }
    let inner;
    if (step === 0) {
      inner = html`<h3>${t("qw.q1")}</h3><p>${t("qw.q1_sub")}</p><div class="lab">${t("home.genre")}</div><div class="ch">${GENRES.map(([k, n]) => html`<button type="button" class="${st.genre === k ? "on" : ""}" data-qwg="${k}" aria-pressed="${st.genre === k}">${n}</button>`)}</div>
        <div class="lab">${t("home.instrument")}</div>${groups().map(([name, items]) => html`<div class="qig"><span>${name}</span><div class="ch">${items.map((c) => html`<button type="button" class="${st.inst === c.id ? "on" : ""}" data-qwi="${c.id}" aria-pressed="${st.inst === c.id}">${td(c.name)}</button>`)}</div></div>`)}`;
    } else if (step === 1) {
      inner = html`<h3>${t("v15.q_type")}</h3><p>${t("qw.q2_sub")}</p><div class="ls">${[["major", "qw.major_sub"], ["hobby", "qw.hobby_sub"], ["hadv", "qw.hadv_sub"]].map(([k, sub]) => radio(st.type === k, html`data-qwo="${k}"`, TYPES.find(([x]) => x === k)[1], t(sub)))}</div>`;
    } else {
      inner = html`<h3>${t("qw.q3")}</h3><p>${t("qw.q3_sub")}</p><div class="ls">${LEVELS[st.type].map((l) => radio(st.level === l, html`data-qwl="${l}"`, levelName(st.type, l)))}</div>`;
    }
    const can = step === 0 ? !!st.inst : step === 1 ? !!st.type : !!st.level;
    const scroll = drawn === step ? (pn.querySelector(".qwb")?.scrollTop ?? 0) : 0;
    drawn = step;
    pn.innerHTML = String(html`<div class="qwt"><button type="button" data-qwback aria-label="${t("common.prev")}"${step ? "" : " disabled"}>‹</button><span class="pr"><i style="width:${((step + 1) / 3) * 100}%"></i></span><span class="qst">${step + 1} / 3</span><button type="button" class="sk" data-qwskip>${t("onboard.skip")}</button></div>
      <div class="qwb">${inner}</div><div class="qwf"><button type="button" class="fbt or" data-qwnext${can ? "" : " disabled"}>${step === 2 ? t("qw.pick_done") : t("common.next")}</button></div>`);
    pn.querySelector(".qwb").scrollTop = scroll;
  }
  draw();
  return new Promise((resolve) => {
    const end = (ok) => {
      document.removeEventListener("keydown", onKey);
      root.remove();
      resolve(ok);
    };
    const skip = () => {
      try {
        localStorage.setItem(DISMISS_KEY, "1");
      } catch {
        /* 무시 */
      }
      end(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape" && !saving) step === 3 ? end(true) : skip();
    };
    document.addEventListener("keydown", onKey);
    root.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b || saving) return;
      const d = b.dataset;
      if (d.qwg) {
        st.genre = d.qwg;
        st.inst = ofGenre()[0]?.id ?? "";
      } else if (d.qwi) st.inst = d.qwi;
      else if (d.qwo) {
        if (st.type !== d.qwo) st.level = "";
        st.type = d.qwo;
      } else if (d.qwl) st.level = d.qwl;
      else if ("qwback" in d) step = Math.max(0, step - 1);
      else if ("qwskip" in d) return skip();
      else if ("qwdone" in d) return end(true);
      else if ("qwnext" in d) {
        if (step < 2) step++;
        else {
          saving = true;
          b.disabled = true;
          try {
            await api.updateMe({ genre: st.genre, categoryIds: [st.inst], goals: [st.type], levels: { [st.type]: st.level }, methods: ["comment"], region: null, onboarded: true });
            step = 3;
          } catch (err) {
            b.disabled = false;
            b.insertAdjacentHTML("beforebegin", String(html`<p class="err" role="alert">${err?.message || t("common.failed")}</p>`));
            saving = false;
            return;
          }
          saving = false;
        }
      } else return;
      draw();
    });
  });
}

const TUTORIAL = {
  student: [
    [t("onboard.tut_s1"), t("onboard.tut_s1_d")],
    [t("onboard.tut_s2"), t("onboard.tut_s2_d")],
  ],
  teacher: [
    [t("onboard.tut_t1"), t("onboard.tut_t1_d")],
    [t("onboard.tut_t2"), t("onboard.tut_t2_d")],
  ],
};

/** 이용 안내: 첫 장은 할 수 있는 것을 한눈에, 이후 한 장씩(웹 v15: 코멘트 · 악보만). 끝까지 보거나 닫으면 본 것으로 남긴다 */
export async function tutorialDialog(role = "student") {
  const items = TUTORIAL[role];
  let i = 0;
  const sh = sheet(t("onboard.tutorial"), html`<div data-t></div>`, { wide: true });
  const box = sh.el.querySelector("[data-t]");
  const draw = () => {
    const bar = html`<div class="steps" style="margin-bottom:12px">${items.map((_, k) => k).concat(items.length).map((k) => html`<div class="${k <= i ? "on" : ""}"></div>`)}</div>`;
    const inner = i === 0
      ? html`<h4>${t("onboard.can_do")}</h4><div class="tgrid4">${items.map(([name, d]) => html`<div class="pn"><b>${name}</b><p class="sub">${d}</p></div>`)}</div>`
      : html`<h4>${items[i - 1][0]}</h4><p style="margin-top:8px">${items[i - 1][1]}</p>`;
    box.innerHTML = String(html`${bar}${inner}<div class="acts">${i ? html`<button type="button" class="b" data-prev>${t("common.prev")}</button>` : html`<button type="button" class="b" data-x>${t("onboard.skip")}</button>`}<button type="button" class="b dk" data-n>${i === items.length ? t("login.start") : t("common.next")}</button></div>`);
  };
  draw();
  box.addEventListener("click", (e) => {
    if (e.target.closest("[data-prev]")) i--;
    else if (e.target.closest("[data-n]")) {
      if (i === items.length) return void sh.close(true);
      i++;
    } else return;
    draw();
  });
  await sh.done;
  await api.markTutorial(role).catch(() => {});
}
