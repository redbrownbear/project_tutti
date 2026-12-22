// 선생님 상품 관리 — 웹 시안 v16(2026-12-22). 탭 2개.
//  - 악보 코멘트: 가격(연주 영상 n분까지 / 넘으면 1분마다) + 「가격 바꾸기」 팝업 · 상품 구성 · 접수 설정(받기 켜고 끄기 · 한 주에 받을 개수) · 진행 안내
//  - 악보마켓: 판매 중인 악보 목록(가격 · 판매 건수 · 상태) + 「＋ 악보 올리기」(파일 · 곡 이름 · 작곡가 · 가격 · 저작권 확인 → 판매 신청)
// 가격 범위 · 단위 · 기본 분은 서버 정책값이라 화면에 숫자를 박지 않는다(범위를 벗어나면 서버 안내를 그대로 보여 준다).
import { go } from "../router.js";
import { api } from "../api.js";
import { refreshMe, session } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, html, raw, toast, view, won } from "../shared/ui.js";
import { uploadOne } from "../upload.js";
import { noteChip } from "./notes.js";
import { pop, popClose, popHead } from "./tv16.js";

const CAPS = [null, 3, 5, 10];
const num = (v) => Number(String(v).replace(/\D/g, ""));

export async function proServicesPage(el, { query = {} } = {}) {
  let tab = query.tab === "market" ? "market" : "comment";
  el.className = "tv";
  el.innerHTML = `<div class="wrap w15nt"><div class="pgh"><h1>${t("pro.032")}</h1><p>${t("ps.sub")}</p></div><div id="psv"></div></div>`;
  const root = el.querySelector("#psv");
  const load = async () => {
    const [svc, intake, notes, sold, pol] = await Promise.all([
      api.myServices().then((r) => (r.services ?? []).filter((s) => s.kind === "crit" && s.status !== "deleted")),
      api.acceptQuota().then((r) => r.intake).catch(() => null),
      api.myNotes().then((r) => r.notes ?? []).catch(() => []),
      api.orders({ role: "expert", kind: "note", limit: 50 }).then((r) => r.orders ?? []).catch(() => []),
      session.expert?.id ? api.expert(session.expert.id).then((r) => r.expert?.policies ?? {}).catch(() => ({})) : {},
    ]);
    const cnt = new Map();
    for (const o of sold) if (o.paidAt && !["cancelled", "refunded"].includes(o.status)) cnt.set(o.noteId, (cnt.get(o.noteId) ?? 0) + 1);
    return { svc, intake, notes, cnt, incl: typeof pol.crit_included_minutes === "number" ? pol.crit_included_minutes : null };
  };
  let data = await view(root, load, () => "");
  if (!data) return;
  const reload = async () => {
    data = (await load().catch((e) => (toast(e.message), null))) ?? data;
    draw();
  };
  const lbBase = () => (data.incl != null ? t("ps.p_base", { min: data.incl }) : t("ob.p_base_plain"));
  const lbPer = () => (data.incl != null ? t("ps.p_per", { min: data.incl }) : t("ob.p_per"));
  const how = html`<div class="w15how row"><b>${t("ps.how")}</b><ol>${[1, 2, 3].map((i) => html`<li><i>${i}</i><div><b>${t(`ps.how${i}`)}</b><small>${t(`ps.how${i}_sub`)}</small></div></li>`)}</ol></div>`;
  const draw = () => {
    const on = data.intake ? !data.intake.paused : true;
    const cap = data.intake?.weeklyLimit ?? null;
    const caps = CAPS.includes(cap) ? CAPS : [...CAPS, cap];
    const selling = data.notes.filter((n) => n.status !== "draft");
    const comment = data.svc.length
      ? html`${data.svc.map((s, i) => html`<div class="w15g2"${i ? raw(' style="margin-top:18px"') : ""}><div class="pn w15pc"><div class="phd"><h3>${t("ob.p_price")}${data.svc.length > 1 ? html` <small>${s.title}</small>` : ""}</h3><button type="button" class="b sm" data-price="${s.id}">${t("po.price_change")}</button></div>
            <dl class="w15kv"><dt>${lbBase()}</dt><dd>${won(s.priceKrw)}</dd>${s.perMinuteKrw ? html`<dt>${lbPer()}</dt><dd>${won(s.perMinuteKrw)}</dd>` : ""}</dl>
            <div class="w15kit"><span class="lab">${t("ob.p_items")} <small class="note">${t("ps.kit_same")}</small></span><ul class="w15ul"><li>${t("tv.get_note")}</li><li>${t("ps.kit_answers")}</li><li>${t("ps.kit_fix")}</li></ul></div></div>
          ${i === 0 && data.intake ? html`<div class="pn"><div class="phd"><h3>${t("po.intake")}</h3></div><div class="w15rcv2"><div class="trow"><span><b>${t("ps.rcv")}</b><small>${t("ps.rcv_sub")}</small></span><button type="button" class="tsw${on ? " on" : ""}" role="switch" aria-checked="${on}" aria-label="${t("ps.rcv")}" data-rcv></button></div>
            <div class="trow col"><span><b>${t("ps.week")}</b><small>${t("ps.week_sub")}${data.intake.weeklyLimit ? ` · ${t("pro.177", { thisWeekCount: data.intake.thisWeekCount })}` : ""}</small></span><div class="ch">${caps.map((c) => html`<button type="button" class="${c === cap ? "on" : ""}" data-cap="${c ?? ""}">${c == null ? t("ob.p_unlimited") : t("ob.p_week_n", { n: c })}</button>`)}</div></div></div></div>` : html`<div></div>`}</div>`)}${how}`
      : html`<div class="pn"><div class="phd"><h3>${t("po.crit")} <em class="rq">${t("ps.required")}</em></h3></div><div class="w15em sm"><b>${t("ps.no_product")}</b><span>${t("ps.no_product_sub")}</span></div><button type="button" class="b dk" data-price="">${t("ob.p_make")}</button></div>${how}`;
    const market = html`<div class="pn"><div class="phd"><h3>${t("ps.selling")} <small>${t("ps.n_pieces", { n: data.notes.length })}</small></h3><button type="button" class="b sm" data-note-new>＋ ${t("ps.note_new")}</button></div><p class="note w15sub">${t("ps.market_sub")}</p>
      ${data.notes.length ? html`<div class="w15ls">${data.notes.map((n) => html`<a class="li" href="/pro/notes/${n.id}"><div class="gr"><b>${n.title}</b><small>${[n.composer, t("ps.n_pages", { n: n.pageCount })].filter(Boolean).join(" · ")}</small></div><span class="w15pr">${won(n.priceKrw)}</span><span class="w15sc">${data.cnt.get(n.id) ? t("ps.n_sold", { n: data.cnt.get(n.id) }) : "—"}</span>${n.status === "pending" ? html`<span class="st y">${t("ps.reviewing")}</span>` : noteChip(n.status)}</a>`)}</div>` : html`<div class="w15em sm"><b>${t("ps.no_notes")}</b><span>${t("ps.no_notes_sub")}</span></div>`}</div>`;
    root.innerHTML = String(html`<div class="w15tb" role="tablist"><button type="button" role="tab" aria-selected="${tab === "comment"}" class="${tab === "comment" ? "on" : ""}" data-pt="comment">${t("po.crit")}</button><button type="button" role="tab" aria-selected="${tab === "market"}" class="${tab === "market" ? "on" : ""}" data-pt="market">${t("nav.market")}<small>${t("ps.n_pieces", { n: selling.length })}</small></button></div>${tab === "comment" ? comment : market}`);
  };
  draw();

  const pricePop = (s) => {
    const P = { a: s ? String(s.priceKrw) : "", b: s?.perMinuteKrw ? String(s.perMinuteKrw) : "" };
    const incl = data.incl;
    const ok = () => num(P.a) >= 1000 && num(P.a) % 1000 === 0 && (!P.b || (num(P.b) >= 1000 && num(P.b) % 1000 === 0));
    const ex = () => (!ok() ? html`<p class="er">${t("ob.p_unit")}</p>` : incl == null ? "" : html`<dl class="ex">${[incl, incl + 3, incl + 6].map((m) => html`<dt>${t("ps.ex_min", { n: m })}</dt><dd>${won(num(P.a) + Math.max(0, m - incl) * num(P.b))}</dd>`)}</dl>`);
    const box = pop(String(html`${popHead(s ? t("ps.price_title") : t("ob.p_make"))}<div class="bd"><label class="lb" for="ppa">${lbBase()}</label><div class="pf"><input id="ppa" inputmode="numeric" value="${P.a ? num(P.a).toLocaleString("ko-KR") : ""}" autocomplete="off"><span>${t("ps.won")}</span></div>
      <label class="lb" for="ppb">${lbPer()}</label><div class="pf"><input id="ppb" inputmode="numeric" value="${P.b ? num(P.b).toLocaleString("ko-KR") : ""}" autocomplete="off"><span>${t("ps.won")}</span></div>
      <p class="lb2">${t("ps.ex_title")}</p><div id="ppex">${ex()}</div><p class="er" id="pperr"></p><p class="nt">${t("ps.price_note")}</p></div>
      <div class="ft"><button type="button" class="b" data-opx>${t("common.cancel")}</button><button type="button" class="b dk" data-pp-save${ok() ? "" : raw(" disabled")}>${t("common.save")}</button></div>`));
    box.addEventListener("input", (e) => {
      if (!e.target.matches("#ppa, #ppb")) return;
      const n = num(e.target.value);
      e.target.value = n ? n.toLocaleString("ko-KR") : "";
      P[e.target.id === "ppa" ? "a" : "b"] = n ? String(n) : "";
      box.querySelector("#ppex").innerHTML = String(ex());
      box.querySelector("[data-pp-save]").disabled = !ok();
    });
    box.querySelector("[data-pp-save]").addEventListener("click", async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        if (s) await api.updateService(s.id, { priceKrw: num(P.a), perMinuteKrw: P.b ? num(P.b) : null });
        else {
          let cats = session.expert?.categories ?? [];
          if (!cats.length) cats = (await refreshMe(), session.expert?.categories ?? []);
          if (!cats.length) throw new Error(t("pro.050"));
          await api.createService({ categoryId: cats[0].id, title: t("ob.p_title", { field: td(cats[0].name) ?? "" }).trim(), mediaType: "video", priceKrw: num(P.a), ...(P.b ? { perMinuteKrw: num(P.b) } : {}) });
          await refreshMe().catch(() => {});
        }
        popClose();
        toast(t("ps.price_saved"));
        reload();
      } catch (err) {
        box.querySelector("#pperr").textContent = err?.message ?? t("common.save_failed");
        b.disabled = false;
      }
    });
  };

  const notePop = () => {
    const cats = session.expert?.categories ?? [];
    if (!cats.length) return toast(t("notes.no_fields"));
    const m = { files: [], n: "", c: "", p: "", ok: false, cat: cats[0].id };
    const valid = () => m.files.length > 0 && m.n.trim() && m.c.trim() && num(m.p) > 0 && m.ok;
    const fileBox = () => (m.files.length
      ? html`<div class="w15fm"><div><b>${t("ps.note_files_n", { n: m.files.length })}</b><small>${t("ps.note_preview")}</small></div><label class="lnk">${t("cw.reup")}<input type="file" data-nf accept="image/jpeg,image/png" multiple hidden></label></div>`
      : html`<label class="cwim add" style="min-height:120px"><b>＋</b><span>${t("cw.add_img")}</span><small>${t("ps.note_file_sub")}</small><input type="file" data-nf accept="image/jpeg,image/png" multiple hidden></label><p class="note" style="margin-top:8px;font-size:12.5px">${t("ps.note_preview")}</p>`);
    const box = pop(String(html`${popHead(t("ps.note_title"))}<div class="bd"><p class="nt" style="margin-top:0">${t("ps.note_sub")}</p>
      <span class="lb">${t("ps.note_file")} <em class="rq">${t("ps.required")}</em></span><div id="nfb">${fileBox()}</div>
      ${cats.length > 1 ? html`<label class="lb" for="ncat">${t("request.field")}</label><div class="pf"><select id="ncat" style="flex:1;border:0;outline:0;font:inherit;background:none">${cats.map((c) => html`<option value="${c.id}">${td(c.name)}</option>`)}</select></div>` : ""}
      <label class="lb" for="nn">${t("notes.piece")}</label><div class="pf tx"><input id="nn" maxlength="200" placeholder="${t("ps.note_piece_ph")}" autocomplete="off"></div>
      <label class="lb" for="nc">${t("notes.composer")}</label><div class="pf tx"><input id="nc" maxlength="200" placeholder="${t("ps.note_composer_ph")}" autocomplete="off"></div>
      <label class="lb" for="np">${t("ps.note_price")}</label><div class="pf"><input id="np" inputmode="numeric" placeholder="15,000" autocomplete="off"><span>${t("ps.won")}</span></div>
      <label class="w15ok"><input type="checkbox" id="ncr"><span>${t("ps.note_cr")}</span></label><p class="er" id="nerr"></p></div>
      <div class="ft"><button type="button" class="b" data-opx>${t("common.cancel")}</button><button type="button" class="b dk" data-note-save disabled>${t("ps.note_submit")}</button></div>`));
    const sync = () => (box.querySelector("[data-note-save]").disabled = !valid());
    box.addEventListener("input", (e) => {
      const id = e.target.id;
      if (id === "nn") m.n = e.target.value;
      if (id === "nc") m.c = e.target.value;
      if (id === "np") {
        const n = num(e.target.value);
        e.target.value = n ? n.toLocaleString("ko-KR") : "";
        m.p = String(n || "");
      }
      sync();
    });
    box.addEventListener("change", (e) => {
      if (e.target.matches("[data-nf]")) {
        m.files = [...e.target.files];
        box.querySelector("#nfb").innerHTML = String(fileBox());
      }
      if (e.target.id === "ncr") m.ok = e.target.checked;
      if (e.target.id === "ncat") m.cat = e.target.value;
      sync();
    });
    box.querySelector("[data-note-save]").addEventListener("click", async (e) => {
      const b = e.currentTarget;
      const err = box.querySelector("#nerr");
      b.disabled = true;
      err.textContent = "";
      let note = null;
      try {
        ({ note } = await api.createNote({ kind: "annotated", categoryId: m.cat, title: m.n.trim(), composer: m.c.trim(), priceKrw: num(m.p) }));
        let no = 1;
        for (const file of m.files) {
          err.textContent = t("viewer.uploading_page", { n: no });
          await api.setNotePage(note.id, no++, await uploadOne(file, undefined, undefined, "note_page"));
        }
        await api.updateNote(note.id, { previewPages: [1], copyrightConfirmed: true });
        await api.noteStep(note.id, "submit");
        popClose();
        toast(t("ps.note_done"));
        tab = "market";
        reload();
      } catch (ex) {
        // 만들다 멈췄으면 작성 중으로 남는다 — 목록에서 이어서 고칠 수 있다
        err.textContent = `${ex?.message ?? t("common.failed")}${note ? ` ${t("ps.note_kept")}` : ""}`;
        b.disabled = false;
        if (note) reload();
      }
    });
  };

  el.addEventListener("click", (e) => {
    const pt = e.target.closest("[data-pt]");
    if (pt) {
      tab = pt.dataset.pt;
      history.replaceState(null, "", `/pro/services${tab === "market" ? "?tab=market" : ""}`);
      return draw();
    }
    const pr = e.target.closest("[data-price]");
    if (pr) return pricePop(data.svc.find((s) => s.id === pr.dataset.price) ?? null);
    const rc = e.target.closest("[data-rcv]");
    if (rc) {
      return busy(rc, async () => {
        await api.setAcceptQuota({ paused: !data.intake.paused });
        data.intake = (await api.acceptQuota()).intake;
        draw();
      });
    }
    const cp = e.target.closest("[data-cap]");
    if (cp) {
      return busy(cp, async () => {
        await api.setAcceptQuota({ weeklyLimit: cp.dataset.cap ? Number(cp.dataset.cap) : null });
        data.intake = (await api.acceptQuota()).intake;
        toast(t("pro.087"));
        draw();
      });
    }
    // 악보 올리기는 PDF도 받는 전용 화면(pro-note.js)으로 간다
    if (e.target.closest("[data-note-new]")) return go("/pro/notes/new");
  });
}
