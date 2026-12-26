// 선생님 가입 7단계의 칸(시안 web v16 · 12.21 수정분 그대로) — 가입(join.js)과 선생님 마이페이지 「수정」 팝업이 같이 쓴다.
//  1 기본 정보(사진 · 이름 · 성별 · 출생연도 · 연락처)  2 가르치는 분야(큰 분류 · 장르 · 계열별 악기 · 파트)
//  3 가르치는 학생(대상 · 잘 가르치는 단계 · 수업하는 나이)  4 학력(최종 학위 · 출신 학교 · 고등학교 추가)
//  5 경력 · 수상(재직 · 출강 학교 교수/그 외 직위 · 입상 · 연주 활동 — 셋 중 하나 이상)
//  6 내 소개(한 줄 소개 · 대표 경력 한 줄 · 전문 분야 · 자기소개 · 가르치는 방식 한 칸 · 소개 영상)  7 확인 · 제출(증명 서류 · 미리보기 · 동의)
// 값은 F 한 곳에 두고, 누를 때마다 그 단계를 다시 그린다. 서버로는 profileBody(F)를 보낸다(값 검사는 서버가 다시 한다 — experts/profileFields.ts).
// 선택지(분야 · 직위 · 전문 분야 · 단계 · 나이)는 서버 값 그대로 쓴다. 계열(건반 · 현악 …)은 화면에서 묶어 보여 주기만 한다.
import { api } from "../api.js";
import { LEVELS, instGroups, levelName } from "../onboarding.js";
import { t, td } from "../shared/i18n.js";
import { html, raw } from "../shared/ui.js";
import { PHOTO_ACCEPT } from "../upload.js";
import { youtubeId } from "./credentials.js";

export const STEPS = [
  { k: "base", n: t("ob.s_basic"), q: t("o16.q_base"), d: t("o16.d_base"), m: 1 },
  { k: "field", n: t("join.s_field"), q: t("o16.q_field"), d: t("o16.d_field"), m: 1 },
  { k: "who", n: t("v15.target"), q: t("o16.q_who"), d: t("o16.d_who"), m: 1 },
  { k: "edu", n: t("teacher.education"), q: t("o16.q_edu"), d: t("o16.d_edu"), m: 1 },
  { k: "car", n: t("join.s_career"), q: t("o16.q_car"), d: t("o16.d_car"), m: 2 },
  { k: "me", n: t("ob.s_intro"), q: t("o16.q_me"), d: t("o16.d_me"), m: 2 },
  { k: "doc", n: t("o16.s_submit"), q: t("o16.q_doc"), d: t("o16.d_doc"), m: 1 },
];
const GENRES = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]];
const WHO = [
  ["major", t("o16.who_major"), t("o16.who_major_sub")],
  ["hobby", t("goal.hobby"), t("o16.who_hobby_sub")],
  ["hadv", t("goal.hadv"), t("o16.who_hadv_sub")],
];
export const WHO_NAME = Object.fromEntries(WHO.map(([k, n]) => [k, n]));
// 「특히 잘 가르치는 단계」는 전공 · 취미 초보를 고르면 그 대상마다 하나 이상 고른다(웹 v17). 취미 심화는 단계가 없고, 예전에 저장된 값만 그대로 둔다
const LEVEL_GOALS = ["major", "hobby"];
// 학생 나이를 아직 안 골랐으면 고른 단계에 맞춰 미리 골라 둔다(웹 v17). 손대면 그대로 둔다
const LEVEL_AGES = { "예중 · 예고 입시": ["ele", "teen"], "음대 입시": ["teen"], "음대생 · 졸업 연주": ["univ"], "콩쿠르 · 유학": ["teen", "univ"] };
function autoAge(F) {
  if (F.ageT) return;
  const picked = new Set(LEVEL_GOALS.filter((g) => F.who[g]).flatMap((g) => F.lv[g]).flatMap((l) => LEVEL_AGES[l] ?? []));
  if (F.who.hobby || F.who.hadv) picked.add("adult");
  if (F.who.major && !picked.size) picked.add("teen");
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
const ROLE = { full: t("role.full"), assoc: t("role.assoc"), adjunct: t("role.adjunct"), lecturer: t("role.lecturer"), arts_school: t("role.arts_school") };
// 교수 / 그 외 직위(시안 12.21) — 직위 값은 서버가 받는 다섯 가지 그대로
const ROLE_GROUP = { p: ["full", "assoc"], o: ["adjunct", "lecturer", "arts_school"] };
// 전문 분야: 값은 서버 그대로(한국어), 순서는 시안
export const SPECS = ["입시", "콩쿠르", "유학 준비", "무대 · 오디션", "기초", "테크닉", "음악 해석", "초견", "반주", "앙상블", "취미 · 성인", "이론 · 화성"];
const SPEC_LABEL = { "입시": t("profile_v14.025"), "콩쿠르": t("profile_v14.026"), "기초": t("profile_v14.027"), "테크닉": t("profile_v14.028"), "음악 해석": t("profile_v14.029"), "초견": t("profile_v14.030"), "이론 · 화성": t("profile_v14.031"), "앙상블": t("profile_v14.032"), "반주": t("profile_v14.033"), "무대 · 오디션": t("profile_v14.034"), "유학 준비": t("profile_v14.035"), "취미 · 성인": t("profile_v14.036") };
export const specName = (s) => SPEC_LABEL[s] ?? td(s);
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
  const perf = (c.performing ?? []).join(", ");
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
    lv: { major: [...(lv.major ?? [])], hobby: [...(lv.hobby ?? [])], hadv: [...(lv.hadv ?? [])] },
    age: [...(p.teachAges ?? [])],
    ageT: !!p.teachAges?.length,
    deg,
    hsOn: !!edu.hs?.school,
    sch: { hs: edu.hs?.school ?? "", un: edu.un?.school ?? "", ms: edu.ms?.school ?? "", dr: edu.dr?.school ?? "" },
    eduRest: edu,
    aff: (c.teaching ?? []).map((x) => ({ school: x.school, role: x.role })),
    affS: "",
    affR: "",
    affT: "",
    aw: (c.awards ?? []).length ? c.awards.map((a) => ({ ...a })) : [{ title: "", intl: false }],
    judging: [...(c.judging ?? [])],
    perf,
    perf0: perf,
    perfList: [...(c.performing ?? [])],
    mgmt: c.management ?? "",
    short: p.headline ?? "",
    ap: p.careerLine ?? "",
    tags: [...(p.specialties ?? [])],
    // 자기소개 · 가르치는 방식은 한 칸(시안 12.21). 예전에 따로 적은 가르치는 방식은 뒤에 이어 붙인다
    intro: [p.bio, p.teachingStyle].map((x) => String(x ?? "").trim()).filter(Boolean).join("\n"),
    yt: video ?? "",
    landing: p.landingPhoto === true,
    agree: false,
  };
}

