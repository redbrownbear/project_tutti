// 선생님 가입 7단계의 칸(시안 web v16 · 12.21 수정분 그대로) — 가입(join.js)과 선생님 마이페이지 「수정」 팝업이 같이 쓴다.
//  1 기본 정보(사진 · 이름 · 성별 · 출생연도 · 연락처)  2 가르치는 분야(큰 분류 · 장르 · 계열별 악기 · 파트)
//  3 가르치는 학생(대상 · 잘 가르치는 단계 · 수업하는 나이)  4 학력(최종 학위 · 출신 학교 · 고등학교 추가)
//  5 경력 · 수상(입상 경력 → 연주 활동 · 소속 → 재직 · 출강 학교(교수 체크) — 셋 중 하나 이상. 12.27 시안: 한 칸에 하나씩 「＋ 추가」)
//  6 내 소개(한 줄 소개(필수 · 24자) · 자기소개 · 가르치는 방식 한 칸 · 소개 영상)  7 확인 · 제출(증명 서류 · 미리보기 · 동의)
//  「대표 경력 한 줄」은 12.27 시안에서 없앴다 — 악보마켓 이름 옆 경력은 서버가 경력에서 자동으로 고른다(notes/market.ts)
// 값은 F 한 곳에 두고, 누를 때마다 그 단계를 다시 그린다. 서버로는 profileBody(F)를 보낸다(값 검사는 서버가 다시 한다 — experts/profileFields.ts).
// 선택지(분야 · 직위 · 전문 분야 · 단계 · 나이)는 서버 값 그대로 쓴다. 계열(건반 · 현악 …)은 화면에서 묶어 보여 주기만 한다.
import { api } from "../api.js";
import { LEVELS, instGroups, levelName, levelValues } from "../onboarding.js";
import { t, td } from "../shared/i18n.js";
import { html, raw } from "../shared/ui.js";
import { isProfRole } from "../labels.js";
import { cleanView, renameId } from "../student-view.js";
import { PHOTO_ACCEPT } from "../upload.js";
import { youtubeId } from "./credentials.js";

export const STEPS = [
  { k: "base", n: t("ob.s_basic"), q: t("o16.q_base"), m: 1 },
  { k: "field", n: t("join.s_field"), q: t("o16.q_field"), m: 1 },
  { k: "who", n: t("v15.target"), q: t("o16.q_who"), m: 1 },
  { k: "edu", n: t("teacher.education"), q: t("o16.q_edu"), d: t("o16.d_edu"), m: 1 },
  { k: "car", n: t("join.s_career"), q: t("o16.q_car"), m: 2 },
  { k: "me", n: t("ob.s_intro"), q: t("o16.q_me"), m: 2 },
  { k: "doc", n: t("o16.s_submit"), q: t("o16.q_doc"), d: t("o16.d_doc"), m: 1 },
];
const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
const WHO = [
  ["major", t("o16.who_major"), t("o16.who_major_sub")],
  ["hobby", t("goal.hobby"), t("o16.who_hobby_sub")],
  ["hadv", t("goal.hadv"), t("o16.who_hadv_sub")],
];
export const WHO_NAME = Object.fromEntries(WHO.map(([k, n]) => [k, n]));
// 「특히 잘 가르치는 단계」는 취미 초보에게만 묻고 하나 이상 고른다(시안 v17). 예전에 고른 다른 대상의 단계는 그대로 두고 보내기만 한다
const LEVEL_GOALS = ["hobby"];
// 학생 나이를 아직 안 골랐으면 고른 대상에 맞춰 미리 골라 둔다. 손대면 그대로 둔다
function autoAge(F) {
  if (F.ageT) return;
  const picked = new Set([...(F.who.major ? ["teen", "univ"] : []), ...(F.who.hobby || F.who.hadv ? ["adult"] : [])]);
  F.age = AGES.map(([k]) => k).filter((k) => picked.has(k));
}
/** 고른 대상 중 단계를 하나도 안 고른 것 */
const noLevel = (F) => LEVEL_GOALS.filter((g) => F.who[g] && !F.lv[g].length);
const AGES = [["kid", t("profile_v14.004")], ["ele", t("profile_v14.005")], ["teen", t("profile_v14.006")], ["univ", t("profile_v14.007")], ["adult", t("profile_v14.008")], ["senior", t("profile_v14.009")]];
// 고르는 칸에 함께 보이는 나이(웹 v17)
const AGE_RANGE = { kid: t("v17a.age_r_kid"), ele: t("v17a.age_r_ele"), teen: t("v17a.age_r_teen"), univ: t("v17a.age_r_univ"), adult: t("v17a.age_r_adult"), senior: t("v17a.age_r_senior") };
const DEGREES = [["un", t("profile_v14.014")], ["ms", t("profile_v14.015")], ["dr", t("profile_v14.016")]];
const SCHOOLS = [
  ["hs", t("profile_v14.013"), t("o16.ph_hs")],
  ["un", t("o16.sch_un"), t("o16.ph_un")],
  ["ms", t("o16.sch_ms"), t("o16.ph_ms")],
  ["dr", t("profile_v14.016"), t("o16.ph_dr")],
];
const SLOTS = { un: 2, ms: 3, dr: 4 };
/** 한 줄 소개 글자 수(12.27 시안: 40 → 24자 · 필수). 서버 experts/profileFields.ts HEADLINE_MAX와 같은 값 */
export const HEADLINE_MAX = 24;
const MAX_EX = 6;
const MAX_AFF = 8;
const MAX_AW = 20;
const MAX_PERF = 10;
export const DOCS = [
  ["education", t("ob.doc_edu"), t("o16.doc_edu_hint")],
  ["employment", t("ob.doc_career"), t("o16.doc_car_hint")],
  ["award", t("ob.doc_award"), t("o16.doc_aw_hint")],
];
export const docName = (k) => DOCS.find(([x]) => x === k)?.[1] ?? k;

