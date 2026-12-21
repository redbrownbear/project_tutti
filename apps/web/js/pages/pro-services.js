// 선생님 상품 관리(코멘트 상품 · 악보 판매). 웹 v15: 온라인 · 대면 레슨 상품 만들기는 뺐다(레슨 편집 코드는 기존 상품용으로 남김).
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { refreshMe, session } from "../session.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, confirmDialog, esc, html, raw, state, toast, view, won } from "../shared/ui.js";
import { renderMyNotes } from "./notes.js";
import { renderIntake } from "./pro.js";

const STATUS = { active: [tr("pro.029"), "g"], paused: [tr("pro.030"), "m"], deleted: [tr("pro.031"), "m"] };

export async function proServicesPage(el, { query = {} } = {}) {
  // 웹 v15 ⑧: 탭 2개 — 악보 코멘트(상품 · 가격 · 접수 설정 · 상품 구성 · 진행 안내) / 악보마켓(판매 목록 · 코멘트 노트 보관함)
  let tab = query.tab === "market" ? "market" : "comment";
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${tr("pro.032")}</h1></div>
    <div class="gtabs" id="ptabs"></div>
    <div id="pt-comment" style="padding-bottom:80px"><p style="text-align:right;margin-bottom:12px"><button type="button" class="b sm" id="add">${tr("pro.035")}</button></p><div id="list"></div>
      <div class="cols" style="margin-top:16px"><div class="pn"><h3>${tr("po.intake")}</h3><div id="intake"></div></div>
        <div class="pn"><h3>${tr("ob.p_items")}</h3><ul class="obol"><li>${tr("tv.get_note")}</li><li>${tr("tv.get_answers")}</li><li>${tr("tv.get_fix")}</li><li>${tr("tv.get_scores")}</li></ul>
          <h3 style="margin-top:18px">${tr("ob.p_how")}</h3><ol class="obol"><li>${tr("ob.p_how1")}</li><li>${tr("ob.p_how2")}</li><li>${tr("ob.p_how3")}</li></ol></div></div></div>
    <div id="pt-market" style="padding-bottom:80px"><p class="note" style="margin-bottom:12px">${tr("po.market_sub")}</p><div id="more"></div></div></div>`);
  const tabs = () => {
    el.querySelector("#ptabs").innerHTML = String(html`<button type="button" data-ptab="comment" class="${tab === "comment" ? "on" : ""}">${tr("v15.sec_comment")}</button><button type="button" data-ptab="market" class="${tab === "market" ? "on" : ""}">${tr("nav.market")}</button>`);
    el.querySelector("#pt-comment").hidden = tab !== "comment";
    el.querySelector("#pt-market").hidden = tab !== "market";
  };
  tabs();
  el.querySelector("#ptabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ptab]");
    if (!b) return;
    tab = b.dataset.ptab;
    history.replaceState(null, "", `/pro/services${tab === "market" ? "?tab=market" : ""}`);
    tabs();
  });
  renderIntake(el.querySelector("#intake"));
  const listEl = el.querySelector("#list");
  let categories = session.expert?.categories ?? [];
  let mine = [];
  let incl = null;
  if (session.expert?.id) api.expert(session.expert.id).then((r) => (incl = r.expert?.policies?.crit_included_minutes ?? null)).catch(() => {});
  const priceLines = (s) => html`<b>${typeof incl === "number" && s.perMinuteKrw ? tr("po.price_upto", { min: incl, price: won(s.priceKrw) }) : won(s.priceKrw)}</b>${s.perMinuteKrw ? html`<small class="note">${tr("po.price_per", { price: won(s.perMinuteKrw) })}</small>` : ""}`;
  const draw = () =>
    view(listEl, () => api.myServices(), ({ services }) => {
      mine = services;
      // 웹 v15: 첫 출시는 코멘트 · 악보 판매만 — 레슨 상품은 목록에서도 뺀다
      const shown = services.filter((s) => s.status !== "deleted" && s.kind === "crit");
      return shown.length
        ? html`${shown.map((s) => html`<div class="pn psvc"><div class="pst"><span class="st ${STATUS[s.status][1]}">${STATUS[s.status][0]}</span><b>${s.title}</b><small class="note">${td(s.category?.name) ?? ""} · ${tr("pro.038", { mediaType: MEDIA_TYPE[s.mediaType] ?? s.mediaType })}</small></div>
            <div class="psp">${priceLines(s)}</div>
            <div class="acts"><button type="button" class="b sm" data-price="${s.id}">${tr("po.price_change")}</button><button type="button" class="b sm" data-edit="${s.id}" data-title="${s.title}" data-price="${s.priceKrw}" data-per-min="${s.perMinuteKrw ?? ""}" data-media="${s.mediaType}" data-desc="${s.description ?? ""}" data-kind="${s.kind}">${tr("pro.045")}</button><button type="button" class="b sm" data-toggle="${s.id}" data-to="${s.status === "active" ? "paused" : "active"}">${s.status === "active" ? tr("pro.030") : tr("pro.040")}</button><button type="button" class="b sm rd" data-del="${s.id}" data-title="${s.title}">${tr("pro.046")}</button></div></div>`)}`
        : state.empty(tr("pro.048"), tr("pro.049"));
    });
  draw();
  renderMyNotes(el.querySelector("#more"));
  // 가격 바꾸기: 작은 팝업 + 5 · 8 · 12분 예시
  listEl.addEventListener("click", async (e) => {
    const pb = e.target.closest("[data-price]:not([data-edit])");
    if (!pb) return;
    const s = mine.find((x) => x.id === pb.dataset.price);
    const ex = (b, m) => (typeof incl === "number" ? [5, 8, 12].map((x) => `${tr("ob.p_min", { n: x })} ${won(b + Math.max(0, x - incl) * (m || 0))}`).join(" · ") : "");
    const v = await confirmDialog({
      title: tr("po.price_change"),
      body: esc(ex(s.priceKrw, s.perMinuteKrw)),
      fields: [
        { key: "priceKrw", label: typeof incl === "number" ? tr("ob.p_base", { min: incl }) : tr("ob.p_base_plain"), type: "number", value: s.priceKrw },
        { key: "perMinuteKrw", label: tr("ob.p_per"), type: "number", value: s.perMinuteKrw ?? "" },
      ],
      ok: tr("pro.086"),
      validate: (x) => (!(Number(x.priceKrw) >= 1000) || Number(x.priceKrw) % 1000 || (x.perMinuteKrw && Number(x.perMinuteKrw) % 1000) ? tr("ob.p_unit") : null),
    });
    if (!v) return;
    busy(pb, async () => {
      await api.updateService(s.id, { priceKrw: Number(v.priceKrw), perMinuteKrw: v.perMinuteKrw ? Number(v.perMinuteKrw) : null });
      toast(tr("pro.087"));
      draw();
    });
  });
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
