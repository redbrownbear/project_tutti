// 학생 가입 질문(웹 v17 시안) · 악기 묶음 · 목적 · 단계 · 배우고 싶은 음악 목록. 목록은 찾기 · 내 정보 · 선생님 가입이 같이 쓴다.
//  고객정보(필수) → 악기 → 목적 → (실용음악 취미) 음악 → 단계. 첫 로그인 바로 뒤에 한 번 뜬다(main.js).
//  첫 출시는 악보 코멘트 + 악보마켓만이라 방식은 코멘트로 저장한다. 고른 악기 · 목적 · 단계는 선생님 찾기 「내 맞춤」의 처음 값이 된다.
import { api } from "./api.js";
import { html, raw } from "./shared/ui.js";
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
// 악기 묶음(웹 v17 · 모든 화면이 같은 목록). 서버 분야의 slug(music- 뒤)로 묶는다. 여기에 없는 악기는 「그 밖에」에 모은다
const FAMILIES = {
  classical: [
    ["o16.fam_keys", ["piano", "organ"]],
    ["o16.fam_strings", ["violin", "viola", "cello", "contrabass", "harp", "cl-guitar"]],
    ["o16.fam_woodwind", ["flute", "oboe", "clarinet", "bassoon", "saxophone", "recorder", "harmonica"]],
    ["o16.fam_brass", ["horn", "trumpet", "trombone", "tuba"]],
    ["o16.fam_perc", ["percussion", "marimba"]],
    ["o16.fam_voice_theory", ["voice", "composition-cl", "conducting", "theory"]],
  ],
  popular: [
    ["o16.fam_vocal", ["pop-vocal", "rap", "musical-vocal", "songwriter"]],
    ["o16.fam_keys", ["pop-keys", "jazz-piano"]],
    ["v17a.fam_guitar", ["el-guitar", "ac-guitar", "bass"]],
    ["o16.fam_perc", ["drums", "pop-percussion"]],
    ["o16.fam_wind", ["jazz-sax", "pop-trumpet", "pop-harmonica"]],
    ["o16.fam_compose", ["pop-compose", "arrange", "midi"]],
  ],
  gugak: [
    ["o16.fam_strings", ["gayageum", "geomungo", "haegeum", "ajaeng"]],
    ["o16.fam_wind", ["daegeum", "piri", "danso"]],
    ["o16.fam_perc", ["janggu", "buk"]],
    ["o16.fam_voice", ["pansori", "minyo", "jeongga"]],
    ["o16.fam_compose_gugak", ["gugak-compose"]],
  ],
};
const shortSlug = (c) => String(c?.slug ?? c ?? "").replace(/^music-/, "");
/** 악기를 계열별로 묶는다 → [[묶음 이름, 분야[]]…]. cats는 하위 분야 목록(장르가 섞여 있어도 된다) */
export function instGroups(cats, genre) {
  const list = cats.filter((c) => !c.genre || c.genre === genre);
  const left = new Set(list);
  const out = [];
  for (const [key, slugs] of FAMILIES[genre] ?? []) {
    const items = slugs.map((s) => list.find((c) => shortSlug(c) === s)).filter(Boolean);
    items.forEach((c) => left.delete(c));
    if (items.length) out.push([t(key), items]);
  }
  if (left.size) out.push([t("o16.fam_etc"), [...left]]);
  return out;
}

// ── 학생에게 묻는 단계(웹 v17): 전공 4 · 취미 초보 3 + 「기타」(직접 입력). 취미 심화는 단계를 묻지 않는다 ──
export const STUDENT_LEVELS = { major: LEVELS.major, hobby: LEVELS.hobby };
/** 저장된 단계가 목록에 없는 직접 입력 글자인지 */
export const isEtcLevel = (type, value) => !!value && !LEVELS[type]?.includes(levelValue(type, value));