/** 체크 표시(완료 · 올린 서류) */
export const check = (size = 16) => raw(`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`);
const digits = (s) => String(s ?? "").replace(/\D/g, "");
const telOk = (F) => /^01[016789]\d{7,8}$/.test(digits(F.tel));
const emOk = (F) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(F.em ?? "").trim());
const byOk = (F) => /^(19|20)\d\d$/.test(F.by) && Number(F.by) >= 1920 && Number(F.by) <= new Date().getFullYear() - 14;
// 01012345678 → 010-1234-5678(보여 줄 때만. 서버에는 숫자만 보낸다)
const dashed = (p) => String(p).replace(/^(01\d)(\d{3,4})(\d{4})$/, "$1-$2-$3");
const slug = (c) => String(c.slug ?? "").replace(/^music-/, "");

/** 서버 프로필(+ 임시저장 값)로 화면 값을 만든다. form은 임시저장한 PATCH 본문(profileBody 모양) */
export function formState({ profile = null, form = null, contact = null, photoId = null, video = "", categories = [], referralCode = "" } = {}) {
  const p = { ...(profile ?? {}), ...(form ?? {}) };
  const c = p.career ?? {};
  const edu = Object.fromEntries((c.education ?? []).map((x) => [x.level, x]));
  const cats = [...(form?.categoryIds ?? (profile?.categories ?? []).map((x) => x.id))];
  const first = categories.find((x) => x.id === cats[0]);
  const music = categories.find((x) => !x.parentId && x.slug === "music") ?? categories.find((x) => !x.parentId && x.isOpen !== false) ?? categories.find((x) => !x.parentId);
  const lv = p.lessonLevels ?? {};
  const deg = c.degree && c.degree !== "hs" ? c.degree : edu.dr ? "dr" : edu.ms ? "ms" : edu.un ? "un" : "";
  // 연주 활동 · 소속은 한 칸에 하나(12.27). 예전에 따로 받던 소속사는 한 줄로 옮긴다
  const perf = [...(c.performing ?? []), c.management].map((x) => String(x ?? "").trim()).filter(Boolean);
  return {
    nm: p.displayName ?? "",
    en: p.englishName ?? "",
    sex: p.gender ?? "",
    by: p.birthYear ? String(p.birthYear) : "",
    tel: dashed(contact?.phone ?? ""),
    em: contact?.email ?? "",
    photoId: photoId ?? profile?.photoId ?? null,
    photoUrl: null,
    ref: referralCode ?? "",
    big: first?.parentId ?? music?.id ?? "",
    gen: first?.genre ?? "classical",
    cats,
    who: Object.fromEntries((p.lessonGoals ?? []).map((g) => [g, true])),
    lv: Object.fromEntries(Object.keys(LEVELS).map((g) => [g, [...levelValues(g, lv[g])]])),
    age: [...(p.teachAges ?? [])],
    ageT: !!p.teachAges?.length,
    deg,
    hsOn: !!edu.hs?.school,
    sch: { hs: edu.hs?.school ?? "", un: edu.un?.school ?? "", ms: edu.ms?.school ?? "", dr: edu.dr?.school ?? "" },
    eduRest: edu,
    ex: (c.extraEducation ?? []).map((x) => ({ course: x.course ?? "", school: x.school })),
    // 재직 · 출강: 학교 + 「교수」 체크(12.27). role은 예전에 고른 직위(그대로 두면 그 값으로 다시 보낸다)
    aff: (c.teaching ?? []).length ? c.teaching.map((x) => ({ school: x.school, role: x.role, prof: isProfRole(x.role) })) : [{ school: "", prof: false }],
    aw: (c.awards ?? []).length ? c.awards.map((a) => ({ ...a })) : [{ title: "", intl: false }],
    judging: [...(c.judging ?? [])],
    perf: perf.length ? perf : [""],
    short: p.headline ?? "",
    tags: [...(p.specialties ?? [])],
    // 자기소개 · 가르치는 방식은 한 칸(시안 12.21). 예전에 따로 적은 가르치는 방식은 뒤에 이어 붙인다
    intro: [p.bio, p.teachingStyle].map((x) => String(x ?? "").trim()).filter(Boolean).join("\n"),
    yt: video ?? "",
    landing: p.landingPhoto === true,
    // 학생 화면마다 무엇을 보일지 고른 값(「학생 화면 넘겨 보며 고르기」 · view-picker.js)
    sh: JSON.parse(JSON.stringify(p.studentView ?? {})),
    agree: false,
  };
}

