// 코멘트 노트(필기 악보 판매) — 수강생: 노트 보기 · 맛보기 · 구매. 선생님: 노트 만들기 · 쪽 올리기 · 검수 요청 · 판매 멈춤.
import { closedButton, tradeOpen } from "../trade.js";
import { teacherName } from "../labels.js";
import { api } from "../api.js";
import { startPayment } from "../pay-flow.js";
import { session, whenReady } from "../session.js";
import { busy, confirmDialog, dateText, html, state, toast, view, won } from "../shared/ui.js";
import { t, td } from "../shared/i18n.js";
import { uploadOne } from "../upload.js";
import { go } from "../router.js";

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

/** 수강생: 노트 상세 */
export async function notePage(el, { params }) {
  const data = await view(
    el,
    () => api.note(params.id),
    ({ note: n }) => html`<div class="wrap"><div class="pgh"><a class="back" href="/teachers/${n.expertId}">${teacherName(n.expertDisplayName)}</a><div class="eyebrow">Comment Note</div>
      <h1>${n.title}</h1><p>${n.composer ? `${n.composer} · ` : ""}${td(n.category.name)} · ${t("teacher.note_pages", { n: n.pageCount, preview: n.previewPages.length })}</p></div>
      <div class="cols"><div><div class="pn"><h3>${t("notes.about")}</h3>${n.description ? html`<p style="white-space:pre-line">${n.description}</p>` : html`<p class="sub">${t("notes.no_about")}</p>`}</div>
        <div class="pn"><h3>${t("notes.annotated_score")}</h3><div id="pages"></div></div></div>
      <aside class="stick"><div class="pn"><dl class="kv"><dt>${t("notes.price")}</dt><dd>${won(n.priceKrw)}</dd></dl><div id="buy" style="margin-top:16px"></div></div></aside></div></div>`,
  );
  if (!data) return;
  const n = data.note;
  await whenReady();
  const pagesEl = el.querySelector("#pages");
  const buyEl = el.querySelector("#buy");
  if (!session.user) {
    pagesEl.innerHTML = String(state.empty(t("notes.login_preview"), "", html`<a class="b" href="/login?next=${encodeURIComponent(`/notes/${n.id}`)}">${t("header.login")}</a>`));
    buyEl.innerHTML = String(html`<a class="b dk w" href="/login?next=${encodeURIComponent(`/notes/${n.id}`)}">${t("notes.login_buy")}</a>`);
    return;
  }
  const [r, open] = await Promise.all([api.notePages(n.id).catch((e) => (toast(e.message), null)), tradeOpen()]);
  if (!r) return;
  await drawPages(pagesEl, r.pages);
  const mine = n.expertId === session.me?.id;
  buyEl.innerHTML = String(
    r.purchased
      ? html`<p class="note">${t("notes.purchased")}</p>`
      : mine
        ? html`<a class="b w" href="/pro/notes/${n.id}">${t("notes.manage")}</a>`
        : !open
          ? closedButton("b dk w")
          : html`<button type="button" class="b dk w" id="buyBtn">${t("notes.buy_for", { price: won(n.priceKrw) })}</button><p class="note" style="margin-top:8px">${t("notes.pay_opens")}</p>`,
  );
  buyEl.querySelector("#buyBtn")?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const ok = await confirmDialog({ title: t("notes.buy_for", { price: won(n.priceKrw) }), body: t("teacher.sheet_refund_short"), ok: t("notes.pay") });
      if (!ok) return;
      const { order } = await api.purchaseNote(n.id);
      await startPayment(order.id);
    }),
  );
}

export const NOTE_KIND = { annotated: t("notes.kind_annotated"), arrangement: t("notes.kind_arrangement"), composition: t("notes.kind_composition") };
const COPYRIGHT_TEXT = {
  annotated: t("notes.right_own"),
  arrangement: t("notes.right_own"),
  composition: t("notes.right_mine"),
};