// ── 배우고 싶은 음악(실용음악을 취미로 배우는 학생만) — 값은 한국어 그대로 저장, 화면 글자만 styleName() ──
const POP = "가요 · 팝";
const POPR = "가요 · 팝 · R&B";
const JAM = "즉흥 연주";
const PLAY = "반주 맞추기";
const VOCAL = [[POPR, "록 · 인디", "재즈", "뮤지컬", "CCM", "트로트"], ["발성 · 고음", "음정 · 박자", "애드리브 · 그루브", "감정 표현", "한 곡 완성"]];
const KEYS = [[POP, "재즈", "CCM", "뉴에이지 · OST"], ["코드 반주 · 노래하며 치기", "악보 없이 치기", "즉흥 연주 · 편곡"]];
const WINDS = [[POP, "재즈", "CCM", "뉴에이지 · OST", "트로트"], ["소리 내기", JAM, PLAY]];
const WRITE = ["가요 · 힙합 · R&B", "EDM", "재즈", "OST · 배경음악", "CCM"];
const BAND = [POPR, "록 · 메탈", "재즈", "CCM"];
const STYLES = {
  "pop-keys": KEYS,
  "jazz-piano": KEYS,
  "pop-vocal": VOCAL,
  "musical-vocal": VOCAL,
  rap: [[], ["플로우 · 발음", "싱잉랩", "가사 쓰기", "녹음"]],
  "ac-guitar": [["가요 · 팝 · 포크", "재즈", "CCM"], ["코드 반주 · 노래하며 치기", "핑거스타일 · 아르페지오", JAM]],
  "el-guitar": [BAND, ["리프 · 솔로", "톤 · 이펙터"]],
  bass: [BAND, ["그루브 · 슬랩", "워킹 베이스"]],
  drums: [BAND, ["기본 리듬 · 필인", "루디먼트"]],
  "pop-percussion": [[POP, "재즈", "CCM"], ["카혼 · 젬베", "콩가 · 봉고"]],
  "jazz-sax": WINDS,
  "pop-trumpet": WINDS,
  "pop-harmonica": [["가요 · 팝 · 동요", "재즈", "CCM", "뉴에이지 · OST", "트로트"], ["단음 · 화음", "밴딩", JAM, PLAY]],
  "pop-compose": [WRITE, ["멜로디 · 코드", "가사 쓰기", "편곡"]],
  songwriter: [WRITE, ["멜로디 · 코드", "가사 쓰기", "편곡"]],
  arrange: [WRITE, ["멜로디 · 코드", "가사 쓰기", "편곡"]],
  midi: [WRITE, ["비트 만들기", "멜로디 · 코드", "편곡", "믹싱 · 마스터링"]],
};
/** 악기(분야 slug)마다 고를 수 있는 음악 · 배우고 싶은 것. music이 비어 있으면(랩) 음악은 묻지 않는다 */
export function musicStylesFor(slug) {
  const [music, wants] = STYLES[shortSlug(slug)] ?? [[POP, "재즈", "CCM", "뉴에이지 · OST"], [JAM, PLAY]];
  return { music, wants };
}
export const styleName = (value) => td(value);
/** 이 질문을 묻는 학생인지 */
export const asksMusicStyle = (genre, type) => genre === "popular" && (type === "hobby" || type === "hadv");
/** 그 악기 목록에 있는 값만 남긴다(악기를 바꾸면 「가요 · …」는 그 악기의 가요로) */
export function fitMusicStyle(style, slug) {
  const l = musicStylesFor(slug);
  const pop = l.music.find((x) => x.startsWith("가요"));
  const music = (style?.music ?? []).map((x) => (!l.music.includes(x) && x.startsWith("가요") ? pop : x)).filter((x) => l.music.includes(x));
  return { music: [...new Set(music)], wants: (style?.wants ?? []).filter((x) => l.wants.includes(x)), other: l.music.length ? String(style?.other ?? "").slice(0, 30) : "" };
}
/** 버튼 값("music|재즈")을 넣거나 뺀 새 값 */
export function toggleMusicStyle(style, key) {
  const [part, ...rest] = key.split("|");
  const v = rest.join("|");
  const cur = style?.[part] ?? [];
  return { music: [], wants: [], other: "", ...style, [part]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] };
}
/** 고르는 칸. part: "music" | "wants" | 없으면 둘 다(제목이 붙는다) */
export function musicStyleHtml(style, slug, part) {
  const l = musicStylesFor(slug);
  const s = fitMusicStyle(style, slug);
  const btns = (k) => html`<div>${l[k].map((x) => html`<button type="button" class="${s[k].includes(x) ? "on" : ""}" aria-pressed="${s[k].includes(x)}" data-msy="${k}|${x}">${styleName(x)}</button>`)}</div>`;
  return html`<div class="w17sy">${part === "wants" || !l.music.length ? "" : html`${part ? "" : html`<h6>${t("v17a.style_music")}</h6>`}${btns("music")}<input data-msx maxlength="30" aria-label="${t("v17a.style_other")}" placeholder="${t("v17a.style_other_ph")}" value="${s.other}">`}
    ${part === "music" ? "" : html`${part ? "" : html`<h6>${t("v17a.style_wants")} <small>${t("join.optional")}</small></h6>`}${btns("wants")}`}</div>`;
}