// 적은 줄만(빈 칸은 뺀다)
/** 추가 학력(과정 · 학교). 둘 다 비운 줄은 뺀다 */
const extras = (F) => F.ex.map((x) => ({ course: x.course.trim(), school: x.school.trim() })).filter((x) => x.course || x.school);
const awards = (F) => F.aw.filter((a) => a.title && a.title.trim());
const perfs = (F) => F.perf.map((x) => x.trim()).filter(Boolean);
const affs = (F) => F.aff.filter((a) => a.school.trim());
/** 경력 3가지(입상 경력 / 연주 활동 · 소속 / 재직 · 출강 학교) 중 하나 이상 */
export const hasCareer = (F) => !!(affs(F).length || awards(F).length || perfs(F).length);
/** 올려야 하는 증명 서류: 학력은 늘, 경력 · 수상은 적은 사람만 */
export function docNeed(F) {
  const kinds = ["education"];
  if (affs(F).length || perfs(F).length || F.judging.length) kinds.push("employment");
  if (awards(F).length) kinds.push("award");
  return kinds;
}
/** 「교수」 체크 → 서버 직위 값. 예전에 고른 직위가 체크와 맞으면 그대로 둔다(정교수 · 부교수 구분 등을 잃지 않게) */
const affRole = (a) => (a.role && isProfRole(a.role) === a.prof ? a.role : a.prof ? "full" : "lecturer");

/** PATCH /experts/profile 로 보낼 값 */
export function profileBody(F) {
  const goals = WHO.map(([k]) => k).filter((k) => F.who[k]);
  const levels = {};
  for (const g of goals) if (F.lv[g]?.length) levels[g] = F.lv[g].slice(0, 6);
  const shown = SCHOOLS.slice(0, SLOTS[F.deg] ?? 2).filter(([k]) => k !== "hs" || F.hsOn);
  const education = shown
    .map(([k]) => ({ level: k, school: F.sch[k].trim(), major: F.eduRest[k]?.major ?? "", status: F.eduRest[k]?.status ?? "graduated" }))
    .filter((x) => x.school)
    .map((x) => (x.major ? x : { level: x.level, school: x.school, status: x.status }));
  const b = {
    categoryIds: [...F.cats],
    englishName: F.en.trim() || null,
    lessonGoals: goals,
    lessonLevels: Object.keys(levels).length ? levels : null,
    // 첫 출시는 악보 코멘트만이라 레슨 방식은 고르지 않는다(웹 v15)
    lessonModes: ["comment"],
    career: {
      degree: F.deg || null,
      education,
      extraEducation: extras(F),
      teaching: affs(F).map((a) => ({ school: a.school.trim(), role: affRole(a) })),
      awards: awards(F).map((a) => ({ title: a.title.trim(), ...(a.year ? { year: a.year } : {}), ...(a.intl ? { intl: true } : {}) })),
      judging: F.judging,
      performing: perfs(F),
      management: null,
    },
    specialties: [...F.tags],
    headline: F.short.trim(),
    bio: F.intro.trim(),
    teachingStyle: null,
    landingPhoto: F.landing,
  };
  b.studentView = cleanView(b.career, F.sh);
  if (F.nm.trim()) b.displayName = F.nm.trim();
  if (F.sex) b.gender = F.sex;
  if (byOk(F)) b.birthYear = Number(F.by);
  // 비워 두면 보내지 않는다(서버는 빈 목록을 받지 않는다)
  if (F.age.length) b.teachAges = [...F.age];
  if (F.ref.trim()) b.referralCode = F.ref.trim();
  return b;
}

