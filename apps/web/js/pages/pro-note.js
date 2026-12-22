// 선생님: 악보마켓에 악보 올리기 · 고치기(웹 v16 시안 '악보마켓에 악보 올리기').
// 악보 파일(PDF 또는 이미지 여러 장) → 쪽 미리보기(1쪽 = 맛보기) → 악보 정보 → 저작권 확인 → 판매 신청.
// 서버는 쪽 이미지만 받는다 — PDF는 이 브라우저에서 쪽마다 그림으로 바꿔 올린다(pdf-pages.js).
import { api } from "../api.js";
import { PDF_MAX_PAGES, pdfToImages } from "../pdf-pages.js";
import { go } from "../router.js";
import { session, whenReady } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, dateText, html, raw, toast, view, won } from "../shared/ui.js";
import { uploadOne } from "../upload.js";
import { NOTE_KIND, noteChip } from "./notes.js";

const IMG_TYPES = ["image/jpeg", "image/png"];
// 쪽 미리보기는 여섯 장까지 보이고 나머지는 '＋N쪽'
const SHOWN = 6;
const COPYRIGHT_TEXT = { annotated: t("notes.right_own"), arrangement: t("notes.right_own"), composition: t("notes.right_mine") };

/**
 * embed: 시작 준비 ③(가입 뒤 첫 설정)처럼 다른 화면 안에 올리기 양식만 넣을 때. 머리와 아래 버튼 줄을 그리지 않고,
 * 돌려준 submit()을 바깥 버튼이 부른다(판매 신청까지). 올릴 수 없는 상태면 null을 돌려준다.
 */
