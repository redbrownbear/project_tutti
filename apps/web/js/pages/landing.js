// 소개(랜딩) — 웹 v6 시안 "랜딩 F · 최종"(밝은 벤토 + 숫자 마키 + 스크롤로 그려지는 악보 코멘트)을 옮긴 것.
// 로그인 전 "/"와 언제든 "/about". 숫자 · 선생님 카드는 실제 공개 선생님 목록에서만 만든다(없으면 그 칸을 뺀다).
// 시안의 예시 후기 칸과 "월 정기 코멘트" 상품 카드는 실제가 아니라서 넣지 않았다. 말풍선 속 이름도 실제 선생님 이름을 쓰지 않는다.
import { api } from "../api.js";
import { html, raw } from "../shared/ui.js";
import { t, td } from "../shared/i18n.js";
import { go } from "../router.js";
import { isProfessor, pic } from "./v6-parts.js";

const won = (n) => Number(n || 0).toLocaleString("ko-KR");
const I = {
  ar: "M5 12h14M13 6l6 6-6 6",
  ck: "M5 12.5l4.5 4.5L19 7",
  x: "M7 7l10 10M17 7L7 17",
  mic: "M12 4a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0v-5A2.5 2.5 0 0 0 12 4zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3",
  cam: "M4 7.5h11v9H4zM15 11l5-3v8l-5-3",
  pin: "M12 21s6.5-5.6 6.5-10.5a6.5 6.5 0 0 0-13 0C5.5 15.4 12 21 12 21zM12 8.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z",
};
const svg = (d, sw = 1.8) => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`);
const FEAT_IC = [
  "M12 3l9 4.5-9 4.5L3 7.5 12 3zM6 9.5V14c0 1.7 2.7 3 6 3s6-1.3 6-3V9.5",
  "M9 4h6v3H9zM7 5H5v15h14V5h-2M8 11h8M8 15h5",
  "M4 5h16v11H8l-4 4V5z",
  "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5v4l3 2",
  "M12 3a9 9 0 1 0 9 9h-9V3z",
  "M5 12l4 4L19 6",
];
// 고민 쪽지가 흩어져 있을 때의 위치 [x, y, 기울기]
const PAIN_POS = [[-34, 46, -8], [18, -30, 6], [-12, 58, -4], [40, 22, 9], [-44, -26, 7], [10, 52, -9], [36, -18, 5]];
// 비교표: [학원 글, 학원 O/X, 유튜브 글, 유튜브 O/X, 레슨링크 글, O/X]. @N · @P는 실제 숫자로 바꾼다
const CMP = [
  ["cmp_a1", 1, "cmp_b1", 0, "cmp_c1", 1],
  ["cmp_a2", 0, "cmp_b2", 1, "cmp_c2", 1],
  ["cmp_a3", 0, "cmp_b3", 0, "@N", 1],
  ["cmp_a4", 1, "cmp_b4", 0, "cmp_c4", 1],
  ["cmp_a5", 0, "cmp_b5", 0, "cmp_c5", 1],
  ["cmp_a6", 0, "cmp_b6", 0, "cmp_c6", 1],
  ["cmp_a7", 0, "cmp_b7", 0, "@P", 1],
];

/** "글 {em} 글" 꼴 문장에서 {em} 자리에 주황 글자를 넣는다 */
const hl = (key, emKey, vars) => {
  const [a, b = ""] = t(key, vars).split("{em}");
  return html`${a}<span class="o">${t(emKey)}</span>${b}`;
};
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

// 오선 + 음표 (벤토 악보 카드)
function staff(top, notes) {
  let h = "";
  for (let i = 0; i < 5; i++) h += `<path class="ln" d="M20 ${top + i * 10}H462"/>`;
  for (const x of [20, 246, 462]) h += `<path class="ln" d="M${x} ${top}V${top + 40}"/>`;
  h += `<text class="clef" x="24" y="${top + 38}">\u{1D11E}</text>`;
  for (const [x, step, open] of notes) {
    const y = top + 40 - step * 5;
    const up = step < 4;
    h += `<ellipse class="${open ? "nh op" : "nh"}" cx="${x}" cy="${y}" rx="6.8" ry="4.9" transform="rotate(-22 ${x} ${y})"/><path class="stem" d="M${up ? x + 6.2 : x - 6.2} ${y}v${up ? -34 : 34}"/>`;
  }
  return h;
}
function scoreCard() {
  const n1 = [[78, 2], [118, 4], [158, 5], [198, 4], [276, 6], [322, 5], [368, 4], [414, 2, 1]];
  const n2 = [[78, 7], [118, 6], [158, 4], [198, 5], [276, 3], [322, 2], [368, 4], [414, 6, 1]];
  return raw(`<svg class="lf-sc" viewBox="0 0 480 316" role="img" aria-label="${String(html`${t("landing.score_alt")}`)}">
    <g class="st">${staff(80, n1)}${staff(208, n2)}<text class="bn" x="250" y="72">208</text></g>
    <g class="pen"><path class="d d1" pathLength="1" d="M256 104c-4-32 34-50 88-51 56-1 94 15 97 46 3 32-36 50-92 51-54 1-90-14-93-46z"/>
    <text class="hw h1" x="262" y="38" transform="rotate(-3 262 38)">${String(html`${t("landing.pen1")}`)}</text>
    <path class="d d2" pathLength="1" d="M66 198c42-26 98-28 144-6"/>
    <text class="hw h2" x="72" y="178" transform="rotate(-4 72 178)">${String(html`${t("landing.pen2")}`)}</text>
    <path class="d d3" pathLength="1" d="M262 272c8-8 15 8 23 0s15 8 23 0 15 8 23 0 15 8 23 0 15 8 23 0 15 8 23 0 15 8 23 0"/>
    <text class="hw h3" x="276" y="304" transform="rotate(-2 276 304)">${String(html`${t("landing.pen3")}`)}</text>
    <path class="d d4" pathLength="1" d="M432 170l9 10 18-24"/></g></svg>`);
}
// 악보 한 장 (SVG) + 주황 펜 필기 — data-a ~ data-b 구간(스크롤 진행도)에서 그려진다
function sheet() {
  let s = "";
  let seed = 11;
  const X = [50, 216, 371, 526, 670];
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280), seed / 233280);
  s += '<rect x="0" y="0" width="720" height="860" rx="14" fill="#fff"/>';
  s += '<text x="360" y="84" text-anchor="middle" class="t1">Ballade No. 1</text><text x="670" y="118" text-anchor="end" class="t2">F. Chopin, Op. 23</text><text x="50" y="118" class="t2">Presto con fuoco</text>';
  for (let sy = 0; sy < 4; sy++) {
    const y0 = 180 + sy * 160;
    let g = "";
    for (let l = 0; l < 5; l++) g += `<path d="M50 ${y0 + l * 10}H670" class="sl"/>`;
    X.forEach((x, i) => (g += `<path d="M${x} ${y0}V${y0 + 40}" class="${i === 4 && sy === 3 ? "bl e" : "bl"}"/>`));
    if (sy === 3) g += `<path d="M663 ${y0}V${y0 + 40}" class="bl"/>`;
    g += `<text x="54" y="${y0 + 36}" class="clef">&#x1D11E;</text><text x="50" y="${y0 - 12}" class="mn">${205 + sy * 4}</text>`;
    for (let m = 0; m < 4; m++) {
      const x0 = X[m] + (m ? 16 : 52);
      const x1 = X[m + 1] - 14;
      let p = 2 + Math.floor(rnd() * 6);
      const half = (x1 - x0) / 2;
      for (let gi = 0; gi < 2; gi++) {
        const gx = x0 + gi * half;
        const kind = rnd();
        if (kind < 0.2) {
          const cy = y0 + 40 - p * 5;
          const up = p < 5;
          const sx = gx + half * 0.3 + (up ? 5.8 : -5.8);
          g += `<ellipse cx="${gx + half * 0.3}" cy="${cy}" rx="6.4" ry="4.5" transform="rotate(-22 ${gx + half * 0.3} ${cy})" class="nh o"/><path d="M${sx} ${cy}V${cy + (up ? -32 : 32)}" class="st"/>`;
          p = Math.max(0, Math.min(9, p + (rnd() < 0.5 ? -2 : 2)));
          continue;
        }
        const N = kind < 0.6 ? 4 : 3;
        const P = [];
        for (let k = 0; k < N; k++) {
          P.push(p);
          p = Math.max(0, Math.min(9, p + Math.round((rnd() - 0.5) * 4.4)));
        }
        const avg = P.reduce((a, b) => a + b, 0) / N;
        const upS = avg < 4.6;
        const dx = half / N;
        const C = P.map((q, k) => [gx + dx * (k + 0.35), y0 + 40 - q * 5]);
        const ext = upS ? Math.min(...C.map((c) => c[1])) - 28 : Math.max(...C.map((c) => c[1])) + 28;
        const sl = Math.max(-7, Math.min(7, (C[N - 1][1] - C[0][1]) * 0.3));
        const o = upS ? 5.8 : -5.8;
        const by = (k) => ext - sl / 2 + (sl * k) / (N - 1);
        C.forEach((c, k) => {
          g += `<ellipse cx="${c[0].toFixed(1)}" cy="${c[1]}" rx="6.4" ry="4.5" transform="rotate(-22 ${c[0].toFixed(1)} ${c[1]})" class="nh"/><path d="M${(c[0] + o).toFixed(1)} ${c[1]}V${by(k).toFixed(1)}" class="st"/>`;
          if (c[1] > y0 + 45) g += `<path d="M${(c[0] - 10).toFixed(1)} ${y0 + 50}h20" class="sl"/>`;
        });
        g += `<path d="M${(C[0][0] + o).toFixed(1)} ${by(0).toFixed(1)}L${(C[N - 1][0] + o).toFixed(1)} ${by(N - 1).toFixed(1)}" class="bm"/>`;
      }
    }
    s += `<g>${g}</g>`;
  }
  const pn = (d, a, b, c) => `<path d="${d}" pathLength="1" class="pn${c ? ` ${c}` : ""}" data-a="${a}" data-b="${b}"/>`;
  const tx = (x, y, text, a, r, sz) => `<text x="${x}" y="${y}" class="hw" data-a="${a}" data-b="${a + 0.07}"${r ? ` transform="rotate(${r} ${x} ${y})"` : ""}${sz ? ` style="font-size:${sz}px"` : ""}>${String(html`${text}`)}</text>`;
  s += '<g class="pen">';
  s += pn("M546 168C596 146 688 160 690 204C692 250 574 262 534 236C502 214 520 176 592 160", 0.04, 0.2);
  s += pn("M508 142C536 132 560 138 574 156", 0.2, 0.25) + pn("M560 152L575 158L578 141", 0.25, 0.28);
  s += tx(262, 150, t("landing.sheet1"), 0.22, -3, 34);
  s += pn("M40 330C26 334 28 346 28 362L28 520C28 538 28 548 42 552", 0.34, 0.48);
  s += pn("M96 396q10-9 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0", 0.44, 0.6, "th");
  s += tx(98, 452, t("landing.sheet2"), 0.5, -2, 34);
  s += pn("M430 462C470 452 520 472 566 458", 0.58, 0.64);
  s += pn("M238 648l10 12 20-30", 0.66, 0.71) + pn("M548 648l10 12 20-30", 0.7, 0.75);
  s += tx(300, 786, t("landing.sheet3"), 0.76, -3, 40);
  s += pn("M296 804C380 792 470 808 566 794", 0.84, 0.92) + pn("M312 816C400 806 470 818 548 808", 0.9, 0.97);
  s += "</g>";
  return raw(`<svg class="lf-csv" viewBox="0 0 720 860" role="img" aria-label="${String(html`${t("landing.sheet_alt")}`)}">${s}</svg>`);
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
function statsOf({ list, more }) {
  const rated = list.filter((x) => x.stats?.reviewCount);
  const sum = rated.reduce((s, x) => s + x.stats.reviewCount, 0);
  const avg = rated.length ? rated.reduce((s, x) => s + Number(x.stats.averageStars ?? 0) * x.stats.reviewCount, 0) / Math.max(1, sum) : 0;
  const schools = new Set();
  for (const x of list) for (const s of x.career?.teaching ?? []) if (s.school) schools.add(s.school);
  const prices = list.map((x) => x.minCritPriceKrw).filter((x) => x);
  return {
    n: list.length,
    plus: more ? "+" : "",
    sum,
    avg: avg ? avg.toFixed(1) : "",
    prof: list.filter(isProfessor).length,
    sch: schools.size,
    minP: prices.length ? Math.min(...prices) : 0,
  };
}
const rank = (a, b) => (isProfessor(b) ? 2 : 0) - (isProfessor(a) ? 2 : 0) || (b.stats?.reviewCount ?? 0) - (a.stats?.reviewCount ?? 0);
const instOf = (x) => td((x.categories ?? [])[0]?.name) || "";
const lineOf = (x) => x.careerLine || x.headline || x.teachingSchool || "";
const labelOf = (x) => (isProfessor(x) ? t("landing.lb_prof") : x.isNew ? t("landing.lb_new") : t("landing.lb_teacher"));