// ── 첫 로그인 바로 뒤 가입 질문 ──
const asked = new Set(); // 이 탭에서 이미 답했거나 물을 필요가 없다고 확인한 사용자
let opening = null;
const isHome = (path) => path === "/" || path === "/find";
/** 이 화면에서 물어도 되는지: 심사 중 · 작성 중인 선생님은 선생님 가입부터. 승인된 선생님은 「학생으로 전환」해서 찾기에 왔을 때만 */
const askHere = (path, expert) => (!expert || (expert.status === "approved" && isHome(path))) && !/^\/(join|login|test|oauth|pro|terms|privacy|refund|help|about)(\/|$)/.test(path);
/**
 * 학생 가입 질문을 아직 안 했으면 띄운다. 라우터가 화면을 바꿀 때마다 부른다(main.js).
 * 선생님 가입 화면 · 로그인 · 약관에서는 띄우지 않고, 신청하려고 로그인했으면 그 화면 위에 떠서 마치면 하던 화면으로 돌아간다.
 */
export function maybeOnboard({ user, expert, path, before }) {
  if (!user || asked.has(user.uid) || opening || !askHere(path(), expert)) return opening ?? Promise.resolve(false);
  opening = (async () => {
    try {
      await before;
      const me = (await api.myProfile().catch(() => null))?.profile;
      if (!me) return false;
      if (!me.student?.onboardedAt) {
        // 기다리는 사이 다른 화면으로 갔을 수 있어 지금 화면을 다시 본다
        const now = path();
        if (!askHere(now, expert)) return false;
        const home = isHome(now);
        const ok = await onboardingDialog(me, { stay: home ? "" : /^\/(request|orders\/[^/]+\/submit)/.test(now) ? "request" : "page", teacher: !!expert, required: true });
        if (!ok) return false;
        asked.add(user.uid);
        window.dispatchEvent(new Event("lessonlink:onboarded"));
        return true;
      }
      asked.add(user.uid);
      return false;
    } finally {
      opening = null;
    }
  })();
  return opening;
}

/**
 * 신청 직전 확인: 고객정보를 아직 안 적었으면 같은 고객정보 화면을 띄운다. 다 적혀 있거나 저장하면 true.
 * me는 로그인한 사용자(session.me). 예전에 태어난 해만 확인한 회원은 만 14세 이상이면 다시 묻지 않는다.
 */
