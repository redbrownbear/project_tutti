// 학생에게 보이는 모습(가입 7단계 · 선생님 마이페이지) — 웹 시안 v17 「학생 화면 넘겨 보며 고르기」.
// 카드 → 상세 맨 위 → 선생님 소개 → 학력 · 경력 → 악보마켓, 5개 학생 화면을 실제 화면 조각 그대로 그려 놓고 적은 내용 중 무엇을 보일지 고른다.
// 내용은 못 고치고 넣기 · 빼기만 한다. 고른 값은 F.sh에 두고 서버(expert_profiles.student_view)가 공개 화면을 그대로 골라 준다. 규칙은 student-view.js.
import { api } from "../api.js";
import { t } from "../shared/i18n.js";
import { html, raw } from "../shared/ui.js";
import { CARD_MAX, CHIP_MAX, cleanView, entries, hiddenNames, resolveView, visibleCareer } from "../student-view.js";
import { youtubeId } from "./credentials.js";
import { row as marketRow } from "./market.js";
import { profileBody } from "./ob-form.js";
import { aboutHtml, ageBandOf, careerHtml, heroChips, heroSub, itemText } from "./teacher-view.js";
import { pic, teacherCard } from "./v6-parts.js";

/** 화면 값으로 만든 선생님 정보(공개 API 모양 — 고른 항목만 남긴다) */
export function previewTc(F, profile, categories) {
  const { studentView, ...b } = profileBody(F);
  const w = resolveView(b.career, studentView);
  const items = (ids) => ids.map((id) => w.by.get(id).item);
  const off = studentView?.off ?? [];
  return {
    ...(profile ?? {}),
    ...b,
    career: visibleCareer(b.career, studentView),
    ...(studentView?.en === false ? { englishName: null } : {}),
    ...(off.includes("intro") ? { bio: "" } : {}),
    cardItems: items(w.card),
    heroItems: items(w.chips),
    displayName: F.nm.trim() || profile?.displayName || "",
    id: profile?.id ?? "me",
    photoUrl: F.photoUrl,
    photoId: null,
    categories: categories.filter((c) => F.cats.includes(c.id)),
    stats: { reviewCount: 0, commentCount: 0, favoriteCount: 0 },
    isNew: true,
  };
}

/** 상세 화면. video: 소개 영상 주소, schools: 운영팀이 확인한 학교(승인된 선생님) */
export const detailHtml = (tc, video, schools = []) => html`<div class="w5F tpv6"><div class="fpr"><div class="fin">
    <div class="id"><span class="av">${pic(tc)}</span><div><h1>${tc.displayName ?? ""}${tc.englishName ? html`<em class="w15rom">${tc.englishName}</em>` : ""}</h1>
      ${tc.headline ? html`<p class="tl">${tc.headline}</p>` : ""}<p class="sm">${heroSub(tc, ageBandOf(tc.birthYear))}</p>${heroChips(tc)}</div></div>
    <div class="kp kp3"><div><i>★</i><span><small>${t("teacher.v6_kp_reviews")}</small><b>0</b></span></div><div><i class="p">♪</i><span><small>${t("teacher.total_comments")}</small><b>0</b></span></div><div><i class="g">♥</i><span><small>${t("v15.kp_fav")}</small><b>0</b></span></div></div>
  </div></div>
  <div class="fin fpb"><aside class="sn">${[t("teacher.v6_about"), t("tv.sec_career"), t("v15.sec_comment"), t("v15.sec_notes"), t("teacher.v6_reviews")].map((n, i) => html`<button type="button" class="${i === 0 ? "on" : ""}" tabindex="-1">${n}</button>`)}</aside><div class="mc"><section data-pv="ab"><h2>${t("teacher.v6_about")}</h2>${aboutHtml(tc, video && youtubeId(video) ? [{ url: video }] : [])}</section>
    <section data-pv="ed"><h2>${t("tv.sec_career")}</h2>${tc.verified ? "" : html`<p class="w15ok wt">${t("v17a.doc_wait")}</p>`}${careerHtml(tc, { verified: !!tc.verified, schools })}</section></div></div></div>`;