export async function proNotePage(el, { params, embed = false }) {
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
    if (embed) return null;
    toast(t("notes.no_fields"));
    return go("/pro/services?tab=market", { replace: true });
  }
  // 새로 고른 쪽(files). 없으면 서버에 있는 쪽을 보여 준다
  const st = { files: null, label: "", urls: [], kind: n?.kind ?? "annotated", bars: n?.previewBars ?? 8, noteId: n?.id ?? null };
  const dis = (on) => (on ? "" : raw(" disabled"));
  const range = policy?.priceRange;
  const priceHint = [range ? `${range.min.toLocaleString()}~${range.max.toLocaleString()}` : "", policy?.priceUnitKrw ? t("mk.up_unit", { unit: policy.priceUnitKrw.toLocaleString() }) : ""].filter(Boolean).join(" · ");

  el.innerHTML = String(html`<div class="${embed ? "mkup emb" : "wrap mkup"}">${embed ? "" : html`<div class="pgh"><a class="back" href="/pro/services?tab=market">${t("nav.pro_services")}</a>${n ? html`<div>${noteChip(n.status)}</div>` : ""}
      <h1>${isNew ? t("mk.up_title") : n.title}</h1><p>${isNew ? t("mk.up_sub") : t("notes.registered_on", { date: dateText(n.createdAt) })}</p></div>`}
    ${["rejected", "suspended"].includes(status) && n.reviewNote ? html`<div class="alert" style="margin-bottom:16px"><b>${t(status === "rejected" ? "notes.reject_reason" : "mk.up_suspended")}</b><p style="margin-top:6px;white-space:pre-line">${n.reviewNote}</p></div>` : ""}
    ${status === "pending" ? html`<div class="alert gd" style="margin-bottom:16px"><b>${t("notes.reviewing")}</b></div>` : ""}
    <div class="pn"><h3>${t("mk.up_file")} ${editable ? html`<em class="rq">${t("join.required")}</em>` : ""} <small>${t("mk.up_file_sub")}</small></h3><div id="fc"></div>
      <input type="file" id="fpdf" accept="application/pdf" hidden><input type="file" id="fimg" accept="${IMG_TYPES.join(",")}" multiple hidden></div>
    <div class="pn"><h3>${t("mk.up_info")} ${editable ? html`<em class="rq">${t("join.required")}</em>` : ""}</h3>
      <span class="lab">${t("notes.kind")}</span><div class="chips" id="kinds">${Object.entries(NOTE_KIND).map(([k, name]) => html`<button type="button" class="chip${st.kind === k ? " on" : ""}" data-kind="${k}"${dis(editable)}>${name}</button>`)}</div>
      ${isNew && cats.length > 1 ? html`<label class="lab" for="cat">${t("home.instrument")}</label><select class="inp" id="cat">${cats.map((c) => html`<option value="${c.id}">${td(c.name)}</option>`)}</select>` : html`<span class="lab">${t("home.instrument")}</span><p class="mkup-v">${td((n?.category ?? cats[0]).name)}</p>`}
      <div class="mkup-g2"><label><span class="lab">${t("mk.up_piece")}</span><input class="inp" id="ti" maxlength="200" value="${n?.title ?? ""}" placeholder="${t("mk.up_piece_ph")}"${dis(editable)}></label>
        <label><span class="lab">${t("notes.composer")}</span><input class="inp" id="co" maxlength="200" value="${n?.composer ?? ""}" placeholder="${t("mk.up_composer_ph")}"${dis(editable)}></label></div>
      <label><span class="lab">${t("mk.up_price")}${priceHint ? ` · ${priceHint}` : ""}</span><input class="inp" id="pr" inputmode="numeric" value="${n?.priceKrw ?? ""}" placeholder="${t("mk.up_price_ph")}"${dis(editable || selling)}></label>
      ${selling ? html`<small class="note">${t("mk.up_price_selling")}</small>` : ""}
      <span class="lab">${t("mk.preview_pick")}</span><div class="chips" id="bars">${[4, 6, 8].map((b) => html`<button type="button" class="chip${st.bars === b ? " on" : ""}" data-bars="${b}"${dis(editable)}>${t("mk.bars", { n: b })}</button>`)}</div><small class="note">${t("mk.preview_pick_hint")}</small></div>
    <div class="pn"><h3>${t("mk.up_copy")} <small>${t("mk.up_copy_sub")}</small></h3>
      <label><span class="lab">${t("notes.tagline")} <small class="note">${t("notes.tagline_hint")}</small></span><input class="inp" id="tg" maxlength="60" value="${n?.tagline ?? ""}" placeholder="${t("notes.tagline_ph")}"${dis(editable || selling)}></label>
      <label><span class="lab">${t("notes.includes")}</span><input class="inp" id="inc" value="${(n?.includes ?? []).join(", ")}" placeholder="${t("notes.includes_ph")}"${dis(editable || selling)}></label></div>
    <label class="mkup-ok"><input type="checkbox" id="cr"${n?.copyrightConfirmed ? raw(" checked") : ""}${dis(editable)}><span id="crt">${COPYRIGHT_TEXT[st.kind]}</span></label>
    <p class="note" id="work" role="status" aria-live="polite"></p>
    <div class="mkup-ft"${embed ? raw(" hidden") : ""}>${editable ? html`<a class="b" href="/pro/services?tab=market">${t("common.cancel")}</a><button type="button" class="b" data-save>${t("notes.save_draft")}</button><button type="button" class="b dk" data-submit>${t("mk.up_submit")}</button>` : ""}
      ${selling ? html`<a class="b" href="/market/${n.id}">${t("notes.student_view")}</a><button type="button" class="b" data-step="${status === "on_sale" ? "pause" : "resume"}">${t(status === "on_sale" ? "notes.pause" : "notes.resume")}</button><button type="button" class="b dk" data-save>${t("common.save")}</button>` : ""}</div>
    ${embed ? "" : html`<div style="height:80px"></div>`}</div>`);

  const $ = (sel) => el.querySelector(sel);
  const fc = $("#fc");
  const work = (text) => ($("#work").textContent = text);
  const pageCount = () => (st.files ? st.files.length : loaded.pages.length);

  /** 악보 파일 칸: 고른 것이 없으면 올리기 버튼 둘, 있으면 쪽 미리보기(1쪽 = 맛보기) */
  async function drawFiles() {
    const count = pageCount();
    if (!count) {
      fc.innerHTML = String(editable
        ? html`<div class="w15up2"><button type="button" class="file" data-pick="pdf"><b>${t("mk.up_pdf")}</b><small>${t("mk.up_pdf_sub")}</small></button><button type="button" class="file" data-pick="img"><b>${t("mk.up_img")}</b><small>${t("mk.up_img_sub")}</small></button></div><p class="note" style="margin-top:8px">${t("mk.up_preview_hint")}</p>`
        : html`<p class="sub">${t("notes.no_pages")}</p>`);
      return;
    }
    const urls = st.files
      ? st.urls
      : await Promise.all(loaded.pages.slice(0, SHOWN).map((p) => (p.mediaId ? api.mediaAccess(p.mediaId).then((a) => a.url, () => null) : null)));
    const nos = st.files ? st.files.map((_, i) => i + 1) : loaded.pages.map((p) => p.pageNo);
    fc.innerHTML = String(html`<div class="w15pgs">${nos.slice(0, SHOWN).map((no, i) => html`<div class="pg">${urls[i] ? html`<img src="${urls[i]}" alt="${t("notes.page_n", { n: no })}" draggable="false">` : ""}<i>${t("notes.page_n", { n: no })}</i>${i === 0 ? html`<em>${t("market.preview")}</em>` : ""}</div>`)}${count > SHOWN ? html`<div class="pg more">＋${t("notes.pages", { n: count - SHOWN })}</div>` : ""}</div>
      <div class="w15fm"><div><b>${st.files ? st.label : t("mk.up_saved_pages", { n: count })}</b><small>${t("mk.up_first_preview")}</small></div>${editable ? html`<button type="button" class="lnk" data-repick>${t("mk.up_repick")}</button>` : ""}</div>`);
  }

  function setFiles(files, label) {
    for (const u of st.urls) URL.revokeObjectURL(u);
    st.files = files;
    st.label = label;
    st.urls = (files ?? []).slice(0, SHOWN).map((f) => URL.createObjectURL(f));
    drawFiles();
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
      priceKrw: Number($("#pr").value.replace(/[^\d]/g, "")),
      copyrightConfirmed: $("#cr").checked,
      tagline: $("#tg").value.trim() || null,
      includes: [...new Set($("#inc").value.split(",").map((x) => x.trim().slice(0, 20)).filter(Boolean))].slice(0, 8),
    };
    if (!f.title) throw new Error(t("mk.up_need_piece"));
    if (!(f.priceKrw > 0)) throw new Error(t("mk.up_need_price"));
    if (forSubmit && !pageCount()) throw new Error(t("mk.up_need_file"));
    if (forSubmit && !f.copyrightConfirmed) throw new Error(t("mk.up_need_right"));
    return f;
  }

  /** 저장: 노트 만들기(처음) → 고친 값 → 새로 고른 쪽 올리기 → 소개 문구 → (판매 신청). 중간에 실패해도 만든 노트는 임시 저장으로 남는다 */
  async function save(submit) {
    const f = read(submit);
    work(t("mk.up_saving"));
    if (!st.noteId) {
      const { note } = await api.createNote({ categoryId: $("#cat")?.value ?? cats[0].id, kind: st.kind, title: f.title, ...(f.composer ? { composer: f.composer } : {}), priceKrw: f.priceKrw, previewBars: st.bars, copyrightConfirmed: f.copyrightConfirmed });
      st.noteId = note.id;
      if (!embed) history.replaceState(null, "", `/pro/notes/${note.id}`);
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
    await api.setMarketCopy(st.noteId, { tagline: f.tagline, includes: f.includes });
    if (submit) {
      work(t("mk.up_submitting"));
      await api.noteStep(st.noteId, "submit");
    }
  }

  el.firstElementChild.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-pick]");
    if (pick) return void $(pick.dataset.pick === "pdf" ? "#fpdf" : "#fimg").click();
    if (e.target.closest("[data-repick]")) {
      // 지금 쪽은 그대로 두고 고르기 버튼만 다시 보여 준다(새로 골라 저장해야 바뀐다)
      fc.innerHTML = String(html`<div class="w15up2"><button type="button" class="file" data-pick="pdf"><b>${t("mk.up_pdf")}</b><small>${t("mk.up_pdf_sub")}</small></button><button type="button" class="file" data-pick="img"><b>${t("mk.up_img")}</b><small>${t("mk.up_img_sub")}</small></button></div><p class="note" style="margin-top:8px"><button type="button" class="lnk" data-keep>${t("mk.up_keep")}</button></p>`);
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
          const price = Number($("#pr").value.replace(/[^\d]/g, ""));
          if (!(price > 0)) throw new Error(t("mk.up_need_price"));
          if (price !== n.priceKrw) await api.updateNote(n.id, { priceKrw: price });
          await api.setMarketCopy(n.id, { tagline: $("#tg").value.trim() || null, includes: [...new Set($("#inc").value.split(",").map((x) => x.trim().slice(0, 20)).filter(Boolean))].slice(0, 8) });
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
  if (embed)
    return {
      submit: async () => {
        try {
          await save(true);
        } finally {
          work("");
        }
      },
    };
}
