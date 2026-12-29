// 소개(랜딩) — 웹 v16 시안(2026-12-22 맞춤, 웹 v6 "랜딩 F" 바탕): 첫 출시 범위인 악보 코멘트 + 악보마켓에 집중.
// 히어로 → 칸 3개(손필기 · 악보마켓 · 익명) → 올리기 / 코멘트 → 고민 → 특징 → 선생님 → 비교 → 질문 → 마지막 버튼.
// 얼굴 가리기 문구는 두 벌: 자동 모자이크가 켜진 환경(GET /policies/upload의 faceBlurAuto)이면 *_mz, 아니면 직접 가린 영상.
// 섹션 라벨 · Step 번호 · 숫자 섹션 · 온라인 · 대면 · 메시지 칸은 뺐다. 선생님 카드 · 악보 표지는 실제 목록에서만 만든다.
// 시안의 예시 후기 칸은 실제가 아니라서 넣지 않았다.
import { api } from "../api.js";
import { html, raw } from "../shared/ui.js";
import { t, td } from "../shared/i18n.js";
import { teachRole } from "../labels.js";
import { go } from "../router.js";
import { isProfessor, noteCover, photoSrc, pic } from "./v6-parts.js";

const I = {
  ar: "M5 12h14M13 6l6 6-6 6",
  ck: "M5 12.5l4.5 4.5L19 7",
  x: "M7 7l10 10M17 7L7 17",
};
const svg = (d, sw = 1.8) => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`);
const FEAT_IC = [
  "M12 3l9 4.5-9 4.5L3 7.5 12 3zM6 9.5V14c0 1.7 2.7 3 6 3s6-1.3 6-3V9.5",
  "M9 4h6v3H9zM7 5H5v15h14V5h-2M8 11h8M8 15h5",
  "M4 5h16v11H8l-4 4V5z",
  "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5v4l3 2",
  "M12 3a9 9 0 1 0 9 9h-9V3z",
  "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
];
// 고민 쪽지가 흩어져 있을 때의 위치 [x, y, 기울기]
const PAIN_POS = [[-34, 46, -8], [18, -30, 6], [-12, 58, -4], [40, 22, 9], [-44, -26, 7], [10, 52, -9], [36, -18, 5]];
// 비교표: [학원 글, 학원 O/X, 유튜브 글, 유튜브 O/X, 레슨링크 글, O/X]. @N은 실제 선생님 수로 바꾼다
const CMP = [
  ["cmp_a1", 1, "cmp_b1", 0, "v16.cmp_c1", 1],
  ["cmp_a2", 0, "lp17.cmp_any", 1, "lp17.cmp_any", 1],
  ["lp17.cmp_a8", 0, "v15.cmp_b8", 0, "v15.cmp_c8", 1],
  ["cmp_a3", 0, "cmp_b3", 0, "@N", 1],
  ["cmp_a4", 1, "cmp_b4", 0, "cmp_c4", 1],
  ["cmp_a6", 0, "cmp_b5", 0, "v16.cmp_c6", 1],
  ["cmp_a7", 0, "cmp_b7", 0, "lp17.cmp_c7", 1],
];
/** "글 {em} 글" 꼴 문장에서 {em} 자리에 주황 글자를 넣는다 */
const hl = (key, emKey, vars) => {
  const [a, b = ""] = t(key, vars).split("{em}");
  return html`${a}<span class="o">${t(emKey)}</span>${b}`;
};
/** "글 [주황] 글" 꼴 문장에서 [ ] 안을 주황 글자로 */
const mark = (s) => raw(s.split(/\[([^\]]*)\]/).map((x, i) => String(i % 2 ? html`<span class="o">${x}</span>` : html`${x}`)).join(""));
/** 한 단어씩 떠오르는 제목. *로 시작하는 단어는 주황 */
function words(s) {
  let k = 0;
  return raw(s.split(" ").map((w) => {
    const o = w.startsWith("*");
    const text = o ? w.slice(1) : w;
    return String(html`<span class="w${o ? " o" : ""}"><i style="--i:${k++}">${text}</i></span>`);
  }).join(" "));
}
const head = (eyebrow, title, sub) => html`<div class="lf-hd" data-lfr>${eyebrow ? html`<span class="ey">${eyebrow}</span>` : ""}<h2>${title}</h2>${sub ? html`<p>${sub}</p>` : ""}</div>`;

// 악보 그림(img/landing-*.webp) 위에 주황 펜 필기가 차례로 그려진다. 글씨는 문구 파일(lp17.s* · lp17.m*)에서 온다.
// 벤토 악보 카드: [글 키, x, y, 시작(초), 휴대폰에서 숨김] 또는 ["", 선, 시작, 길이(초), 휴대폰에서 숨김]
const SCORE_PEN = [
  ["s1", 360, 94, 0.3, 0],
  ["", "M348 156C326 174 314 194 309 216", 0.7, 0.3, 0],
  ["", "M302 198L308 218L323 208", 1, 0.15, 0],
  ["", "M408 230C510 186 720 186 846 248", 1.2, 0.7, 0],
  ["s2", 960, 52, 2, 1],
  ["s3", 960, 106, 2.2, 1],
  ["", "M906 158C874 172 852 194 840 219", 2.6, 0.3, 1],
  ["", "M839 201L838 221L858 214", 2.9, 0.15, 1],
  ["", "M996 254C1080 194 1220 184 1305 229", 3.1, 0.55, 1],
  ["", "M298 631C420 566 650 566 800 617", 3.8, 0.7, 0],
  ["s4", 489, 444, 4.5, 0],
  ["s5", 489, 496, 4.7, 0],
  ["", "M998 632C1070 596 1200 604 1318 651", 5.2, 0.55, 1],
  ["s6", 1302, 478, 5.8, 1],
  ["s7", 1302, 532, 6, 1],
  ["", "M1426 586C1436 610 1440 638 1438 670", 6.3, 0.3, 1],
  ["", "M1429 654L1438 672L1449 655", 6.6, 0.15, 1],
];
// 큰 악보 한 장: [글 키, x, y, 기울기, 시작, 끝] 또는 ["", 선, 시작, 끝] — 시작 ~ 끝은 스크롤 진행도(0 ~ 1)
const SHEET_PEN = [
  ["", "M905 292C985 266 1108 276 1115 343C1118 398 1024 418 950 415C862 410 838 372 848 343C859 312 905 294 968 282", 0.03, 0.14],
  ["", "M903 260C908 273 916 282 926 289", 0.13, 0.17],
  ["", "M907 291L928 291L922 271", 0.17, 0.2],
  ["m1", 890, 205, -2, 0.13, 0.19],
  ["m2", 886, 250, -2, 0.17, 0.23],
  ["", "M86 552C71 553 68 562 68 584V850C68 874 74 881 88 882", 0.25, 0.36],
  ["m3", 632, 474, -1.5, 0.32, 0.38],
  ["m4", 632, 520, -1.5, 0.37, 0.43],
  ["", "M215 571C300 530 400 540 480 544S590 553 615 560", 0.38, 0.46],
  ["", "M623 561C700 535 830 530 945 570", 0.45, 0.52],
  ["m5", 806, 700, -1.5, 0.52, 0.58],
  ["m6", 806, 744, -1.5, 0.56, 0.62],
  ["", "M642 808C710 768 790 768 853 806", 0.58, 0.65],
  ["", "M400 990L413 1005L438 965", 0.67, 0.71],
  ["", "M380 1138C386 1112 405 1093 430 1082", 0.72, 0.76],
  ["", "M412 1082L432 1081L424 1099", 0.76, 0.78],
  ["m7", 378, 1186, -1.5, 0.74, 0.8],
  ["", "M901 992L914 1008L940 969", 0.82, 0.86],
  ["", "M975 1138C974 1115 965 1097 949 1085", 0.87, 0.91],
  ["", "M948 1105L948 1084L967 1090", 0.91, 0.93],
  ["m8", 923, 1182, -1.5, 0.89, 0.95],
  ["m9", 923, 1228, -1.5, 0.93, 0.99],
];
const pen = (key) => String(html`${t(`lp17.${key}`)}`);
function scoreCard() {
  const marks = SCORE_PEN.map((p) => p[0]
    ? `<text class="hw${p[4] ? " mo" : ""}" text-anchor="middle" x="${p[1]}" y="${p[2]}" transform="rotate(-2 ${p[1]} ${p[2]})" style="animation-delay:${p[3]}s">${pen(p[0])}</text>`
    : `<path class="d${p[4] ? " mo" : ""}" pathLength="1" d="${p[1]}" transform="translate(-96 -40)" style="animation-delay:${p[2]}s;animation-duration:${p[3]}s"/>`).join("");
  return raw(`<div class="w17scw"><svg class="lf-sc" viewBox="0 0 1588 784" role="img" aria-label="${pen("score_alt")}"><image width="1588" height="784" href="/img/landing-score.webp"/><g class="pen">${marks}</g></svg></div>`);
}
function sheet() {
  const marks = SHEET_PEN.map((p) => p[0]
    ? `<text x="${p[1]}" y="${p[2]}" text-anchor="middle" class="hw" data-a="${p[4]}" data-b="${p[5]}" transform="rotate(${p[3]} ${p[1]} ${p[2]})">${pen(p[0])}</text>`
    : `<path d="${p[1]}" pathLength="1" class="pn" data-a="${p[2]}" data-b="${p[3]}"/>`).join("");
  return raw(`<svg class="lf-csv" viewBox="40 62 1105 1200" role="img" aria-label="${pen("sheet_alt")}"><image x="40" y="62" width="1105" height="1200" href="/img/landing-minuet.webp"/><g class="pen">${marks}</g></svg>`);
}
/** 손글씨 글꼴은 이 화면에서만 쓴다 */
function loadPenFont() {
  if (document.getElementById("penfont")) return;
  const l = document.createElement("link");
  l.id = "penfont";
  l.rel = "stylesheet";
  l.href = "https://cdn.jsdelivr.net/npm/@fontsource/nanum-pen-script@5/index.css";
  document.head.append(l);
}

// ---- 실제 선생님 목록에서 숫자 · 카드 ----
async function loadTeachers() {
  let list = [];
  let cursor;
  for (let i = 0; i < 4; i++) {
    const r = await api.experts({ limit: 50, cursor });
    list = list.concat(r.experts ?? []);
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  return { list, more: !!cursor };
}
const statsOf = ({ list }) => ({ n: list.length });
const isIntl = (x) => (x.career?.awards ?? []).some((a) => a.intl);
const rank = (a, b) => (isProfessor(b) ? 2 : 0) + (isIntl(b) ? 1 : 0) - (isProfessor(a) ? 2 : 0) - (isIntl(a) ? 1 : 0) || (b.stats?.reviewCount ?? 0) - (a.stats?.reviewCount ?? 0);
const instOf = (x) => td((x.categories ?? [])[0]?.name) || "";
// 사진은 「랜딩에 내 사진」에 동의한 선생님만(landingPhoto). 아니면 이름 첫 글자
const forLanding = (x) => (x.landingPhoto ? x : { ...x, photoId: null });
const GENRE = { classical: t("genre.classical"), popular: t("genre.popular"), gugak: t("genre.gugak") };
/** 이름 아래 한마디: 음대 교수 → 국제 콩쿠르 입상 → 출강 학교 → 콩쿠르 입상 → 현역 연주자 */
function labelOf(x) {
  const c = x.career ?? {};
  if (isProfessor(x)) return t("landing.lb_prof");
  if (isIntl(x)) return t("lp17.lb_intl");
  const school = c.teaching?.[0]?.school ?? x.teachingSchool;
  if (school) return t("lp17.lb_teach", { school });
  if (c.awards?.length) return t("lp17.lb_award");
  return c.performing?.length ? t("lp17.lb_player") : t("landing.lb_teacher");
}
/** 히어로 카드 세 줄: 재직 · 출강 / 입상 / 출신 학교. 적은 경력이 없으면 한 줄 소개 */
function heroLines(x) {
  const c = x.career ?? {};
  const teach = c.teaching?.[0];
  const award = [...(c.awards ?? [])].sort((a, b) => Number(!!b.intl) - Number(!!a.intl))[0];
  const schools = [...new Set((c.education ?? []).map((e) => e.school).filter(Boolean))].slice(-2);
  const out = [teach && `${teach.school} ${teachRole(teach.role)}`, award?.title, schools.length && t("lp17.from", { schools: schools.join(" · ") })].filter(Boolean);
  return out.length ? out : [x.headline || x.teachingSchool].filter(Boolean);
}
/** 히어로 카드 고르기: 같은 악기는 셋까지, 모두 열 명 */
function heroPick(top) {
  const n = {};
  return top.filter((x) => (n[instOf(x)] = (n[instOf(x)] ?? 0) + 1) <= 3).slice(0, 10);
}

function heroCard(x, i, n) {
  const genre = GENRE[(x.categories ?? [])[0]?.genre];
  const src = photoSrc(forLanding(x), 640);
  return html`<div class="hcd" data-href="/teachers/${x.id}"><div class="hph${src ? "" : " ini"}">${src ? html`<img src="${src}" alt="">` : ""}<span>${[genre, instOf(x)].filter(Boolean).join(" · ")}</span>${src ? "" : html`<b aria-hidden="true">${x.anonymous ? "?" : (x.displayName || "")[0] ?? ""}</b>`}</div><div class="in"><em>${String(i + 1).padStart(2, "0")} / ${String(n).padStart(2, "0")}</em><b>${x.displayName}</b><small>${labelOf(x)}</small><ul>${heroLines(x).map((l) => html`<li>${l}</li>`)}</ul></div></div>`;
}
const teacherChip = (x, hidden) => html`<a class="lf-tc" href="/teachers/${x.id}"${hidden ? raw(' tabindex="-1" aria-hidden="true"') : ""}>${pic(forLanding(x), "w5pic ph")}<span class="tx"><b>${x.displayName}</b><small>${labelOf(x)}${instOf(x) ? ` · ${instOf(x)}` : ""}</small></span><span class="rt">${x.stats?.reviewCount ? html`<i>★</i>${Number(x.stats.averageStars ?? 0).toFixed(1)}` : t("landing.lb_new")}</span></a>`;

// 선생님 목록을 받는 동안 카드 자리(같은 크기의 빈 카드) — 받은 뒤 화면이 밀리지 않게
const WAIT_CARDS = html`<div class="lf-hc" aria-hidden="true"><div class="lf-car"><div class="hcar wt">${[-1, 1, 0].map((d) => html`<div class="hcd" style="transform:translateX(${d * 106}%) translateY(${d * d * 9}px) rotate(${d * 3.2}deg) scale(${1 - d * d * 0.085});opacity:${d ? 0.62 : 1}"><div class="hph"></div><div class="in"><b>&nbsp;</b><small>&nbsp;</small></div></div>`)}</div></div><div class="hdots">&nbsp;</div></div>`;

function landingHtml(data, notes) {
  const S = statsOf(data);
  // 얼굴 가리기 문구: 자동 모자이크가 켜져 있으면 lp17.*_mz
  const face = (key) => (data.faceBlur ? `${key.replace("v15.", "lp17.")}_mz` : key);
  const ex = html`<span class="w17ex">${t("lp17.ex")}</span>`;
  const top = data.list.slice().sort(rank);
  const hero = heroPick(top);
  const r1 = [];
  const r2 = [];
  top.slice(0, 28).forEach((x, i) => (i % 2 ? r2 : r1).push(x));
  const tName = t("landing.teacher");
  const tAv = html`<span class="w5pic av ini" aria-hidden="true">${tName[0]}</span>`;
  const pains = ["landing.pain1", "landing.pain2", "v16.pain3", "v16.pain4", "v16.pain5", "v16.pain6", "landing.pain7"].map((k) => t(k));
  const cols = [[t("landing.cmp_h1"), 0], [t("landing.cmp_h2"), 2], [t("landing.cmp_h3"), 4]];
  const cmpText = (v) => (v === "@N" ? t("v16.cmp_n", { n: S.n || "" }) : /^(v|lp)1\d\./.test(v) ? t(v) : t(`landing.${v}`));
  // 코멘트 기한(일)은 정책값(order_feedback_deadline_hours)에서만 — 값이 없으면 숫자 없이 쓴다
  const days = data.deadlineHours ? Math.max(1, Math.round(data.deadlineHours / 24)) : null;
  const fixDays = data.fixDays || null;
  const feats = [
    ["landing.f1", "landing.f1_sub"],
    ["landing.f2", "landing.f2_sub"],
    ["landing.f3", days ? "v15.f3_sub_days" : "v15.f3_sub"],
    ["landing.f4", "landing.f4_sub"],
    ["landing.f5", "v15.f5_sub"],
    ["v15.f6", face("v15.f6_sub")],
  ];
  const faqs = [
    [t("landing.q1"), t("v15.a1")],
    [t("v15.q_anon"), t(face("v15.a_anon"))],
    [t("landing.q3"), t("v15.a3")],
    [t("landing.q4"), t("lp17.a4")],
    [t("landing.q5"), t("v15.a5")],
    [t("landing.q6"), days && fixDays ? t("v16.a6_days", { n: days, m: fixDays }) : t("landing.a6")],
    [t("v15.q_market"), t("v15.a_market")],
    [t("landing.q8"), t("v15.a8")],
  ];

  return html`<div class="w5 w5F ld ldF v15"><div class="lf">
  <section class="lf-hero"><div class="lf-in lf-hg"><div class="lf-ht">
    <h1><span>${t("v15.h1a")}</span> <span>${t("v15.h1b")}</span> <span class="o">${t("v15.h1c")}</span></h1>
    <p class="w15hp">${t("v15.hero_l1")} <br><b>${t("v16.hero_b")}</b> ${t("v16.hero_c")}</p>
    <div class="lf-cta"><a class="lf-bt or" href="/find">${t("landing.start")}${svg(I.ar, 2)}</a><a class="lf-bt gh" href="/join">${t("header.become_teacher")}</a></div>
  </div>${data.loading ? WAIT_CARDS : hero.length ? html`<div class="lf-hc"><div class="lf-car"><div class="hcar" id="fhcar">${hero.map((x, i) => heroCard(x, i, hero.length))}</div></div>
    <div class="hdots"><button type="button" data-fhm="-1" aria-label="${t("find.prev")}">‹</button>${hero.map((_, i) => html`<i data-fhi="${i}"></i>`)}<button type="button" data-fhm="1" aria-label="${t("find.next")}">›</button></div></div>` : ""}</div></section>

  <section class="lf-sec"><div class="lf-in">${head("", mark(t("v15.one_title")))}
    <div class="lf-bento">
    <article class="bx b-sc" data-lfr data-lfv="sc"><div class="tp"><h3>${t("landing.sc_title")}</h3><p>${t("v15.sc_sub")}</p><ul class="gets">${["v15.sc_get1", "v15.sc_get2", "v15.sc_get3", "v16.sc_get4"].map((k) => html`<li>${svg(I.ck, 2.6)}${t(k)}</li>`)}</ul></div>
      <div class="paper"><div class="who">${tAv}<span><b>${tName}</b><small>${t("landing.writing")}<i class="dots"><u></u><u></u><u></u></i></small></span>${ex}</div>${scoreCard()}</div></article>
    <article class="bx b-on w15mk" data-lfr><div class="w15cv">${[0, 1, 2].map((i) => html`<a class="c c${i}" href="${notes[i] ? `/market/${notes[i].id}` : "/market"}" aria-label="${notes[i]?.title || t("v16.mk_cover")}">${noteCover(i)}</a>`)}</div>
      <div class="tp"><h3>${t("v15.mk_title")}</h3><p>${t("lp17.mk_sub")}</p><a class="lf-bt dk w15go" href="/market">${t("v15.mk_go")}${svg(I.ar, 2)}</a></div></article>
    <article class="bx b-ms w15an" data-lfr><div class="w15vd" aria-hidden="true"><span class="ph"><i class="w15sil"></i><i class="w15key"></i><i class="w15mz"></i></span><span class="w15tg">${t("v16.vd_tag")}</span><span class="w15pl">▶</span><span class="w15tm">${t("v16.vd_time")}</span></div>
      <div class="tp"><h3>${t("v15.an_title")}</h3><p>${t(face("v15.an_sub"))}</p></div></article>
    </div></div></section>

  <section class="lf-sec lf-cm"><div class="lf-in lf-cg"><div class="lf-cl"><div class="lf-cp" data-lfsp>${sheet()}</div><p class="w17exn">${ex}${t("lp17.ex_note")}</p></div><div class="lf-cr">
    <div class="lf-cst"><h2 class="lf-ctt" data-lfr aria-label="${t("v15.step1").replace(/\*/g, "")}"><span aria-hidden="true">${words(t("v15.step1"))}</span></h2><p class="lf-csub" data-lfr>${t(face("v15.step1_sub"))}</p>
      <div class="w15up" data-lfr>${ex}
        <div class="r"><i>▶</i><span><b>${t("v15.form_video")}</b><small>${t("v16.up_video_v")}</small></span><em>${t("v16.up_video_tag")}</em></div>
        <div class="r"><i>♪</i><span><b>${t("v15.form_score")}</b><small>${t("v16.up_score_v")}</small></span></div>
        <div class="r"><i>?</i><span><b>${t("v15.form_worry")}</b><small>${t("v16.up_worry_v")}</small></span></div>
        <div class="r an"><i>◐</i><span><b>${t("v15.form_name")}</b><small>${t("v16.up_name_v")}</small></span></div></div></div>
    <div class="lf-cst"><h2 class="lf-ctt" data-lfr aria-label="${t("v15.step2").replace(/\*/g, "")}"><span aria-hidden="true">${words(t("v15.step2"))}</span></h2><p class="lf-csub" data-lfr>${t("v15.step2_sub")}</p>
      <div class="w15cm" data-lfr><div class="hd">${tAv}<span><b>${t("v16.cm_arrived")}</b><small>${t("v16.cm_meta")}</small></span>${ex}</div>
        <ol>${[1, 2, 3].map((i) => html`<li>${t(`v15.res_line${i}`)}</li>`)}</ol>
        <div class="ft"><span>${fixDays ? t("v16.cm_fix_days", { n: fixDays }) : t("v16.cm_fix")}</span><b>${t("v15.res_pdf")}</b></div></div></div>
  </div></div></section>

  <section class="lf-sec gy"><div class="lf-in">${head("", mark(t("v15.pain_title")), t("v15.pain_sub"))}
    <div class="lf-pain" data-lfpain>${pains.map((p, i) => {
      const s = PAIN_POS[i % PAIN_POS.length];
      return html`<div class="pn k${i % 4}" style="--x:${s[0]}px;--y:${s[1]}px;--r:${s[2]}deg"><p>${raw(p.split("|").map((x) => String(html`${x}`)).join("<br>"))}</p></div>`;
    })}</div></div></section>

  <section class="lf-sec"><div class="lf-in">${head("", mark(t("v15.way_title")))}
    <div class="lf-feat">${feats.map(([h, sub], i) => html`<article data-lfr style="--d:${(i % 3) * 70}ms"><span class="ic">${svg(FEAT_IC[i], 1.7)}</span><em>${String(i + 1).padStart(2, "0")}</em><h3>${t(h)}</h3><p>${t(sub, { n: days })}</p></article>`)}</div></div></section>

  ${r1.length >= 2 ? html`<section class="lf-sec gy tch"><div class="lf-in">${head("", hl("landing.tch_title", "landing.tch_em"), t("v16.tch_sub"))}</div>
    <div class="lf-mq" data-lfr><div class="tr">${r1.map((x) => teacherChip(x))}${r1.map((x) => teacherChip(x, true))}</div></div>
    ${r2.length >= 2 ? html`<div class="lf-mq rv" data-lfr><div class="tr">${r2.map((x) => teacherChip(x))}${r2.map((x) => teacherChip(x, true))}</div></div>` : ""}
    <div class="lf-in ctr" data-lfr><a class="lf-bt dk" href="/find">${t("landing.see_all")}${svg(I.ar, 2)}</a></div></section>` : ""}

  <section class="lf-sec gy"><div class="lf-in">${head("", hl("landing.cmp_title", "landing.cmp_em"), t("v15.cmp_sub"))}
    <div class="lf-cmp">${cols.map(([title, c], j) => html`<article class="${j === 2 ? "me" : ""}" data-lfr style="--d:${j * 80}ms"><h3>${title}</h3><ul>${CMP.map((r) => html`<li class="${r[c + 1] ? "y" : "n"}"><i>${svg(r[c + 1] ? I.ck : I.x, 2.6)}</i><span>${cmpText(r[c])}</span></li>`)}</ul>${j === 2 ? html`<a class="lf-bt or" href="/find">${t("nav.find_teacher")}${svg(I.ar, 2)}</a>` : ""}</article>`)}</div></div></section>

  <section class="lf-sec gy"><div class="lf-in lf-fq"><div class="l">${head("", t("landing.faq_title"))}</div><div class="r" data-lfr>${faqs.map(([q, a], i) => html`<div class="qa${i ? "" : " op"}"><button type="button" data-lfq aria-expanded="${i ? "false" : "true"}"><span>${q}</span><i></i></button><div class="an"><div><p>${a}</p></div></div></div>`)}</div></div></section>

  <section class="lf-sec end"><div class="lf-in"><div class="lf-end" data-lfr><h2>${t("landing.end1")} <span>${t("landing.end2")}</span></h2><p>${t("landing.end_sub")}</p><div class="bts"><a class="lf-bt wh" href="/find">${t("landing.start")}${svg(I.ar, 2)}</a><a class="lf-bt ln" href="/find?genre=popular">${t("landing.end_pop")}</a></div></div></div></section>
  </div></div>`;
}

// ---- 움직임(시안 LD.F.init) : 보일 때만 움직이고, 화면을 떠나면 멈춘다 ----
function animate(root) {
  const live = () => document.body.contains(root);
  const each = (sel, fn) => root.querySelectorAll(sel).forEach(fn);
  const timers = [];
  const every = (ms, fn) => timers.push(setInterval(() => (live() ? fn() : timers.forEach(clearInterval)), ms));
  // FAQ 아코디언
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-lfq]");
    if (b) {
      const q = b.parentNode;
      const o = !q.classList.contains("op");
      each(".lf-fq .qa.op", (x) => (x.classList.remove("op"), x.firstElementChild.setAttribute("aria-expanded", "false")));
      if (o) q.classList.add("op"), b.setAttribute("aria-expanded", "true");
      return;
    }
    const m = e.target.closest("[data-fhm]");
    const d = e.target.closest("[data-fhi]");
    if (m) return void heroGo(Number(m.dataset.fhm));
    if (d) return void ((hc = Number(d.dataset.fhi)), heroPos());
    const card = e.target.closest(".hcd[data-href]");
    if (card) go(card.dataset.href);
  });
  // 히어로 선생님 카드 돌리기
  let hc = 0;
  let hover = false;
  const car = root.querySelector("#fhcar");
  function heroPos() {
    if (!car) return;
    const N = car.children.length;
    [...car.children].forEach((el, i) => {
      let d = i - hc;
      if (d > N / 2) d -= N;
      if (d < -N / 2) d += N;
      const a = Math.abs(d);
      el.style.transform = `translateX(${d * 106}%) translateY(${a * a * 9}px) rotate(${d * 3.2}deg) scale(${1 - a * 0.085})`;
      el.style.opacity = a > 2 ? 0 : a === 2 ? 0.3 : a === 1 ? 0.62 : 1;
      el.style.zIndex = 10 - a;
      el.style.pointerEvents = a > 2 ? "none" : "";
      el.classList.toggle("on", !d);
    });
    root.querySelectorAll(".hdots i").forEach((el, i) => el.classList.toggle("on", i === hc));
  }
  function heroGo(k) {
    if (!car) return;
    const N = car.children.length;
    hc = (hc + k + N) % N;
    heroPos();
  }
  if (car) {
    car.addEventListener("mouseenter", () => (hover = true));
    car.addEventListener("mouseleave", () => (hover = false));
    heroPos();
  }
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (RM) {
    each(".lf-sc", (s) => s.classList.add("done"));
    return;
  }
  every(3000, () => !hover && !document.hidden && heroGo(1));
  // 이미 화면에 보이는 칸은 숨겼다가 다시 띄우지 않는다
  each("[data-lfr]", (e) => {
    const r = e.getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0) e.classList.add("in");
  });
  root.classList.add("js");
  const io = new IntersectionObserver((es) => es.forEach((en) => {
    const el = en.target;
    if (el.hasAttribute("data-lfr") && en.isIntersecting) {
      el.classList.add("in");
      if (!el.hasAttribute("data-lfv")) io.unobserve(el);
    }
    el._v = en.isIntersecting ? 1 : 0;
  }), { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
  each("[data-lfr],[data-lfv]", (e) => io.observe(e));
  // 악보 필기: 그리고 → 잠깐 두고 → 지우고 → 다시
  const sc = root.querySelector("[data-lfv=sc]");
  const svgSc = sc?.querySelector(".lf-sc");
  let st = -1;
  if (svgSc) every(500, () => {
    if (!sc._v) return;
    st++;
    if (st === 0) svgSc.classList.remove("out"), svgSc.classList.add("go");
    else if (st === 17) svgSc.classList.add("out");
    else if (st >= 19) svgSc.classList.remove("go", "out"), (st = -1);
  });
  // 고민 쪽지 정돈 · 큰 악보 필기(스크롤 진행도만큼)
  const pnEl = root.querySelector("[data-lfpain]");
  const cm = root.querySelector(".lf-cm");
  const cp = root.querySelector("[data-lfsp]");
  const PN = cm ? [...cm.querySelectorAll(".pen [data-a]")] : [];
  let first = 1;
  let tk = 0;
  PN.forEach((e) => ((e._a = Number(e.dataset.a)), (e._b = Number(e.dataset.b)), (e._t = e.tagName.toLowerCase() === "text")));
  function pen() {
    if (!PN.length) return;
    const VH = innerHeight || 800;
    const wide = root.clientWidth >= 1000;
    const r = (wide ? cm : cp).getBoundingClientRect();
    if (!first && !(r.bottom > -100 && r.top < VH + 100)) return;
    first = 0;
    let p = !wide ? (VH * 0.8 - r.top) / (r.height * 0.9) : (VH * 0.55 - r.top) / Math.max(1, r.height - VH * 0.75);
    p = p < 0 ? 0 : p > 1 ? 1 : p;
    for (const n of PN) {
      let q = (p - n._a) / (n._b - n._a);
      q = q < 0 ? 0 : q > 1 ? 1 : q;
      const qs = q.toFixed(3);
      if (n._q === qs) continue;
      n._q = qs;
      if (n._t) n.style.opacity = qs;
      else (n.style.strokeDashoffset = (1 - q).toFixed(3)), (n.style.opacity = q > 0 ? 1 : 0);
    }
  }
  function frame() {
    tk = 0;
    pen();
    if (!pnEl) return;
    const r = pnEl.getBoundingClientRect();
    const vh = innerHeight || 800;
    let p = (vh - r.top) / (vh * 0.62);
    p = p < 0 ? 0 : p > 1 ? 1 : p;
    p = 1 - Math.pow(1 - p, 2);
    pnEl.style.setProperty("--p", p.toFixed(3));
  }
  function onScroll() {
    if (!live()) {
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
      return;
    }
    if (!tk) tk = requestAnimationFrame(frame);
  }
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  frame();
}

/** 받은 값으로 달라진 칸(section)만 바꿔 끼운다. 그대로인 칸은 건드리지 않아 보던 자리가 흔들리지 않는다 */
function patch(root, before, after) {
  const parse = (s) => new DOMParser().parseFromString(s, "text/html").querySelector(".lf");
  const old = [...parse(before).children];
  const now = [...parse(after).children];
  const live = root.querySelector(".lf");
  const key = (sec) => `${sec.className} ${sec.querySelector("h1, h2")?.textContent ?? ""}`;
  let at = 0;
  for (const sec of now) {
    const cur = live.children[at];
    const was = old[at];
    if (was && key(was) === key(sec)) {
      if (was.outerHTML !== sec.outerHTML) cur.replaceWith(sec);
    } else {
      // 선생님이 있을 때만 나오는 칸
      live.insertBefore(sec, cur ?? null);
      old.splice(at, 0, sec);
    }
    at++;
  }
}

export async function landingPage(el, ctx) {
  // 글과 그림은 서버를 기다리지 않고 바로 보여 주고, 선생님 카드 · 악보 링크 · 정책 숫자는 받는 대로 채운다.
  // 못 받아도 소개는 그대로 남는다(그 칸만 빠지거나 숫자 없이 쓴다)
  const first = String(landingHtml({ list: [], more: false, loading: true }, []));
  el.innerHTML = first;
  const root = el.querySelector(".ldF");
  loadPenFont();
  const [data, notes, pol, up] = await Promise.all([
    loadTeachers().catch(() => ({ list: [], more: false })),
    api.market({ sort: "popular" }).then((r) => r.notes ?? []).catch(() => []),
    api.refundPolicy().catch(() => null),
    api.uploadPolicy().catch(() => null),
  ]);
  if (ctx?.isCurrent && !ctx.isCurrent()) return;
  data.deadlineHours = pol?.orderFeedbackDeadlineHours ?? null;
  data.fixDays = pol?.commentFixRequestDays ?? null;
  data.faceBlur = up?.faceBlurAuto === true;
  patch(root, first, String(landingHtml(data, notes)));
  animate(root);
}
