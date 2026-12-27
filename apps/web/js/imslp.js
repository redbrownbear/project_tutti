// IMSLP(저작권이 끝난 악보를 모아 둔 외부 사이트) 악보 찾기 — 코멘트 신청의 악보 칸 아래(2026-12-27 요청).
// 곡을 고르면 IMSLP 곡 페이지에 있는 악보를 그림과 함께 그 순서대로 보여 준다. 악보를 누르면 신청에 붙고 IMSLP가 새 창으로 열린다.
// PDF는 IMSLP가 자동 내려받기를 막아 둬서 주소만 붙인다.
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
 * 찾기 칸을 움직인다. onPick({ page, fileId, title, file }): 악보를 누를 때마다 부른다.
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
  const line = (label, v) => (v ? html`<small><i>${label}</i> ${v}</small>` : "");
  const fileRow = (f) => html`<a class="imf ${f.id === picked ? "on" : ""}" href="${f.url}" target="_blank" rel="noopener noreferrer" data-im-f="${f.id}">
    <span class="imt">${f.thumb ? html`<img src="${f.thumb}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</span>
    <span class="imd"><b>${f.name}<em>${t("im.attached")}</em></b>
      <small>${[f.pages ? t("im.pages", { n: f.pages }) : "", f.sizeText, f.downloads ? t("im.downloads", { n: f.downloads.toLocaleString() }) : ""].filter(Boolean).join(" · ")}</small>
      ${line(t("im.editor"), f.editor)}${line(t("im.pub"), f.edition)}${line(t("im.copyright"), f.copyright)}${line(t("im.notes"), f.notes)}</span></a>`;
  function drawFiles() {
    const own = open.files.filter((f) => !f.arrangement);
    const arr = open.files.filter((f) => f.arrangement);
    const shown = open.arr ? arr : own;
    const tab = (on, n, label) => (n ? html`<button type="button" class="b sm ${on === open.arr ? "dk" : ""}" aria-pressed="${on === open.arr}" data-im-tab="${on ? 1 : 0}">${label} ${n}</button>` : "");
    list.innerHTML = String(html`<div class="imh"><b>${open.title}</b><button type="button" class="lnk" data-im-back>${t("im.other_work")}</button></div>
      <div class="imtabs">${tab(false, own.length, t("im.tab_score"))}${tab(true, arr.length, t("im.tab_arr"))}</div>
      <div class="iml">${shown.map((f, i) => html`${f.group && f.group !== shown[i - 1]?.group ? html`<h5>${f.group}</h5>` : ""}${fileRow(f)}`)}</div>
      <p class="note">${t("im.note")}</p>`);
    // 그림이 안 열리면 빈 칸만 남긴다
    for (const img of list.querySelectorAll(".imt img")) img.addEventListener("error", () => img.remove());
  }
  // 누른 링크가 새 창으로 열리는 중이라 목록을 다시 그리지 않고 표시만 옮긴다
  const mark = () => list.querySelectorAll("[data-im-f]").forEach((a) => a.classList.toggle("on", Number(a.dataset.imF) === picked));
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
      open = { page: w.page, title: w.title, files: r.files, arr: r.files.every((f) => f.arrangement) };
      drawFiles();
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
    if (locked) return e.preventDefault();
    const w = e.target.closest("[data-im-w]");
    const f = e.target.closest("[data-im-f]");
    if (w) openWork(works[Number(w.dataset.imW)]);
    else if (f) {
      const file = open.files.find((x) => x.id === Number(f.dataset.imF));
      picked = file.id;
      mark();
      onPick({ page: open.page, fileId: file.id, title: open.title, file });
    } else if (e.target.closest("[data-im-tab]")) {
      open.arr = e.target.closest("[data-im-tab]").dataset.imTab === "1";
      drawFiles();
    }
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
      picked = null;
      mark();
    },
    lock(on) {
      locked = on;
      input.disabled = btn.disabled = on;
    },
  };
}