/** 여는 버튼(가입 7단계 · 마이페이지) */
export const pickerButton = () => html`<div class="w15pv"><button type="button" class="w15big" data-shopen aria-haspopup="dialog"><span><b>${t("sh.title")}</b><small>${t("sh.btn_sub", { n: SCREENS.length })}</small></span><u aria-hidden="true">›</u></button></div>`;

// [이름표, 표시할 자리]
const SCREENS = [
  ["card", ".w17cb .ds"],
  ["top", ".fpr .id>div"],
  ["intro", "[data-pv=ab]"],
  ["ed", "[data-pv=ed]"],
  ["mk", ".mki .mw"],
];
const GROUP = { af: t("o16.aff"), ed: t("teacher.education"), aw: t("o16.aw"), pf: t("profile_v14.065"), jd: t("v16.row_judging") };
const LEVEL = { hs: t("profile_v14.013"), un: t("v16.deg_un"), ms: t("v16.deg_ms"), dr: t("profile_v14.016") };

let sold = null;
/** 악보마켓 화면의 아래 줄: 지금 파는 악보 몇 개(없으면 내 줄만) */
const soldNotes = () => (sold ??= api.market({ kind: "annotated" }).then((r) => (r.notes ?? []).slice(0, 4)).catch(() => []));

/**
 * 전체 화면으로 연다. F.sh를 그 자리에서 바꾼다.
 * profile · categories · schools: 미리보기에 쓰는 값, onClose: 닫을 때(고른 것이 바뀌었으면 true를 받는다)
 */
