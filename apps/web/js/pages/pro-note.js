// 선생님: 악보마켓에 악보 올리기 · 고치기(웹 v17 시안 '악보마켓에 악보 올리기' — 시작 준비와 같은 전체 화면 틀 #ob16su).
// 악보 파일(PDF 또는 이미지 여러 장) → 쪽 미리보기(1쪽 = 맛보기) → 악보 정보 → 저작권 확인 → 판매 신청.
// 종류와 맛보기 구절은 판매를 신청하면 고칠 수 없다(서버) → 처음부터 고르게 하고, 맛보기 · 소개 문구는 접어 둔다.
// ?box=주문id: 코멘트 노트 보관함에서 온 것 — 그 주문에 보낸 코멘트 노트 쪽 그림을 가져와 채운다.
// 서버는 쪽 이미지만 받는다 — PDF는 이 브라우저에서 쪽마다 그림으로 바꿔 올린다(pdf-pages.js).
import { api } from "../api.js";
import { formatPriceInput, priceNumber, priceProblem, priceText, unitText } from "../price-input.js";
import { PDF_MAX_PAGES, pdfToImages } from "../pdf-pages.js";
import { go } from "../router.js";
import { session, whenReady } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, dateText, html, raw, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";
import { NOTE_KIND, noteChip } from "./notes.js";
import { br } from "./ob-form.js";
import { latestSubmission, pieceTitle, splitComments } from "./tv16.js";

const IMG_TYPES = ["image/jpeg", "image/png"];
// 쪽 미리보기는 여섯 장까지 보이고 나머지는 '＋N쪽'
const SHOWN = 6;
const COPYRIGHT_TEXT = { annotated: t("o16.su3_copyright"), arrangement: t("notes.right_own"), composition: t("notes.right_mine") };