// ───────────────────────── 그리기 ─────────────────────────
const chip = (attr, val, on, label, dis = false) => html`<button type="button" class="obch${on ? " on" : ""}${dis ? " dis" : ""}" ${raw(attr)}="${val}"${dis ? raw(" disabled") : ""}>${label}</button>`;
const inp = (F, k, ph, max, type = "") => html`<input class="obin" data-obf="${k}" value="${F[k]}" placeholder="${ph}" maxlength="${max}"${type ? raw(` type="${type}"`) : ""} autocomplete="off">`;
/** need: 1 필수 · 0 선택 · 그 밖은 표시 없음 */
// 「어디에 보여요?」 버튼이 붙는 칸(내 소개) → 팝업은 join.js wherePopup
const where = (key, title) => html`<button type="button" class="whb" data-whb="${key}" aria-haspopup="dialog" aria-label="${t("v17a.wh_aria", { name: title })}">${t("v17a.wh_btn")}</button>`;
export const lab = (title, sub = "", need = -1, wh = "") =>
  html`<div class="oblab${wh ? " whl" : ""}"><b>${title}${need === 1 ? html` <i class="obrq">${t("join.required")}</i>` : need === 0 ? html` <i class="obop">${t("join.optional")}</i>` : ""}</b>${sub ? html`<small>${sub}</small>` : ""}${wh ? where(wh, title) : ""}</div>`;
export const grp = (title, sub, need, body, wh = "") => html`<section class="obg">${lab(title, sub, need, wh)}${body}</section>`;

function fieldGroups(F, categories) {
  const kids = categories.filter((c) => c.parentId === F.big);
  // 장르가 없는 큰 분류(체육 등)는 한 줄로
  if (!kids.some((c) => c.genre)) return [["", kids.length ? kids : categories.filter((c) => c.id === F.big)]];
  return instGroups(kids, F.gen);
}

/**
 * 그 단계의 칸.
 * ctx: { categories, docs(올린 서류), docsHtml(7단계 서류 칸), preview(7단계 미리보기), invite(추천인 코드 칸 html), landing(첫 화면 사진 동의 칸 — 마이페이지 수정에서만) }
 */
