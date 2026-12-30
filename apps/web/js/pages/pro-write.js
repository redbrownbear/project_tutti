// 코멘트 쓰기(선생님, 전체 화면) — 웹 시안 v16(2026-12-22). viewer.js가 선생님이 쓸 수 있는 제출이면 이 화면으로 넘긴다.
//  단계: 자료 확인 → 코멘트 노트(쪽 이미지) → 질문 답 → (학생이 요청했으면) 점수 · 한마디 → 확인하고 보내기
//  학생 보완 요청에 답하는 동안은 한 화면(코멘트 노트 다시 올리기 + 질문 답) → 「고친 코멘트 다시 보내기」
// 쓰는 내용은 그때그때 서버에 저장한다(쪽 = 첨부 코멘트, 답 = 글 코멘트, 점수 · 한마디 = 피드백). 보내기 전에는 학생에게 보이지 않는다.
import { api } from "../api.js";
import { go } from "../router.js";
import { session } from "../session.js";
import { lang, t } from "../shared/i18n.js";
import { busy, html, raw, toast, won } from "../shared/ui.js";
import { uploadOne } from "../upload.js";
import { pdfToImages } from "../pdf-pages.js";
import { goalCard, pairAnswers } from "./order-info.js";
import { FIX_REASONS, extendLen } from "./order-panels.js";
import { addDays, bindMaterial, dday, expectedRow, flow, latestSubmission, materialBox, md, pieceTitle, pop, popClose, purposeText, revisionPop, splitComments, whoText } from "./tv16.js";

const FIX_LABEL = Object.fromEntries(FIX_REASONS);
const SCORE_KEYS = ["accuracy", "rhythm", "tone", "pedal", "interpretation"];