/** 선생님: 내 노트 목록(상품 관리 안) */
export function renderMyNotes(box) {
  const draw = () =>
    view(box, () => api.myNotes(), ({ notes }) =>
      html`<p style="text-align:right;margin-bottom:12px"><button type="button" class="b sm dk" data-new>${t("notes.new_note")}</button></p>${
        notes.length
          ? html`<div class="lst">${notes.map(
              (n) => html`<a href="/pro/notes/${n.id}">${noteChip(n.status)}<div class="gr"><b>${n.title}</b><small>${NOTE_KIND[n.kind] ?? t("notes.kind_annotated")} · ${td(n.category.name)} · ${t("notes.pages", { n: n.pageCount })} · ${won(n.priceKrw)}</small></div><span class="chev"></span></a>`,
            )}</div>`
          : state.empty(t("notes.no_notes"), t("notes.no_notes_sub"))
      }`,
    );
  draw();
  box.addEventListener("click", async (e) => {
    if (!e.target.closest("[data-new]")) return;
    const cats = session.expert?.categories ?? [];
    if (!cats.length) return toast(t("notes.no_fields"));
    const v = await confirmDialog({
      title: t("notes.register"),
      body: t("notes.register_body"),
      fields: [
        { key: "kind", label: t("notes.kind"), type: "select", options: Object.entries(NOTE_KIND), value: "annotated" },
        { key: "categoryId", label: t("request.field"), type: "select", options: cats.map((c) => [c.id, td(c.name)]), value: cats[0].id },
        { key: "title", label: t("notes.piece"), required: true },
        { key: "composer", label: t("notes.composer") },
        { key: "priceKrw", label: t("notes.price_label"), type: "number", required: true },
        { key: "description", label: t("notes.about"), type: "textarea" },
      ],
      ok: t("notes.save_draft"),
    });
    if (!v) return;
    await busy(null, async () => {
      const body = { kind: v.kind, categoryId: v.categoryId, title: v.title, priceKrw: v.priceKrw };
      if (v.composer) body.composer = v.composer;
      if (v.description) body.description = v.description;
      const { note } = await api.createNote(body);
      go(`/pro/notes/${note.id}`);
    });
  });
}