export function stepBody(F, S, ctx = {}) {
  const k = STEPS[S].k;
  if (k === "base") {
    return html`${grp(t("ob.photo"), t("ob.photo_hint"), 1, html`<div class="obphoto"><label class="pf">${F.photoUrl ? html`<img src="${F.photoUrl}" alt="">` : html`<span>＋</span>`}<input type="file" data-obphoto accept="${PHOTO_ACCEPT}" hidden></label>
        <div><p data-obphm></p><label class="lnk">${F.photoUrl || F.photoId ? t("o16.photo_change") : t("o16.photo_up")}<input type="file" data-obphoto accept="${PHOTO_ACCEPT}" hidden></label></div></div>`)}
      ${grp(t("join.name"), "", 1, html`${inp(F, "nm", t("o16.ph_name"), 20)}${inp(F, "en", t("o16.ph_en"), 40)}`)}
      <div class="obrow2">${grp(t("credentials.032"), "", 1, html`<div class="obseg">${[["female", t("credentials.034")], ["male", t("credentials.035")]].map(([v, n]) => chip("data-obsex", v, F.sex === v, n))}</div>`)}
        ${grp(t("o16.birth"), "", 1, inp(F, "by", t("o16.ph_birth"), 4, "tel"))}</div>
      ${grp(t("ob.contact"), t("ob.contact_hidden"), 1, html`<div class="w15ct"><label><span>${t("o16.phone")}</span>${inp(F, "tel", t("o16.ph_phone"), 13, "tel")}</label><label><span>${t("ob.email")}</span>${inp(F, "em", t("o16.ph_email"), 60, "email")}</label></div>`)}
      ${ctx.invite ?? ""}`;
  }
  if (k === "field") {
    const cats = ctx.categories ?? [];
    const roots = cats.filter((c) => !c.parentId);
    const hasGenre = cats.some((c) => c.parentId === F.big && c.genre);
    const names = F.cats.map((id) => cats.find((c) => c.id === id)).filter(Boolean).map((c) => td(c.name));
    return html`${grp(t("o16.big"), "", 1, html`<div class="obwrap">${roots.map((r) => chip("data-obbig", r.id, F.big === r.id, r.isOpen === false ? html`${td(r.name)} <small>${t("o16.coming")}</small>` : td(r.name), r.isOpen === false))}</div>`)}
      ${hasGenre ? grp(t("o16.genre"), "", 1, html`<div class="obseg">${GENRES.map(([v, n]) => chip("data-obgen", v, F.gen === v, n))}</div>`) : ""}
      ${grp(t("o16.inst"), t("o16.multi"), 1, html`<div class="obig">${fieldGroups(F, cats).map(([name, xs]) => html`<div class="r"><span>${name}</span><div class="obwrap">${xs.map((c) => chip("data-obinst", c.id, F.cats.includes(c.id), td(c.name)))}</div></div>`)}</div>
        ${names.length ? html`<p class="obsel">${t("o16.picked")} · <b>${names.join(", ")}</b></p>` : ""}`)}`;
  }
  if (k === "who") {
    return html`${grp(t("v15.target"), t("o16.multi"), 1, html`<div class="obls">${WHO.map(([v, n, sub]) => html`<button type="button" class="${F.who[v] ? "on" : ""}" data-obwho="${v}" aria-pressed="${String(!!F.who[v])}"><i></i><span><b>${n}</b><small>${sub}</small></span></button>`)}</div>`)}
      ${LEVEL_GOALS.filter((g) => F.who[g]).map((g) => grp(t("o16.lv"), WHO_NAME[g], 1, html`<div class="w17ls"><div class="obwrap">${LEVELS[g].map((l) => html`<button type="button" class="obch${F.lv[g].includes(l) ? " on" : ""}" data-oblv="${g}" data-v="${l}" aria-pressed="${String(F.lv[g].includes(l))}">${levelName(g, l)}</button>`)}</div></div>`))}
      ${grp(t("tv.target_age"), "", 1, html`<div class="obwrap obage">${AGES.map(([v, n]) => chip("data-obage", v, F.age.includes(v), html`${n} <small>${AGE_RANGE[v]}</small>`))}</div>`)}`;
  }
  if (k === "edu") {
    const rows = SCHOOLS.slice(0, SLOTS[F.deg] ?? 2).filter(([v]) => v !== "hs" || F.hsOn);
    return html`${grp(t("profile_v14.057"), "", 1, html`<div class="obseg">${DEGREES.map(([v, n]) => chip("data-obdeg", v, F.deg === v, n))}</div>`)}
      ${grp(t("credentials.077"), "", 0, html`<div class="obst">${rows.map(([v, n, ph]) => html`<label${v === "hs" ? raw(' class="hsx"') : ""}><span>${n}</span><input class="obin" data-obsch="${v}" value="${F.sch[v]}" placeholder="${ph}" maxlength="40" autocomplete="off">${v === "hs" ? html`<button type="button" class="obx" data-obhsx aria-label="${t("credentials.020")}">✕</button>` : ""}</label>`)}</div>
        ${F.hsOn ? "" : html`<button type="button" class="obaddw" data-obhsadd>＋ ${t("o16.hs_add")}</button>`}`)}
      ${grp(t("o16.ex_h"), t("o16.ex_sub"), 0, html`<div class="obex">${F.ex.map((x, i) => html`<div class="obrw"><input class="obin" data-obex="${i}" data-k="course" value="${x.course}" placeholder="${t("o16.ph_ex_course")}" maxlength="40" autocomplete="off"><input class="obin" data-obex="${i}" data-k="school" value="${x.school}" placeholder="${t("o16.ph_ex_school")}" maxlength="60" autocomplete="off"><button type="button" class="obx" data-obexx="${i}" aria-label="${t("credentials.020")}">✕</button></div>`)}
        <button type="button" class="obaddw" data-obexadd>＋ ${t("o16.ex_add")}</button></div>`)}`;
  }
  if (k === "car") {
    // 한 칸에 하나씩, 「＋ 추가」로 줄을 늘린다. 두 줄부터 ✕로 뺄 수 있다(12.27)
    const x = (attr, i, n) => (n > 1 ? html`<button type="button" class="obx" ${raw(attr)}="${i}" aria-label="${t("credentials.020")}">✕</button>` : "");
    return html`<div class="obhw"><p class="obhint carhint${hasCareer(F) ? "" : " on"}">${raw(t("o16.car_hint"))}</p></div>
      ${grp(t("o16.aw"), t("o16.aw_sub"), -1, html`<div class="obaw">${F.aw.map((a, i) => html`<div class="r"><input class="obin" data-obaw="${i}" value="${a.title ?? ""}" placeholder="${t("o16.ph_aw")}" maxlength="80" autocomplete="off"><label><input type="checkbox" data-obawi="${i}"${a.intl ? raw(" checked") : ""}>${t("profile_v14.044")}</label>${x("data-obawx", i, F.aw.length)}</div>`)}
        <button type="button" class="obaddw" data-obawadd>＋ ${t("o16.aw_add")}</button></div>`)}
      ${grp(t("profile_v14.065"), t("v17d.perf_sub"), -1, html`<div class="obaw obpf">${F.perf.map((v, i) => html`<div class="r"><input class="obin" data-obpf="${i}" value="${v}" placeholder="${t("o16.ph_perf")}" maxlength="60" autocomplete="off">${x("data-obpfx", i, F.perf.length)}</div>`)}
        <button type="button" class="obaddw" data-obpfadd>＋ ${t("v17d.perf_add")}</button></div>`)}
      ${grp(t("o16.aff"), "", -1, html`<div class="obaw">${F.aff.map((a, i) => html`<div class="r"><input class="obin" data-obaff="${i}" value="${a.school}" placeholder="${t("o16.ph_aff")}" maxlength="60" list="obschl" autocomplete="off"><label><input type="checkbox" data-obaffp="${i}"${a.prof ? raw(" checked") : ""}>${t("o16.prof")}</label>${x("data-obaffx", i, F.aff.length)}</div>`)}
        <datalist id="obschl">${(ctx.schools ?? []).map((s) => html`<option value="${s}"></option>`)}</datalist>
        <p class="obpn">${t("v17d.prof_note")}</p>
        <button type="button" class="obaddw" data-obaffadd>＋ ${t("o16.aff_add")}</button></div>`)}`;
  }
  if (k === "me") {
    return html`${grp(t("join.headline"), "", 1, html`${inp(F, "short", t("o16.ph_short"), HEADLINE_MAX)}<small class="obcnt"><span data-obcnt="short">${F.short.length} / ${HEADLINE_MAX}</span>${t("v17a.chars")}</small>`, "short")}
      ${grp(t("o16.intro"), "", 0, html`<div class="obta"><textarea class="obin" data-obf="intro" placeholder="${t("o16.ph_intro")}" maxlength="1000" rows="4">${F.intro}</textarea><small data-obcnt="intro">${F.intro.length} / 1000</small></div>`, "intro")}
      ${grp(t("tv.intro_video"), "", 0, inp(F, "yt", t("o16.ph_video"), 300), "yt")}
      ${!ctx.landing ? "" : grp(t("ob.landing_title"), "", 0, html`<label class="obck" style="margin:0"><input type="checkbox" data-oblanding${F.landing ? raw(" checked") : ""}><span><b>${t("ob.landing_agree")}</b><small>${t("ob.landing_note")}</small></span></label>`)}`;
  }
  // 확인 · 제출
  return html`${grp(t("ob.s_docs"), t("o16.docs_sub"), 1, html`<div data-obdocs>${ctx.docsHtml ?? ""}</div>`)}
    ${grp(t("o16.pv_title"), "", -1, html`<div data-obpv>${ctx.preview ?? ""}</div>`)}
    <div class="obnote"><b>${t("o16.note_title")}</b></div>
    <label class="obck"><input type="checkbox" data-obagree${F.agree ? raw(" checked") : ""}><span><b>${t("o16.agree")} <i>${t("join.required")}</i></b><small><a href="/terms" target="_blank" rel="noopener">${t("o16.terms")} ›</a> · <a href="/privacy" target="_blank" rel="noopener">${t("o16.privacy")} ›</a></small></span></label>`;
}