export async function proWritePage(el, { s, comments, order: o }) {
  el.className = "tv";
  const fix = o.status === "feedback_completed";
  const f = o.fixRequest;
  const hit = (c) => fix && f?.pageNo === c.pageNo; // 학생이 가리킨 쪽
  const pol = session.expert?.id ? await api.expert(session.expert.id).then((r) => r.expert?.policies ?? {}).catch(() => ({})) : {};
  const rule = o.ratingRule ?? { max: 10, step: 0.5 };
  const autoDays = typeof pol.order_auto_confirm_days === "number" ? pol.order_auto_confirm_days : null;
  const title = pieceTitle(o, s);
  const who = whoText(o, s);
  const seenKey = `ll.cw.seen.${o.id}`;
  let { pages, answers } = splitComments(comments);
  // 질문마다 답 칸 하나(질문이 없으면 「선생님 한마디」 한 칸). 번호 없이 쓴 예전 답은 첫 칸에서 이어 쓴다
  const texts = answers.filter((c) => c.body);
  const { pairs, loose } = pairAnswers(s, texts);
  const slots = (pairs.length ? pairs : [{ q: null, a: null }]).map(({ q, a }) => ({ q, c: a, text: a?.body ?? "", dirty: false }));
  if (!slots[0].c && loose[0]) Object.assign(slots[0], { c: loose[0], text: loose[0].body });
  const asked = pairs.length > 0;
  const qLabel = (i) => (asked ? `${slots.length > 1 ? `Q${i + 1}. ` : "Q. "}${slots[i].q}` : t("cw.qa_free"));
  let fb = { rating: o.feedback?.rating ?? null, headline: o.feedback?.headline ?? "", scores: { ...(o.feedback?.scores ?? {}) } };
  const d = { cv: false, cs: false, fixed: new Set(), fbDirty: false };
  let urls = new Map();
  const loadUrls = async () => {
    await Promise.all(pages.filter((c) => !urls.has(c.attachment.mediaId)).map((c) => api.mediaAccess(c.attachment.mediaId).then((a) => urls.set(c.attachment.mediaId, a.url)).catch(() => {})));
  };
  await loadUrls();
  const hadDraft = pages.length > 0 || slots.some((x) => x.c);
  let seen = fix || hadDraft || sessionStorage.getItem(seenKey) === "1";
  if (seen) d.cv = d.cs = true;
  const STEPS = ["check", "note", "qa", ...(s.wantScores ? ["score"] : []), "send"];
  const sOk = (i) => {
    const n = STEPS[i];
    if (n === "check") return seen;
    if (n === "note") return pages.length > 0;
    if (n === "qa") return !asked || slots.every((x) => x.text.trim());
    if (n === "score") return fb.rating != null && fb.headline.trim().length > 0;
    return true;
  };
  const lockAt = (i) => STEPS.slice(0, i).some((_, j) => !sOk(j));
  const allOk = () => STEPS.slice(0, -1).every((_, i) => sOk(i));
  let k = 0;
  if (!fix && hadDraft) {
    k = STEPS.length - 1;
    for (let i = 1; i < STEPS.length - 1; i++) if (!sOk(i)) { k = i; break; }
  }
  let done = null;
  let resumed = !fix && hadDraft;
  // 마지막으로 저장된 때는 서버에 있는 쪽 · 답의 고친 시각에서 읽는다
  const lastAt = Math.max(0, ...[...pages, ...slots.map((x) => x.c)].filter(Boolean).map((c) => Date.parse(c.updatedAt) || 0));
  const resumeText = t("cw.resume_sub", { at: lastAt ? new Date(lastAt).toLocaleString(lang, { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—", n: pages.length, q: asked ? `${slots.filter((x) => x.text.trim()).length}/${slots.length}` : slots.filter((x) => x.text.trim()).length });

  /** 질문 답 · 점수 · 한마디를 서버에 저장 */
  const saveNow = async () => {
    for (const [i, x] of slots.entries()) {
      if (!x.dirty) continue;
      const text = x.text.trim();
      const no = asked ? { questionNo: i + 1 } : {};
      x.dirty = false;
      try {
        if (x.c && text) x.c = (await api.updateComment(x.c.id, { body: text, ...no })).comment;
        else if (x.c) { await api.deleteComment(x.c.id); x.c = null; }
        else if (text) x.c = (await api.addComment(s.id, { targetType: "general", body: text, ...no })).comment;
      } catch (err) {
        x.dirty = true;
        throw err;
      }
    }
    if (d.fbDirty) {
      const scores = Object.fromEntries(Object.entries(fb.scores).filter(([, v]) => v != null && v !== ""));
      await api.saveFeedback(o.id, { rating: fb.rating, headline: fb.headline.trim() || null, ...(s.wantScores ? { scores: Object.keys(scores).length ? scores : null } : {}) });
      d.fbDirty = false;
    }
  };
  // 칸을 떠날 때와 버튼을 누를 때 저장이 겹쳐 같은 답이 두 번 만들어지지 않게 차례로 저장한다
  let chain = Promise.resolve();
  const save = () => (chain = chain.catch(() => {}).then(saveNow));

  const dd = fix && f?.respondBy ? `${t("po.reply_by", { d: md(f.respondBy) })} · ${dday(f.respondBy)}` : o.dueAt ? `${t("cw.due", { d: md(o.dueAt) })} · ${dday(o.dueAt)}` : "";
  const sub = html`${[who, purposeText(s)].filter(Boolean).join(" · ")}${who || purposeText(s) ? html`<i class="sep"> · </i>` : ""}<em>${dd}</em>`;
  const head = () => {
    if (fix) {
      const steps = [[t("od.f_sent"), "dn", md(o.deliveredAt)], [t("od.f_sfix"), "dn", md(f?.createdAt)], [t("od.f_thandle"), "cur", f?.respondBy ? t("po.until", { d: md(f.respondBy) }) : ""], [t("po.st_check"), "", "—"], [t("po.st_done"), "", "—"]];
      return html`<div class="cwtop cwtopfx"><div class="r1"><button type="button" class="bk" data-cw-exit>‹ ${t("po.kp_fix")}</button><div class="ti"><b>${t("od.fix_resend")} · ${title}</b><small>${sub}</small></div><span class="sv">${t("od.f_sfix")}</span></div>${flow(steps)}</div>`;
    }
    return html`<div class="cwtop"><div class="r1"><button type="button" class="bk" data-cw-exit>‹ ${t("cw.exit")}</button><div class="ti"><b>${t("po.st_write")} · ${title}</b><small>${sub}</small></div><span class="sv" id="cwsv">✓ ${t("cw.autosaved")}</span></div>
      <ol class="cwst">${STEPS.map((n, i) => { const ok = i < STEPS.length - 1 && sOk(i); return html`<li class="${i === k ? "on" : ""}${ok ? " ok" : ""}${i !== k && lockAt(i) ? " lk" : ""}"><button type="button" data-cw-go="${i}"><i>${ok && i !== k ? "✓" : i + 1}</i>${t(`cw.s_${n}`)}</button></li>`; })}</ol></div>`;
  };
  const ref = () => html`<aside class="cwref">${goalCard(s, title)}<div class="pn"><h3>${t("od.perf")}</h3>${materialBox(s, "perf")}</div><div class="pn"><h3>${t("cw.ref_score")}</h3>${materialBox(s, "score")}</div>
    ${s.resubmitNote ? html`<div class="pn"><h3>${t("v17c.od_memo")}</h3><p class="cwq pre">“${s.resubmitNote}”</p></div>` : ""}
    ${fix && f ? html`<div class="pn cwrv"><h3>${t("od.f_sfix")}</h3><span class="opwhy">${FIX_LABEL[f.reasonCode] ?? f.reasonCode}</span>${f.body ? html`<p class="cwq">“${f.body}”</p>` : ""}</div>` : ""}</aside>`;
  const thumb = (c) => (urls.get(c.attachment.mediaId) ? html`<img src="${urls.get(c.attachment.mediaId)}" alt="p.${c.pageNo}">` : "");
  const part = (n) => {
    if (n === "check") {
      const ext = o.deadlineExtendHours;
      return html`<h2>${t("cw.check_h")}</h2><p class="sub">${t("cw.check_sub")}</p>
        <div class="cwchk">${[["v", t("cw.chk_heard")], ["s", t("cw.chk_score")]].map(([x, n2]) => html`<button type="button" class="${d[`c${x}`] ? "on" : ""}" data-cw-c="${x}"><i>${d[`c${x}`] ? "✓" : ""}</i>${n2}</button>`)}</div>
        <div class="cwbad"><b>${t("cw.bad_h")}</b><div class="li"><div><b>${t("od.rr_title")}</b><small>${t("cw.bad_fix_sub")}</small></div><button type="button" class="b sm" data-cw-fixask>${t("po.tab_fix")}</button></div>
          ${ext || o.deadlineExtendedAt ? html`<div class="li"><div><b>${ext ? t("orders.242", { deadlineExtendHours: extendLen(ext) }) : t("cw.ext_h")}</b><small>${ext ? t("orders.243") : t("cw.ext_used")}</small></div><button type="button" class="b sm" data-cw-ext${ext ? "" : raw(" disabled")}>${ext ? t("cw.ext_go", { len: extendLen(ext) }) : t("cw.ext_h")}</button></div>` : ""}</div>`;
    }
    if (n === "note") {
      return html`<h2>${fix ? t("cw.note_h_fix") : t("cw.note_h")}</h2><p class="sub">${fix ? t("cw.note_sub_fix") : t("cw.note_sub")}</p>
        <div class="cwimgs">${pages.map((c, i) => html`<div class="cwim${d.fixed.has(c.id) ? " fx" : hit(c) ? " hit" : ""}">${thumb(c)}<small>p.${c.pageNo}${d.fixed.has(c.id) ? ` · ${t("cw.reup_new")}` : hit(c) ? ` · ${t("v17e.fix_page_hit")}` : ""}</small>${fix ? html`<label class="re">${t("cw.reup")}<input type="file" data-cw-re="${c.id}" accept="image/jpeg,image/png" hidden></label>` : html`<div class="tl"><button type="button" data-cw-mv="${i}" aria-label="${t("cw.mv")}"${i ? "" : raw(" disabled")}>‹</button><button type="button" data-cw-del="${c.id}" aria-label="${t("viewer.delete")}">✕</button></div>`}</div>`)}
          ${fix ? "" : html`<label class="cwim add"><b>＋</b><span>${t("cw.add_img")}</span><small>${t("cw.add_img_sub")}</small><input type="file" data-cw-add accept="image/jpeg,image/png" multiple hidden></label><label class="cwim add"><b>＋</b><span>${t("cw.add_pdf")}</span><small>${t("cw.add_pdf_sub")}</small><input type="file" data-cw-pdf accept="application/pdf,.pdf" hidden></label>`}</div>
        <p class="note">${s.score?.pageCount ? t("cw.note_count_of", { m: s.score.pageCount, n: pages.length }) : t("cw.note_count", { n: pages.length })}</p>`;
    }
    if (n === "qa") {
      return html`<h2>${asked ? t("cw.qa_h") : t("cw.qa_h_none")}</h2><p class="sub">${asked ? t("cw.qa_sub") : t("cw.qa_sub_none")}</p>
        ${slots.map((x, i) => html`<div class="cwqa"><b class="pre">${qLabel(i)}</b><textarea data-cw-a="${i}" aria-label="${qLabel(i)}" rows="5" maxlength="5000" placeholder="${t("cw.qa_ph")}">${x.text}</textarea><div class="pgc">${pages.map((c) => html`<button type="button" data-cw-pg="${c.pageNo}">${t("cw.pg_in", { n: c.pageNo })}</button>`)}<span class="w15cnt">${t("cw.chars", { n: x.text.length })}</span></div></div>`)}`;
    }
    if (n === "score") {
      return html`<h2>${t("cw.score_h")}</h2><p class="sub">${t("cw.score_sub", { max: rule.max })}</p>
        <div class="cwsc"><input type="range" min="0" max="${rule.max}" step="${rule.step}" value="${fb.rating ?? rule.max / 2}" data-cw-sc><b id="cwscv">${fb.rating ?? "—"}</b><span>/ ${rule.max}</span></div>
        <input class="cwin" data-cw-line maxlength="40" value="${fb.headline}" placeholder="${t("cw.line_ph")}">
        <p class="note" style="margin-top:22px">${t("viewer.scores_requested")}</p><div class="cwscs">${SCORE_KEYS.map((x) => html`<label><span>${t(`score.${x}`)}</span><input type="number" min="0" max="100" data-cw-score="${x}" value="${fb.scores[x] ?? ""}"></label>`)}</div>`;
    }
    return html`<h2>${t("cw.send_h")}</h2><p class="sub">${autoDays ? t("cw.send_sub", { n: autoDays }) : t("cw.send_sub_plain")}</p>
      <div class="cwpv"><div class="phd"><b>${title}</b><small>${t("cw.pv_sub", { name: session.expert?.displayName ?? "", n: pages.length })}</small></div><div class="cwstrip">${pages.map((c) => html`<div>${thumb(c)}</div>`)}</div>
        ${slots.map((x, i) => (asked || x.text.trim() ? html`<div class="cwpqa"><b class="pre">${asked ? `Q. ${x.q}` : qLabel(i)}</b><p class="pre">${x.text.trim() || raw(`<em>${t("cw.pv_no_ans")}</em>`)}</p></div>` : ""))}
        ${s.wantScores ? html`<div class="cwpqa sc"><b>${fb.rating ?? "—"}<small>/${rule.max}</small></b><p>${fb.headline.trim() ? `“${fb.headline.trim()}”` : raw(`<em>${t("cw.pv_no_line")}</em>`)}</p></div>${SCORE_KEYS.some((x) => fb.scores[x] != null) ? html`<div class="cwpqa">${SCORE_KEYS.filter((x) => fb.scores[x] != null).map((x) => html`<p>${t(`score.${x}`)} · ${fb.scores[x]} / 100</p>`)}</div>` : ""}` : ""}</div>
      <ul class="cwok">${STEPS.slice(0, -1).map((n0, i) => html`<li class="${sOk(i) ? "ok" : ""}"><i>${sOk(i) ? "✓" : "!"}</i>${t(`cw.s_${n0}`)}${sOk(i) ? "" : html` <button type="button" data-cw-go="${i}">${t("cw.fill")}</button>`}</li>`)}</ul>`;
  };
  const draw = (keep = false) => {
    const sc = el.querySelector(".cwbody");
    const y = keep && sc ? sc.scrollTop : 0;
    if (done) {
      el.innerHTML = String(html`<div id="w15cw"><div class="cwdone"><span class="ck">✓</span><h2>${fix ? t("cw.done_fix") : t("cw.done")}</h2><p>${t("cw.done_sub", { who: who || t("po.anon") })}</p>
        <dl>${fix ? html`<dt>${t("cw.done_req")}</dt><dd>${FIX_LABEL[f?.reasonCode] ?? ""}</dd><dt>${t("cw.done_pages")}</dt><dd>${d.fixed.size ? pages.filter((c) => d.fixed.has(c.id)).map((c) => `p.${c.pageNo}`).join(", ") : t("cw.done_ans_only")}</dd>` : html`<dt>${t("po.acc_paid")}</dt><dd>${won(o.amountKrw)}</dd>${expectedRow(o)}<dt>${t("po.st_done")}</dt><dd>${done.auto ? t("cw.done_auto", { d: md(done.auto) }) : t("od.pay_after_check")}</dd><dt>${t("cw.s_note")}</dt><dd>${t("od.n_pages", { n: pages.length })}</dd>`}</dl>
        ${done.next ? html`<a class="b dk" href="/submissions/${done.next.subId}">${t("cw.next", { title: done.next.title, d: dday(done.next.dueAt) })}</a>` : ""}<a class="b" href="/pro">${t("cw.to_orders")}</a></div></div>`);
      return;
    }
    const last = k === STEPS.length - 1;
    const main = fix
      ? html`<div class="cwmain"><div class="in"><section class="cwfx">${part("note")}</section><section class="cwfx">${part("qa")}</section><div class="cwft"><button type="button" class="b" data-cw-exit>${t("common.cancel")}</button><button type="button" class="b dk" data-cw-next${sOk(1) && sOk(2) ? "" : raw(" disabled")}>${t("cw.resend")}</button></div></div></div>`
      : html`<div class="cwmain"><div class="in">${resumed && k > 0 ? html`<div class="cwrs"><b>${t("cw.resume")}</b><span>${resumeText}</span><button type="button" data-cw-rsx aria-label="${t("common.close")}">✕</button></div>` : ""}${part(STEPS[k])}
          <div class="cwft"><button type="button" class="b" data-cw-prev${k ? "" : raw(" disabled")}>${t("cw.prev")}</button><button type="button" class="b" data-cw-save>${t("cw.save")}</button><button type="button" class="b dk" data-cw-next${(last ? allOk() : sOk(k)) ? "" : raw(" disabled")}>${last ? t("cw.send") : t("cw.next_step")}</button></div></div></div>`;
    el.innerHTML = String(html`<div id="w15cw">${head()}<div class="cwbody">${main}${ref()}</div></div>`);
    if (keep) el.querySelector(".cwbody").scrollTop = y;
  };
  const upd = () => {
    const b = el.querySelector("[data-cw-next]");
    if (b) b.disabled = fix ? !(sOk(1) && sOk(2)) : !(k === STEPS.length - 1 ? allOk() : sOk(k));
    el.querySelectorAll(".cwst li").forEach((li, i) => {
      const ok = i < STEPS.length - 1 && sOk(i);
      li.classList.toggle("ok", ok);
      li.classList.toggle("lk", i !== k && lockAt(i));
      li.querySelector("i").textContent = ok && i !== k ? "✓" : i + 1;
    });
  };
  const saving = async (fn) => {
    const sv = el.querySelector("#cwsv");
    if (sv) sv.textContent = t("cw.saving");
    try {
      await fn();
      if (el.querySelector("#cwsv")) el.querySelector("#cwsv").textContent = `✓ ${t("cw.autosaved")}`;
      return true;
    } catch (err) {
      toast(err?.message ?? t("common.save_failed"));
      if (el.querySelector("#cwsv")) el.querySelector("#cwsv").textContent = t("common.save_failed");
      return false;
    }
  };
  draw();
  bindMaterial(el);

  el.addEventListener("input", (e) => {
    const a = e.target.closest("[data-cw-a]");
    if (a) {
      const x = slots[Number(a.dataset.cwA)];
      x.text = a.value;
      x.dirty = true;
      a.closest(".cwqa").querySelector(".w15cnt").textContent = t("cw.chars", { n: x.text.length });
      return upd();
    }
    if (e.target.matches("[data-cw-sc]")) {
      fb.rating = Number(e.target.value);
      d.fbDirty = true;
      el.querySelector("#cwscv").textContent = fb.rating;
      return upd();
    }
    if (e.target.matches("[data-cw-line]")) {
      fb.headline = e.target.value;
      d.fbDirty = true;
      return upd();
    }
    const sc = e.target.closest("[data-cw-score]");
    if (sc) {
      const v = sc.value === "" ? null : Math.max(0, Math.min(100, Math.round(Number(sc.value))));
      fb.scores[sc.dataset.cwScore] = v;
      d.fbDirty = true;
    }
  });
  el.addEventListener("focusout", (e) => {
    if (e.target.closest("[data-cw-a], [data-cw-line], [data-cw-sc], [data-cw-score]") && (slots.some((x) => x.dirty) || d.fbDirty)) saving(save);
  });
  el.addEventListener("change", async (e) => {
    const add = e.target.closest("[data-cw-add], [data-cw-pdf]");
    if (add) {
      let files = [...add.files];
      if (!files.length) return;
      if (add.matches("[data-cw-pdf]")) {
        // PDF는 쪽마다 그림으로 바꿔 지금 있는 쪽 뒤에 붙인다(학생이 보는 노트 · 받는 PDF는 쪽 그림으로 만든다)
        add.disabled = true;
        try {
          files = await pdfToImages(files[0], (done, total) => toast(t("mk.up_reading_pdf_n", { done, total })));
        } catch (err) {
          add.disabled = false;
          add.value = "";
          return toast(err.message);
        }
      }
      let next = Math.max(0, ...pages.map((c) => c.pageNo)) + 1;
      await saving(async () => {
        for (const file of files) {
          toast(t("viewer.uploading_page", { n: next }));
          const mediaId = await uploadOne(file, undefined, undefined, "feedback_page");
          pages.push((await api.addComment(s.id, { targetType: "general", attachmentFileId: mediaId, pageNo: next })).comment);
          next += 1;
        }
      });
      await loadUrls();
      return draw(true);
    }
    const re = e.target.closest("[data-cw-re]");
    if (re?.files?.[0]) {
      const c = pages.find((x) => x.id === re.dataset.cwRe);
      await saving(async () => {
        toast(t("viewer.uploading_page", { n: c.pageNo }));
        const mediaId = await uploadOne(re.files[0], undefined, undefined, "feedback_page");
        Object.assign(c, (await api.updateComment(c.id, { attachmentFileId: mediaId })).comment);
        d.fixed.add(c.id);
      });
      await loadUrls();
      draw(true);
    }
  });
  el.addEventListener("click", async (e) => {
    const q = (sel) => e.target.closest(sel);
    if (q("a[href]")) return;
    if (q("[data-cw-exit]")) {
      if (!done && (await saving(save))) toast(t(fix ? "cw.exit_fix" : "cw.exit_saved"));
      return go(fix ? `/orders/${o.id}?v=rv` : "/pro");
    }
    if (q("[data-cw-rsx]")) return ((resumed = false), draw(true));
    const g = q("[data-cw-go]");
    if (g) {
      const i = Number(g.dataset.cwGo);
      if (i !== k && lockAt(i)) return toast(t("cw.locked"));
      saving(save);
      k = i;
      return draw();
    }
    const c = q("[data-cw-c]");
    if (c) {
      d[`c${c.dataset.cwC}`] = !d[`c${c.dataset.cwC}`];
      seen = d.cv && d.cs;
      if (seen) sessionStorage.setItem(seenKey, "1");
      return draw(true);
    }
    if (q("[data-cw-fixask]")) {
      if (await revisionPop(o.id)) {
        toast(t("od.rr_done"));
        go("/pro?tab=rv");
      }
      return;
    }
    const ex = q("[data-cw-ext]");
    if (ex) {
      return busy(ex, async () => {
        const r = await api.extendDeadline(o.id);
        Object.assign(o, r.order ?? {}, { deadlineExtendHours: null, deadlineExtendedAt: new Date().toISOString() });
        toast(t("cw.ext_done"));
        go(`/submissions/${s.id}`, { replace: true });
      });
    }
    const mv = q("[data-cw-mv]");
    if (mv) {
      const i = Number(mv.dataset.cwMv);
      const a = pages[i - 1];
      const b = pages[i];
      await saving(async () => {
        const [pa, pb] = [a.pageNo, b.pageNo];
        await api.updateComment(b.id, { pageNo: 500 });
        await api.updateComment(a.id, { pageNo: pb });
        await api.updateComment(b.id, { pageNo: pa });
        a.pageNo = pb;
        b.pageNo = pa;
        pages.sort((x, y2) => x.pageNo - y2.pageNo);
      });
      return draw(true);
    }
    const del = q("[data-cw-del]");
    if (del) {
      await saving(async () => {
        await api.deleteComment(del.dataset.cwDel);
        pages = pages.filter((x) => x.id !== del.dataset.cwDel);
      });
      return draw(true);
    }
    const pg = q("[data-cw-pg]");
    if (pg) {
      const ta = pg.closest(".cwqa").querySelector("[data-cw-a]");
      ta.value = `${ta.value.trimEnd()}${ta.value.trim() ? " " : ""}${t("cw.pg_ref", { n: pg.dataset.cwPg })}`;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      return ta.focus();
    }
    if (q("[data-cw-prev]")) {
      saving(save);
      k = Math.max(0, k - 1);
      return draw();
    }
    if (q("[data-cw-save]")) {
      if (await saving(save)) toast(t("cw.saved"));
      return;
    }
    const nx = q("[data-cw-next]");
    if (!nx || nx.disabled) return;
    if (!fix && k < STEPS.length - 1) {
      if (!(await saving(save))) return;
      k += 1;
      return draw();
    }
    if (!(await saving(save))) return;
    const box = pop(String(html`<div class="tp"><b>${fix ? t("cw.sure_fix") : t("cw.sure")}</b></div><div class="bd"><p class="nt">${fix ? t("cw.sure_fix_sub") : autoDays ? t("cw.sure_sub", { n: autoDays }) : t("cw.sure_sub_plain")}</p></div><div class="ft"><button type="button" class="b" data-opx>${t("cw.sure_no")}</button><button type="button" class="b dk" data-cw-sure>${t("cw.sure_yes")}</button></div>`), { small: true });
    box.querySelector("[data-cw-sure]").addEventListener("click", (ev) =>
      busy(ev.currentTarget, async () => {
        if (fix) await api.fixResend(o.id);
        else await api.finishReview(o.id);
        popClose();
        sessionStorage.removeItem(seenKey);
        done = { auto: autoDays ? addDays(new Date().toISOString(), autoDays) : null, next: null };
        if (!fix) {
          const list = (await api.orders({ role: "expert", kind: "crit", limit: 50 }).catch(() => ({ orders: [] }))).orders ?? [];
          const n = list.filter((x) => x.status === "in_review" && x.id !== o.id && x.dueAt).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))[0];
          const ns = n ? await latestSubmission(n.id).catch(() => null) : null;
          if (ns) done.next = { subId: ns.id, title: pieceTitle(n, ns), dueAt: n.dueAt };
        }
        draw();
      }),
    );
  });
}
