// 가입 질문(학생 3단계, 웹 v15)과 이용 안내. 홈에서 처음 한 번 띄우고, 마이 › 이용 안내에서 다시 본다.
//  1) 장르 · 악기  2) 어떤 코멘트가 필요해요?(전공 · 취미 초보 · 취미 심화)  3) 유형별 레벨
//  웹 v15: 첫 출시는 악보 코멘트 + 악보마켓만이라 「어떻게 배우고 싶어요?(방식 · 대면 지역)」 단계를 뺐다. 방식은 코멘트로 저장한다.
import { api } from "./api.js";
import { sheet } from "./lesson-ui.js";
import { busy, html, raw } from "./shared/ui.js";
import { t, td } from "./shared/i18n.js";

const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
export const TYPES = [["major", t("goal.major"), t("onboard.major_sub")], ["hobby", t("goal.hobby"), t("onboard.hobby_sub")], ["hadv", t("goal.hadv"), t("onboard.hadv_sub")]];
// 레벨 값은 서버에 한국어 그대로 저장한다. 화면 글자만 levelName()으로 바꾼다(문구 키 level.<유형>_<순서>)
export const LEVELS = {
  major: ["예중 입시", "예고 입시", "음대 입시", "음대 재학", "대학원 · 유학 준비", "현역"],
  hobby: ["처음이에요", "1년 미만", "1~3년"],
  hadv: ["3~5년", "5년 이상", "연주회 · 대회 준비"],
};
export function levelName(type, value) {
  const i = LEVELS[type]?.indexOf(value) ?? -1;
  return i < 0 ? value : t(`level.${type}_${i + 1}`);
}
const DISMISS_KEY = "ll-onboard-later";

/** 학생 가입 질문을 아직 안 했으면 띄운다(나중에 하기를 누르면 이 기기에서는 다시 안 띄움) */
export async function maybeOnboard() {
  try {
    if (localStorage.getItem(DISMISS_KEY)) return false;
  } catch {
    /* 저장소 없음 */
  }
  const me = (await api.myProfile().catch(() => null))?.profile;
  if (!me) return false;
  let changed = false;
  if (!me.student?.onboardedAt) {
    changed = await onboardingDialog(me);
    if (!changed) return false;
  }
  if (!me.tutorial?.student) await tutorialDialog("student");
  return changed;
}

export async function onboardingDialog(me) {
  const all = (await api.categories().catch(() => ({ categories: [] }))).categories ?? [];
  // 악기는 음악 분야의 하위 분야만(체육 · 아나운서 등은 빼고)
  const music = all.find((c) => !c.parentId && c.slug === "music");
  const cats = all.filter((c) => c.parentId && (!music || c.parentId === music.id));
  const st = {
    genre: me?.student?.genre ?? "classical",
    inst: new Set(me?.student?.categoryIds ?? []),
    types: new Set(me?.student?.goals?.filter((g) => TYPES.some(([k]) => k === g)) ?? []),
    levels: { ...(me?.student?.levels ?? {}) },
  };
  let step = 0;
  const sh = sheet(t("onboard.title"), html`<div data-s></div>`, { wide: true });
  const body = sh.el.querySelector("[data-s]");
  const chip = (on, attrs, label, sub = "") => html`<button type="button" class="chip ${on ? "on" : ""}" ${raw(attrs)}>${label}${sub ? html`<small class="note"> ${sub}</small>` : ""}</button>`;
  const draw = () => {
    const bar = html`<div class="steps" style="margin-bottom:12px">${[0, 1, 2].map((i) => html`<div class="${i <= step ? "on" : ""}">${i + 1}</div>`)}</div>`;
    let inner;
    if (step === 0) {
      const genreCats = cats.filter((c) => !c.genre || c.genre === st.genre);
      inner = html`<h4>${t("onboard.q_genre")}</h4><p class="chips">${GENRES.map(([k, n]) => chip(st.genre === k, `data-genre="${k}"`, n))}</p>
        <h4 style="margin-top:14px">${t("home.instrument")} <small class="note">${t("onboard.multi_ok")}</small></h4><p class="chips">${genreCats.map((c) => chip(st.inst.has(c.id), `data-inst="${c.id}"`, td(c.name)))}</p>`;
    } else if (step === 1) {
      inner = html`<h4>${t("v15.q_type")} <small class="note">${t("onboard.multi_ok")}</small></h4><p class="chips">${TYPES.map(([k, n, sub]) => chip(st.types.has(k), `data-type="${k}"`, n, sub))}</p>`;
    } else {
      inner = html`${[...st.types].map((ty) => html`<h4 style="margin-top:10px">${t("onboard.level_of", { type: TYPES.find(([k]) => k === ty)[1] })}</h4><p class="chips">${LEVELS[ty].map((l) => chip(st.levels[ty] === l, `data-level="${ty}" data-v="${l}"`, levelName(ty, l)))}</p>`)}`;
    }
    const can = step === 0 ? st.inst.size > 0 : step === 1 ? st.types.size > 0 : [...st.types].every((t) => st.levels[t]);
    body.innerHTML = String(html`${bar}${inner}<p class="note" style="margin-top:12px">${t("onboard.defaults_note")}</p>
      <div class="acts">${step ? html`<button type="button" class="b" data-back>${t("common.prev")}</button>` : html`<button type="button" class="b" data-later>${t("onboard.later")}</button>`}
      <button type="button" class="b dk" data-next ${can ? "" : raw("disabled")}>${step === 2 ? t("login.start") : t("common.next")}</button></div>`);
  };
  draw();
  return new Promise((resolve) => {
    sh.done.then(() => resolve(false));
    body.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const d = b.dataset;
      if (d.genre) st.genre = d.genre;
      else if (d.inst) st.inst.has(d.inst) ? st.inst.delete(d.inst) : st.inst.add(d.inst);
      else if (d.type) st.types.has(d.type) ? st.types.delete(d.type) : st.types.add(d.type);
      else if (d.level) st.levels[d.level] = d.v;
      else if ("back" in d) step--;
      else if ("later" in d) {
        try {
          localStorage.setItem(DISMISS_KEY, "1");
        } catch {
          /* 무시 */
        }
        sh.close(false);
        return resolve(false);
      } else if ("next" in d) {
        if (step < 2) step++;
        else {
          return void busy(b, async () => {
            const levels = Object.fromEntries([...st.types].map((ty) => [ty, st.levels[ty]]));
            await api.updateMe({
              genre: st.genre,
              categoryIds: [...st.inst],
              goals: [...st.types],
              levels,
              methods: ["comment"],
              region: null,
              onboarded: true,
            });
            sh.close(true);
            resolve(true);
          });
        }
      }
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
