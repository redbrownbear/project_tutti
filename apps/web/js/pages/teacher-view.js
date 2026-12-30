// 선생님 상세 · 카드 조각(웹 v15 ④ — 가입 항목 그대로 보여 준다). 공개 상세(teacher.js)와 가입 7단계 미리보기(join.js)가 같이 쓴다.
//  - 히어로(웹 v16): 이름 · 큰 줄 = 한 줄 소개 · 작은 줄 = 장르 악기 · 나이대 · 라벨 최대 4개(재직 · 학위 학교 · 심사)
//  - 선생님 소개: 자기소개 · 이런 학생을 가르쳐요(표 + 알약) · 가르치는 방식(칸) · 소개 영상(카드)
//  - 학력 · 경력: 확인 안내 · 최종 학위 · 출신 학교 · 재직 · 출강 · 입상(국제) · 심사 · 연주 활동 · 소속
import { teachRole } from "../labels.js";
import { LEVELS, TYPES, levelName, levelValues } from "../onboarding.js";
import { html } from "../shared/ui.js";
import { t, td } from "../shared/i18n.js";
import { youtubeId } from "./credentials.js";

export const AGE_NAMES = { kid: t("profile_v14.004"), ele: t("profile_v14.005"), teen: t("profile_v14.006"), univ: t("profile_v14.007"), adult: t("profile_v14.008"), senior: t("profile_v14.009") };
const DEGREE = { hs: t("degree.hs"), un: t("degree.un"), ms: t("degree.ms"), dr: t("degree.dr") };
const DEG_ORDER = { hs: 0, un: 1, ms: 2, dr: 3 };
// 학력 · 경력 표에 쓰는 긴 이름(프로필 입력 화면과 같은 말)
const DEGREE_FULL = { hs: t("profile_v14.013"), un: t("v16.deg_un"), ms: t("v16.deg_ms"), dr: t("profile_v14.016") };
const GENRE = { classical: t("genre.classical"), popular: t("genre.popular"), gugak: t("genre.gugak") };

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

const SAID = /학사|석사|박사|졸업|수료|최고연주자/;
/** 경력 하나를 화면 한 줄로(서버 cardItems · heroItems, 미리보기의 student-view.js). 서버 studentView.ts shownText와 같은 말 */
export function itemText(x) {
  if (x.k === "af") return `${x.school} ${teachRole(x.role)}`;
  if (x.k !== "ed") return x.text;
  if ("course" in x) return [x.school, x.course].filter(Boolean).join(" ");
  if (SAID.test(x.school)) return x.school;
  const end = x.status === "enrolled" ? t("teacher.enrolled") : x.status === "completed" ? t("teacher.completed_course") : { hs: t("sh.grad"), un: t("sh.grad"), ms: DEGREE.ms, dr: "" }[x.level];
  return `${x.school} ${end ?? ""}`.trim();
}

/** 선생님 찾기 카드의 주요 스펙(최대 3개): 선생님이 고른 것(서버 cardItems). 없으면 재직 · 출강 / 가장 센 입상 · 경력(국제 먼저) / 최종 학력 */
export function specLines(tc) {
  if (tc.cardItems) return tc.cardItems.map(itemText);
  const c = tc.career ?? {};
  const out = [];
  const teach = (c.teaching ?? [])[0];
  if (teach) out.push(`${teach.school} ${teachRole(teach.role)}`);
  const awards = [...(c.awards ?? [])].sort((a, b) => Number(!!b.intl) - Number(!!a.intl));
  const big = awards[0]?.title ?? (c.judging ?? [])[0] ?? (c.performing ?? [])[0];
  if (big) out.push(big);
  const top = topEducation(tc);
  if (top) out.push(`${top.school} ${DEGREE[top.level] ?? ""}`.trim());
  return out.slice(0, 3);
}

