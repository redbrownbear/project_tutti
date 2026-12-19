// 선생님 상품 관리(코멘트 상품 · 악보 판매). 웹 v15: 온라인 · 대면 레슨 상품 만들기는 뺐다(레슨 편집 코드는 기존 상품용으로 남김).
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { refreshMe, session } from "../session.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, confirmDialog, esc, html, raw, state, toast, view, won } from "../shared/ui.js";
import { renderMyNotes } from "./notes.js";

const STATUS = { active: [tr("pro.029"), "g"], paused: [tr("pro.030"), "m"], deleted: [tr("pro.031"), "m"] };

export async function proServicesPage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Products</div><h1>${tr("pro.032")}</h1><p>${tr("pro.033")}</p></div>
    <div style="padding-bottom:80px"><p style="text-align:right;margin-bottom:12px"><button type="button" class="b dk" id="add">${tr("pro.035")}</button></p><div id="list"></div>
    <div class="pn" style="margin-top:16px"><h3>${tr("pro.036")} <small class="note">${tr("pro.037")}</small></h3><div id="more"></div></div></div></div>`);
  const listEl = el.querySelector("#list");
  let categories = session.expert?.categories ?? [];
  let mine = [];
  const draw = () =>
    view(listEl, () => api.myServices(), ({ services }) => {
      mine = services;
      // 웹 v15: 첫 출시는 코멘트 · 악보 판매만 — 레슨 상품은 목록에서도 뺀다
      const shown = services.filter((s) => s.status !== "deleted" && s.kind !== "lesson");
      return shown.length
        ? html`<div class="tblw"><table class="tbl stk"><thead><tr><th>${tr("pro.047")}</th><th>${tr("pro.041")}</th><th>${tr("pro.042")}</th><th>${tr("pro.043")}</th><th class="r">${tr("pro.044")}</th><th></th></tr></thead><tbody>${shown.map(
            (s) => html`<tr><td class="ttl"><b>${s.title}</b></td><td data-l="${tr("pro.041")}">${td(s.category?.name) ?? ""}</td><td data-l="${tr("pro.042")}">${s.kind === "lesson" ? lessonText(s.lessonOptions) : tr("pro.038", { mediaType: MEDIA_TYPE[s.mediaType] ?? s.mediaType })}</td><td data-l="${tr("pro.043")}">${raw(`<span class="st ${STATUS[s.status][1]}">${STATUS[s.status][0]}</span>`)}</td><td class="r" data-l="${tr("pro.044")}">${won(s.priceKrw)}${s.perMinuteKrw ? html`<br><small class="note">${tr("pro.039", { perMinute: won(s.perMinuteKrw) })}</small>` : ""}</td>
              <td class="r acts" style="white-space:nowrap"><button type="button" class="b sm" data-edit="${s.id}" data-title="${s.title}" data-price="${s.priceKrw}" data-per-min="${s.perMinuteKrw ?? ""}" data-media="${s.mediaType}" data-desc="${s.description ?? ""}" data-kind="${s.kind}">${tr("pro.045")}</button> <button type="button" class="b sm" data-toggle="${s.id}" data-to="${s.status === "active" ? "paused" : "active"}">${s.status === "active" ? tr("pro.030") : tr("pro.040")}</button> <button type="button" class="b sm rd" data-del="${s.id}" data-title="${s.title}">${tr("pro.046")}</button></td></tr>`,
          )}</tbody></table></div>`
        : state.empty(tr("pro.048"), tr("pro.049"));
    });
  draw();
  renderMyNotes(el.querySelector("#more"));
  el.querySelector("#add").addEventListener("click", async () => {
    if (!categories.length) {
      await refreshMe();
      categories = session.expert?.categories ?? [];
    }
    if (!categories.length) return toast(tr("pro.050"));
    const v = await confirmDialog({
      title: tr("pro.070"),
      fields: [
        { key: "categoryId", label: tr("pro.041"), type: "select", options: categories.map((c) => [c.id, td(c.name)]), value: categories[0].id },
        { key: "title", label: tr("pro.053"), required: true, placeholder: tr("pro.071") },
        { key: "mediaType", label: tr("pro.072"), type: "select", options: Object.entries(MEDIA_TYPE), value: "video" },
        { key: "priceKrw", label: tr("pro.073"), type: "number", required: true },
        { key: "perMinuteKrw", label: tr("pro.074"), type: "number", placeholder: tr("pro.075") },
        { key: "description", label: tr("pro.063"), type: "textarea" },
      ],
      body: tr("pro.076"),
      ok: tr("pro.064"),
    });
    if (!v) return;
    await busy(null, async () => {
      const body = { categoryId: v.categoryId, title: v.title, mediaType: v.mediaType, priceKrw: v.priceKrw };
      if (v.perMinuteKrw && ["video", "audio"].includes(v.mediaType)) body.perMinuteKrw = v.perMinuteKrw;
      if (v.description) body.description = v.description;
      await api.createService(body);
      toast(tr("pro.077"));
      draw();
    });
  });
  listEl.addEventListener("click", async (e) => {
    const ed = e.target.closest("[data-edit]");
    const tg = e.target.closest("[data-toggle]");
    const del = e.target.closest("[data-del]");
    if (del) {
      if (!(await confirmDialog({ title: tr("pro.078"), body: tr("pro.079", { title: esc(del.dataset.title) }), ok: tr("pro.046"), danger: true }))) return;
      await busy(del, async () => {
        await api.updateService(del.dataset.del, { status: "deleted" });
        toast(tr("pro.080"));
        draw();
      });
      return;
    }
    if (ed) {
      const lessonKind = ed.dataset.kind === "lesson";
      const o = mine.find((x) => x.id === ed.dataset.edit)?.lessonOptions ?? null;
      const v = await confirmDialog({
        title: tr("pro.081"),
        body: lessonKind ? tr("pro.082") : "",
        fields: [
          { key: "title", label: tr("pro.053"), required: true, value: ed.dataset.title },
          ...(lessonKind
            ? [
                { key: "offline", label: tr("pro.083"), type: "number", value: o?.offline?.priceKrw ?? "" },
                { key: "location", label: tr("pro.057"), value: o?.offline?.location ?? "" },
                { key: "online", label: tr("pro.084"), type: "number", value: o?.online?.priceKrw ?? "" },
                { key: "timeNote", label: tr("pro.061"), value: o?.timeNote ?? "" },
              ]
            : [
                { key: "priceKrw", label: tr("pro.073"), type: "number", required: true, value: ed.dataset.price },
                ...(["video", "audio"].includes(ed.dataset.media)
                  ? [{ key: "perMinuteKrw", label: tr("pro.085"), type: "number", value: ed.dataset.perMin }]
                  : []),
              ]),
          { key: "description", label: tr("pro.063"), type: "textarea", value: ed.dataset.desc },
        ],
        ok: tr("pro.086"),
      });
      if (!v) return;
      let lessonOptions;
      if (lessonKind && o) {
        if (v.offline == null && v.online == null) return toast(tr("pro.065"));
        if (v.offline != null && !v.location) return toast(tr("pro.067"));
        lessonOptions = {
          durationMin: o.durationMin,
          weekdays: o.weekdays ?? [],
          ...(v.offline != null ? { offline: { priceKrw: v.offline, location: v.location } } : {}),
          ...(v.online != null ? { online: { priceKrw: v.online } } : {}),
          ...(v.timeNote ? { timeNote: v.timeNote } : {}),
        };
      }
      await busy(ed, async () => {
        await api.updateService(ed.dataset.edit, { title: v.title, ...(lessonKind ? (lessonOptions ? { lessonOptions } : {}) : { priceKrw: v.priceKrw, ...(["video", "audio"].includes(ed.dataset.media) ? { perMinuteKrw: v.perMinuteKrw || null } : {}) }), description: v.description });
        toast(tr("pro.087"));
        draw();
      });
    }
    if (tg) {
      await busy(tg, async () => {
        await api.updateService(tg.dataset.toggle, { status: tg.dataset.to });
        draw();
      });
    }
  });
}

function lessonText(o) {
  if (!o) return tr("pro.092");
  const m = [o.offline ? tr("pro.159", { price: won(o.offline.priceKrw) }) : "", o.online ? tr("pro.160", { price: won(o.online.priceKrw) }) : ""].filter(Boolean).join(" · ");
  return tr("pro.161", { durationMin: o.durationMin, m: m });
}
