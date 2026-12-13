// 앱 v14 가입 질문(학생 4단계)과 이용 안내(5장). 홈에서 처음 한 번 띄우고, 마이 › 이용 안내에서 다시 본다.
//  1) 장르 · 악기  2) 레슨 유형(전공 · 취미 초보 · 취미 심화)  3) 유형별 레벨  4) 방식(코멘트 · 온라인 · 대면) + 대면 지역
import { api } from "./api.js";
import { sheet } from "./lesson-ui.js";
import { SIDOS } from "./pages/home.js";
import { busy, html, raw } from "./shared/ui.js";

const GENRES = [["classical", "클래식"], ["popular", "실용음악"], ["gugak", "국악"]];
export const TYPES = [["major", "전공", "입시 · 콩쿠르 · 연주"], ["hobby", "취미 초보", "처음이거나 다시 시작해요"], ["hadv", "취미 심화", "꽤 오래 쳤고 더 깊이"]];
export const LEVELS = {
  major: ["예중 입시", "예고 입시", "음대 입시", "음대 재학", "대학원 · 유학 준비", "현역"],
  hobby: ["처음이에요", "1년 미만", "1~3년"],
  hadv: ["3~5년", "5년 이상", "연주회 · 대회 준비"],
};
const METHODS = [["comment", "코멘트", "영상을 보내고 코멘트 받기"], ["online", "온라인 레슨", "화상으로 1:1"], ["offline", "대면 레슨", "직접 만나서 1:1"]];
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
    methods: new Set(me?.student?.methods ?? []),
    region: me?.student?.region ?? "",
  };
  let step = 0;
  const sh = sheet("나에게 맞는 선생님 찾기", html`<div data-s></div>`, { wide: true });
  const body = sh.el.querySelector("[data-s]");
  const chip = (on, attrs, label, sub = "") => html`<button type="button" class="chip ${on ? "on" : ""}" ${raw(attrs)}>${label}${sub ? html`<small class="note"> ${sub}</small>` : ""}</button>`;
  const draw = () => {
    const bar = html`<div class="steps" style="margin-bottom:12px">${[0, 1, 2, 3].map((i) => html`<div class="${i <= step ? "on" : ""}">${i + 1}</div>`)}</div>`;
    let inner;
    if (step === 0) {
      const genreCats = cats.filter((c) => !c.genre || c.genre === st.genre);
      inner = html`<h4>어떤 음악을 배우고 싶나요?</h4><p class="chips">${GENRES.map(([k, n]) => chip(st.genre === k, `data-genre="${k}"`, n))}</p>
        <h4 style="margin-top:14px">악기 <small class="note">여러 개 골라도 돼요</small></h4><p class="chips">${genreCats.map((c) => chip(st.inst.has(c.id), `data-inst="${c.id}"`, c.name))}</p>`;
    } else if (step === 1) {
      inner = html`<h4>어떤 레슨을 원하세요? <small class="note">여러 개 골라도 돼요</small></h4><p class="chips">${TYPES.map(([k, n, sub]) => chip(st.types.has(k), `data-type="${k}"`, n, sub))}</p>`;
    } else if (step === 2) {
      inner = html`${[...st.types].map((t) => html`<h4 style="margin-top:10px">${TYPES.find(([k]) => k === t)[1]} 레벨</h4><p class="chips">${LEVELS[t].map((l) => chip(st.levels[t] === l, `data-level="${t}" data-v="${l}"`, l))}</p>`)}`;
    } else {
      inner = html`<h4>어떻게 배우고 싶나요? <small class="note">여러 개 골라도 돼요</small></h4><p class="chips">${METHODS.map(([k, n, sub]) => chip(st.methods.has(k), `data-method="${k}"`, n, sub))}</p>
        ${st.methods.has("offline") ? html`<h4 style="margin-top:14px">대면 레슨 지역</h4><p class="chips">${chip(st.region === "", 'data-region=""', "어디든")}${SIDOS.map((x) => chip(st.region === x, `data-region="${x}"`, x))}</p>` : ""}`;
    }
    const can = step === 0 ? st.inst.size > 0 : step === 1 ? st.types.size > 0 : step === 2 ? [...st.types].every((t) => st.levels[t]) : st.methods.size > 0;
    body.innerHTML = String(html`${bar}${inner}<p class="note" style="margin-top:12px">고른 조건은 홈 필터의 기본값이 돼요. 언제든 바꿀 수 있어요.</p>
      <div class="acts">${step ? html`<button type="button" class="b" data-back>이전</button>` : html`<button type="button" class="b" data-later>나중에 하기</button>`}
      <button type="button" class="b dk" data-next ${can ? "" : raw("disabled")}>${step === 3 ? "시작하기" : "다음"}</button></div>`);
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
      else if (d.method) st.methods.has(d.method) ? st.methods.delete(d.method) : st.methods.add(d.method);
      else if (d.region !== undefined) st.region = d.region;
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
        if (step < 3) step++;
        else {
          return void busy(b, async () => {
            const levels = Object.fromEntries([...st.types].map((t) => [t, st.levels[t]]));
            await api.updateMe({
              genre: st.genre,
              categoryIds: [...st.inst],
              goals: [...st.types],
              levels,
              methods: [...st.methods],
              region: st.methods.has("offline") && st.region ? st.region : null,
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
    ["악보 코멘트", "연주 영상과 악보를 보내면 선생님이 악보 위에 직접 코멘트를 남겨요."],
    ["악보 해석", "악보마켓에서 선생님이 필기한 해석 악보를 곡 단위로 사요."],
    ["온라인 레슨", "희망 시간을 고르고 먼저 결제하면, 선생님이 확정하거나 채팅으로 다른 시간을 제안해요."],
    ["대면 레슨", "선생님 연습실에서 1:1로 만나요. 시간은 채팅에서 맞춰요."],
  ],
  teacher: [
    ["코멘트 보내기", "학생 영상과 악보를 보고 악보 위에 코멘트 · 점수를 보내요."],
    ["악보 판매", "직접 필기한 해석 악보를 올려 악보마켓에서 팔아요."],
    ["온라인 레슨", "결제가 끝난 요청이 오면 확정하거나 채팅으로 시간을 제안해요."],
    ["대면 레슨", "레슨 가능 시간과 장소를 정해 두면 학생이 요청해요."],
  ],
};

/** 이용 안내 5장: 첫 장은 네 가지를 한눈에, 이후 한 장씩. 끝까지 보거나 닫으면 본 것으로 남긴다 */
export async function tutorialDialog(role = "student") {
  const items = TUTORIAL[role];
  let i = 0;
  const sh = sheet("이용 안내", html`<div data-t></div>`, { wide: true });
  const box = sh.el.querySelector("[data-t]");
  const draw = () => {
    const bar = html`<div class="steps" style="margin-bottom:12px">${[0, 1, 2, 3, 4].map((k) => html`<div class="${k <= i ? "on" : ""}"></div>`)}</div>`;
    const inner = i === 0
      ? html`<h4>LessonLink에서 할 수 있는 것</h4><div class="tgrid4">${items.map(([t, d]) => html`<div class="pn"><b>${t}</b><p class="sub">${d}</p></div>`)}</div>`
      : html`<h4>${items[i - 1][0]}</h4><p style="margin-top:8px">${items[i - 1][1]}</p>`;
    box.innerHTML = String(html`${bar}${inner}<div class="acts">${i ? html`<button type="button" class="b" data-prev>이전</button>` : html`<button type="button" class="b" data-x>건너뛰기</button>`}<button type="button" class="b dk" data-n>${i === 4 ? "시작하기" : "다음"}</button></div>`);
  };
  draw();
  box.addEventListener("click", (e) => {
    if (e.target.closest("[data-prev]")) i--;
    else if (e.target.closest("[data-n]")) {
      if (i === 4) return void sh.close(true);
      i++;
    } else return;
    draw();
  });
  await sh.done;
  await api.markTutorial(role).catch(() => {});
}