export async function proNotePage(el, { params, query = {} }) {
  await whenReady();
  const isNew = params.id === "new";
  const loaded = isNew
    ? { note: null, pages: [], policy: await api.notePolicy().catch(() => null) }
    : await view(el, () => Promise.all([api.notePages(params.id), api.notePolicy().catch(() => null)]).then(([d, policy]) => ({ ...d, policy })), () => "");
  if (!loaded) return;
  const { note: n, policy } = loaded;
  const status = n?.status ?? "new";
  // 임시 저장 · 반려: 전부 고침 / 판매 중 · 멈춤: 가격과 소개 문구만 / 검수 중 · 판매 중지: 보기만
  const editable = ["new", "draft", "rejected"].includes(status);
  const selling = ["on_sale", "paused"].includes(status);
  const cats = session.expert?.categories ?? [];
  if (isNew && !cats.length) {
    toast(t("notes.no_fields"));
    return go("/pro/services?tab=market", { replace: true });
  }
  // 새로 고른 쪽(files). 없으면 서버에 있는 쪽을 보여 준다
  const st = { files: null, label: "", sub: "", urls: [], kind: n?.kind ?? "annotated", bars: n?.previewBars ?? 8, noteId: n?.id ?? null };
  const dis = (on) => (on ? "" : raw(" disabled"));
  const range = policy?.priceRange;
  const unit = policy?.priceUnitKrw ?? 1000;
  const priceRule = { unit, min: range?.min ?? unit, max: range?.max ?? Infinity };
  const priceHint = [range ? `${range.min.toLocaleString()}~${range.max.toLocaleString()}` : "", policy?.priceUnitKrw ? t("mk.up_unit", { unit: unitText(unit) }) : ""].filter(Boolean).join(" · ");
  const rq = editable ? html` <em class="rq">${t("join.required")}</em>` : "";
  const input = (id, value, ph, on, extra = "") => html`<input class="w15in" id="${id}" value="${value}" placeholder="${ph}" autocomplete="off"${raw(extra)}${dis(on)}>`;

  document.body.classList.add("onb");
  el.innerHTML = String(html`<div id="ob16su"><div class="top"><div class="r1"><a class="bk" href="/pro/services?tab=market">‹ ${t("mk.up_back")}</a></div><div class="r2"><b>${t("mk.up_title")}</b></div></div>
    <div class="sc"><div class="in"><h2>${isNew ? br(t("o16.su3_q")) : n.title}</h2><p class="sub">${isNew ? t("mk.up_sub") : html`${n.status === "pending" ? html`<span class="st y">${t("ps.reviewing")}</span>` : noteChip(n.status)} ${t("notes.registered_on", { date: dateText(n.createdAt) })}`}</p>
    ${["rejected", "suspended"].includes(status) && n.reviewNote ? html`<div class="obalert"><b>${t(status === "rejected" ? "notes.reject_reason" : "mk.up_suspended")}</b><p style="white-space:pre-line">${n.reviewNote}</p></div>` : ""}
    ${status === "pending" ? html`<div class="card soft"><h3>${t("notes.reviewing")}</h3></div>` : ""}
    <div class="card"><h3>${t("mk.up_file")}${rq} <small>${t("mk.up_file_sub")}</small></h3><div id="fc"></div>
      <input type="file" id="fpdf" accept="application/pdf" hidden><input type="file" id="fimg" accept="${IMG_TYPES.join(",")}" multiple hidden></div>
    <div class="card"><h3>${t("mk.up_info")}${rq}</h3>
      <label class="one"><span>${t("notes.kind")}</span></label><div class="ch" id="kinds">${Object.entries(NOTE_KIND).map(([k, name]) => html`<button type="button" class="${st.kind === k ? "on" : ""}" data-kind="${k}"${dis(editable)}>${name}</button>`)}</div>
      ${isNew && cats.length > 1 ? html`<label class="one"><span>${t("home.instrument")}</span><select class="w15in" id="cat">${cats.map((c) => html`<option value="${c.id}">${td(c.name)}</option>`)}</select></label>` : ""}
      <div class="g2"><label><span>${t("mk.up_piece")}</span>${input("ti", n?.title ?? "", t("mk.up_piece_ph"), editable, ' maxlength="200"')}</label>
        <label><span>${t("notes.composer")}</span>${input("co", n?.composer ?? "", t("mk.up_composer_ph"), editable, ' maxlength="200"')}</label></div>
      <label class="one"><span>${t("mk.up_price")}${priceHint ? ` · ${priceHint}` : ""}</span>${input("pr", priceText(n?.priceKrw ?? 0), t("mk.up_price_ph"), editable || selling, ' inputmode="numeric" maxlength="9"')}<small class="w15ph" id="prh" hidden></small></label>
      ${selling ? html`<p class="sm">${t("mk.up_price_selling")}</p>` : ""}</div>
    <details class="card w17more"${isNew ? "" : raw(" open")}><summary><h3>${t("mk.up_copy")} <small>${t("mk.up_copy_sub")}</small></h3></summary>
      <label class="one"><span>${t("mk.preview_pick")}</span></label><div class="ch" id="bars">${[4, 6, 8].map((b) => html`<button type="button" class="${st.bars === b ? "on" : ""}" data-bars="${b}"${dis(editable)}>${t("mk.bars", { n: b })}</button>`)}</div><p class="sm">${t("mk.preview_pick_hint")}</p>
      <label class="one"><span>${t("notes.tagline")} · ${t("notes.tagline_hint")}</span>${input("tg", n?.tagline ?? "", t("notes.tagline_ph"), editable || selling, ' maxlength="60"')}</label>
      <label class="one"><span>${t("notes.includes")}</span>${input("inc", (n?.includes ?? []).join(", "), t("notes.includes_ph"), editable || selling)}</label></details>
    <label class="ok"><input type="checkbox" id="cr"${n?.copyrightConfirmed ? raw(" checked") : ""}${dis(editable)}><span id="crt">${COPYRIGHT_TEXT[st.kind]}</span></label>
    <p class="w15why" id="why" hidden></p><p class="sm" id="work" role="status" aria-live="polite"></p>
    <div class="ft">${editable ? html`${isNew ? html`<a class="sec" href="/pro/services?tab=market">${t("common.cancel")}</a>` : ""}<button type="button" class="sec" data-save>${t("notes.save_draft")}</button><button type="button" class="pri" data-submit>${t("mk.up_submit")}</button>` : ""}
      ${selling ? html`<a class="sec" href="/market/${n.id}">${t("notes.student_view")}</a><button type="button" class="sec" data-step="${status === "on_sale" ? "pause" : "resume"}">${t(status === "on_sale" ? "notes.pause" : "notes.resume")}</button><button type="button" class="pri" data-save>${t("common.save")}</button>` : ""}</div></div></div></div>`);

  const $ = (sel) => el.querySelector(sel);
  const fc = $("#fc");
  const work = (text) => ($("#work").textContent = text);
  const pageCount = () => (st.files ? st.files.length : loaded.pages.length);

  /** 아직 못 채운 칸 이름을 버튼 위에, 가격이 규칙에 안 맞는 이유를 칸 아래에 보인다. 다 채워야 판매 신청이 켜진다 */
  function check() {
    const price = priceNumber($("#pr").value);
    const bad = price ? priceProblem(price, priceRule) : "";
    $("#prh").textContent = bad;
    $("#prh").hidden = !bad;
    const go2 = $("[data-submit]");
    if (!go2) return;
    const miss = [[pageCount() > 0, "mk.up_file"], [$("#ti").value.trim(), "mk.up_piece"], [$("#co").value.trim(), "notes.composer"], [price && !bad, "mk.up_price_name"], [$("#cr").checked, "v17d.f_copyright"]].filter(([ok]) => !ok).map(([, k]) => t(k));
    $("#why").innerHTML = miss.length ? String(html`<b>${miss.join(" · ")}</b>${t("v17a.why")}`) : "";
    $("#why").hidden = !miss.length;
    go2.disabled = miss.length > 0;
  }

  /** 악보 파일 칸: 고른 것이 없으면 올리기 버튼 둘, 있으면 쪽 미리보기(1쪽 = 맛보기) */
  async function drawFiles() {
    const count = pageCount();
    if (!count) {
      fc.innerHTML = String(editable
        ? html`<div class="w15up2"><button type="button" class="file" data-pick="pdf"><b>${t("mk.up_pdf")}</b><small>${t("mk.up_pdf_sub")}</small></button><button type="button" class="file" data-pick="img"><b>${t("mk.up_img")}</b><small>${t("mk.up_img_sub")}</small></button></div><p class="sm" style="margin-top:8px">${t("mk.up_preview_hint")}</p>`
        : html`<p class="sm">${t("notes.no_pages")}</p>`);
      return;
    }
    const urls = st.files
      ? st.urls
      : await Promise.all(loaded.pages.slice(0, SHOWN).map((p) => (p.mediaId ? api.mediaAccess(p.mediaId).then((a) => a.url, () => null) : null)));
    const nos = st.files ? st.files.map((_, i) => i + 1) : loaded.pages.map((p) => p.pageNo);
    fc.innerHTML = String(html`<div class="w15pgs">${nos.slice(0, SHOWN).map((no, i) => html`<div class="pg${i ? "" : " cv"}">${urls[i] ? html`<img src="${urls[i]}" alt="${t("notes.page_n", { n: no })}" draggable="false">` : ""}<i>${t("notes.page_n", { n: no })}</i>${i === 0 ? html`<em>${t("market.preview")}</em>` : ""}</div>`)}${count > SHOWN ? html`<div class="pg more">＋${t("notes.pages", { n: count - SHOWN })}</div>` : ""}</div>
      <div class="w15fm"><div><b>${st.files ? st.label : t("mk.up_saved_pages", { n: count })}</b><small>${st.sub || t("mk.up_first_preview")}</small></div>${editable ? html`<button type="button" class="lnk" data-repick>${t("mk.up_repick")}</button>` : ""}</div>`);
  }

  function setFiles(files, label, sub = "") {
    for (const u of st.urls) URL.revokeObjectURL(u);
    st.files = files;
    st.label = label;
    st.sub = sub;
    st.urls = (files ?? []).slice(0, SHOWN).map((f) => URL.createObjectURL(f));
    drawFiles();
    check();
  }

  $("#fpdf").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (f.type !== "application/pdf" && !/\.pdf$/i.test(f.name)) return toast(t("mk.up_not_pdf"));
    work(t("mk.up_reading_pdf"));
    try {
      const pages = await pdfToImages(f, (done, total) => work(t("mk.up_reading_pdf_n", { done, total })));
      setFiles(pages, t("mk.up_pdf_label", { name: f.name, n: pages.length }));
    } catch (err) {
      toast(err.message);
    }
    work("");
  });
  $("#fimg").addEventListener("change", (e) => {
    const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    e.target.value = "";
    if (!files.length) return;
    if (files.some((f) => !IMG_TYPES.includes(f.type))) return toast(t("mk.up_not_image"));
    if (files.length > PDF_MAX_PAGES) return toast(t("mk.pdf_too_long", { n: PDF_MAX_PAGES }));
    setFiles(files, t("mk.up_img_label", { n: files.length }));
  });

  /** 화면 값을 읽는다. 빠진 것이 있으면 안내 문구를 던진다(서버가 다시 확인한다) */
  function read(forSubmit) {
    const f = {
      title: $("#ti").value.trim(),
      composer: $("#co").value.trim(),
      priceKrw: priceNumber($("#pr").value),
      copyrightConfirmed: $("#cr").checked,
    };
    if (!f.title) throw new Error(t("mk.up_need_piece"));
    if (!(f.priceKrw > 0)) throw new Error(t("mk.up_need_price"));
    if (forSubmit && !pageCount()) throw new Error(t("mk.up_need_file"));
    if (forSubmit && !f.copyrightConfirmed) throw new Error(t("mk.up_need_right"));
    return f;
  }

  const marketCopy = () => ({ tagline: $("#tg").value.trim() || null, includes: [...new Set($("#inc").value.split(",").map((x) => x.trim().slice(0, 20)).filter(Boolean))].slice(0, 8) });

  /** 저장: 노트 만들기(처음) → 고친 값 → 새로 고른 쪽 올리기 → 소개 문구 → (판매 신청). 중간에 실패해도 만든 노트는 임시 저장으로 남는다 */
  async function save(submit) {
    const f = read(submit);
    work(t("mk.up_saving"));
    if (!st.noteId) {
      const { note } = await api.createNote({ categoryId: $("#cat")?.value ?? cats[0].id, kind: st.kind, title: f.title, ...(f.composer ? { composer: f.composer } : {}), priceKrw: f.priceKrw, previewBars: st.bars, copyrightConfirmed: f.copyrightConfirmed });
      st.noteId = note.id;
      history.replaceState(null, "", `/pro/notes/${note.id}`);
    } else {
      await api.updateNote(st.noteId, { kind: st.kind, title: f.title, composer: f.composer || null, priceKrw: f.priceKrw, previewBars: st.bars, copyrightConfirmed: f.copyrightConfirmed });
    }
    if (st.files) {
      // 다시 올린 쪽으로 통째로 바꾼다: 1쪽부터 덮어쓰고, 예전 쪽 중 남는 번호는 지운다
      for (const [i, file] of st.files.entries()) {
        work(t("mk.up_uploading_n", { done: i + 1, total: st.files.length }));
        await api.setNotePage(st.noteId, i + 1, await uploadOne(file, undefined, undefined, "note_page"));
      }
      for (const p of loaded.pages) if (p.pageNo > st.files.length) await api.deleteNotePage(st.noteId, p.pageNo);
    }
    await api.setMarketCopy(st.noteId, marketCopy());
    if (submit) {
      work(t("mk.up_submitting"));
      await api.noteStep(st.noteId, "submit");
    }
  }

  el.firstElementChild.addEventListener("input", (e) => {
    if (e.target.id === "pr") formatPriceInput(e.target);
    check();
  });
  el.firstElementChild.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-pick]");
    if (pick) return void $(pick.dataset.pick === "pdf" ? "#fpdf" : "#fimg").click();
    if (e.target.closest("[data-repick]")) {
      // 지금 쪽은 그대로 두고 고르기 버튼만 다시 보여 준다(새로 골라 저장해야 바뀐다)
      fc.innerHTML = String(html`<div class="w15up2"><button type="button" class="file" data-pick="pdf"><b>${t("mk.up_pdf")}</b><small>${t("mk.up_pdf_sub")}</small></button><button type="button" class="file" data-pick="img"><b>${t("mk.up_img")}</b><small>${t("mk.up_img_sub")}</small></button></div><p class="sm" style="margin-top:8px"><button type="button" class="lnk" data-keep>${t("mk.up_keep")}</button></p>`);
      return;
    }
    if (e.target.closest("[data-keep]")) return void drawFiles();
    const kind = e.target.closest("[data-kind]");
    if (kind && editable) {
      st.kind = kind.dataset.kind;
      for (const b of el.querySelectorAll("[data-kind]")) b.classList.toggle("on", b === kind);
      // 종류가 바뀌면 저작권 확인 문구도 달라지므로 다시 확인받는다
      $("#crt").textContent = COPYRIGHT_TEXT[st.kind];
      $("#cr").checked = false;
      check();
      return;
    }
    const bar = e.target.closest("[data-bars]");
    if (bar && editable) {
      st.bars = Number(bar.dataset.bars);
      for (const b of el.querySelectorAll("[data-bars]")) b.classList.toggle("on", b === bar);
      return;
    }
    const step = e.target.closest("[data-step]");
    if (step)
      return void busy(step, async () => {
        await api.noteStep(n.id, step.dataset.step);
        toast(t(step.dataset.step === "pause" ? "notes.paused_done" : "notes.resumed"));
        proNotePage(el, { params: { id: n.id } });
      });
    const sv = e.target.closest("[data-save], [data-submit]");
    if (!sv) return;
    const submit = sv.hasAttribute("data-submit");
    busy(sv, async () => {
      try {
        if (selling) {
          const price = priceNumber($("#pr").value);
          if (!(price > 0)) throw new Error(t("mk.up_need_price"));
          if (price !== n.priceKrw) await api.updateNote(n.id, { priceKrw: price });
          await api.setMarketCopy(n.id, marketCopy());
          toast(t("notes.saved"));
          return proNotePage(el, { params: { id: n.id } });
        }
        await save(submit);
        toast(t(submit ? "mk.up_submitted" : "notes.saved"));
        if (submit) return go("/pro/services?tab=market");
        proNotePage(el, { params: { id: st.noteId } });
      } finally {
        work("");
      }
    });
  });
  drawFiles();
  check();
  if (isNew && query.box) fromBox(query.box);

  /** 코멘트 노트 보관함에서 온 것: 곡 이름을 채우고 보낸 쪽 그림을 가져온다. 못 받으면 직접 올린다 */
  async function fromBox(orderId) {
    work(t("mk.up_box_loading"));
    try {
      const [{ order }, sub] = await Promise.all([api.order(orderId), latestSubmission(orderId)]);
      if (!$("#ti").value) $("#ti").value = pieceTitle(order, sub);
      if (!$("#co").value) $("#co").value = order.piece?.composer ?? "";
      const { pages } = splitComments((await api.comments(sub.id)).comments);
      const files = await Promise.all(pages.slice(0, PDF_MAX_PAGES).map(async (c) => {
        const r = await fetch((await api.mediaAccess(c.attachment.mediaId)).url);
        if (!r.ok) throw new Error(t("mk.up_box_failed"));
        const blob = await r.blob();
        const png = blob.type === "image/png";
        return new File([blob], `note-${c.pageNo}.${png ? "png" : "jpg"}`, { type: png ? "image/png" : "image/jpeg" });
      }));
      if (files.length && !st.files) setFiles(files, t("mk.up_box_label", { n: files.length }), t("mk.up_box_sub"));
    } catch {
      toast(t("mk.up_box_failed"));
    }
    work("");
    check();
  }
}