export async function askCustomer(me) {
  if (opening) await opening;
  const year = new Date().getFullYear();
  if (me.ageConfirmedAt && me.birthYear && year - me.birthYear > 14) return true;
  const profile = (await api.myProfile())?.profile;
  if (profile?.customer?.complete) return true;
  // 가입 질문을 아직 안 한 회원이면 처음부터, 한 회원이면 고객정보만
  const first = !profile?.student?.onboardedAt;
  opening = onboardingDialog(profile, first ? { required: true, stay: "request" } : { only: "cust" });
  try {
    const ok = await opening;
    if (ok && first) {
      asked.add(me.uid);
      window.dispatchEvent(new Event("lessonlink:onboarded"));
    }
    return ok;
  } finally {
    opening = null;
  }
}

/** 만 나이(한국 날짜 기준). 날짜가 아니면 null */
export function ageOf(birth, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth ?? "");
  if (!m) return null;
  const [y, mo, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now).split("-").map(Number);
  return y - Number(m[1]) - (mo < Number(m[2]) || (mo === Number(m[2]) && d < Number(m[3])) ? 1 : 0);
}
/** 고객정보에서 빠지거나 잘못된 것들(안내 문장). 서버가 다시 확인한다 */
export function customerErrors(c) {
  const age = ageOf(c.birthDate);
  const guard = c.joinedBy === "guardian";
  const out = [];
  if (age === null || age < 0 || age > 110) out.push(t("v17a.need_birth"));
  else if (age < 14 && !guard) out.push(t("v17a.need_guardian"));
  if (guard && !c.guardianName.trim()) out.push(t("v17a.need_gname"));
  if (!/^(01\d{8,9}|\+\d{8,15})$/.test(c.phone.replace(/[\s-]/g, ""))) out.push(t(guard ? "v17a.need_gphone" : "v17a.need_phone"));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim())) out.push(t(guard ? "v17a.need_gemail" : "v17a.need_email"));
  if (age !== null && age >= 0 && age < 14 && guard && !c.guardianConsent) out.push(t("v17a.need_consent"));
  return out;
}

/**
 * 가입 질문(웹 v17): 고객정보(모두 필수) → 악기 → 목적 → (실용음악 취미) 음악 → 단계. 고객정보 말고는 하나씩 건너뛸 수 있다.
 * opts.stay: 마친 뒤 버튼 — "request" 신청 이어서 하기 · "page" 보던 화면으로 · "" 선생님 보러 가기. teacher: 선생님이 학생 화면에 처음 온 때.
 * opts.only: "cust"면 고객정보만 받고 바로 닫는다(신청 직전 · askCustomer).
 * opts.required: 가입 직후. 고객정보부터 묻고 닫을 수 없다(마이에서 다시 고를 때는 고객정보를 묻지 않고 닫을 수 있다). 마치면 true
 */