/** 7단계 증명 서류 칸: 종류마다 한 줄(누르면 파일 고르기). 올린 서류는 아래에 이름 · 지우기 */
export function docsHtml(F, docs, st = {}) {
  const need = docNeed(F);
  return html`<div class="obdoc">${DOCS.filter(([k]) => need.includes(k)).map(([k, name, hint]) => {
    const mine = docs.filter((d) => d.kind === k);
    const good = mine.filter((d) => d.status !== "rejected");
    const ok = good.length > 0;
    // 올린 파일 이름(제목은 「종류 · 파일명」으로 저장한다)
    const file = (d) => (d.title.startsWith(`${name} · `) ? d.title.slice(name.length + 3) : d.title);
    const single = mine.length === 1 && ok;
    return html`<label class="row${ok ? " on" : ""}" data-obdoc="${k}"><span><b>${name}</b><small>${ok ? t("o16.doc_done", { name: good.length > 1 ? t("o16.doc_more", { name: file(good[0]), n: good.length - 1 }) : file(good[0]) }) : hint}</small></span><em>${ok ? check(16) : `＋ ${t("ob.upload")}`}</em><input type="file" data-kind="${k}" accept="image/*,application/pdf" hidden></label>
      ${mine.map((d) => html`<p class="obdf${single ? " one" : ""}">${d.status === "rejected" ? html`<span class="st r">${st.rejected ?? ""}</span> ` : ""}${single ? "" : file(d)}${d.reviewNote ? html` <small>· ${d.reviewNote}</small>` : ""} <button type="button" class="lnk" data-deldoc="${d.id}">${t("credentials.023")}</button></p>`)}`;
  })}</div>`;
}