/** 히어로 라벨(최대 4개): 선생님이 고른 것(서버 heroItems). 없으면 재직 · 출강 한 곳 → 높은 학위 학교 둘 → 심사(없으면 가장 센 입상) */
export function heroChips(tc) {
  if (tc.heroItems) return tc.heroItems.length ? html`<div class="crd">${tc.heroItems.map((x) => html`<span>${itemText(x)}</span>`)}</div>` : "";
  const c = tc.career ?? {};
  const chips = [];
  const teach = (c.teaching ?? [])[0];
  if (teach) chips.push(`${teach.school} ${teachRole(teach.role)}`);
  const edu = [...(c.education ?? [])].filter((e) => e.level !== "hs").sort((a, b) => DEG_ORDER[b.level] - DEG_ORDER[a.level]);
  for (const e of edu.slice(0, 2).reverse()) chips.push(`${e.school} ${DEGREE[e.level] ?? ""}`.trim());
  const awards = [...(c.awards ?? [])].sort((a, b) => Number(!!b.intl) - Number(!!a.intl));
  const extra = (c.judging ?? [])[0] ?? awards[0]?.title;
  if (extra) chips.push(extra);
  return chips.length ? html`<div class="crd">${chips.slice(0, 4).map((x) => html`<span>${x}</span>`)}</div>` : "";
}

/** 히어로 작은 줄: 장르 악기 · 나이대(성별 · 지역은 보이지 않는다) */
export function heroSub(tc, ageBand) {
  const cats = tc.categories ?? [];
  const genre = GENRE[cats[0]?.genre] ?? "";
  return [[genre, cats.map((c) => td(c.name)).join(" · ")].filter(Boolean).join(" "), ageBand].filter(Boolean).join(" · ");
}

/** 이런 학생을 가르쳐요: 레슨 대상 · 잘 가르치는 단계(취미 초보만) · 학생 나이 */
export function targetTable(tc) {
  const goals = tc.lessonGoals ?? [];
  const lv = goals.includes("hobby") ? levelValues("hobby", (tc.lessonLevels ?? {}).hobby).filter((l) => LEVELS.hobby.includes(l)).map((l) => levelName("hobby", l)) : [];
  const rows = [
    [t("tv.target_type"), TYPES.filter(([k]) => goals.includes(k)).map(([, n]) => n)],
    [t("tv.target_level"), lv],
    [t("tv.target_age"), (tc.teachAges ?? []).map((a) => AGE_NAMES[a] ?? a)],
  ].filter(([, v]) => v.length);
  return rows.length ? html`<h6>${t("tv.teaches")}</h6><dl class="w15dl sm">${rows.map(([k, v]) => html`<dt>${k}</dt><dd><div class="w15ch">${v.map((x) => html`<span>${x}</span>`)}</div></dd>`)}</dl>` : "";
}

/** 소개 영상(유튜브): 시안처럼 카드 한 줄로 두고, 누르면 그 자리에서 재생한다(teacher.js · join.js가 data-yt를 연다) */
export function introVideo(media, name = "") {
  const m = (media ?? []).find((x) => youtubeId(x.url));
  if (!m) return "";
  return html`<h6>${t("tv.intro_video")}</h6><button type="button" class="w15yt" data-yt="${youtubeId(m.url)}"><span class="pl">▶</span><span><b>${m.title || (name ? t("v16.tp_video_of", { name }) : t("tv.intro_video"))}</b><small>${m.url}</small></span></button>`;
}

