// IMSLP(저작권이 끝난 악보를 모아 둔 외부 사이트) 악보 찾기 — 코멘트 신청의 「악보 검색하기」 팝업(시안 v17).
// 곡을 고르면 IMSLP 곡 페이지에 있는 판본을 그 순서대로 보여 준다. 내려받기를 누르면 「IMSLP로 이동해요」를 확인하고 새 창으로 연다.
// IMSLP가 자동 내려받기를 막아 둬서 PDF는 학생이 받아 「내 기기에서 고르기」로 올린다. 저작권 때문에 막힌 파일은 자물쇠로 보인다.
import { api } from "./api.js";
import { t } from "./shared/i18n.js";
import { html, raw } from "./shared/ui.js";

const IC_DOWN = raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>');
const IC_LOCK = raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>');
/** IMSLP 이용자 별점(5점). 평가가 없으면 안 보인다 */
const starsOf = (f) => (f.rating ? html`<span class="imst" role="img" aria-label="${t("im.stars", { n: f.rating })}">${[1, 2, 3, 4, 5].map((i) => html`<i class="${i <= Math.round(f.rating) ? "on" : ""}">★</i>`)}</span>` : "");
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

/** 「악보 검색」 팝업: 곡을 찾고 → 판본을 고른다. IMSLP를 새 창으로 열었으면 그 곡 이름, 그냥 닫으면 null. q = 처음부터 찾아 둘 곡 이름 */
export function pickImslp(q = "") {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "dialog-ov";
    ov.innerHTML = String(html`<div class="dialog wims" role="dialog" aria-modal="true" aria-label="${t("im.title")}"><button type="button" class="xbtn" data-x aria-label="${t("common.close")}"></button>
      <div data-im-find><h3>${t("im.title")}</h3><p class="sub">${t("im.sub")}</p>
        <div class="row"><input class="inp" type="search" maxlength="100" placeholder="${t("im.ph")}" aria-label="${t("im.title")}" autocomplete="off"><button type="button" class="b" data-im-go>${t("im.find")}</button></div>
        <div data-im-list aria-live="polite"></div></div>
      <div data-im-open hidden></div><div data-im-ask></div></div>`);
    const back = document.activeElement;
    const find = ov.querySelector("[data-im-find]");
    const box = ov.querySelector("[data-im-open]");
    const input = ov.querySelector("input");
    const list = ov.querySelector("[data-im-list]");
    let works = [];
    const ask = ov.querySelector("[data-im-ask]");
    let open = null; // { page, pageUrl, title, composer, files, arr }
    let run = 0; // 늦게 온 앞 검색 결과를 버린다
    const close = (v) => {
      run++;
      document.removeEventListener("keydown", onKey);
      ov.remove();
      back?.focus?.();
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (ask.innerHTML) unask();
      else close(null);
    };
    // 판본을 누르면 뜨는 작은 창: 막힌 파일이면 「사용 제한」, 아니면 「IMSLP로 이동해요」
    let asked = null;
    function askGo(f) {
      asked = document.activeElement;
      ask.innerHTML = String(html`<div class="lk" role="alertdialog" aria-modal="true" aria-labelledby="imAsk"><div class="bx"><b id="imAsk">${t(f.locked ? "im.lock" : "im.go")}</b><p>${t(f.locked ? "im.lock_sub" : "im.go_sub")}</p>
        <div class="bt"><button type="button" data-im-no>${t(f.locked ? "common.ok" : "common.cancel")}</button><a class="o" href="${f.locked ? open.pageUrl : f.url}" target="_blank" rel="noopener noreferrer" data-im-yes>${t(f.locked ? "im.web" : "im.move")}</a></div></div></div>`);
      ask.querySelector("[data-im-yes]").focus();
    }
    function unask() {
      ask.innerHTML = "";
      asked?.focus?.();
    }
    const outside = () => html`<a class="lnk" href="${SEARCH_URL}${encodeURIComponent(input.value.trim())}" target="_blank" rel="noopener noreferrer">${t("im.outside")} ↗</a>`;
    const empty = (msg) => (list.innerHTML = String(html`<div class="ims"><div class="no"><b>${msg}</b><span>${t("im.none_sub")}</span>${outside()}</div></div>`));
    const wait = (el) => (el.innerHTML = String(html`<p class="note">${t("im.finding")}</p>`));
    function show(files) {
      find.hidden = files;
      box.hidden = !files;
    }
    async function search() {
      const v = input.value.trim();
      if (!v) return;
      const me = ++run;
      wait(list);
      try {
        const r = await api.imslpWorks(v);
        if (me !== run) return;
        works = r.works;
        if (!works.length) return empty(t("im.none"));
        list.innerHTML = String(html`<p class="cnt">${t("im.count", { n: works.length })}</p><div class="ims">${works.map((w, i) => html`<button type="button" data-im-w="${i}"><span><b>${w.title}</b><small>${[w.composer, w.scores ? t("im.scores", { n: w.scores }) : ""].filter(Boolean).join(" · ")}</small></span><i aria-hidden="true">›</i></button>`)}</div>`);
      } catch (err) {
        if (me === run) empty(err?.message ?? t("common.failed"));
      }
    }
    const head = (w) => html`<div class="imh"><button type="button" class="bk" data-im-back aria-label="${t("im.back")}">‹</button><h3>${w.title}</h3></div>`;
    const row = (f, i) => html`<div class="r"><span class="tx"><b>${i + 1}. ${f.edition || f.name}</b>
      <small>${[f.editor ? `${t("im.editor")} ${f.editor}` : "", f.arrangement, f.notes].filter(Boolean).join(" · ")}</small>
      <span class="mt"><em>PDF</em>${f.name}${starsOf(f)}<small>${[f.pages ? t("im.pages", { n: f.pages }) : "", f.sizeText, f.downloads ? t("im.downloads", { n: f.downloads.toLocaleString() }) : "", f.locked ? t("im.locked") : f.copyright].filter(Boolean).join(" · ")}</small></span></span><button type="button" class="ic ${f.locked ? "no" : ""}" data-im-f="${f.id}" aria-label="${t(f.locked ? "im.cant" : "im.down")}">${f.locked ? IC_LOCK : IC_DOWN}</button></div>`;
    function drawFiles() {
      const own = open.files.filter((f) => !f.arrangement);
      const arr = open.files.filter((f) => f.arrangement);
      const tab = (on, n, label) => html`<button type="button" class="chip ${on === open.arr ? "on" : ""}" aria-pressed="${String(on === open.arr)}" data-im-tab="${on ? 1 : 0}">${label} ${n}</button>`;
      box.innerHTML = String(html`${head(open)}<p class="sub">${open.composer} · ${t("im.pick")}</p>
        ${own.length && arr.length ? html`<div class="chips">${tab(false, own.length, t("im.tab_score"))}${tab(true, arr.length, t("im.tab_arr"))}</div>` : ""}
        <div class="ed">${(open.arr ? arr : own).map(row)}</div>`);
    }
    async function openWork(w) {
      const me = ++run;
      show(true);
      box.innerHTML = String(html`${head(w)}<p class="note">${t("im.finding")}</p>`);
      try {
        const r = await api.imslpScores(w.page);
        if (me !== run) return;
        if (!r.files.length) return void (box.innerHTML = String(html`${head(w)}<p class="note">${t("im.no_files")}</p>`));
        open = { ...w, pageUrl: r.pageUrl, files: r.files, arr: r.files.every((f) => f.arrangement) };
        drawFiles();
      } catch (err) {
        if (me === run) box.innerHTML = String(html`${head(w)}<p class="note">${err?.message ?? t("common.failed")}</p>`);
      }
    }
    ov.addEventListener("click", (e) => {
      if (e.target === ov || e.target.closest("[data-x]")) return close(null);
      if (e.target.closest("[data-im-go]")) return search();
      if (e.target.closest("[data-im-back]")) {
        run++;
        return show(false);
      }
      const w = e.target.closest("[data-im-w]");
      if (w) return openWork(works[Number(w.dataset.imW)]);
      const tab = e.target.closest("[data-im-tab]");
      if (tab) {
        open.arr = tab.dataset.imTab === "1";
        return drawFiles();
      }
      if (e.target.closest("[data-im-no]")) return unask();
      // 링크(IMSLP)는 새 창으로 열리고 이 팝업은 닫힌다
      if (e.target.closest("[data-im-yes]")) return void setTimeout(() => close(open.title));
      const f = e.target.closest("[data-im-f]");
      if (f) askGo(open.files.find((x) => x.id === Number(f.dataset.imF)));
    });
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      search();
    });
    document.addEventListener("keydown", onKey);
    document.body.append(ov);
    input.value = q;
    input.focus();
    search();
  });
}