/** 선생님: 노트 편집 — 쪽 올리기 · 맛보기 쪽 · 저작권 확인 · 검수 요청 · 판매 멈춤/다시 */
export async function proNotePage(el, { params }) {
  const reload = () => proNotePage(el, { params });
  const data = await view(
    el,
    () => api.notePages(params.id),
    ({ note: n }) => {
      const editable = ["draft", "rejected", "paused", "on_sale"].includes(n.status);
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/pro/services">${t("nav.pro_services")}</a><div>${noteChip(n.status)}</div><h1>${n.title}</h1>
        <p>${n.composer ? `${n.composer} · ` : ""}${td(n.category.name)} · ${won(n.priceKrw)} · ${t("notes.registered_on", { date: dateText(n.createdAt) })}</p></div>
        ${n.status === "rejected" && n.reviewNote ? html`<div class="alert" style="margin-bottom:16px"><b>${t("notes.reject_reason")}</b><p style="margin-top:6px">${n.reviewNote}</p></div>` : ""}
        <div class="cols"><div><div class="pn"><h3>${t("notes.page_images")} <small>${t("notes.pages", { n: n.pageCount })}</small></h3>
          ${editable ? html`<p style="margin-bottom:12px"><label class="b sm" style="cursor:pointer">${t("notes.upload_pages")}<input type="file" id="up" accept="image/jpeg,image/png" multiple hidden></label> <small class="note">${t("notes.order_hint")}</small></p>` : ""}
          <div id="pages"></div></div></div>
        <aside class="stick"><div class="pn">
          <label class="lab">${t("notes.preview_pages")}</label><input class="inp" id="pv" value="${n.previewPages.join(", ")}" ${editable ? "" : "disabled"}>
          <label class="lab">${t("notes.tagline")} <small class="note">${t("notes.tagline_hint")}</small></label><input class="inp" id="tg" maxlength="60" value="${n.tagline ?? ""}" placeholder="${t("notes.tagline_ph")}" ${editable ? "" : "disabled"}>
          <label class="lab">${t("notes.includes")}</label><input class="inp" id="inc" value="${(n.includes ?? []).join(", ")}" placeholder="${t("notes.includes_ph")}" ${editable ? "" : "disabled"}>
          <label class="lab" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="cr" ${n.copyrightConfirmed ? "checked" : ""} ${editable ? "" : "disabled"}> ${COPYRIGHT_TEXT[n.kind] ?? COPYRIGHT_TEXT.annotated}</label>
          ${editable ? html`<button type="button" class="b w" id="save" style="margin-top:12px">${t("common.save")}</button>` : ""}
          <div style="display:grid;gap:8px;margin-top:8px">
            ${n.status === "draft" || n.status === "rejected" ? html`<button type="button" class="b dk w" data-step="submit">${t("notes.request_review")}</button>` : ""}
            ${n.status === "on_sale" ? html`<button type="button" class="b w" data-step="pause">${t("notes.pause")}</button><a class="b w" href="/notes/${n.id}">${t("notes.student_view")}</a>` : ""}
            ${n.status === "paused" ? html`<button type="button" class="b dk w" data-step="resume">${t("notes.resume")}</button>` : ""}
            ${n.status === "pending" ? html`<p class="note">${t("notes.reviewing")}</p>` : ""}
          </div></div></aside></div></div>`;
    },
  );
  if (!data) return;
  const n = data.note;
  await drawPages(el.querySelector("#pages"), data.pages);
  if (["draft", "rejected", "paused", "on_sale"].includes(n.status)) {
    for (const s of el.querySelectorAll("[data-page]")) {
      s.innerHTML = String(html` <button type="button" class="lnk" data-del="${s.dataset.page}" style="background:none;border:0;color:var(--mute);font-size:12px">${t("notes.delete_page")}</button>`);
    }
  }
  el.querySelector("#up")?.addEventListener("change", async (e) => {
    const files = [...e.target.files];
    let next = Math.max(0, ...data.pages.map((p) => p.pageNo)) + 1;
    try {
      for (const f of files) {
        const id = await uploadOne(f, undefined, undefined, "note_page");
        await api.setNotePage(n.id, next++, id);
      }
      toast(t("notes.pages_uploaded", { n: files.length }));
    } catch (err) {
      toast(err.message);
    }
    reload();
  });
  const noteForm = () => ({
    previewPages: [...new Set(el.querySelector("#pv").value.split(",").map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0))],
    copyrightConfirmed: el.querySelector("#cr").checked,
  });
  const marketForm = () => ({
    tagline: el.querySelector("#tg").value.trim() || null,
    includes: [...new Set(el.querySelector("#inc").value.split(",").map((x) => x.trim().slice(0, 20)).filter(Boolean))].slice(0, 8),
  });
  el.firstElementChild.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del]");
    if (del)
      busy(del, async () => {
        await api.deleteNotePage(n.id, del.dataset.del);
        reload();
      });
    const st = e.target.closest("[data-step]");
    if (st)
      busy(st, async () => {
        // 검수 요청 전에 화면의 미리보기 쪽 · 저작권 확인을 먼저 저장한다(저장을 따로 안 눌렀어도)
        if (st.dataset.step === "submit" && el.querySelector("#cr")) await api.updateNote(n.id, noteForm());
        await api.noteStep(n.id, st.dataset.step);
        toast({ submit: t("notes.review_requested"), pause: t("notes.paused_done"), resume: t("notes.resumed") }[st.dataset.step]);
        reload();
      });
    if (e.target.closest("#save"))
      busy(e.target.closest("#save"), async () => {
        await api.updateNote(n.id, noteForm());
        await api.setMarketCopy(n.id, marketForm());
        toast(t("notes.saved"));
        reload();
      });
  });
}