export async function onboardingDialog(me, { stay = "", teacher = false, required = false, only = "" } = {}) {
  const all = (await api.categories().catch(() => ({ categories: [] }))).categories ?? [];
  // 악기는 음악 분야의 하위 분야만(체육 등은 오픈 예정)
  const music = all.find((c) => !c.parentId && c.slug === "music");
  const tops = all.filter((c) => !c.parentId);
  const cats = all.filter((c) => c.parentId && (!music || c.parentId === music.id));
  const old = me?.student ?? {};
  const type0 = (old.goals ?? []).find((g) => TYPES.some(([k]) => k === g)) ?? "";
  const lv0 = type0 ? levelValue(type0, old.levels?.[type0] ?? "") : "";
  const c0 = me?.customer ?? {};
  const st = {
    genre: GENRES.some(([k]) => k === old.genre) ? old.genre : "classical",
    inst: (old.categoryIds ?? []).find((id) => cats.some((c) => c.id === id)) ?? "",
    noInst: false,
    type: type0,
    noType: false,
    level: isEtcLevel(type0, lv0) ? "etc" : lv0,
    levelText: isEtcLevel(type0, lv0) ? lv0 : "",
    style: old.musicStyle ?? null,
    cust: { joinedBy: c0.joinedBy ?? "self", birthDate: c0.birthDate ?? "", guardianName: c0.guardianName ?? "", phone: c0.phone ?? "", email: c0.email ?? me?.email ?? "", guardianConsent: !!c0.guardianConsentAt },
  };
  const ofGenre = () => cats.filter((c) => !c.genre || c.genre === st.genre);
  const firstInst = () => instGroups(cats, st.genre)[0]?.[1][0]?.id ?? "";
  if (!ofGenre().some((c) => c.id === st.inst)) st.inst = firstInst();
  const slugNow = () => cats.find((c) => c.id === st.inst)?.slug;
  // 지금까지의 답에 따라 물을 질문. 목적을 건너뛰면 단계도 묻지 않는다
  const askCust = required && !c0.complete;
  const steps = () => (only ? [only] : [
    ...(askCust ? ["cust"] : []),
    "inst",
    "goal",
    ...(!st.noInst && asksMusicStyle(st.genre, st.type) ? ["style"] : []),
    ...(st.noType || st.type === "hadv" ? [] : ["level"]),
  ]);
  let step = steps()[0];
  let errs = [];
  let saving = false;
  let autoGuard = false; // 만 14세 미만이라 「보호자가 대신 가입」으로 자동으로 바꾼 상태
  let drawn = "";
  const root = document.createElement("div");
  root.id = "w5qw";
  root.innerHTML = String(html`<div class="dim"></div><div class="pn" role="dialog" aria-modal="true" aria-label="${t("qw.aria")}"></div>`);
  document.body.appendChild(root);
  document.body.style.overflow = "hidden";
  const pn = root.querySelector(".pn");
  const radio = (on, attr, name, sub = "") => html`<button type="button" class="${on ? "on" : ""}" ${attr} aria-pressed="${on}"><i></i><span><b>${name}</b>${sub ? html`<small>${sub}</small>` : ""}</span></button>`;
  const level = () => (st.level === "etc" ? st.levelText.trim() : st.level);
  const summary = () =>
    [
      st.noInst ? "" : `${GENRES.find(([k]) => k === st.genre)?.[1]} · ${td(cats.find((c) => c.id === st.inst)?.name ?? "")}`,
      TYPES.find(([k]) => k === st.type)?.[1],
      st.level ? (st.level === "etc" ? level() : levelName(st.type, st.level)) : "",
      steps().includes("style") && st.style ? [...st.style.music.map(styleName), st.style.other.trim()].filter(Boolean).join(", ") : "",
    ]
      .filter(Boolean)
      .join(" · ");
  function customer() {
    const c = st.cust;
    const age = ageOf(c.birthDate);
    const minor = age !== null && age >= 0 && age < 14;
    const g = c.joinedBy === "guardian";
    const rq = html` <i class="qrq">${t("join.required")}</i>`;
    return html`<h3>${t("v17a.cust_title")}</h3><p>${t("v17a.cust_sub")}</p>
      <div class="qf"><label for="qpB">${t(g ? "v17a.birth_learner" : "v17a.birth")}${rq}</label><input id="qpB" data-qp="birthDate" type="date" min="1920-01-01" value="${c.birthDate}" required>${minor ? html`<small class="w">${t("v17a.minor_warn")}</small>` : ""}</div>
      <label class="qck gd"><input type="checkbox" data-qpg${raw(g ? " checked" : "")}${raw(minor && g ? " disabled" : "")}><span>${t("v17a.by_guardian")}<small>${t("v17a.by_guardian_sub")}</small></span></label>
      ${g ? html`<div class="qf"><label for="qpG">${t("v17a.gname")}${rq}</label><input id="qpG" data-qp="guardianName" maxlength="30" autocomplete="name" value="${c.guardianName}" required></div>` : ""}
      <div class="qf2"><div class="qf"><label for="qpT">${t(g ? "v17a.gphone" : "v17a.phone")}${rq}</label><input id="qpT" data-qp="phone" type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="010-0000-0000" value="${c.phone}" required></div>
        <div class="qf"><label for="qpE">${t(g ? "v17a.gemail" : "v17a.email")}${rq}</label><input id="qpE" data-qp="email" type="email" maxlength="254" autocomplete="email" placeholder="name@example.com" value="${c.email}" required></div></div>
      ${minor && g ? html`<label class="qck"><input type="checkbox" data-qpk${raw(c.guardianConsent ? " checked" : "")}><span>${t("v17a.consent")}</span></label>` : ""}`;
  }
  const errBox = () => (errs.length ? html`<div class="qerr" role="alert">${errs.map((x) => html`<div>${x}</div>`)}</div>` : "");
  function draw() {
    if (step === "done") {
      const sum = summary();
      pn.innerHTML = String(html`<div class="qwd"><div class="ok" aria-hidden="true">✓</div><h3>${t("qw.ready")}</h3><p>${sum || t("v17a.done_none")}</p><small>${t(sum ? "qw.ready_sub" : "v17a.done_none_sub")}</small><button type="button" class="fbt or lg" data-qwdone>${t(stay === "request" ? "v17a.go_request" : stay === "page" ? "v17a.go_page" : "qw.go")}</button></div>`);
      pn.querySelector("[data-qwdone]").focus();
      return;
    }
    let inner;
    if (step === "cust") inner = customer();
    else if (step === "inst") {
      inner = html`<h3>${t("qw.q1")}</h3><p>${t(teacher ? "v17a.q1_teacher" : "qw.q1_sub")}</p>
        <div class="lab">${t("o16.big")}</div><div class="ch qbig">${tops.map((c) => (c.id === music?.id ? html`<button type="button" class="on" aria-pressed="true">${td(c.name)}</button>` : html`<button type="button" disabled>${td(c.name)}<small>${t("o16.coming")}</small></button>`))}</div>
        <div class="lab">${t("home.genre")}</div><div class="ch">${GENRES.map(([k, n]) => html`<button type="button" class="${st.genre === k ? "on" : ""}" data-qwg="${k}" aria-pressed="${st.genre === k}">${n}</button>`)}</div>
        <div class="lab">${t("home.instrument")}</div>${instGroups(cats, st.genre).map(([name, items]) => html`<div class="qig"><span>${name}</span><div class="ch">${items.map((c) => html`<button type="button" class="${st.inst === c.id ? "on" : ""}" data-qwi="${c.id}" aria-pressed="${st.inst === c.id}">${td(c.name)}</button>`)}</div></div>`)}`;
    } else if (step === "goal") {
      inner = html`<h3>${t("v15.q_type")}</h3><p>${t("qw.q2_sub")}</p><div class="ls">${[["major", "qw.major_sub"], ["hobby", "qw.hobby_sub"], ["hadv", "qw.hadv_sub"]].map(([k, sub]) => radio(st.type === k, html`data-qwo="${k}"`, TYPES.find(([x]) => x === k)[1], t(sub)))}</div>`;
    } else if (step === "style") {
      st.style = fitMusicStyle(st.style, slugNow());
      inner = html`<h3>${t(musicStylesFor(slugNow()).music.length ? "v17a.q_style" : "v17a.q_style_wants")}</h3><p>${t("v17a.q_style_sub")}</p>${musicStyleHtml(st.style, slugNow())}`;
    } else {
      inner = html`<h3>${t("qw.q3")}</h3><p>${t("qw.q3_sub")}</p><div class="ls">${(STUDENT_LEVELS[st.type] ?? []).map((l) => radio(st.level === l, html`data-qwl="${l}"`, levelName(st.type, l)))}${radio(st.level === "etc", html`data-qwl="etc"`, t("v17a.lv_etc"), t("v17a.lv_etc_sub"))}</div>
        ${st.level === "etc" ? html`<input class="qwlx" data-qwlx maxlength="30" aria-label="${t("v17a.lv_etc_aria")}" placeholder="${t("v17a.lv_etc_ph")}" value="${st.levelText}">` : ""}`;
    }
    const can = step === "inst" ? !!st.inst : step === "goal" ? !!st.type : step === "level" ? !!level() : true;
    const list = steps();
    const n = list.indexOf(step) + 1;
    const scroll = drawn === step ? (pn.querySelector(".qwb")?.scrollTop ?? 0) : 0;
    const same = drawn === step;
    drawn = step;
    pn.innerHTML = String(html`<div class="qwt">${only ? html`<span class="sp"></span>` : html`<button type="button" data-qwback aria-label="${t("common.prev")}"${raw(n > 1 ? "" : " disabled")}>‹</button><span class="pr"><i style="width:${(n / list.length) * 100}%"></i></span><span class="qst">${n} / ${list.length}</span>`}${only ? html`<button type="button" class="sk" data-qwlater>${t("login.later")}</button>` : step === "cust" ? html`<button type="button" class="sk" data-qwout>${t("hd.logout")}</button>` : html`<button type="button" class="sk" data-qwskip>${t("onboard.skip")}</button>`}</div>
      <div class="qwb">${inner}${errBox()}</div><div class="qwf"><button type="button" class="fbt or" data-qwnext${raw(can ? "" : " disabled")}>${t(only ? "v17a.save_go" : "common.next")}</button></div>`);
    pn.querySelector(".qwb").scrollTop = scroll;
    if (!same) pn.querySelector("h3")?.setAttribute("tabindex", "-1"), pn.querySelector("h3")?.focus({ preventScroll: true });
    if (errs.length) pn.querySelector(".qerr").scrollIntoView({ block: "nearest" });
  }
  draw();
  return new Promise((resolve) => {
    let timer;
    const end = (ok) => {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onLeave);
      document.body.style.overflow = "";
      root.remove();
      resolve(ok);
    };
    // 뒤로 가기로 다른 화면에 가면 닫는다(그 화면에서 다시 묻는다)
    const onLeave = () => step !== "done" && end(false);
    const onKey = (e) => {
      if (e.key === "Escape" && !saving) {
        if (step === "done") end(true);
        else if (!required) end(false);
      } else if (e.key === "Enter" && e.target.matches?.("#w5qw input:not([type=checkbox])")) {
        e.preventDefault();
        pn.querySelector("[data-qwnext]:not(:disabled)")?.click();
      } else if (e.key === "Tab") {
        // 창 밖으로 초점이 나가지 않게
        const xs = [...pn.querySelectorAll("button:not(:disabled),input")];
        const i = xs.indexOf(document.activeElement);
        if (e.shiftKey ? i <= 0 : i === xs.length - 1) {
          e.preventDefault();
          xs[e.shiftKey ? xs.length - 1 : 0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onLeave);
    /** 다음 질문으로. 마지막이면 저장하고 끝 화면 */
    async function next() {
      const list = steps();
      const i = list.indexOf(step);
      errs = [];
      if (step === "cust") {
        const c = st.cust;
        errs = customerErrors(c);
        if (errs.length) return draw();
        const minor = ageOf(c.birthDate) < 14;
        const guard = c.joinedBy === "guardian";
        const body = { joinedBy: c.joinedBy, birthDate: c.birthDate, guardianName: guard ? c.guardianName.trim() : null, phone: c.phone.replace(/[\s-]/g, ""), email: c.email.trim(), ...(guard && minor ? { guardianConsent: true } : {}) };
        if (!(await save({ customer: body }))) return;
        if (only) return end(true);
      }
      if (i + 1 < list.length) {
        step = list[i + 1];
        return draw();
      }
      const lv = level();
      const ok = await save({
        ...(st.noInst ? { categoryIds: [] } : { genre: st.genre, categoryIds: [st.inst] }),
        goals: st.type ? [st.type] : [],
        levels: st.type && list.includes("level") && lv ? { [st.type]: lv } : null,
        ...(list.includes("style") ? { musicStyle: { ...st.style, other: st.style.other.trim() } } : old.musicStyle ? { musicStyle: null } : {}),
        methods: ["comment"],
        region: null,
        onboarded: true,
      });
      if (!ok) return;
      step = "done";
      draw();
    }
    async function save(body) {
      saving = true;
      const b = pn.querySelector("[data-qwnext]");
      if (b) b.disabled = true;
      try {
        await api.updateMe(body);
        return true;
      } catch (err) {
        errs = [err?.message || t("common.failed")];
        draw();
        return false;
      } finally {
        saving = false;
      }
    }
    // 하나를 고르는 질문은 누르면 잠깐 보여 주고 바로 넘어간다
    const auto = (from) => {
      draw();
      timer = setTimeout(() => step === from && !saving && next(), 220);
    };
    root.addEventListener("input", (e) => {
      const el = e.target;
      if (el.dataset.qp && el.type !== "date") st.cust[el.dataset.qp] = el.value;
      else if ("msx" in el.dataset) st.style.other = el.value;
      else if ("qwlx" in el.dataset) {
        st.levelText = el.value;
        pn.querySelector("[data-qwnext]").disabled = !level();
      }
    });
    root.addEventListener("change", (e) => {
      const el = e.target;
      if (el.dataset.qp === "birthDate") {
        // 만 14세 미만 안내 · 동의 칸이 나이에 따라 바뀔 때만 다시 그린다(날짜를 적는 중에 초점을 잃지 않게)
        const was = (ageOf(st.cust.birthDate) ?? 99) < 14;
        st.cust.birthDate = el.value;
        const now = (ageOf(el.value) ?? 99) < 14;
        if (was !== now) {
          // 만 14세 미만은 본인이 가입할 수 없어 보호자 칸으로 바꾼다. 날짜를 고쳐 14세 이상이 되면 되돌린다
          if (now && st.cust.joinedBy !== "guardian") {
            st.cust.joinedBy = "guardian";
            autoGuard = true;
          } else if (!now && autoGuard) {
            st.cust.joinedBy = "self";
            autoGuard = false;
          }
          errs = [];
          draw();
          pn.querySelector("#qpB")?.focus();
        }
      } else if ("qpg" in el.dataset) {
        st.cust.joinedBy = el.checked ? "guardian" : "self";
        errs = [];
        draw();
        pn.querySelector("[data-qpg]")?.focus();
      } else if ("qpk" in el.dataset) st.cust.guardianConsent = el.checked;
    });
    root.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!required && !saving && e.target.classList.contains("dim")) return end(false);
      if (!b || saving) return;
      clearTimeout(timer);
      const d = b.dataset;
      if (d.qwg) {
        st.genre = d.qwg;
        st.inst = firstInst();
        draw();
      } else if (d.qwi) {
        st.inst = d.qwi;
        st.noInst = false;
        auto("inst");
      } else if (d.qwo) {
        if (st.type !== d.qwo) st.level = "";
        st.type = d.qwo;
        st.noType = false;
        auto("goal");
      } else if (d.qwl) {
        st.level = d.qwl;
        if (d.qwl === "etc") {
          draw();
          pn.querySelector("[data-qwlx]").focus();
        } else auto("level");
      } else if (d.msy) {
        st.style = toggleMusicStyle(st.style, d.msy);
        draw();
      } else if ("qwback" in d) {
        errs = [];
        step = steps()[Math.max(0, steps().indexOf(step) - 1)];
        draw();
      } else if ("qwskip" in d) {
        // 건너뛴 질문은 비워 둔다
        if (step === "inst") st.noInst = true;
        else if (step === "goal") Object.assign(st, { noType: true, type: "", level: "" });
        else if (step === "style") st.style = { music: [], wants: [], other: "" };
        else if (step === "level") Object.assign(st, { level: "", levelText: "" });
        next();
      } else if ("qwnext" in d) {
        if (step === "inst") st.noInst = false;
        next();
      } else if ("qwlater" in d) {
        end(false);
      } else if ("qwout" in d) {
        end(false);
        window.dispatchEvent(new Event("lessonlink:logout"));
      } else if ("qwdone" in d) end(true);
    });
  });
}
