// IMSLP(저작권이 끝난 악보를 모아 둔 외부 사이트) 악보 찾기 — 코멘트 신청의 악보 칸 아래(2026-12-27 요청).
// 곡을 찾아 고르면 가장 많이 받은 전체 악보를 바로 붙이고, 다른 판본으로 바꿀 수 있다. PDF는 IMSLP가 자동 내려받기를 막아 둬서 주소만 붙인다.
import { api } from "./api.js";
import { t } from "./shared/i18n.js";
import { html } from "./shared/ui.js";

const SEARCH_URL = "https://imslp.org/index.php?title=Special:Search&search=";
/** 곡 이름만("제목 (성, 이름)" → 제목) */
const titleOf = (page) => page.replace(/ \([^()]+,[^()]+\)$/, "");
/** 판본 한 줄: 편곡 · 쪽수 · 크기 · 출판 정보 */
export const imslpText = (f) => [f.arrangement, f.pages ? t("im.pages", { n: f.pages }) : "", f.sizeText, f.edition].filter(Boolean).join(" · ");

/** 붙인 IMSLP 악보 한 줄(주문 상세 · 코멘트 쓰기 · 결과 화면). s = 제출물 */
export function imslpBox(s, style = "margin-top:12px") {
  const f = s?.scoreImslp;
  if (!f) return "";
  return html`<div class="up imbox" style="${style}"><div class="gr"><b>${titleOf(f.page)} · ${f.name}</b><small>IMSLP · ${imslpText(f)}</small></div><a class="b sm" href="${f.url}" target="_blank" rel="noopener noreferrer">${t("im.open")}</a></div>`;
}

export const imslpPanel = () => html`<div class="w4yt imsl" id="imslp"><b>${t("im.title")} <small>${t("im.sub")}</small></b>
  <div class="row"><input class="inp" data-im-q maxlength="100" placeholder="${t("im.ph")}" aria-label="${t("im.title")}" autocomplete="off"><button type="button" class="b dk sm" data-im-go>${t("im.find")}</button></div>
  <div data-im-list aria-live="polite"></div></div>`;

/**
 * 찾기 칸을 움직인다. onPick(null | { page, fileId, title, file }): 붙이거나 다른 판본으로 바꿀 때마다 부른다.
 * 돌려주는 것: find(q) 곡 이름으로 찾기(이미 손으로 찾았으면 그대로 둔다) · clear() 고른 것 지우기 · lock(on)
 */
export function mountImslp(root, onPick) {
  const input = root.querySelector("[data-im-q]");
  const btn = root.querySelector("[data-im-go]");
  const list = root.querySelector("[data-im-list]");
  let works = [];
  let open = null; // { page, title, files }
  let picked = null; // 고른 판본 id
  let run = 0; // 늦게 온 앞 검색 결과를 버린다
  let touched = false;
  let locked = false;
  const outside = () => html`<a class="lnk" href="${SEARCH_URL}${encodeURIComponent(input.value.trim())}" target="_blank" rel="noopener noreferrer">${t("im.outside")} ↗</a>`;
  const say = (msg, link) => (list.innerHTML = String(html`<p class="note">${msg} ${link ? outside() : ""}</p>`));
  function drawWorks() {
    if (!works.length) return say(t("im.none"), true);
    list.innerHTML = String(html`<div class="iml">${works.map((w, i) => html`<button type="button" data-im-w="${i}"><b>${w.title}</b><small>${w.composer}</small></button>`)}</div>`);
  }
  function drawFiles() {
    list.innerHTML = String(html`<div class="imh"><b>${open.title}</b><button type="button" class="lnk" data-im-back>${t("im.other_work")}</button></div>
      <div class="iml" role="radiogroup" aria-label="${open.title}">${open.files.map((f, i) => html`<div class="${f.id === picked ? "on" : ""}"><button type="button" role="radio" aria-checked="${f.id === picked}" data-im-f="${f.id}"><b>${f.name}${i === 0 ? html` <em>${t("im.best")}</em>` : ""}</b><small>${imslpText(f)}</small>${f.copyright ? html`<small>${f.copyright}</small>` : ""}</button><a class="b sm" href="${f.url}" target="_blank" rel="noopener noreferrer">${t("im.open")}</a></div>`)}</div>
      <p class="note">${t("im.note")}</p>`);
  }
  const pick = (f) => {
    picked = f.id;
    drawFiles();
    onPick({ page: open.page, fileId: f.id, title: open.title, file: f });
  };
  async function search() {
    const q = input.value.trim();
    if (!q || locked) return;
    const me = ++run;
    say(t("im.finding"));
    try {
      const r = await api.imslpWorks(q);
      if (me !== run) return;
      works = r.works;
      drawWorks();
    } catch (err) {
      if (me === run) say(err?.message ?? t("common.failed"), true);
    }
  }
  async function openWork(w) {
    const me = ++run;
    say(t("im.finding"));
    try {
      const r = await api.imslpScores(w.page);
      if (me !== run) return;
      if (!r.files.length) {
        list.innerHTML = String(html`<p class="note">${t("im.no_files")} <button type="button" class="lnk" data-im-back>${t("im.other_work")}</button></p>`);
        return;
      }
      open = { page: w.page, title: w.title, files: r.files };
      pick(r.files[0]);
    } catch (err) {
      if (me === run) say(err?.message ?? t("common.failed"), true);
    }
  }
  btn.addEventListener("click", () => {
    touched = true;
    search();
  });
  input.addEventListener("input", () => (touched = true));
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    search();
  });
  list.addEventListener("click", (e) => {
    if (locked) return;
    const w = e.target.closest("[data-im-w]");
    const f = e.target.closest("[data-im-f]");
    if (w) openWork(works[Number(w.dataset.imW)]);
    else if (f) pick(open.files.find((x) => x.id === Number(f.dataset.imF)));
    else if (e.target.closest("[data-im-back]")) {
      run++;
      drawWorks();
    }
  });
  return {
    find(q) {
      if (touched || picked || !q || q === input.value) return;
      input.value = q;
      search();
    },
    clear() {
      if (!picked) return;
      picked = null;
      if (open && list.querySelector("[data-im-f]")) drawFiles();
    },
    lock(on) {
      locked = on;
      input.disabled = btn.disabled = on;
    },
  };
}
