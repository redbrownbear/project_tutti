// 선생님 상세 · 카드 조각(웹 v15 ④ — 가입 항목 그대로 보여 준다). 공개 상세(teacher.js)와 가입 7단계 미리보기(join.js)가 같이 쓴다.
//  - 히어로: 이름(+영문) · 큰 줄 = 한 줄 소개 · 작은 줄 = 분야 · 나이대 · 라벨 최대 4개(가장 높은 학위 학교 먼저)
//  - 선생님 소개: 자기소개 · 이런 학생을 가르쳐요(표) · 가르치는 방식 · 소개 영상
//  - 학력 · 경력: 확인 안내 · 학위 · 학교 · 재직 · 출강 · 입상(국제) · 심사 · 연주 활동 · 소속사
import { LEVELS, TYPES, levelName, levelValues } from "../onboarding.js";
import { html, raw } from "../shared/ui.js";
import { t, td } from "../shared/i18n.js";
import { youtubeId } from "./credentials.js";

export const AGE_NAMES = { kid: t("profile_v14.004"), ele: t("profile_v14.005"), teen: t("profile_v14.006"), univ: t("profile_v14.007"), adult: t("profile_v14.008"), senior: t("profile_v14.009") };
const DEGREE = { hs: t("degree.hs"), un: t("degree.un"), ms: t("degree.ms"), dr: t("degree.dr") };
const ROLE = { full: t("role.full"), assoc: t("role.assoc"), adjunct: t("role.adjunct"), lecturer: t("role.lecturer"), arts_school: t("role.arts_school") };
const DEG_ORDER = { hs: 0, un: 1, ms: 2, dr: 3 };

/** 출생연도 → "40대"(공개 화면은 서버가 계산한 ageBand를 쓴다) */
export function ageBandOf(birthYear) {
  if (!birthYear) return null;
  const age = new Date().getFullYear() - Number(birthYear);
  return t("tv.age_band", { n: Math.max(10, Math.floor(age / 10) * 10) });
}

/** 가장 높은 학위의 학교 { school, level } */
export function topEducation(tc) {
  const edu = [...(tc.career?.education ?? [])].sort((a, b) => DEG_ORDER[b.level] - DEG_ORDER[a.level]);
  return edu[0] ?? null;
}

export function isProf(tc) {
  const c = tc.career ?? {};
  return tc.professorType === "professor" || (c.teaching ?? []).some((x) => x.role === "full" || x.role === "assoc");
}

/** 선생님 찾기 카드의 주요 스펙(최대 3개): 재직 · 출강 / 가장 센 입상 · 경력(국제 먼저) / 최종 학력 */
export function specLines(tc) {
  const c = tc.career ?? {};
  const out = [];
  const teach = (c.teaching ?? [])[0];
  if (teach) out.push(`${teach.school} ${ROLE[teach.role] ?? ""}`.trim());
  const awards = [...(c.awards ?? [])].sort((a, b) => Number(!!b.intl) - Number(!!a.intl));
  const big = awards[0]?.title ?? (c.judging ?? [])[0] ?? (c.performing ?? [])[0];
  if (big) out.push(big);
  const top = topEducation(tc);
  if (top) out.push(`${top.school} ${DEGREE[top.level] ?? ""}`.trim());
  return out.slice(0, 3);
}

/** 카드 스펙 줄: 항목 사이에서만 줄이 바뀐다 */
export function specHtml(tc) {
  const xs = specLines(tc);
  return xs.length ? html`<small class="spc3">${raw(xs.map((x) => String(html`<span>${x}</span>`)).join(" "))}</small>` : "";
}

/** 히어로 라벨(최대 4개): 가장 높은 학위 학교 → 교수 → 연주자 → 심사 → 전문 분야 */
export function heroChips(tc) {
  const c = tc.career ?? {};
  const top = topEducation(tc);
  const chips = [];
  if (top && top.level !== "hs") chips.push(`${top.school} ${DEGREE[top.level]}`);
  if (isProf(tc)) chips.push(t("teacher.chip_professor"));
  if ((c.performing ?? []).length) chips.push(t("filter.career_performer"));
  if ((c.judging ?? []).length) chips.push(t("teacher.chip_judge"));
  for (const sp of tc.specialties ?? []) chips.push(`#${td(sp)}`);
  return chips.length ? html`<p class="chips" style="margin-top:10px">${chips.slice(0, 4).map((x) => html`<span class="chip">${x}</span>`)}</p>` : "";
}

/** 히어로 작은 줄: 분야 · 나이대(성별 · 지역은 보이지 않는다) */
export function heroSub(tc, ageBand) {
  return [(tc.categories ?? []).map((c) => td(c.name)).join(" · "), ageBand].filter(Boolean).join(" · ");
}