/** 소개 영상 카드(data-yt)를 누르면 그 자리에서 플레이어로 바꾼다 */
export function bindIntroVideo(root) {
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-yt]");
    if (!b) return;
    const box = document.createElement("div");
    box.className = "w15ytp";
    const f = document.createElement("iframe");
    f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(b.dataset.yt)}?autoplay=1`;
    f.title = b.querySelector("b")?.textContent ?? "";
    f.allow = "autoplay; encrypted-media; picture-in-picture";
    f.allowFullscreen = true;
    box.append(f);
    b.replaceWith(box);
  });
}

/** 선생님 소개 칸 본문: 자기소개 → 이런 학생을 가르쳐요 → 가르치는 방식 → 소개 영상 */
export function aboutHtml(tc, media) {
  const targets = targetTable(tc);
  const bio = (tc.bio ?? "").split(/\n+/).map((p) => p.trim()).filter(Boolean);
  return html`${bio.length ? html`<div class="abt x">${bio.map((p) => html`<p>${p}</p>`)}</div>` : targets || introVideo(media) ? "" : html`<p class="sub">${t("teacher.no_bio")}</p>`}
    ${targets}
    ${tc.teachingStyle ? html`<h6>${t("tv.style")}</h6><p class="w15how" style="white-space:pre-line">${tc.teachingStyle}</p>` : ""}
    ${introVideo(media, tc.anonymous ? "" : tc.displayName ?? "")}`;
}

/** 학력 · 경력 칸 본문(웹 v16 표). creds = 공개 경력(학교 · 확인 여부) — 없으면 프로필 값만 */
export function careerHtml(tc, creds = null) {
  const c = tc.career ?? {};
  const edu = [...(c.education ?? [])].sort((a, b) => DEG_ORDER[a.level] - DEG_ORDER[b.level]);
  const list = (xs) => html`<ul>${xs.map((x) => html`<li>${x}</li>`)}</ul>`;
  const rows = [];
  const degree = c.degree ?? edu.at(-1)?.level;
  if (DEGREE_FULL[degree]) rows.push([t("profile_v14.057"), DEGREE_FULL[degree]]);
  const known = new Set([...edu, ...(c.extraEducation ?? [])].map((e) => e.school));
  const alumni = (creds?.schools ?? []).filter((s) => s.relation === "alumni" && !known.has(s.name));
  const schools = [
    ...edu.map((e) => html`<small>${DEGREE_FULL[e.level] ?? ""}</small>${e.school}${e.major ? ` · ${e.major}` : ""}${e.status === "enrolled" ? html` <span class="w15r">${t("teacher.enrolled")}</span>` : e.status === "completed" ? html` <span class="w15r">${t("teacher.completed_course")}</span>` : ""}`),
    ...alumni.map((s) => html`<small>${s.detail ?? ""}</small>${s.name}`),
    ...(c.extraEducation ?? []).map((e) => html`<small>${e.course ?? ""}</small>${e.school}`),
  ];
  if (schools.length) rows.push([t("credentials.077"), list(schools)]);
  const teaching = [...(c.teaching ?? []).map((x) => [x.school, teachRole(x.role)]), ...(creds?.schools ?? []).filter((s) => s.relation === "teaching").map((s) => [s.name, s.detail ?? ""])];
  if (teaching.length) rows.push([t("tv.teaching"), list(teaching.map(([s, r]) => html`${s} <span class="w15r">${r}</span>${/^(정교수|부교수|조교수|교수)/.test(r) ? html`<i class="w15b">${t("o16.prof")}</i>` : ""}`))]);
  if ((c.awards ?? []).length) rows.push([t("v16.tp_awards"), list(c.awards.map((x) => html`${x.title}${x.year ? html` <span class="w15r">${x.year}</span>` : ""}${x.intl ? html`<i class="w15b ln">${t("teacher.intl")}</i>` : ""}`))]);
  if ((c.judging ?? []).length) rows.push([t("v16.row_judging"), c.judging.join(" · ")]);
  const stage = [...(c.performing ?? []), c.management].filter(Boolean);
  if (stage.length) rows.push([t("profile_v14.065"), stage.join(" · ")]);
  const verified = creds ? creds.verified : tc.verified;
  return html`${verified ? html`<p class="w15ok">✓ ${t("tv.verified")}</p>` : ""}
    ${rows.length ? html`<dl class="w15dl">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : html`<p class="sub">${t("credentials.080")}</p>`}`;
}