// ───────────────────────── 빠진 항목 ─────────────────────────
/** 「다음」을 눌렀을 때 빠진 항목 [칸, 안내] — 시안 12.21 */
export function missing(F, S, ctx = {}) {
  const k = STEPS[S].k;
  const m = [];
  if (k === "base") {
    if (!F.photoId) m.push(["ph", t("ob.need_photo")]);
    if (!F.nm.trim()) m.push(["nm", t("o16.need_name")]);
    if (!F.sex) m.push(["sex", t("ob.need_gender")]);
    if (!byOk(F)) m.push(["by", F.by ? t("o16.need_birth_fmt") : t("o16.need_birth")]);
    if (!telOk(F)) m.push(["tel", F.tel ? t("o16.need_phone_fmt") : t("o16.need_phone")]);
    if (!emOk(F)) m.push(["em", F.em ? t("o16.need_email_fmt") : t("o16.need_email")]);
  }
  if (k === "field" && !F.cats.length) m.push(["inst", t("o16.need_inst")]);
  if (k === "who") {
    if (!WHO.some(([g]) => F.who[g])) m.push(["who", t("o16.need_who")]);
    else if (noLevel(F).length) m.push(["lv", t("v17a.need_lv_each", { goals: noLevel(F).map((g) => t("v17a.quoted", { name: WHO_NAME[g] })).join(" ") })]);
    if (!F.age.length) m.push(["age", t("o16.need_age")]);
  }
  if (k === "edu") {
    if (!F.deg) m.push(["deg", t("ob.need_degree")]);
    if (extras(F).some((x) => !x.school)) m.push(["ex", t("o16.need_ex_school")]);
  }
  if (k === "me") {
    if (!F.short.trim()) m.push(["short", t("v17d.need_short")]);
    else if (F.short.trim().length > HEADLINE_MAX) m.push(["short", t("v17d.short_long", { n: HEADLINE_MAX })]);
    if (F.yt.trim() && !youtubeId(F.yt)) m.push(["yt", t("credentials.072")]);
  }
  if (k === "doc") {
    const docs = ctx.docs ?? [];
    for (const kind of docNeed(F)) if (!docs.some((d) => d.kind === kind && d.status !== "rejected")) m.push([`doc-${kind}`, t("o16.need_doc", { kind: docName(kind) })]);
    if (!F.agree) m.push(["agree", t("o16.need_agree")]);
  }
  return m;
}
export const errBox = (errs) => (errs.length ? html`<div class="oberr" role="alert"><b>${t("o16.err_title")}</b><ul>${errs.map(([, msg]) => html`<li>${msg}</li>`)}</ul></div>` : "");
const ERR_SEL = { ph: ".obphoto .pf", sex: "[data-obsex]", inst: "[data-obinst]", who: "[data-obwho]", lv: ".w17ls:not(:has(.on)) [data-oblv]", age: "[data-obage]", deg: "[data-obdeg]", ex: '[data-obex][data-k="school"]:placeholder-shown', agree: ".obck:last-of-type" };
/** 빠진 칸에 빨간 테두리를 두르고, 첫 칸을 돌려준다(그리로 스크롤) */
export function markErrors(root, errs) {
  let first = null;
  for (const [key] of errs) {
    // 단계(lv)는 대상마다 칸이 따로라 빠진 칸을 모두 표시한다
    for (const el of root.querySelectorAll(key.startsWith("doc-") ? `[data-obdoc="${key.slice(4)}"]` : ERR_SEL[key] ?? `[data-obf="${key}"]`)) {
      const g = el.closest(".obg");
      if (g) g.classList.add("oberrg");
      const target = el.matches("input,textarea,.pf,.obck,[data-obdoc]") ? el : el.closest(".obig") ?? el.closest(".obseg,.obwrap,.obls") ?? el;
      target.classList.add("oberrf");
      first ??= g ?? target;
    }
  }
  return first;
}

// ───────────────────────── 입력 ─────────────────────────
/** 글자 입력 → F. 다시 그리지 않는다(한글 조합이 끊기지 않게) — 글자 수 · 미리보기만 그 자리에서 고친다 */
export function onInput(F, target, root) {
  const done = write(F, target, root);
  // 경력을 하나라도 적는 순간 안내의 깜박임을 멈춘다(지우면 다시 깜박인다)
  if (done) root.querySelector(".carhint")?.classList.toggle("on", !hasCareer(F));
  return done;
}
function write(F, target, root) {
  const k = target.dataset.obf;
  if (k) {
    F[k] = target.value;
    const cnt = root.querySelector(`[data-obcnt="${k}"]`);
    if (cnt) cnt.textContent = `${target.value.length} / ${target.maxLength}`;
    return true;
  }
  if (target.dataset.obsch) return ((F.sch[target.dataset.obsch] = target.value), true);
  // 고쳐 적으면 학생 화면에서 고른 값도 새 글자로 따라간다(뺀 항목이 오타를 고쳤다고 다시 보이지 않게)
  const set = (o, key, id) => {
    const old = id(o);
    o[key] = target.value;
    renameId(F.sh, old, id(o));
    return true;
  };
  const d = target.dataset;
  if (d.obex != null) return set(F.ex[Number(d.obex)], d.k, (x) => `ex:${x.course.trim()}|${x.school.trim()}`);
  if (d.obaw != null) return set(F.aw[Number(d.obaw)], "title", (x) => `aw:${(x.title ?? "").trim()}`);
  if (d.obpf != null) return set(F.perf, Number(d.obpf), (x) => `pf:${x[Number(d.obpf)].trim()}`);
  if (d.obaff != null) return set(F.aff[Number(d.obaff)], "school", (x) => `af:${x.school.trim()}`);
  return false;
}
/** 체크 · 고르기 → F. 다시 그려야 하면 "draw" */
export function onChange(F, target) {
  const d = target.dataset;
  if (d.obawi != null) return ((F.aw[Number(d.obawi)].intl = target.checked), true);
  if ("obagree" in d) return ((F.agree = target.checked), "draw");
  if ("oblanding" in d) return ((F.landing = target.checked), true);
  if (d.obaffp != null) return ((F.aff[Number(d.obaffp)].prof = target.checked), true);
  return false;
}
const toggle = (list, v) => {
  const i = list.indexOf(v);
  if (i > -1) list.splice(i, 1);
  else list.push(v);
};
/**
 * 버튼 → F. 처리했으면 true(다시 그린다), 안내만 띄울 때는 { toast }.
 * ctx.categories: 분야 목록
 */