function heroCard(x, i, n) {
  const lines = [lineOf(x), x.teachingSchool && x.teachingSchool !== lineOf(x) ? x.teachingSchool : ""].filter(Boolean);
  return html`<div class="hcd" data-href="/teachers/${x.id}"><div class="hph ini"><span>${instOf(x)}</span><b aria-hidden="true">${x.anonymous ? "?" : (x.displayName || "")[0] ?? ""}</b></div><div class="in"><em>${String(i + 1).padStart(2, "0")} / ${String(n).padStart(2, "0")}</em><b>${x.displayName}</b><small>${labelOf(x)}</small><ul>${lines.map((l) => html`<li>${l}</li>`)}</ul></div></div>`;
}
const teacherChip = (x, hidden) => html`<a class="lf-tc" href="/teachers/${x.id}"${hidden ? raw(' tabindex="-1" aria-hidden="true"') : ""}>${pic(x, "w5pic ph")}<span class="tx"><b>${x.displayName}</b><small>${labelOf(x)}${instOf(x) ? ` · ${instOf(x)}` : ""}</small></span><span class="rt">${x.stats?.reviewCount ? html`<i>★</i>${Number(x.stats.averageStars ?? 0).toFixed(1)}` : t("landing.lb_new")}</span></a>`;

function landingHtml(data) {
  const S = statsOf(data);
  const top = data.list.slice().sort(rank);
  const hero = top.slice(0, 10);
  const avs = top.slice(0, 4);
  const regions = {};
  for (const x of data.list) if (x.modes?.offline && x.offlineRegion?.sido) regions[x.offlineRegion.sido] = (regions[x.offlineRegion.sido] ?? 0) + 1;
  const regs = Object.keys(regions).sort((a, b) => regions[b] - regions[a]).slice(0, 8);
  const r1 = [];
  const r2 = [];
  top.slice(0, 28).forEach((x, i) => (i % 2 ? r2 : r1).push(x));
  const tName = t("landing.teacher");
  const sName = t("landing.student");
  const tAv = html`<span class="w5pic av ini" aria-hidden="true">${tName[0]}</span>`;
  const wT = html`<div class="who">${tAv}<b>${tName}</b></div>`;
  const wS = html`<div class="who"><span class="av0">${sName[0]}</span><b>${sName}</b></div>`;
  const bub = (side, who, ps, d = 0) => html`<div class="lf-cb ${side}" data-lfr style="--d:${d}ms">${who}${ps.map((p) => html`<p>${p}</p>`)}</div>`;
  const pains = [1, 2, 3, 4, 5, 6, 7].map((i) => t(`landing.pain${i}`));
  const stats = [
    [S.n, `${t("landing.unit_people")}${S.plus}`, t("landing.st_teachers"), 0],
    [S.sum, t("landing.unit_count"), t("landing.st_reviews"), 0],
    [S.avg, "", t("landing.st_avg"), 1],
    [S.prof, t("landing.unit_people"), t("landing.st_prof"), 0],
    [S.sch, t("landing.unit_place"), t("landing.st_schools"), 0],
  ].filter((s) => Number(s[0]) > 0);
  const mq1 = raw(String(html`${t("landing.mq_comment")}<i></i>${t("landing.mq_online")}<i></i>${t("landing.mq_offline")}<i></i>`));
  const mq2 = raw("Score Comment<i></i>Online Lesson<i></i>In-person Lesson<i></i>");
  const cols = [[t("landing.cmp_h1"), 0], [t("landing.cmp_h2"), 2], [t("landing.cmp_h3"), 4]];
  const cmpText = (v) => (v === "@N" ? t("landing.cmp_n", { n: S.n || "" }) : v === "@P" ? (S.minP ? t("landing.cmp_p", { p: won(S.minP) }) : t("landing.cmp_p0")) : t(`landing.${v}`));
  const faqs = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => [t(`landing.q${i}`), t(`landing.a${i}`, { p: won(S.minP) })]).filter((q, i) => i !== 3 || S.minP);

  return html`<div class="w5 w5F ld ldF"><div class="lf">
  <section class="lf-hero"><div class="lf-in lf-hg"><div class="lf-ht">
    ${S.n ? html`<span class="lf-pill"><i></i>${S.prof ? t("landing.pill", { prof: S.prof, n: `${S.n}${S.plus}` }) : t("landing.pill_n", { n: `${S.n}${S.plus}` })}</span>` : ""}
    <h1><span>${t("landing.h1a")}</span> <span>${t("landing.h1b")}</span> <span class="o">${t("landing.h1c")}</span></h1>
    <p>${hl("landing.hero_sub", "landing.hero_sub_em")}</p>
    <div class="lf-cta"><a class="lf-bt or" href="/find">${t("landing.start")}${svg(I.ar, 2)}</a><a class="lf-bt gh" href="/join">${t("header.become_teacher")}</a></div>
    ${S.sum ? html`<div class="lf-tr"><span class="avs">${avs.map((x) => pic(x, "w5pic"))}</span><span><b><i>★</i>${S.avg}</b> ${t("landing.trust", { n: won(S.sum) })}</span></div>` : ""}
  </div>${hero.length ? html`<div class="lf-hc"><div class="lf-car"><div class="hcar" id="fhcar">${hero.map((x, i) => heroCard(x, i, hero.length))}</div></div>
    <div class="hdots"><button type="button" data-fhm="-1" aria-label="${t("find.prev")}">‹</button>${hero.map((_, i) => html`<i data-fhi="${i}"></i>`)}<button type="button" data-fhm="1" aria-label="${t("find.next")}">›</button></div></div>` : ""}</div></section>

  <section class="lf-sec"><div class="lf-in">${head(t("landing.ey_one"), hl("landing.one_title", "landing.one_em"))}
    <div class="lf-bento">
    <article class="bx b-sc" data-lfr data-lfv="sc"><div class="tp"><span class="tag">${t("landing.mq_comment")}</span><h3>${t("landing.sc_title")}</h3><p>${t("landing.sc_sub")}</p><ul class="gets">${[1, 2, 3, 4].map((i) => html`<li>${svg(I.ck, 2.6)}${t(`landing.sc_get${i}`)}</li>`)}</ul></div>
      <div class="paper"><div class="who">${tAv}<span><b>${tName}</b><small>${t("landing.writing")}<i class="dots"><u></u><u></u><u></u></i></small></span></div>${scoreCard()}</div></article>
    <article class="bx b-on" data-lfr><div class="call"><div class="big"><span class="w5pic ini" aria-hidden="true">${tName[0]}</span><span class="nm">${tName}</span><span class="live"><i></i>${t("landing.connected")}</span><span class="eq"><u></u><u></u><u></u><u></u><u></u></span></div><div class="me"><b>${t("landing.me")}</b></div><div class="bar"><i>${svg(I.mic, 1.7)}</i><i>${svg(I.cam, 1.7)}</i><i class="e">${svg(I.x, 2)}</i></div></div>
      <div class="tp"><span class="tag">${t("landing.mq_online")}</span><h3>${t("landing.on_title")}</h3><p>${t("landing.on_sub")}</p></div></article>
    <article class="bx b-ms" data-lfr data-lfv="ms"><div class="tp"><span class="tag">${t("landing.tag_msg")}</span><h3>${t("landing.ms_title")}</h3></div><div class="chat">
      <div class="m t">${tAv}<p>${t("landing.chat1")}</p></div><div class="m s"><p>${t("landing.chat2")}</p></div><div class="m t">${tAv}<p>${t("landing.chat3")}</p></div></div></article>
    <article class="bx b-of" data-lfr data-lfv="of"><div class="tp"><span class="tag">${t("landing.mq_offline")}</span><h3>${t("landing.of_title")}</h3><p>${t("landing.of_sub")}</p></div>${regs.length ? html`<div class="regs">${regs.map((r, i) => html`<a class="${i ? "" : "on"}" href="/find">${svg(I.pin, 1.7)}${td(r)}<em>${t("landing.n_people", { n: regions[r] })}</em></a>`)}</div>` : ""}</article>
    </div></div></section>

  ${stats.length >= 2 ? html`<section class="lf-sec lf-num" data-lfv="mq"><div class="lf-in">
    <div class="lf-nh"><span class="ey" data-lfr>${t("landing.ey_num")}</span><h2 class="lf-nttl" data-lfr aria-label="${t("landing.num_title").replace(/\*/g, "")}"><span aria-hidden="true">${words(t("landing.num_title"))}</span></h2></div>
    <div class="lf-nw"><div class="lf-nmq" aria-hidden="true"><div class="lf-nmr" data-lfq="1"><span>${mq1}${mq1}</span><span>${mq1}${mq1}</span></div><div class="lf-nmr en" data-lfq="-1"><span>${mq2}${mq2}</span><span>${mq2}${mq2}</span></div></div>
    <div class="lf-ns">${stats.map((s, k) => html`<div class="s${k}" data-lfr data-lfv="st" style="--d:${k * 90}ms"><b><span data-lfn="${s[0]}" data-lfd="${s[3]}">${s[3] ? s[0] : won(s[0])}</span>${s[1] ? html`<i>${s[1]}</i>` : ""}</b><small>${s[2]}</small></div>`)}</div></div>
    <p class="lf-nt" data-lfr>${t("landing.mk_q")} <a href="/market">${t("landing.mk_go")}${svg(I.ar, 2)}</a></p></div></section>` : ""}

  <section class="lf-sec gy"><div class="lf-in">${head(t("landing.ey_pain"), hl("landing.pain_title", "landing.pain_em"), t("landing.pain_sub"))}
    <div class="lf-pain" data-lfpain>${pains.map((p, i) => {
      const s = PAIN_POS[i % PAIN_POS.length];
      return html`<div class="pn k${i % 4}" style="--x:${s[0]}px;--y:${s[1]}px;--r:${s[2]}deg"><p>${p}</p></div>`;
    })}</div></div></section>

  <section class="lf-sec"><div class="lf-in">${head(t("landing.ey_way"), hl("landing.way_title", "landing.way_em"))}
    <div class="lf-feat">${FEAT_IC.map((d, i) => html`<article data-lfr style="--d:${(i % 3) * 70}ms"><span class="ic">${svg(d, 1.7)}</span><em>0${i + 1}</em><h3>${t(`landing.f${i + 1}`)}</h3><p>${t(`landing.f${i + 1}_sub`)}</p></article>`)}</div></div></section>

  ${r1.length >= 2 ? html`<section class="lf-sec gy tch"><div class="lf-in">${head(t("landing.ey_teacher"), hl("landing.tch_title", "landing.tch_em"), t("landing.tch_sub"))}</div>
    <div class="lf-mq" data-lfr><div class="tr">${r1.map((x) => teacherChip(x))}${r1.map((x) => teacherChip(x, true))}</div></div>
    ${r2.length >= 2 ? html`<div class="lf-mq rv" data-lfr><div class="tr">${r2.map((x) => teacherChip(x))}${r2.map((x) => teacherChip(x, true))}</div></div>` : ""}
    <div class="lf-in ctr" data-lfr><a class="lf-bt dk" href="/find">${t("landing.see_all")}${svg(I.ar, 2)}</a></div></section>` : ""}

  <section class="lf-sec lf-cm"><div class="lf-in lf-cg"><div class="lf-cl"><div class="lf-cp" data-lfsp>${sheet()}</div></div><div class="lf-cr">
    <div class="lf-cst"><span class="lf-cno" data-lfr>Step 01</span><h2 class="lf-ctt" data-lfr aria-label="${t("landing.step1").replace(/\*/g, "")}"><span aria-hidden="true">${words(t("landing.step1"))}</span></h2><p class="lf-csub" data-lfr>${t("landing.step1_sub")}</p>
      ${bub("l", wT, [t("landing.b1"), t("landing.b2")])}${bub("r", wS, [t("landing.b3"), t("landing.b4")], 120)}</div>
    <div class="lf-cst"><span class="lf-cno" data-lfr>Step 02</span><h2 class="lf-ctt" data-lfr aria-label="${t("landing.step2").replace(/\*/g, "")}"><span aria-hidden="true">${words(t("landing.step2"))}</span></h2><p class="lf-csub" data-lfr>${t("landing.step2_sub")}</p>
      ${bub("l", wT, [t("landing.chat1")])}${bub("r", wS, [t("landing.chat2")])}${bub("l", wT, [t("landing.chat3"), t("landing.b5")])}${bub("l", wT, [t("landing.b6")])}</div>
  </div></div></section>

  <section class="lf-sec gy"><div class="lf-in">${head(t("landing.ey_cmp"), hl("landing.cmp_title", "landing.cmp_em"), t("landing.cmp_sub"))}
    <div class="lf-cmp">${cols.map(([title, c], j) => html`<article class="${j === 2 ? "me" : ""}" data-lfr style="--d:${j * 80}ms"><h3>${title}</h3><ul>${CMP.map((r) => html`<li class="${r[c + 1] ? "y" : "n"}"><i>${svg(r[c + 1] ? I.ck : I.x, 2.6)}</i><span>${cmpText(r[c])}</span></li>`)}</ul>${j === 2 ? html`<a class="lf-bt or" href="/find">${t("nav.find_teacher")}${svg(I.ar, 2)}</a>` : ""}</article>`)}</div></div></section>

  <section class="lf-sec gy"><div class="lf-in lf-fq"><div class="l">${head(t("landing.ey_faq"), t("landing.faq_title"))}</div><div class="r" data-lfr>${faqs.map(([q, a], i) => html`<div class="qa${i ? "" : " op"}"><button type="button" data-lfq aria-expanded="${i ? "false" : "true"}"><span>${q}</span><i></i></button><div class="an"><div><p>${a}</p></div></div></div>`)}</div></div></section>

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
  root.classList.add("js");
  function count(b) {
    if (b._c) return;
    b._c = 1;
    const to = Number(b.dataset.lfn);
    const dec = b.dataset.lfd === "1";
    let t0 = 0;
    b.textContent = dec ? "0.0" : "0";
    const fr = (ts) => {
      if (!live()) return;
      if (!t0) t0 = ts;
      const p = Math.min(1, (ts - t0) / 1500);
      const v = to * (1 - Math.pow(1 - p, 4));
      b.textContent = dec ? v.toFixed(1) : won(Math.round(v));
      if (p < 1) requestAnimationFrame(fr);
      else b.textContent = dec ? to.toFixed(1) : won(to);
    };
    requestAnimationFrame(fr);
  }
  // 초대형 외곽선 마키: 보이는 동안만 돌고, 스크롤 속도 · 방향에 반응
  const nm = root.querySelector("[data-lfv=mq]");
  const MR = nm ? [...nm.querySelectorAll("[data-lfq]")] : [];
  let mOn = 0;
  let mY = 0;
  let mV = 0;
  MR.forEach((e) => ((e._x = 0), (e._dir = Number(e.dataset.lfq))));
  const mSize = () => MR.forEach((e) => (e._w = e.firstElementChild.offsetWidth));
  function mTick() {
    if (!live() || !nm._v || document.hidden) return void (mOn = 0);
    const y = scrollY;
    mV += (y - mY - mV) * 0.14;
    mY = y;
    if (Math.abs(mV) < 0.01) mV = 0;
    for (const e of MR) {
      const w = e._w || 1;
      e._x += (0.7 + Math.min(40, Math.abs(mV)) * 0.55) * (mV < -0.5 ? -1 : 1) * e._dir;
      e._x = ((e._x % w) + w) % w;
      e.style.transform = `translate3d(${(-e._x).toFixed(1)}px,0,0)`;
    }
    requestAnimationFrame(mTick);
  }
  function mGo() {
    if (mOn || !MR.length) return;
    mOn = 1;
    mY = scrollY;
    mV = 0;
    mSize();
    requestAnimationFrame(mTick);
  }
  const io = new IntersectionObserver((es) => es.forEach((en) => {
    const el = en.target;
    if (el.hasAttribute("data-lfr") && en.isIntersecting) {
      el.classList.add("in");
      if (!el.hasAttribute("data-lfv")) io.unobserve(el);
    }
    el._v = en.isIntersecting ? 1 : 0;
    if (en.isIntersecting && el.dataset.lfv === "st") el.querySelectorAll("[data-lfn]").forEach(count);
    if (en.isIntersecting && el === nm) mGo();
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
  // 메시지 말풍선 차례로
  const ms = root.querySelector("[data-lfv=ms]");
  const MB = ms ? [...ms.querySelectorAll(".m")] : [];
  let mi = 0;
  if (ms) every(1300, () => {
    if (!ms._v) return;
    if (mi < MB.length) MB[mi++].classList.add("in");
    else if (mi < MB.length + 3) mi++;
    else MB.forEach((b) => b.classList.remove("in")), (mi = 0);
  });
  // 지역 칩 돌아가며 강조
  const of = root.querySelector("[data-lfv=of]");
  const RB = of ? [...of.querySelectorAll(".regs a")] : [];
  let ri = 0;
  if (RB.length > 1) every(1700, () => {
    if (!of._v || of.matches(":hover")) return;
    RB[ri].classList.remove("on");
    ri = (ri + 1) % RB.length;
    RB[ri].classList.add("on");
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

export async function landingPage(el) {
  // 선생님 목록을 못 받아도 소개는 보여 준다(숫자 · 카드 칸만 빠진다)
  const data = await loadTeachers().catch(() => ({ list: [], more: false }));
  el.innerHTML = String(landingHtml(data));
  animate(el.querySelector(".ldF"));
}