/** 이런 학생을 가르쳐요: 레슨 대상 · 잘 가르치는 단계 · 수업하는 나이 */
export function targetTable(tc) {
  const goals = tc.lessonGoals ?? [];
  const levels = tc.lessonLevels ?? {};
  const lv = TYPES.filter(([k]) => goals.includes(k)).flatMap(([k]) => levelValues(k, levels[k]).filter((l) => LEVELS[k].includes(l)).map((l) => levelName(k, l)));
  const rows = [
    [t("tv.target_type"), TYPES.filter(([k]) => goals.includes(k)).map(([, n]) => n).join(" · ")],
    [t("tv.target_level"), lv.join(" · ")],
    [t("tv.target_age"), (tc.teachAges ?? []).map((a) => AGE_NAMES[a] ?? a).join(" · ")],
  ].filter(([, v]) => v);
  return rows.length ? html`<h6>${t("tv.teaches")}</h6><dl class="kv tvt">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : "";
}

/** 소개 영상(유튜브) */
export function introVideo(media) {
  const m = (media ?? []).find((x) => youtubeId(x.url));
  if (!m) return "";
  return html`<h6>${t("tv.intro_video")}</h6><div style="position:relative;aspect-ratio:16/9;background:#000;border-radius:10px;overflow:hidden"><iframe src="https://www.youtube-nocookie.com/embed/${youtubeId(m.url)}" title="${m.title ?? t("tv.intro_video")}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div>`;
}

/** 선생님 소개 칸 본문 */
export function aboutHtml(tc, media) {
  const bio = (tc.bio ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return html`${bio.length ? html`<div class="abt x">${bio.map((p) => html`<p style="white-space:pre-line">${p}</p>`)}</div>` : html`<p class="sub">${t("teacher.no_bio")}</p>`}
    ${targetTable(tc)}
    ${tc.teachingStyle ? html`<h6>${t("tv.style")}</h6><p style="white-space:pre-line">${tc.teachingStyle}</p>` : ""}
    ${introVideo(media)}`;
}

/** 학력 · 경력 칸 본문. creds = 공개 경력(학교 · 확인 여부) — 없으면 프로필 값만 */
export function careerHtml(tc, creds = null) {
  const c = tc.career ?? {};
  const edu = [...(c.education ?? [])].sort((a, b) => DEG_ORDER[b.level] - DEG_ORDER[a.level]);
  const rows = [];
  if (edu.length) rows.push([t("teacher.education"), edu.map((e) => html`<div>${e.school}${e.major ? ` · ${e.major}` : ""} <small class="note">${DEGREE[e.level]}${e.status === "enrolled" ? ` ${t("teacher.enrolled")}` : e.status === "completed" ? ` ${t("teacher.completed_course")}` : ""}</small></div>`)]);
  const alumni = (creds?.schools ?? []).filter((s) => s.relation === "alumni");
  if (alumni.length) rows.push([t("home.row_school"), alumni.map((s) => html`<div>${s.name}${s.detail ? html` <small class="note">${s.detail}</small>` : ""}</div>`)]);
  const teaching = [...(c.teaching ?? []).map((x) => [x.school, ROLE[x.role] ?? ""]), ...(creds?.schools ?? []).filter((s) => s.relation === "teaching").map((s) => [s.name, s.detail ?? ""])];
  if (teaching.length) rows.push([t("tv.teaching"), teaching.map(([s, r]) => html`<div>${s} <small class="note">${r}</small></div>`)]);
  if ((c.awards ?? []).length) rows.push([t("home.row_awards"), c.awards.map((x) => html`<div>${x.title}${x.year ? html` <small class="note">${x.year}</small>` : ""}${x.intl ? html` <span class="st k">${t("teacher.intl")}</span>` : ""}</div>`)]);
  if ((c.judging ?? []).length) rows.push([t("teacher.judging"), c.judging.map((x) => html`<div>${x}</div>`)]);
  if ((c.performing ?? []).length) rows.push([t("teacher.performing"), c.performing.map((x) => html`<div>${x}</div>`)]);
  if (c.management) rows.push([t("tv.agency"), c.management]);
  const verified = creds ? creds.verified : tc.verified;
  return html`${verified ? html`<p class="tvok">✓ ${t("tv.verified")}</p>` : ""}
    ${isProf(tc) ? html`<p style="margin-bottom:10px"><span class="chip">${t("teacher.chip_professor")}</span></p>` : ""}
    ${rows.length ? html`<dl class="kv tvt">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : html`<p class="sub">${t("credentials.080")}</p>`}`;
}