export function onClick(F, c, ctx = {}) {
  const d = c.dataset;
  if (d.obsex) F.sex = F.sex === d.obsex ? "" : d.obsex;
  else if (d.obbig) F.big = d.obbig;
  else if (d.obgen) F.gen = d.obgen;
  else if (d.obinst) {
    if (!F.cats.includes(d.obinst) && F.cats.length >= 10) return { toast: t("join.max_fields") };
    toggle(F.cats, d.obinst);
  } else if (d.obwho) {
    F.who[d.obwho] = !F.who[d.obwho];
    // 대상을 빼면 그 단계도 같이 뺀다
    if (!F.who[d.obwho] && LEVEL_GOALS.includes(d.obwho)) F.lv[d.obwho] = [];
    autoAge(F);
  } else if (d.oblv) {
    toggle(F.lv[d.oblv], d.v);
    autoAge(F);
  } else if (d.obage) {
    F.ageT = true;
    toggle(F.age, d.obage);
  } else if (d.obdeg) {
    F.deg = F.deg === d.obdeg ? "" : d.obdeg;
    const n = SLOTS[F.deg] ?? 2;
    SCHOOLS.forEach(([k], i) => i >= n && (F.sch[k] = ""));
  } else if ("obhsadd" in d) F.hsOn = true;
  else if ("obhsx" in d) {
    F.hsOn = false;
    F.sch.hs = "";
  } else if ("obexadd" in d) {
    if (F.ex.length >= MAX_EX) return { toast: t("profile_v14.079") };
    F.ex.push({ course: "", school: "" });
  } else if (d.obexx != null) F.ex.splice(Number(d.obexx), 1);
  else if ("obaffadd" in d) {
    if (F.aff.length >= MAX_AFF) return { toast: t("profile_v14.079") };
    F.aff.push({ school: "", prof: false });
  } else if (d.obaffx != null) F.aff.splice(Number(d.obaffx), 1);
  else if ("obawadd" in d) {
    if (F.aw.length >= MAX_AW) return { toast: t("profile_v14.079") };
    F.aw.push({ title: "", intl: false });
  } else if (d.obawx != null) F.aw.splice(Number(d.obawx), 1);
  else if ("obpfadd" in d) {
    if (F.perf.length >= MAX_PERF) return { toast: t("profile_v14.079") };
    F.perf.push("");
  } else if (d.obpfx != null) F.perf.splice(Number(d.obpfx), 1);
  else return false;
  return true;
}
/** 그 단계의 필수 항목을 다 채웠는지(「다음」 버튼 색) */
export const ready = (F, S, ctx) => STEPS[S].k === "car" || missing(F, S, ctx).length === 0;

/** 제목의 | 자리에서 줄을 바꾼다 */
export const br = (s) => raw(String(html`${s}`).replace(/\|/g, "<br>"));

/** 경력을 하나도 안 적고 「다음」을 눌렀을 때(시안 12.21) */
export function careerPopup() {
  const p = document.createElement("div");
  p.id = "ob16pop";
  p.innerHTML = String(html`<div class="bx" role="alertdialog" aria-modal="true" aria-labelledby="ob16popT"><b id="ob16popT">${t("ob.need_career")}</b><p>${raw(t("o16.car_pop"))}</p><small>${t("o16.car_pop_sub")}</small><button type="button" data-x>${t("common.ok")}</button></div>`);
  const onKey = (e) => e.key === "Escape" && close();
  const close = () => (document.removeEventListener("keydown", onKey), p.remove());
  p.addEventListener("click", (e) => (e.target === p || e.target.closest("[data-x]")) && close());
  document.addEventListener("keydown", onKey);
  document.body.append(p);
  p.querySelector("button").focus();
}


let schoolNames = null;
/** 재직 · 출강 학교 자동 완성용 학교 이름(한 번만 받는다) */
export const loadSchools = () => (schoolNames ??= api.schools().then((r) => (r.schools ?? []).map((s) => s.name ?? s).filter((s) => typeof s === "string" && s)).catch(() => []));
