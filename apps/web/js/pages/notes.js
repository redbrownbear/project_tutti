// 코멘트 노트(필기 악보 판매) — 수강생: 노트 보기 · 맛보기 · 구매. 선생님: 노트 만들기 · 쪽 올리기 · 검수 요청 · 판매 멈춤.
import { teacherName } from "../labels.js";
import { api } from "../api.js";
import { session, whenReady } from "../session.js";
import { html, state, view, won } from "../shared/ui.js";
import { t, td } from "../shared/i18n.js";
import { go } from "../router.js";
import { bindNotePdf } from "../note-pdf.js";

export const NOTE_STATUS = {
  draft: [t("note_status.draft"), "m"],
  pending: [t("note_status.pending"), "y"],
  on_sale: [t("note_status.on_sale"), "g"],
  paused: [t("note_status.paused"), "m"],
  rejected: [t("expert_status.rejected"), "r"],
  suspended: [t("note_status.suspended"), "r"],
};
export const noteChip = (s) => html`<span class="st ${NOTE_STATUS[s]?.[1] ?? "m"}">${NOTE_STATUS[s]?.[0] ?? s}</span>`;

/** 쪽 그림. 잠긴 쪽은 흐린 자리만 */
async function drawPages(box, pages) {
  const urls = await Promise.all(pages.map((p) => (p.mediaId ? api.mediaAccess(p.mediaId).then((a) => a.url).catch(() => null) : null)));
  box.innerHTML = String(
    pages.length
      ? html`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px">${pages.map(
          (p, i) => html`<figure style="margin:0"><figcaption class="note">${t("notes.page_n", { n: p.pageNo })}${p.preview ? ` · ${t("market.preview")}` : ""}</figcaption>${
            urls[i]
              ? html`<a href="${urls[i]}" target="_blank" rel="noopener"><img src="${urls[i]}" alt="${t("notes.page_n", { n: p.pageNo })}" style="width:100%;border:1px solid var(--line)"></a>`
              : html`<div style="aspect-ratio:3/4;border:1px solid var(--line);background:repeating-linear-gradient(45deg,#e4e3dc,#e4e3dc 8px,#f3f2ed 8px,#f3f2ed 16px);display:grid;place-items:center" class="note">${p.locked ? t("notes.unlock_on_buy") : t("notes.cannot_open")}</div>`
          }<span data-page="${p.pageNo}"></span></figure>`,
        )}</div>`
      : state.empty(t("notes.no_pages")),
  );
}

/**
 * 산 악보 보기(구매자 · 올린 선생님). 사기 전 화면은 악보마켓 상세(/market/:id) 하나뿐이다 —
 * 아직 사지 않았거나 로그인하지 않았으면 그쪽으로 보낸다(구매 동의를 건너뛰는 길을 두지 않는다).
 */
export async function notePage(el, { params }) {
  await whenReady();
  const toMarket = () => go(`/market/${params.id}`, { replace: true });
  if (!session.user) return toMarket();
  const r = await api.notePages(params.id).catch(() => null);
  if (!r) return toMarket();
  const n = r.note;
  const mine = n.expertId === session.me?.id;
  if (!r.purchased && !mine) return toMarket();
  el.innerHTML = String(html`<div class="wrap"><div class="pgh">${mine ? html`<a class="back" href="/pro/notes/${n.id}">${t("notes.manage")}</a>` : html`<a class="back" href="/my/notes">${t("my.menu.notes")}</a>`}
    <h1>${n.title}</h1><p>${[n.composer, td(n.category.name), teacherName(n.expertDisplayName), t("notes.pages", { n: n.pageCount })].filter(Boolean).join(" · ")}</p></div>
    <div class="pn"><div class="row" style="justify-content:flex-end;margin-bottom:12px"><button type="button" class="b sm dk" data-pdf="${n.id}">${t("mk.dl_pdf_n", { n: n.pageCount })}</button></div><div id="pages"></div><p class="note" style="margin-top:14px">${t("market.personal_use")}</p></div></div>`);
  bindNotePdf(el.querySelector(".pn"));
  await drawPages(el.querySelector("#pages"), r.pages);
}

export const NOTE_KIND = { annotated: t("notes.kind_annotated"), arrangement: t("notes.kind_arrangement"), composition: t("notes.kind_composition") };

/** 선생님: 내 악보 목록(상품 관리 › 악보마켓, 웹 v16) — 곡 · 작곡가 · 쪽수 | 가격 | 판매 건수 | 상태. 올리기 · 고치기는 pro-note.js */
export function renderMyNotes(box) {
  view(box, () => Promise.all([api.myNotes(), api.notePolicy().catch(() => null)]), ([{ notes }, policy]) => {
    const range = policy?.priceRange;
    return html`<div class="pn"><div class="row" style="justify-content:space-between;align-items:center;gap:12px"><h3 style="margin:0">${t("mk.my_title")} <small>${t("mk.my_count", { n: notes.filter((n) => n.status === "on_sale").length })}</small></h3><a class="b sm dk" href="/pro/notes/new">${t("mk.my_add")}</a></div>
      <p class="note" style="margin:8px 0 0">${t("mk.my_sub")}${range ? ` · ${t("mk.my_range", { min: range.min.toLocaleString(), max: range.max.toLocaleString() })}` : ""} · ${t("mk.my_flow")}</p>
      ${notes.length
        ? html`<div class="w15ls">${notes.map((n) => html`<a class="li" href="/pro/notes/${n.id}"><div class="gr"><b>${n.title}</b><small>${[n.composer, NOTE_KIND[n.kind], t("notes.pages", { n: n.pageCount })].filter(Boolean).join(" · ")}</small></div><span class="w15pr">${won(n.priceKrw)}</span><span class="w15sl">${n.salesCount ? t("mk.my_sold", { n: n.salesCount }) : "—"}</span>${noteChip(n.status)}</a>`)}</div>`
        : state.empty(t("mk.my_empty"), t("mk.my_empty_sub"))}</div>
      <p class="note" style="margin-top:12px">${t("mk.my_refund")}</p>`;
  });
}
