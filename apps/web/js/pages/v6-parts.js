// 웹 v6 시안(허브 mock/web_v6 · F안) 공통 조각 — 선생님 카드(.w5cf) · 아이콘 · 사진 자리.
// 사진 자리: 프로필 사진(웹 v15 가입 1단계)이 있으면 사진, 없으면 이름 첫 글자.
import { isProfRole, teacherName } from "../labels.js";
import { html, raw } from "../shared/ui.js";
import { specLines } from "./teacher-view.js";
import { t, td } from "../shared/i18n.js";

const svg = (body, attrs = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"') => `<svg ${attrs} aria-hidden="true">${body}</svg>`;
export const IC = {
  search: raw(svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>')),
  down: raw(svg('<path d="M3 4.5l3 3 3-3"/>', 'viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"')),
  x: raw(svg('<path d="M7 7l10 10M17 7L7 17"/>')),
  heart: raw(svg('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>')),
  arrow: raw(svg('<path d="M5 12h14M13 6l6 6-6 6"/>', 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"')),
};

/** 공개 사진 주소(승인 · 이름 안 가린 선생님). 미리보기는 tc.photoUrl을 그대로 쓴다. w: 받을 가로 크기(320 · 640) */
export function photoSrc(tc, w = 320) {
  if (tc?.photoUrl) return tc.photoUrl;
  if (!tc?.photoId || tc.anonymous || !tc.id) return null;
  return `${window.APP_CONFIG?.apiBaseUrl ?? ""}/experts/${tc.id}/photo?w=${w}`;
}

/** 사진 자리: 사진이 있으면 사진, 없으면 이름 첫 글자 */
export function pic(tc, cls = "w5pic") {
  const name = tc?.displayName || "";
  const src = photoSrc(tc);
  if (src) return html`<span class="${cls} ph" aria-hidden="true"><img src="${src}" alt="" loading="lazy" decoding="async"></span>`;
  return html`<span class="${cls} ini" aria-hidden="true">${tc?.anonymous ? "?" : name[0] ?? ""}</span>`;
}

/** 사진이 있는지 모르는 곳(악보마켓 · 주문)의 사진: 이름 첫 글자 위에 얹고, 공개 사진이 없으면(404) 지워서 글자만 남긴다 */
export const facePhoto = (id) => (id ? html`<img src="${window.APP_CONFIG?.apiBaseUrl ?? ""}/experts/${id}/photo?w=320" alt="" loading="lazy" onerror="this.remove()">` : "");

/** 교수 여부(카드 · 레일 공통) */
export function isProfessor(tc) {
  const c = tc.career ?? {};
  return tc.professorType === "professor" || (c.teaching ?? []).some((x) => isProfRole(x.role));
}

/** 이름 아래 한 줄(찜 목록): 한 줄 소개(상세 화면 이름 아래와 같은 문장, 12.27) → 출강 학교 → 분야 */
export function shortLine(tc) {
  return tc.headline || tc.teachingSchool || td((tc.categories ?? [])[0]?.name) || "";
}

/** 카드 맨 아래 한 줄(12.27 B안): ★ 4.9 (38) | ♡ 찜 수. 코멘트 수는 보이지 않는다 */
export function metaLine(tc) {
  const s = tc.stats ?? {};
  const n = Number(s.favoriteCount ?? 0);
  return html`<span class="mt"><span><i class="s">★</i>${s.reviewCount ? `${Number(s.averageStars ?? 0).toFixed(1)} (${s.reviewCount})` : t("home.no_reviews")}</span><span class="fv" aria-label="${t("v17d.fav_n", { n })}">${IC.heart}<em data-favn>${n}</em></span></span>`;
}

/** 찜 하트(카드 오른쪽 위). 로그인 전에는 눌러도 로그인 안내만 나온다(찜되지 않음) */
export function favButton(id, { fav = false, loggedIn = true } = {}) {
  return loggedIn
    ? html`<button type="button" class="w17eh${fav ? " on" : ""}" data-fav="${id}" aria-pressed="${String(fav)}" aria-label="${t("home.favorites")}">${IC.heart}</button>`
    : html`<button type="button" class="w17eh" data-fav="${id}" aria-disabled="true" title="${t("v15.fav_login")}" aria-label="${t("v15.fav_login")}">${IC.heart}</button>`;
}

/**
 * 선생님 카드(12.27 B안): 동그란 사진 · 이름 · 한 줄 소개 · 경력 한 줄씩(최대 3) · 별점 | 찜 수 · 오른쪽 위 하트.
 * 카드 어디를 눌러도 프로필로 간다(찜 버튼 빼고) — bindCards()로 붙인다
 */
export function teacherCard(tc, { fav = false, loggedIn = true } = {}) {
  const name = tc.displayName || t("home.no_name");
  const lines = specLines(tc);
  if (!lines.length) lines.push(td((tc.categories ?? [])[0]?.name) || ""); // 경력을 안 적은 선생님은 분야만
  return html`<article class="w5cf w17cb" data-href="/teachers/${tc.id}">${favButton(tc.id, { fav, loggedIn })}${pic(tc)}
    <b><a href="/teachers/${tc.id}" aria-label="${t("home.card_label", { name: teacherName(name) })}">${name}</a></b>
    ${tc.anonymous ? html`<span class="w17ok">✓ ${t("v17e.id_ok")}</span>` : ""}<span class="qw">${tc.headline ? html`<q>${tc.headline}</q>` : ""}</span>
    <p class="ds">${lines.map((x) => html`<span>${x}</span>`)}</p>${metaLine(tc)}</article>`;
}

/** 찜을 바꾼 뒤 화면의 같은 선생님 카드 전부에 반영한다(하트 · 찜 수) */
export function markFav(root, id, on) {
  for (const b of root.querySelectorAll(`[data-fav="${id}"]`)) {
    if (b.classList.contains("on") === on) continue;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    const n = b.closest(".w5cf")?.querySelector("[data-favn]");
    if (n) n.textContent = String(Math.max(0, Number(n.textContent) + (on ? 1 : -1)));
  }
}

/** 카드 묶음에 클릭(프로필로) · 찜 버튼을 붙인다. onFav(id, on)는 찜을 바꾼 뒤 부른다 */
export function bindCards(root, { go, onFav }) {
  root.addEventListener("click", (e) => {
    const fav = e.target.closest("[data-fav]");
    if (fav) {
      e.preventDefault();
      if (fav.getAttribute("aria-disabled") === "true") return void onFav(fav.dataset.fav, false, fav);
      onFav(fav.dataset.fav, !fav.classList.contains("on"), fav);
      return;
    }
    if (e.target.closest("a")) return;
    const card = e.target.closest("[data-href]");
    if (card) go(card.dataset.href);
  });
}

// 악보 표지(꾸밈 그림 — 랜딩 악보마켓 칸 · 선생님 프로필의 선생님 악보): [빠르기말, 음표 높이, 동그라미 x, 셈여림, 셈여림 x]
const COVERS = [
  ["Moderato", [49, 56, 47, 54, 61, 52], 83, "pp", 18],
  ["Largo – Moderato", [52, 59, 50, 57, 48, 55], 96, "dim.", 108],
  ["Allegro", [55, 46, 53, 60, 51, 58], 109, "p", 18],
];

/** 악보 표지 그림(꾸밈) — 실제 악보 내용이 아니라 자리 그림이다. i는 몇 번째든 된다(돌려 쓴다) */
export function noteCover(i) {
  const [tempo, ys, cx, dyn, dx] = COVERS[i % COVERS.length];
  const ink = 'stroke="#191917" stroke-width=".5"';
  const pen = 'stroke="#FB4913" stroke-width="1.2" fill="none"';
  const music = 'fill="#191917" font-family="Noto Music,Segoe UI Symbol,Apple Symbols,serif"';
  let h = "";
  for (let l = 0; l < 5; l++) h += `<path d="M8 ${44 + l * 5}H146" ${ink}/><path d="M8 ${78 + l * 5}H146" ${ink}/>`;
  h += `<path d="M8 44V98" stroke="#191917" stroke-width=".7"/><text x="10" y="61" font-size="22" ${music}>\u{1D11E}</text><text x="11" y="90" font-size="15" ${music}>\u{1D122}</text>`;
  ys.forEach((y, k) => {
    const x = 42 + k * 17;
    h += `<ellipse cx="${x}" cy="${y}" rx="2.8" ry="2" fill="#191917" transform="rotate(-20 ${x} ${y})"/>`;
  });
  h += `<path d="M50 40Q92 28 134 40" ${pen}/><ellipse cx="${cx}" cy="86" rx="11" ry="6" ${pen}/>`;
  h += `<text x="14" y="32" font-size="7.5" font-weight="600" fill="#FB4913">${tempo}</text><text x="${dx}" y="112" font-size="9" font-style="italic" font-weight="700" fill="#FB4913" font-family="Georgia,serif">${dyn}</text>`;
  return raw(`<svg viewBox="0 0 154 118" aria-hidden="true">${h}</svg>`);
}