export function openViewPicker({ F, profile = null, categories = [], schools = [], onClose = () => {} }) {
  F.sh ??= {};
  const career = profileBody(F).career;
  const L = entries(career);
  const before = JSON.stringify(cleanView(career, F.sh));
  const MAX = { card: CARD_MAX, chips: CHIP_MAX };
  let at = 0;
  let full = "";
  let others = [];
  const ov = document.createElement("div");
  ov.id = "w17sh";
  ov.setAttribute("role", "dialog");
  ov.setAttribute("aria-modal", "true");
  ov.setAttribute("aria-labelledby", "w17shT");
  const $ = (s) => ov.querySelector(s);
  const off = () => F.sh.off ?? [];
  const now = () => resolveView(career, F.sh);

  const screen = () => {
    const f = { ...F, nm: F.nm.trim() || t("join.name") };
    const tc = previewTc(f, profile, categories);
    const k = SCREENS[at][0];
    if (k === "card") return teacherCard(tc, { loggedIn: true });
    if (k !== "mk") {
      const hidden = hiddenNames(career, F.sh);
      return detailHtml(tc, off().includes("yt") ? "" : F.yt, schools.filter((s) => ![s.name, s.shortName].some((n) => n && hidden[s.relation].includes(n))));
    }
    const w = now();
    const mine = { id: null, title: t("sh.sample_piece"), composer: t("sh.sample_composer"), tagline: t("sh.sample_line"), priceKrw: 12000, pageCount: 6, reviewCount: 0, category: { name: tc.categories[0]?.name ?? "" }, isNew: true, expert: { id: null, displayName: tc.displayName, careerLine: w.mk === "-" ? null : itemText(w.by.get(w.mk).item), anonymous: false } };
    return html`<div class="w5F"><div class="fin"><div class="mklh"><h2>${t("mk.h_annotated")}</h2></div><div class="mkl">${[mine, ...others.filter((n) => n.expert.id !== profile?.id).slice(0, 3)].map(marketRow)}</div></div></div>`;
  };

  const opt = (type, name, value, on, text, sub = "", locked = false) => html`<label${locked ? raw(' class="lk"') : ""}><input type="${type}" name="sh_${name}" data-sh="${name}" value="${value}"${on ? raw(" checked") : ""}${locked ? raw(" disabled") : ""}><span>${text}${sub ? html`<small>${sub}</small>` : ""}</span></label>`;
  const group = (title, rows) => (rows.length ? html`<fieldset><legend>${title}</legend>${rows}</fieldset>` : "");
  const of = (k) => L.filter((x) => x.item.k === k);
  /** 화면 하나에 몇 개까지 고르기. 적은 것이 몇 개 안 되면 모두 보이고 고를 수 없다 */
  const pool = (name, title, picked, min) => {
    if (!L.length) return "";
    const few = L.length < min;
    const max = MAX[name];
    return html`<p class="ct">${title} <b>${few ? t("sh.count", { n: L.length }) : t("sh.count_of", { n: picked.length, max })}</b></p>
      <p class="hint${full === name ? " al" : ""}"${full === name ? raw(' role="alert"') : ""}>${few ? t("sh.few", { n: L.length, min }) : full === name ? t("sh.full", { max }) : t("sh.max", { max })}</p>
      ${Object.keys(GROUP).flatMap((k) => of(k).map((x) => opt("checkbox", name, x.id, picked.includes(x.id), itemText(x.item), GROUP[k], few)))}`;
  };
  const rows = () => {
    const w = now();
    const k = SCREENS[at][0];
    let h;
    if (k === "card") h = [pool("card", t("sh.card_pick"), w.card, CARD_MAX)];
    else if (k === "top") h = [F.en.trim() ? group(t("join.name"), [opt("checkbox", "en", "1", F.sh.en !== false, t("sh.en_name", { name: F.en.trim() }))]) : "", pool("chips", t("sh.top_pick"), w.chips, CHIP_MAX + 1)];
    else if (k === "intro") h = [group(t("sh.g_intro"), [F.intro.trim() ? opt("checkbox", "off", "intro", !off().includes("intro"), t("o16.intro")) : "", F.yt.trim() ? opt("checkbox", "off", "yt", !off().includes("yt"), t("tv.intro_video"), F.yt.trim()) : ""].filter(Boolean))];
    else if (k === "ed")
      h = ["ed", "af", "aw", "pf", "jd"].map((g) => group(g === "ed" ? t("credentials.077") : GROUP[g], of(g).map((x) => opt("checkbox", "off", x.id, !off().includes(x.id), g === "ed" ? x.item.school : itemText(x.item), g !== "ed" ? "" : "course" in x.item ? x.item.course || t("o16.ex_h") : LEVEL[x.item.level]))));
    else h = [group(t("sh.mk_pick"), L.length ? [...L.map((x) => opt("radio", "mk", x.id, w.mk === x.id, itemText(x.item))), opt("radio", "mk", "-", w.mk === "-", t("sh.mk_none"))] : [])];
    return h.some(Boolean) ? html`${h}` : html`<p class="hint">${t("sh.empty")}</p>`;
  };

  const paint = () => {
    $(".w5Fx").innerHTML = String(screen());
    // 사진은 아직 공개 전이라 악보마켓 줄에도 고른 사진을 바로 얹는다
    if (SCREENS[at][0] === "mk" && F.photoUrl) $(".mki .av0").innerHTML = String(html`<img src="${F.photoUrl}" alt="">`);
    $(".rw").innerHTML = String(rows());
  };
  /** 고르는 자리에 주황 테두리를 두른다. move면 그 자리로 스크롤 */
  const place = (move = false) => {
    const vw = $(".vw");
    const box = $(".in");
    const page = $(".w5Fx");
    const spot = $(".sp");
    const target = page.querySelector(SCREENS[at][1]);
    const wide = window.innerWidth > 760;
    page.style.zoom = SCREENS[at][0] === "card" ? (wide ? 1.12 : 0.66) : wide ? vw.clientWidth / 1100 : 0.72;
    const a = target?.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    spot.hidden = !a?.height;
    if (spot.hidden) return;
    const left = Math.max(3, a.left - b.left - 8);
    Object.assign(spot.style, { left: `${left}px`, top: `${Math.max(3, a.top - b.top - 8)}px`, width: `${Math.min(a.width + 16, b.width - left - 3)}px`, height: `${a.height + 16}px` });
    if (move) vw.scrollTop = Math.max(0, a.top - b.top - (a.height > vw.clientHeight - 80 ? 28 : (vw.clientHeight - a.height) / 2));
  };
  const draw = () => {
    full = "";
    const k = SCREENS[at][0];
    const last = at === SCREENS.length - 1;
    ov.innerHTML = String(html`<div class="hd"><div><b id="w17shT">${t("sh.title")}</b><small>${t("sh.sub")}</small></div><button type="button" class="cl" data-shx>${t("common.close")}</button></div>
      <nav aria-label="${t("mp.student_view")}">${SCREENS.map(([s], i) => html`<button type="button" data-shp="${i}"${i === at ? raw(' class="on" aria-current="step"') : ""}><i>${i + 1}</i>${t(`sh.${s}_n`)}</button>`)}</nav>
      <div class="bd"><div class="vw v-${k}" tabindex="0" role="img" aria-label="${t("sh.preview_of", { name: t(`sh.${k}_n`) })}"><div class="in"><div class="w5Fx" inert></div><i class="sp" hidden></i></div></div>
        <div class="pn2"><h3>${t(`sh.${k}_n`)}</h3><p class="ds2">${t(`sh.${k}_d`)}</p><p class="fx">${t(`sh.${k}_f`)}</p><div class="rw"></div><button type="button" class="rst" data-shr>${t("sh.reset")}</button></div></div>
      <div class="ft2"><button type="button" class="pv" data-shp="${at - 1}"${at ? "" : raw(" disabled")}>‹ ${t("sh.prev")}</button><span>${at + 1} / ${SCREENS.length}</span>${last ? html`<button type="button" class="nx" data-shx>${t("sh.done")}</button>` : html`<button type="button" class="nx" data-shp="${at + 1}">${t("sh.next")} ›</button>`}</div>`);
    paint();
    place(true);
  };
  const go = (i) => {
    at = i;
    draw();
    const on = $("nav .on");
    on.scrollIntoView({ block: "nearest", inline: "center" });
    on.focus({ preventScroll: true });
  };
  const reset = () => {
    const k = SCREENS[at][0];
    if (k === "card") delete F.sh.card;
    else if (k === "mk") delete F.sh.mk;
    else if (k === "top") {
      delete F.sh.chips;
      delete F.sh.en;
    } else F.sh.off = off().filter((x) => (x === "intro" || x === "yt") !== (k === "intro"));
    draw();
    $(".rst").focus({ preventScroll: true });
  };

  // 사진 · 글꼴이 늦게 뜨면 자리가 밀리므로 화면 크기가 바뀔 때마다 테두리를 다시 맞춘다
  const onResize = () => place();
  const close = async () => {
    const changed = JSON.stringify(cleanView(career, F.sh)) !== before;
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", onResize);
    document.body.style.overflow = overflow;
    ov.remove();
    await onClose(changed);
    document.querySelector("[data-shopen]")?.focus({ preventScroll: true });
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      const all = [...ov.querySelectorAll("button, input, .vw")].filter((x) => !x.disabled && !x.closest("[inert]"));
      const i = all.indexOf(document.activeElement);
      if (i < 0 || i === (e.shiftKey ? 0 : all.length - 1)) {
        e.preventDefault();
        all[e.shiftKey ? all.length - 1 : 0].focus();
      }
    }
  };
  ov.addEventListener("click", (e) => {
    const p = e.target.closest("[data-shp]");
    if (p) return go(Number(p.dataset.shp));
    if (e.target.closest("[data-shx]")) return void close();
    if (e.target.closest("[data-shr]")) reset();
  });
  ov.addEventListener("change", (e) => {
    const { value, checked, dataset } = e.target;
    const k = dataset.sh;
    if (!k) return;
    full = "";
    if (k === "en") F.sh.en = checked;
    else if (k === "mk") F.sh.mk = value;
    else if (k === "off") F.sh.off = checked ? off().filter((x) => x !== value) : [...off(), value];
    else {
      const picked = now()[k].filter((x) => x !== value);
      if (checked && picked.length >= MAX[k]) full = k;
      else if (checked) picked.push(value);
      F.sh[k] = picked;
    }
    const y = [$(".vw").scrollTop, $(".pn2").scrollTop];
    paint();
    place();
    [$(".vw").scrollTop, $(".pn2").scrollTop] = y;
    [...ov.querySelectorAll(`[data-sh="${k}"]`)].find((x) => x.value === value)?.focus({ preventScroll: true });
  });
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", onResize);
  const { overflow } = document.body.style;
  document.body.style.overflow = "hidden";
  document.body.append(ov);
  go(0);
  setTimeout(() => ov.isConnected && place(true), 150);
  soldNotes().then((xs) => {
    others = xs;
    if (ov.isConnected && SCREENS[at][0] === "mk") (paint(), place());
  });
}
