// 학생 가입 질문(웹 v17 시안) · 악기 묶음 · 목적 · 단계 · 배우고 싶은 음악 목록. 목록은 찾기 · 내 정보 · 선생님 가입이 같이 쓴다.
//  고객정보 → 악기 → 목적 → (실용음악 취미) 음악 → 단계. 첫 로그인 바로 뒤에 한 번 뜬다(main.js).
//  모두 건너뛸 수 있다. 고객정보는 「나중에 하기」로 미루면 코멘트 신청 · 악보 구매 직전에 다시 묻는다(askCustomer).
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
  hobby: ["완전 처음", "기초는 있음"],
  hadv: ["꾸준히 하는 중", "수준급 곡 도전", "발표회 · 연주회"],
};
// 웹 v16에서 단계 이름이 바뀌었다. 예전에 저장한 값은 가까운 새 단계로 읽는다(다시 저장하면 새 값으로 남는다)
const OLD_LEVELS = {
  major: { "예중 입시": "예중 · 예고 입시", "예고 입시": "예중 · 예고 입시", "음대 재학": "음대생 · 졸업 연주", "대학원 · 유학 준비": "콩쿠르 · 유학", 현역: "콩쿠르 · 유학" },
  hobby: { 처음이에요: "완전 처음", "1년 미만": "기초는 있음", "1~3년": "기초는 있음", "다시 시작": "기초는 있음" },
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
    ["o16.fam_woodwind", ["flute", "oboe", "clarinet", "bassoon", "saxophone", "recorder"]],
    ["o16.fam_brass", ["horn", "trumpet", "trombone", "tuba"]],
    ["v17a.fam_other_winds", ["harmonica", "accordion"]],
    ["o16.fam_perc", ["percussion", "marimba"]],
    ["o16.fam_voice_theory", ["voice", "composition-cl", "conducting", "theory"]],
  ],
  popular: [
    ["o16.fam_vocal", ["pop-vocal", "rap", "musical-vocal", "songwriter"]],
    ["o16.fam_keys", ["pop-keys", "jazz-piano"]],
    ["v17a.fam_guitar", ["el-guitar", "ac-guitar", "bass"]],
    ["o16.fam_perc", ["drums", "pop-percussion"]],
    ["o16.fam_wind", ["jazz-sax", "pop-trumpet"]],
    ["v17a.fam_other_winds", ["pop-harmonica", "pop-accordion"]],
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

/** 찾기에서 이 단계로 거를 때 보낼 값들: 지금 이름 + 같은 뜻의 예전 이름(선생님이 예전에 저장해 둔 값도 걸리게) */
export const stageValues = (type, value) => [value, ...Object.entries(OLD_LEVELS[type] ?? {}).filter(([, v]) => v === value).map(([k]) => k)];

// ── 학생에게 묻는 단계: 「취미 초보」만. 전공 · 입시 · 취미 심화는 단계를 묻지 않는다 ──
export const STUDENT_LEVELS = { hobby: LEVELS.hobby };
/** 이 목적의 학생에게 단계를 묻는지 */
export const asksLevel = (type) => !!STUDENT_LEVELS[type];
/** 저장된 단계가 목록에 없는 글자인지(예전에 직접 적은 단계) */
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
  const btns = (k) => html`<div>${l[k].map((x) => html`<button type="button" class="${s[k].includes(x) ? "on" : ""}" aria-pressed="${String(s[k].includes(x))}" data-msy="${k}|${x}">${styleName(x)}</button>`)}</div>`;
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
        if (!(await onboardingDialog(me, { teacher: !!expert }))) return false;
        asked.add(user.uid);
        // 마치면 선생님 찾기로 간다. 신청하던 중이면 그 화면에 그대로 둔다(하던 신청을 잃지 않게)
        window.dispatchEvent(new CustomEvent("lessonlink:onboarded", { detail: { find: !/^\/(request|orders\/[^/]+\/submit)/.test(path()) } }));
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
 * 코멘트 신청 · 악보 구매 직전 확인: 고객정보를 아직 안 적었으면 고객정보 화면만 띄운다. 다 적혀 있거나 저장하면 true
 * (true면 하던 신청 · 구매를 이어서 한다). 서버도 같은 것을 확인한다(user.customer_required).
 * me는 로그인한 사용자(session.me). 예전에 태어난 해만 확인한 회원은 만 14세 이상이면 다시 묻지 않는다.
 */
export async function askCustomer(me, gate = location.pathname.startsWith("/request") ? "req" : "buy") {
  if (opening) await opening;
  const year = new Date().getFullYear();
  if (me.ageConfirmedAt && me.birthYear && year - me.birthYear > 14) return true;
  const profile = (await api.myProfile())?.profile;
  if (profile?.customer?.complete) return true;
  if (profile?.customer?.open === false) return false; // 아직 고객정보를 받지 않는 때(처리방침 시행 전)
  opening = onboardingDialog(profile, { only: "cust", gate });
  try {
    return await opening;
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
/** 생년월일 칸: 숫자 8자리를 적으면 점을 찍어 보여 준다. birthText 2008. 05. 14 · birthIso 2008-05-14(없는 날짜 · 앞날은 "") · birthHint [안내, 클래스] */
const birthDigits = (v) => String(v ?? "").replace(/\D/g, "").slice(0, 8);
export const birthText = (v) => birthDigits(v).replace(/^(\d{4})(\d{1,2})(\d*)$/, (_, y, m, d) => [y, m, d].filter(Boolean).join(". "));
export function birthIso(v) {
  const iso = birthDigits(v).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const day = new Date(`${iso}T00:00:00Z`);
  return iso.length === 10 && iso >= "1900" && !Number.isNaN(+day) && day.toISOString().startsWith(iso) && +day <= Date.now() ? iso : "";
}
export const birthHint = (v) => (birthDigits(v).length < 8 ? [t("v17b.bd_help"), ""] : birthIso(v) ? ["", ""] : [t("v17b.bd_bad"), " bad"]);
/** 적는 중인 생년월일 칸에 점을 찍는다. 커서는 적던 숫자 뒤에 그대로 둔다 */
export function formatBirth(input) {
  const end = input.selectionStart === input.value.length;
  const n = input.value.slice(0, input.selectionStart).replace(/\D/g, "").length;
  input.value = birthText(input.value);
  if (end) return;
  let i = 0;
  for (let c = 0; i < input.value.length && c < n; i++) if (/\d/.test(input.value[i])) c++;
  input.setSelectionRange(i, i);
}
/**
 * 「배우는 분이 만 14세 미만인가요?」의 답(joinedBy: guardian = 네 · self = 아니요)과 생년월일이 서로 다르면 그 안내 문장, 같으면 "".
 * 가입 질문과 내 정보 수정이 같이 쓴다
 */
export function minorMismatch(joinedBy, birthDate) {
  const age = ageOf(birthDate);
  if (!joinedBy || age === null || age < 0) return "";
  if (age < 14 && joinedBy === "self") return t("v17c.mismatch_minor");
  if (age >= 14 && joinedBy === "guardian") return t("v17c.mismatch_adult");
  return "";
}
/** 고객정보에서 빠지거나 잘못된 것들(안내 문장). 서버가 다시 확인한다 */
export function customerErrors(c) {
  if (!c.joinedBy) return [t("v17c.need_minor_q")];
  const age = ageOf(c.birthDate);
  const guard = c.joinedBy === "guardian";
  const out = [];
  if (age === null || age < 0 || age > 110) out.push(t(c.birthRaw ? "v17b.e_birth8" : "v17a.need_birth"));
  else if (minorMismatch(c.joinedBy, c.birthDate)) out.push(minorMismatch(c.joinedBy, c.birthDate));
  if (guard && !c.guardianName.trim()) out.push(t("v17a.need_gname"));
  if (!/^(01\d{8,9}|\+\d{8,15})$/.test(c.phone.replace(/[\s-]/g, ""))) out.push(t(guard ? "v17a.need_gphone" : "v17a.need_phone"));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email.trim())) out.push(t(guard ? "v17a.need_gemail" : "v17a.need_email"));
  if (guard && !c.guardianConsent) out.push(t("v17a.need_consent"));
  return out;
}

/**
 * 가입 질문(웹 v17 · 12.27): 고객정보 → 악기 → 목적 → (실용음악 취미) 음악 → 단계.
 * 화면마다 아래 왼쪽 버튼으로 넘길 수 있다(고객정보 「나중에 하기」 · 나머지 「건너뛰기」). 답을 골라도 저절로 넘어가지 않고 「다음」을 눌러야 한다.
 * 가입 직후에는 끝까지 가야 닫힌다(창 밖 · Esc로 닫히지 않는다). 마치면 true.
 * opts.teacher: 선생님이 학생 화면에 처음 온 때(안내 문장이 다르다).
 * opts.only: "cust"면 고객정보만 받고 바로 닫는다. 「나중에 하기」로 닫으면 false.
 * opts.gate: 그때의 제목 · 버튼("req" 신청 직전 · "buy" 악보 구매 직전 · "my" 마이 홈)
 */
export async function onboardingDialog(me, { teacher = false, only = "", gate = "my" } = {}) {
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
    level: isEtcLevel(type0, lv0) ? "" : lv0,
    noCust: false,
    style: old.musicStyle ?? null,
    cust: { joinedBy: c0.joinedBy ?? "", birth: birthText(c0.birthDate), guardianName: c0.guardianName ?? "", phone: c0.phone ?? "", email: c0.email ?? me?.email ?? "", guardianConsent: !!c0.guardianConsentAt },
  };
  const ofGenre = () => cats.filter((c) => !c.genre || c.genre === st.genre);
  const firstInst = () => instGroups(cats, st.genre)[0]?.[1][0]?.id ?? "";
  if (!ofGenre().some((c) => c.id === st.inst)) st.inst = firstInst();
  const slugNow = () => cats.find((c) => c.id === st.inst)?.slug;
  // 지금까지의 답에 따라 물을 질문. 목적을 건너뛰면 단계도 묻지 않는다
  const open = c0.open !== false; // 처리방침 시행 전에는 고객정보 · 배우고 싶은 음악을 묻지 않는다
  const askCust = open && !c0.complete;
  const steps = () => (only ? [only] : [
    ...(askCust ? ["cust"] : []),
    "inst",
    "goal",
    ...(open && !st.noInst && asksMusicStyle(st.genre, st.type) ? ["style"] : []),
    ...(asksLevel(st.type) ? ["level"] : []),
  ]);
  let step = steps()[0];
  let errs = [];
  let saving = false;
  let drawn = "";
  const root = document.createElement("div");
  root.id = "w5qw";
  root.innerHTML = String(html`<div class="dim"></div><div class="pn" role="dialog" aria-modal="true" aria-label="${t("qw.aria")}"></div>`);
  document.body.appendChild(root);
  document.body.style.overflow = "hidden";
  const pn = root.querySelector(".pn");
  const radio = (on, attr, name, sub = "") => html`<button type="button" class="${on ? "on" : ""}" ${attr} aria-pressed="${String(on)}"><i></i><span><b>${name}</b>${sub ? html`<small>${sub}</small>` : ""}</span></button>`;
  const summary = () =>
    [
      st.noInst ? "" : `${GENRES.find(([k]) => k === st.genre)?.[1]} · ${td(cats.find((c) => c.id === st.inst)?.name ?? "")}`,
      TYPES.find(([k]) => k === st.type)?.[1],
      st.level ? levelName(st.type, st.level) : "",
      steps().includes("style") && st.style ? [...st.style.music.map(styleName), st.style.other.trim()].filter(Boolean).join(", ") : "",
    ]
      .filter(Boolean)
      .join(" · ");
  function customer() {
    const c = st.cust;
    const g = c.joinedBy === "guardian";
    const warn = minorMismatch(c.joinedBy, birthIso(c.birth));
    const rq = html` <i class="qrq">${t("join.required")}</i>`;
    const yn = (v, name, sub) => html`<button type="button" class="${c.joinedBy === v ? "on" : ""}" data-qpm="${v}" role="radio" aria-checked="${String(c.joinedBy === v)}"><i></i><span><b>${name}</b><small>${sub}</small></span></button>`;
    const field = (id, k, label, attrs, value) => html`<div class="qf"><label for="${id}">${label}${rq}</label><input id="${id}" data-qp="${k}" ${raw(attrs)} value="${value}" required></div>`;
    const [hint, bad] = birthHint(c.birth);
    return html`<h3>${t(only ? { req: "v17a.gate_req", buy: "v17a.gate_buy" }[gate] ?? "v17a.cust_title" : "v17a.cust_title")}</h3>
      <div class="q14" role="radiogroup" aria-labelledby="q14l"><b id="q14l">${t("v17c.minor_q")}${rq}</b><div>${yn("self", t("v17c.minor_no"), t("v17c.minor_no_sub"))}${yn("guardian", t("v17c.minor_yes"), t("v17c.minor_yes_sub"))}</div></div>
      ${c.joinedBy ? html`<div class="q3g"><b>${t(g ? "v17a.learner_info" : "v17a.my_info")}</b><div class="qf"><label for="qpB">${t("v17a.birth")}${rq}</label><input id="qpB" data-qp="birth" type="text" inputmode="numeric" autocomplete="bday" maxlength="12" placeholder="${t("v17b.bd_ph")}" value="${c.birth}" required><small class="w17bdt${bad}" aria-live="polite">${hint}</small><small class="w" data-qpw${raw(warn ? "" : " hidden")}>${warn}</small></div>
      ${g ? html`</div><div class="q3g"><b>${t("v17a.guardian_info")}</b>${field("qpG", "guardianName", t("v17a.guardian_name"), 'maxlength="30" autocomplete="name"', c.guardianName)}` : ""}
      <div class="qf2">${field("qpT", "phone", t("v17a.phone"), 'type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="010-0000-0000"', c.phone)}${field("qpE", "email", t("v17a.email"), 'type="email" maxlength="254" autocomplete="email" placeholder="name@example.com"', c.email)}</div>
      ${g ? html`<label class="qck"><input type="checkbox" data-qpk${raw(c.guardianConsent ? " checked" : "")}><span>${t("v17a.consent")}</span></label>` : ""}</div>` : ""}`;
  }
  const errBox = () => (errs.length ? html`<div class="qerr" role="alert">${errs.map((x) => html`<div>${x}</div>`)}</div>` : "");
  function draw() {
    if (step === "done") {
      const sum = summary();
      pn.innerHTML = String(html`<div class="qwd"><div class="ok" aria-hidden="true">✓</div><h3>${t("qw.ready")}</h3><p>${sum || t("v17a.done_none")}</p><small>${t(sum ? "qw.ready_sub" : "v17a.done_none_sub")}</small><button type="button" class="fbt or lg" data-qwdone>${t("common.ok")}</button></div>`);
      pn.querySelector("[data-qwdone]").focus();
      return;
    }
    let inner;
    if (step === "cust") inner = customer();
    else if (step === "inst") {
      inner = html`<h3>${t("qw.q1")}</h3><p>${t(teacher ? "v17a.q1_teacher" : "qw.q1_sub")}</p>
        <div class="lab">${t("v17a.q_field")}</div><div class="ch qbig">${tops.map((c) => (c.id === music?.id ? html`<button type="button" class="on" aria-pressed="true">${td(c.name)}</button>` : html`<button type="button" disabled>${td(c.name)}<small>${t("home.coming_soon")}</small></button>`))}</div>
        <div class="lab">${t("home.genre")}</div><div class="ch">${GENRES.map(([k, n]) => html`<button type="button" class="${st.genre === k ? "on" : ""}" data-qwg="${k}" aria-pressed="${String(st.genre === k)}">${n}</button>`)}</div>
        <div class="lab">${t("home.instrument")}</div>${instGroups(cats, st.genre).map(([name, items]) => html`<div class="qig"><span>${name}</span><div class="ch">${items.map((c) => html`<button type="button" class="${st.inst === c.id ? "on" : ""}" data-qwi="${c.id}" aria-pressed="${String(st.inst === c.id)}">${td(c.name)}</button>`)}</div></div>`)}`;
    } else if (step === "goal") {
      inner = html`<h3>${t("v15.q_type")}</h3><p>${t("qw.q2_sub")}</p><div class="ls">${[["major", "qw.major_sub"], ["hobby", "qw.hobby_sub"], ["hadv", "qw.hadv_sub"]].map(([k, sub]) => radio(st.type === k, html`data-qwo="${k}"`, TYPES.find(([x]) => x === k)[1], t(sub)))}</div>`;
    } else if (step === "style") {
      st.style = fitMusicStyle(st.style, slugNow());
      inner = html`<h3>${t(musicStylesFor(slugNow()).music.length ? "v17a.q_style" : "v17a.q_style_wants")}</h3><p>${t("v17a.q_style_sub")}</p>${musicStyleHtml(st.style, slugNow())}`;
    } else {
      inner = html`<h3>${t("qw.q3")}</h3><p>${t("qw.q3_sub")}</p><div class="ls">${(STUDENT_LEVELS[st.type] ?? []).map((l) => radio(st.level === l, html`data-qwl="${l}"`, levelName(st.type, l)))}</div>`;
    }
    const can = step === "cust" ? !!st.cust.joinedBy : step === "inst" ? !!st.inst : step === "goal" ? !!st.type : step === "level" ? !!st.level : true;
    const list = steps();
    const n = list.indexOf(step) + 1;
    const scroll = drawn === step ? (pn.querySelector(".qwb")?.scrollTop ?? 0) : 0;
    const same = drawn === step;
    drawn = step;
    pn.innerHTML = String(html`${only ? "" : html`<div class="qwt"><button type="button" data-qwback aria-label="${t("common.prev")}"${raw(n > 1 ? "" : " disabled")}>‹</button><span class="pr"><i style="width:${(n / list.length) * 100}%"></i></span><span class="qst">${n} / ${list.length}</span></div>`}
      <div class="qwb">${inner}${errBox()}</div><div class="qwf"><button type="button" class="w17cxb" data-qwskip>${t(step === "cust" ? "onboard.later" : "onboard.skip")}</button><button type="button" class="fbt or" data-qwnext${raw(can ? "" : " disabled")}>${t(only ? { req: "v17a.gate_req_ok", buy: "v17a.gate_buy_ok" }[gate] ?? "my.save" : "common.next")}</button></div>`);
    pn.querySelector(".qwb").scrollTop = scroll;
    if (!same) pn.querySelector("h3")?.setAttribute("tabindex", "-1"), pn.querySelector("h3")?.focus({ preventScroll: true });
    if (errs.length) pn.querySelector(".qerr").scrollIntoView({ block: "nearest" });
  }
  draw();
  return new Promise((resolve) => {
    const end = (ok) => {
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
        else pn.querySelector("[data-qwskip]")?.click(); // 「나중에 하기」 · 「건너뛰기」와 같다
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
      if (step === "cust" && !st.noCust) {
        const c = { ...st.cust, birthDate: birthIso(st.cust.birth), birthRaw: st.cust.birth };
        errs = customerErrors(c);
        if (errs.length) return draw();
        const guard = c.joinedBy === "guardian";
        const body = { joinedBy: c.joinedBy, birthDate: c.birthDate, guardianName: guard ? c.guardianName.trim() : null, phone: c.phone.replace(/[\s-]/g, ""), email: c.email.trim(), ...(guard ? { guardianConsent: true } : {}) };
        if (!(await save({ customer: body }))) return;
        if (only) return end(true);
      }
      if (i + 1 < list.length) {
        step = list[i + 1];
        return draw();
      }
      const ok = await save({
        ...(st.noInst ? { categoryIds: [] } : { genre: st.genre, categoryIds: [st.inst] }),
        goals: st.type ? [st.type] : [],
        levels: st.type && list.includes("level") && st.level ? { [st.type]: st.level } : null,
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
    root.addEventListener("input", (e) => {
      const el = e.target;
      if (el.dataset.qp === "birth") {
        formatBirth(el);
        st.cust.birth = el.value;
        const [hint, bad] = birthHint(el.value);
        const h = el.nextElementSibling;
        h.className = `w17bdt${bad}`;
        h.textContent = hint;
        // 답(만 14세 미만인지)과 생년월일이 다르면 칸 아래에 알린다. 다시 그리지 않아 적는 중에 초점을 잃지 않는다
        const w = pn.querySelector("[data-qpw]");
        w.textContent = minorMismatch(st.cust.joinedBy, birthIso(el.value));
        w.hidden = !w.textContent;
      } else if (el.dataset.qp) st.cust[el.dataset.qp] = el.value;
      else if ("msx" in el.dataset) st.style.other = el.value;
    });
    root.addEventListener("change", (e) => {
      if ("qpk" in e.target.dataset) st.cust.guardianConsent = e.target.checked;
    });
    root.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (only && !saving && e.target.classList.contains("dim")) return end(false);
      if (!b || saving) return;
      const d = b.dataset;
      if (d.qpm) {
        st.cust.joinedBy = d.qpm;
        st.noCust = false;
        errs = [];
        draw();
        pn.querySelector(`[data-qpm="${d.qpm}"]`)?.focus();
      } else if (d.qwg) {
        st.genre = d.qwg;
        st.inst = firstInst();
        draw();
      } else if (d.qwi) {
        st.inst = d.qwi;
        st.noInst = false;
        draw();
      } else if (d.qwo) {
        if (st.type !== d.qwo) st.level = "";
        st.type = d.qwo;
        st.noType = false;
        draw();
      } else if (d.qwl) {
        st.level = d.qwl;
        draw();
      } else if (d.msy) {
        st.style = toggleMusicStyle(st.style, d.msy);
        draw();
      } else if ("qwback" in d) {
        errs = [];
        step = steps()[Math.max(0, steps().indexOf(step) - 1)];
        draw();
      } else if ("qwskip" in d) {
        // 고객정보만 묻는 창(신청 · 구매 직전)의 「나중에 하기」는 창을 닫는다
        if (only) return end(false);
        // 건너뛴 질문은 비워 둔다. 고객정보는 저장하지 않고 다음 질문으로
        if (step === "cust") st.noCust = true;
        else if (step === "inst") st.noInst = true;
        else if (step === "goal") Object.assign(st, { noType: true, type: "", level: "" });
        else if (step === "style") st.style = { music: [], wants: [], other: "" };
        else if (step === "level") st.level = "";
        next();
      } else if ("qwnext" in d) {
        if (step === "inst") st.noInst = false;
        else if (step === "cust") st.noCust = false;
        next();
      } else if ("qwdone" in d) end(true);
    });
  });
}