const awards = (F) => F.aw.filter((a) => a.title && a.title.trim());
/** 경력 3가지(재직 · 출강 학교 / 입상 경력 / 연주 활동 · 소속) 중 하나 이상 */
export const hasCareer = (F) => !!(F.aff.length || awards(F).length || F.perf.trim());
/** 올려야 하는 증명 서류: 학력은 늘, 경력 · 수상은 적은 사람만 */
export function docNeed(F) {
  const kinds = ["education"];
  if (F.aff.length || F.perf.trim() || F.judging.length) kinds.push("employment");
  if (awards(F).length) kinds.push("award");
  return kinds;
}
/** 학교를 적고 직위까지 골랐는데 「출강 학교 추가」를 안 눌렀으면 대신 넣는다 */
export function commitPending(F) {
  const school = F.affS.trim();
  if (!school || !F.affR) return;
  const role = ROLE_GROUP[F.affR].includes(F.affT) ? F.affT : ROLE_GROUP[F.affR][0];
  if (F.aff.length < 8) F.aff.push({ school: school.slice(0, 60), role });
  F.affS = "";
  F.affR = "";
  F.affT = "";
}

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
  const perf = F.perf.trim();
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
      teaching: F.aff.map((a) => ({ school: a.school, role: a.role })),
      awards: awards(F).map((a) => ({ title: a.title.trim(), ...(a.year ? { year: a.year } : {}), ...(a.intl ? { intl: true } : {}) })),
      judging: F.judging,
      performing: perf ? (perf === F.perf0 ? F.perfList : [perf.slice(0, 80)]) : [],
      management: F.mgmt.trim() || null,
    },
    careerLine: F.ap.trim() || null,
    specialties: [...F.tags],
    headline: F.short.trim(),
    bio: F.intro.trim(),
    teachingStyle: null,
    landingPhoto: F.landing,
  };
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
export const lab = (title, sub = "", need = -1) =>
  html`<div class="oblab"><b>${title}${need === 1 ? html` <i class="obrq">${t("join.required")}</i>` : need === 0 ? html` <i class="obop">${t("join.optional")}</i>` : ""}</b>${sub ? html`<small>${sub}</small>` : ""}</div>`;
