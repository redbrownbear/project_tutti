// 화면 문구 다국어. 문구 원본은 저장소의 i18n/strings.csv(키 · 언어별 열) — node scripts/build-i18n.mjs가
// js/shared/i18n/<언어>.js를 만든다. 화면은 문구를 직접 쓰지 않고 t("키", { 자리표시 })로 꺼낸다.
// 언어 고르는 순서: 주소의 ?lang= → 이 기기에서 고른 언어 → (사용자 웹만) 브라우저 언어 → 한국어.
// <html data-lang="ko">면 그 언어로 고정(관리자 웹은 한국어만).

export const LANGS = [
  ["ko", "한국어"],
  ["en", "English"],
  ["ja", "日本語"],
];
export const DEFAULT_LANG = "ko";
const STORE = "ll.lang";
const known = (l) => LANGS.some(([k]) => k === l);

function pick() {
  const docEl = globalThis.document?.documentElement;
  const fixed = docEl?.dataset?.lang;
  if (known(fixed)) return fixed;
  try {
    const q = new URLSearchParams(globalThis.location?.search ?? "").get("lang");
    if (known(q)) {
      globalThis.localStorage?.setItem(STORE, q);
      return q;
    }
    const saved = globalThis.localStorage?.getItem(STORE);
    if (known(saved)) return saved;
  } catch {
    // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등) — 아래로
  }
  if (docEl?.dataset?.langDetect != null) {
    for (const l of globalThis.navigator?.languages ?? []) {
      const short = String(l).slice(0, 2).toLowerCase();
      if (known(short)) return short;
    }
    // 한국어 · 지원 언어가 아닌 브라우저는 영어로
    if ((globalThis.navigator?.languages ?? []).length) return "en";
  }
  return DEFAULT_LANG;
}

export const lang = pick();
const mod = await import(`./i18n/${lang}.js`);
const dict = mod.default;
const dataDict = mod.data ?? {};
if (globalThis.document?.documentElement) globalThis.document.documentElement.lang = lang;

/**
 * 키 → 지금 언어의 문구. vars의 값으로 {이름} 자리를 채운다. 없는 키는 키를 그대로 보여 준다(테이블 빠짐을 눈에 띄게).
 * 단수 · 복수: vars.n이 1이고 테이블에 "키_one"이 있으면 그 문구를 쓴다(영어 "1 teacher" / "2 teachers").
 */
export function t(key, vars) {
  const s = (vars && String(vars.n) === "1" && dict[`${key}_one`]) || dict[key];
  if (s == null) {
    console.warn(`[i18n] 테이블에 없는 키: ${key}`);
    return key;
  }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? m : String(vars[k]))) : s;
}

/**
 * 서버에 한국어로 저장된 값(분야 · 악기 이름, 시 · 도, 전문 분야 태그)을 지금 언어로 보여 준다.
 * 저장 · 전송하는 값은 그대로 한국어. 테이블(data.* · region.* 줄)에 없는 값은 받은 그대로(선생님 이름 · 직접 쓴 글 등).
 */
export function td(value) {
  if (value == null) return value;
  return dataDict[value] ?? value;
}

/** 언어를 바꾸고 다시 그린다(화면 전체를 새 언어로 처음부터 그리는 게 가장 확실해서 새로 고친다) */
export function setLang(next) {
  if (!known(next) || next === lang) return;
  try {
    globalThis.localStorage?.setItem(STORE, next);
  } catch {
    // 저장 못 해도 이번 한 번은 주소로 바꾼다
  }
  const u = new URL(globalThis.location.href);
  u.searchParams.delete("lang");
  if (globalThis.localStorage?.getItem(STORE) !== next) u.searchParams.set("lang", next);
  globalThis.location.replace(u.toString());
}

/** 정적 HTML(index.html 등)의 data-i18n="키" 글자 · data-i18n-attr="placeholder:키;aria-label:키" 속성을 채운다 */
export function applyStatic(root = globalThis.document) {
  root.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll("[data-i18n-attr]").forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(";")) {
      const [attr, key] = pair.split(":").map((x) => x.trim());
      if (attr && key) el.setAttribute(attr, t(key));
    }
  });
}