export const grp = (title, sub, need, body, attrs = "") => html`<section class="obg"${raw(attrs)}>${lab(title, sub, need)}${body}</section>`;

function fieldGroups(F, categories) {
  const kids = categories.filter((c) => c.parentId === F.big);
  // 장르가 없는 큰 분류(체육 등)는 한 줄로
  if (!kids.some((c) => c.genre)) return [["", kids.length ? kids : categories.filter((c) => c.id === F.big)]];
  return instGroups(kids, F.gen);
}

/**
 * 그 단계의 칸.
 * ctx: { categories, docs(올린 서류), docsHtml(7단계 서류 칸), preview(7단계 미리보기), extra(7단계 덧붙일 칸), invite(초대코드 칸 html) }
 */
export function stepBody(F, S, ctx = {}) {
  const k = STEPS[S].k;
  if (k === "base") {
    return html`${grp(t("ob.photo"), t("ob.photo_hint"), 1, html`<div class="obphoto"><label class="pf">${F.photoUrl ? html`<img src="${F.photoUrl}" alt="">` : html`<span>＋</span>`}<input type="file" data-obphoto accept="${PHOTO_ACCEPT}" hidden></label>
        <div><p data-obphm>${t("o16.photo_use")}</p><label class="lnk">${F.photoUrl || F.photoId ? t("o16.photo_change") : t("o16.photo_up")}<input type="file" data-obphoto accept="${PHOTO_ACCEPT}" hidden></label></div></div>`)}
      ${grp(t("join.name"), "", 1, html`${inp(F, "nm", t("o16.ph_name"), 20)}${inp(F, "en", t("o16.ph_en"), 40)}`)}
      <div class="obrow2">${grp(t("credentials.032"), t("o16.sex_sub"), 1, html`<div class="obseg">${[["female", t("credentials.034")], ["male", t("credentials.035")]].map(([v, n]) => chip("data-obsex", v, F.sex === v, n))}</div>`)}
        ${grp(t("o16.birth"), t("o16.birth_sub"), 1, inp(F, "by", t("o16.ph_birth"), 4, "tel"))}</div>
      ${grp(t("ob.contact"), t("ob.contact_hidden"), 1, html`<div class="w15ct"><label><span>${t("o16.phone")}</span>${inp(F, "tel", t("o16.ph_phone"), 13, "tel")}</label><label><span>${t("ob.email")}</span>${inp(F, "em", t("o16.ph_email"), 60, "email")}</label></div>
        <p class="w15cn">${t("o16.contact_why")}</p>`)}
      ${ctx.invite ?? ""}
      <p class="obhint">${t("o16.anon_hint", { my: t("hd.mypage") })}</p>`;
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
    const lvGoals = LEVEL_GOALS.filter((g) => F.who[g]);
    return html`${grp(t("v15.target"), t("o16.multi"), 1, html`<div class="obls">${WHO.map(([v, n, sub]) => html`<button type="button" class="${F.who[v] ? "on" : ""}" data-obwho="${v}" aria-pressed="${!!F.who[v]}"><i></i><span><b>${n}</b><small>${sub}</small></span></button>`)}</div>`)}
      ${lvGoals.length ? grp(t("o16.lv"), t("o16.lv_sub"), 1, html`${lvGoals.map((g) => html`<div class="w17ls">${lvGoals.length > 1 ? html`<small>${WHO_NAME[g]}</small>` : ""}<div class="obwrap">${LEVELS[g].map((l) => html`<button type="button" class="obch${F.lv[g].includes(l) ? " on" : ""}" data-oblv="${g}" data-v="${l}" aria-pressed="${F.lv[g].includes(l)}">${levelName(g, l)}</button>`)}</div></div>`)}`) : ""}
      ${grp(t("tv.target_age"), F.ageT || !F.age.length ? t("v17a.age_sub") : t("v17a.age_auto"), 1, html`<div class="obwrap">${AGES.map(([v, n]) => chip("data-obage", v, F.age.includes(v), html`${n} <small>${AGE_RANGE[v]}</small>`))}</div>`)}`;
  }
  if (k === "edu") {
    const rows = SCHOOLS.slice(0, SLOTS[F.deg] ?? 2).filter(([v]) => v !== "hs" || F.hsOn);
    return html`${grp(t("profile_v14.057"), "", 1, html`<div class="obseg">${DEGREES.map(([v, n]) => chip("data-obdeg", v, F.deg === v, n))}</div>`)}
      ${grp(t("credentials.077"), F.deg ? t("o16.sch_sub") : t("o16.sch_sub_none"), 0, html`<div class="obst">${rows.map(([v, n, ph]) => html`<label${v === "hs" ? raw(' class="hsx"') : ""}><span>${n}</span><input class="obin" data-obsch="${v}" value="${F.sch[v]}" placeholder="${ph}" maxlength="40" autocomplete="off">${v === "hs" ? html`<button type="button" class="obx" data-obhsx aria-label="${t("credentials.020")}">✕</button>` : ""}</label>`)}</div>
        ${F.hsOn ? "" : html`<button type="button" class="obaddw" data-obhsadd>＋ ${t("o16.hs_add")}</button>`}`)}`;
  }
  if (k === "car") {
    return html`<p class="obhint carhint${hasCareer(F) ? "" : " on"}">${raw(t("o16.car_hint"))}</p>
      ${grp(t("o16.aff"), t("o16.aff_sub"), -1, html`<div class="obaff">${F.aff.map((a, i) => html`<span class="it"><b>${a.school}</b><em>${ROLE[a.role] ?? a.role}</em><button type="button" data-obaffx="${i}" aria-label="${t("credentials.020")}">✕</button></span>`)}
        <input class="obin" data-obf="affS" value="${F.affS}" placeholder="${t("o16.ph_aff")}" maxlength="60" list="obschl" autocomplete="off"><datalist id="obschl">${(ctx.schools ?? []).map((s) => html`<option value="${s}"></option>`)}</datalist>
        <div class="obseg2"><button type="button" class="obch${F.affR === "p" ? " on" : ""}" data-obaffr="p">${t("o16.prof")}</button><button type="button" class="obch${F.affR === "o" ? " on" : ""}" data-obaffr="o">${t("o16.other_role")}</button></div>
        ${F.affR ? html`<select class="obin" data-obf="affT" aria-label="${t("o16.role")}">${ROLE_GROUP[F.affR].map((r) => html`<option value="${r}"${F.affT === r ? raw(" selected") : ""}>${ROLE[r]}</option>`)}</select>` : ""}
        <button type="button" class="obaddw" data-obaffadd>＋ ${t("o16.aff_add")}</button></div>`)}
      ${grp(t("o16.aw"), t("o16.aw_sub"), -1, html`<div class="obaw">${F.aw.map((a, i) => html`<div class="r"><input class="obin" data-obaw="${i}" value="${a.title ?? ""}" placeholder="${t("o16.ph_aw")}" maxlength="80" autocomplete="off"><label><input type="checkbox" data-obawi="${i}"${a.intl ? raw(" checked") : ""}>${t("profile_v14.044")}</label></div>`)}
        <button type="button" class="lnk" data-obawadd>＋ ${t("o16.aw_add")}</button></div>`)}
      ${grp(t("profile_v14.065"), "", -1, html`${inp(F, "perf", t("o16.ph_perf"), 60)}${inp(F, "mgmt", t("o16.ph_mgmt"), 40)}`)}`;
  }
  if (k === "me") {
    return html`${grp(t("join.headline"), t("o16.short_sub"), 0, html`${inp(F, "short", t("o16.ph_short"), 40)}<small class="obcnt" data-obcnt="short">${F.short.length} / 40</small>`)}
      ${grp(t("profile_v14.070"), t("o16.ap_sub"), 1, html`${inp(F, "ap", t("o16.ph_ap"), 16)}<p class="obpre">${t("o16.preview")} · <b data-obpn>${t("o16.pre_name", { name: F.nm || t("join.name") })}</b> <span data-obpa>(${F.ap || t("o16.ph_ap_plain")})</span></p>`)}
      ${grp(t("profile_v14.073"), t("o16.tags_sub"), 1, html`<div class="obwrap">${SPECS.map((s) => chip("data-obtag", s, F.tags.includes(s), specName(s), !F.tags.includes(s) && F.tags.length >= 5))}</div>`)}
      ${grp(t("o16.intro"), t("o16.intro_sub"), 0, html`<div class="obta"><textarea class="obin" data-obf="intro" placeholder="${t("o16.ph_intro")}" maxlength="1000" rows="4">${F.intro}</textarea><small data-obcnt="intro">${F.intro.length} / 1000</small></div>`)}
      ${grp(t("tv.intro_video"), t("o16.video_sub"), 0, inp(F, "yt", t("o16.ph_video"), 300))}
      ${ctx.landing === false ? "" : grp(t("ob.landing_title"), "", 0, html`<label class="obck" style="margin:0"><input type="checkbox" data-oblanding${F.landing ? raw(" checked") : ""}><span><b>${t("ob.landing_agree")}</b><small>${t("ob.landing_note")}</small></span></label>`)}`;
  }
  // 확인 · 제출
  return html`${grp(t("ob.s_docs"), t("o16.docs_sub"), 1, html`<div data-obdocs>${ctx.docsHtml ?? ""}</div>`)}
    ${grp(t("o16.pv_title"), t("o16.pv_sub"), -1, html`<div data-obpv>${ctx.preview ?? ""}</div>`)}
    <div class="obnote"><b>${t("o16.note_title")}</b><p>${t("o16.note_body", { menu: t("nav.pro_services") })}</p></div>
    ${ctx.extra ?? ""}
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
  if (k === "edu" && !F.deg) m.push(["deg", t("ob.need_degree")]);
  if (k === "me") {
    if (!F.ap.trim()) m.push(["ap", t("ob.need_line")]);
    if (!F.tags.length) m.push(["tags", t("o16.need_tags")]);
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
const ERR_SEL = { ph: ".obphoto .pf", sex: "[data-obsex]", inst: "[data-obinst]", who: "[data-obwho]", lv: ".w17ls:not(:has(.on)) [data-oblv]", age: "[data-obage]", deg: "[data-obdeg]", tags: "[data-obtag]", agree: ".obck:last-of-type" };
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
    if (k === "ap") root.querySelector("[data-obpa]").textContent = `(${F.ap || t("o16.ph_ap_plain")})`;
    return true;
  }
  if (target.dataset.obsch) return ((F.sch[target.dataset.obsch] = target.value), true);
  if (target.dataset.obaw != null) return ((F.aw[Number(target.dataset.obaw)].title = target.value), true);
  return false;
}
/** 체크 · 고르기 → F. 다시 그려야 하면 "draw" */
export function onChange(F, target) {
  const d = target.dataset;
  if (d.obawi != null) return ((F.aw[Number(d.obawi)].intl = target.checked), true);
  if ("obagree" in d) return ((F.agree = target.checked), "draw");
  if ("oblanding" in d) return ((F.landing = target.checked), true);
  if (d.obf === "affT") return ((F.affT = target.value), true);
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
    if (!F.who[d.obwho]) F.lv[d.obwho] = [];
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
  } else if (d.obaffr) {
    F.affR = F.affR === d.obaffr ? "" : d.obaffr;
    F.affT = F.affR ? ROLE_GROUP[F.affR][0] : "";
  } else if ("obaffadd" in d) {
    if (!F.affS.trim()) return { toast: t("o16.need_school") };
    if (!F.affR) return { toast: t("o16.need_role") };
    if (F.aff.length >= 8) return { toast: t("profile_v14.079") };
    commitPending(F);
  } else if (d.obaffx != null) F.aff.splice(Number(d.obaffx), 1);
  else if ("obawadd" in d) {
    if (F.aw.length >= 20) return { toast: t("profile_v14.079") };
    F.aw.push({ title: "", intl: false });
  } else if (d.obtag) {
    if (!F.tags.includes(d.obtag) && F.tags.length >= 5) return { toast: t("profile_v14.078") };
    toggle(F.tags, d.obtag);
  } else return false;
  return true;
}
/** 그 단계의 필수 항목을 다 채웠는지(「다음」 버튼 색) */
export const ready = (F, S, ctx) => (STEPS[S].k === "car" ? hasCareer(F) : missing(F, S, ctx).length === 0);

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
