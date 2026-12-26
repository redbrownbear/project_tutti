// 코멘트 결과(학생, 웹 v16): 필기한 악보 뷰어 · 점수 · 한마디 · 내가 올린 원본 · 질문 답 · 확인 · 보완 요청.
// viewer.js가 코멘트가 도착한 학생에게 이 화면을 보여 준다(도착 전 · 선생님은 viewer.js 그대로).
import { imslpBox } from "../imslp.js";
import { api } from "../api.js";
import { teacherName } from "../labels.js";
import { t as tr } from "../shared/i18n.js";
import { busy, bytesText, confirmDialog, html, msText, raw, toast } from "../shared/ui.js";
import { mountYoutube } from "../youtube.js";
import { askEscalate, critState, fileIcon, fixRequestDialog, flowBar, issueDialog, md, nowBox, pieceTitle, playLength, reviewDialog, rvBox } from "./order-buyer.js";
import { bindFold, pairAnswers, sentFold } from "./order-info.js";

const SCORE_KEYS = ["accuracy", "rhythm", "tone", "pedal", "interpretation"];
const ICON = {
  minus: raw(`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8.5 11h5"/></svg>`),
  plus: raw(`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8.5 11h5M11 8.5v5"/></svg>`),
  down: raw(`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14"/></svg>`),
};

/** 코멘트가 도착한 학생인가 */
export const isBuyerResult = (order) => order.myRole !== "expert" && !!order.deliveredAt && ["feedback_completed", "completed"].includes(order.status);

export function buyerResultHtml({ s, order: o }) {
  return html`<div class="wrap"><div class="pgh" style="padding-bottom:20px"><a class="back" href="/orders">${tr("v15.nav_my_comments")}</a><h1>${pieceTitle(o, s)}</h1></div><div id="rsFlow"></div>
    <div class="cols w"><div><div class="viewer" id="rsView"></div><p class="note" style="margin-top:12px">${tr("w16c.vw_note")}</p><div id="rsSent" style="margin-top:18px"></div></div>
    <aside id="rsSide"></aside></div></div>`;
}

export async function mountBuyerResult(el, data, reload) {
  const { s, order: o } = data;
  const comments = data.comments ?? [];
  const pages = comments.filter((c) => c.attachment && c.pageNo).sort((a, b) => a.pageNo - b.pageNo);
  const texts = comments.filter((c) => !(c.attachment && c.pageNo)).sort((a, b) => (a.atMs ?? -1) - (b.atMs ?? -1));
  const name = teacherName(o.service?.expertDisplayName);
  const fb = o.feedback;
  const rule = o.ratingRule ?? { max: 10 };
  const f = o.fixRequest;
  const waitingFix = f?.status === "waiting";
  const v = critState(o, { autoDays: data.autoDays });
  el.querySelector("#rsFlow").innerHTML = String(html`${flowBar(v)}${nowBox(v)}`);
  const all = await api.submissions(o.id).then((r) => r.submissions ?? []).catch(() => [s]);
  el.querySelector("#rsSent").innerHTML = String(sentFold(o, all, pieceTitle(o, s), md));
  bindFold(el.querySelector("#rsSent"));
  const { pairs, loose, numbered } = pairAnswers(s, texts);
  const answer = (c) => html`<b class="a">A</b><p>${c.targetType === "time" ? html`<button type="button" class="at" data-seek="${c.atMs}">${msText(c.atMs)}</button>` : ""}${c.body ?? (c.voice ? tr("viewer.voice") : "")}</p>`;
  const days = Math.max(1, Math.round((Date.parse(o.deliveredAt) - Date.parse(o.createdAt)) / 86400_000));
  const len = playLength(o, s);
  const local = !s.youtube && !s.media.expired && (s.media.fileType === "video" || s.media.fileType === "audio");

  const after = () => {
    if (o.status === "completed") {
      return html`<p class="note" style="margin:0">${o.review ? tr("w16c.after_done_review") : tr("w16c.after_done")}</p>${o.review ? "" : html`<button type="button" class="b w" style="margin-top:10px" data-act="review">${tr("orders.168")}</button>`}`;
    }
    if (o.opsReview) return html`<button type="button" class="b w" disabled>${tr("v17c.ops_btn")}</button>`;
    if (waitingFix) return html`<button type="button" class="b w" disabled>${tr("w16c.after_wait_btn")}</button><p class="note" style="margin-top:10px">${tr("w16c.after_wait_note")}</p>`;
    return html`<button type="button" class="b dk w" data-act="complete">${tr("ov.confirm_ok")}</button>${o.review ? "" : html`<button type="button" class="b w" style="margin-top:8px" data-act="reviewconfirm">${tr("ov.review_confirm")}</button>`}
      <p class="note" style="margin-top:10px">${data.autoDays ? tr("w16c.after_note", { n: data.autoDays }) : tr("w16c.after_note0")} ${o.issueReportedAt ? "" : html`<button type="button" class="lnk m" data-act="issue">${tr("orders.176")}</button>`}</p>`;
  };
  const fix = () => {
    const head = (small) => html`<h3>${tr("w16c.fix_title")}${small ? html` <small>${small}</small>` : ""}</h3>`;
    if (o.status === "completed") return html`${head()}<p class="note" style="margin:0">${tr("w16c.fix_closed")} <a class="lnk m" href="/help">${tr("ov.contact")}</a></p>`;
    if (o.opsReview) return "";
    if (o.fixRequestOpenUntil) {
      return html`${head(tr("w16c.fix_small", { d: md(o.fixRequestOpenUntil) }))}<p class="note" style="margin:0 0 8px">${tr("w16c.fix_body")}</p><button type="button" class="b" data-act="fixreq">${tr("orders.103")}</button>`;
    }
    return html`${head()}<p class="note" style="margin:0">${tr("w16c.fix_over")}</p><a class="lnk m" href="/help">${tr("ov.contact")}</a>`;
  };

  el.querySelector("#rsSide").innerHTML = String(html`<div class="arrive"><b>${name}</b>${f?.status === "resent" ? ` · ${tr("v17c.arrive_fixed", { d: md(f.resolvedAt) })}` : tr("w16c.arrive", { n: days })}</div>
    <div class="pn" style="margin-top:14px"><h3>${tr("w16c.rate_title")} <small>${tr("w16c.rate_small")}</small></h3>
      ${fb?.rating != null || fb?.headline
        ? html`<div class="rate5">${fb.rating != null ? html`<div class="sc"><b>${fb.rating}</b><small>/ ${rule.max}</small></div>` : ""}<p>${fb.headline ? `“${fb.headline}”` : ""}<span>${o.service?.expertDisplayName ?? ""}</span></p></div>
          ${fb.scores ? html`<dl class="kv" style="margin-top:14px">${SCORE_KEYS.filter((k) => fb.scores[k] != null).map((k) => html`<dt>${tr(`score.${k}`)}</dt><dd>${fb.scores[k]} / 100</dd>`)}</dl>` : ""}
          <p class="note" style="margin-top:10px">${tr("w16c.rate_note", { max: rule.max })}</p>`
        : html`<p class="note" style="margin:0">${tr("w16c.rate_none")}</p>`}</div>
    <div class="pn"><h3>${tr("w16c.mine_title")}</h3>
      <div class="rsmine"><b>${s.media.fileType === "audio" ? tr("w16c.mine_audio", { d: md(s.createdAt) }) : tr("w16c.mine_video", { d: md(s.createdAt) })}</b><small>${[tr("w16c.mine_sub"), len].filter(Boolean).join(" · ")}</small><div id="rsPlay"></div></div>
      ${local ? html`<p style="margin-top:10px"><button type="button" class="b sm" id="dl">${tr("viewer.download")}</button></p><p class="note" style="margin-top:6px">${tr("viewer.download_note")}</p>` : ""}
      ${s.score ? html`<div class="up" style="margin-top:10px">${fileIcon(true)}<div class="gr"><b>${tr("w16c.up_score")}</b><small>${[s.score.fileType === "document" ? "PDF" : "", bytesText(s.score.fileSize), tr("w16c.mine_score_sub")].filter(Boolean).join(" · ")}</small></div>${s.score.expired ? html`<small class="note">${tr("viewer.score_expired")}</small>` : html`<button type="button" class="b sm" data-act="score">${tr("w16c.mine_view")}</button>`}</div>` : imslpBox(s, "margin-top:10px")}
      ${pages.length ? html`<button type="button" class="b w" style="margin-top:10px;display:inline-flex;gap:8px;justify-content:center;align-items:center" data-act="saveall">${ICON.down}${tr("w16c.mine_save_all")}</button>` : ""}</div>
    <div class="pn"><h3>${tr("w16c.qa_title")}</h3>
      ${pairs.length ? pairs.map(({ q, a }, i) => html`<div class="w2qa"><b>${pairs.length > 1 ? `Q${i + 1}` : "Q"}</b><p>${q}</p>${a ? answer(a) : numbered || !loose.length ? html`<b class="a">A</b><p>${tr("v17c.noans")}</p>` : ""}</div>`) : html`<p class="note" style="margin:0">${tr("v17c.noq")}</p>`}
      ${loose.map((c) => html`<div class="w2qa">${answer(c)}</div>`)}</div>
    <div class="pn"><h3>${tr("w16c.after_title")}</h3>${after()}</div>
    ${f ? html`<div class="pn">${rvBox(o)}</div>` : fix() ? html`<div class="pn">${fix()}</div>` : ""}`);

  // ── 필기한 악보 뷰어 ──
  const urls = await Promise.all(pages.map((c) => api.mediaAccess(c.attachment.mediaId).then((a) => a.url).catch(() => null)));
  const vw = el.querySelector("#rsView");
  let idx = 0;
  let zoom = 1;
  const save = (i) => {
    if (!urls[i]) return;
    const a = document.createElement("a");
    a.href = urls[i];
    a.download = `comment-note-p${pages[i].pageNo}.jpg`;
    a.target = "_blank";
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
  };
  const drawViewer = () => {
    vw.innerHTML = String(html`<div class="vw-h"><span>${tr("w16c.vw_head", { n: pages.length })}</span>${pages.length ? html`<div class="row"><b>p.${idx + 1} / ${pages.length}</b>
        <button type="button" class="b sm" data-zoom="-1" aria-label="${tr("w16c.vw_smaller")}">${ICON.minus}</button><button type="button" class="b sm" data-zoom="1" aria-label="${tr("w16c.vw_bigger")}">${ICON.plus}</button>
        <button type="button" class="b sm" data-save>${ICON.down}${tr("w16c.vw_save")}</button></div>` : ""}</div>
      ${pages.length
        ? html`<div class="vw-b"><div class="npg">${pages.map((c, i) => html`<button type="button" data-pg="${i}" class="${i === idx ? "on" : ""}" aria-label="${tr("viewer.page_n", { n: c.pageNo })}">${urls[i] ? html`<img src="${urls[i]}" alt="" loading="lazy">` : ""}<small>p.${i + 1}</small></button>`)}</div>
            <div class="stage"><button type="button" class="nav p" data-step="-1" aria-label="${tr("w16c.vw_prev")}" ${idx === 0 ? raw("disabled") : ""}></button>
              <div class="paper" style="transform:scale(${zoom})">${urls[idx] ? html`<img src="${urls[idx]}" alt="${tr("viewer.page_note_alt", { n: pages[idx].pageNo })}">` : html`<p class="sub">${tr("viewer.page_failed")}</p>`}</div>
              <button type="button" class="nav n" data-step="1" aria-label="${tr("w16c.vw_next")}" ${idx === pages.length - 1 ? raw("disabled") : ""}></button></div></div>`
        : html`<p class="sub" style="padding:40px 20px;text-align:center">${tr("w16c.vw_empty")}</p>`}`);
  };
  drawViewer();
  vw.addEventListener("click", (e) => {
    const pg = e.target.closest("[data-pg]");
    const st = e.target.closest("[data-step]");
    const zm = e.target.closest("[data-zoom]");
    if (e.target.closest("[data-save]")) return save(idx);
    if (pg) idx = Number(pg.dataset.pg);
    else if (st) idx = Math.min(pages.length - 1, Math.max(0, idx + Number(st.dataset.step)));
    else if (zm) zoom = Math.min(2, Math.max(0.6, +(zoom + Number(zm.dataset.zoom) * 0.2).toFixed(1)));
    else return;
    drawViewer();
  });

  // ── 내가 올린 원본: 영상 · 녹음은 서버에서 흘려 보내지 않는다 — 가진 파일을 열어 재생한다(viewer.js와 같은 방식) ──
  const playEl = el.querySelector("#rsPlay");
  let media = null;
  const dlBtn = el.querySelector("#dl");
  const showLeft = (d) => {
    if (!dlBtn || !d) return;
    const left = d.remaining ?? null;
    dlBtn.textContent = left === null ? tr("viewer.download") : left > 0 ? tr("viewer.download_left", { n: left }) : tr("viewer.download_used");
    dlBtn.disabled = left === 0;
  };
  dlBtn?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const a = await api.mediaAccess(s.media.id, true);
      showLeft(a.downloads);
      location.href = a.url;
    }),
  );
  if (s.youtube) {
    mountYoutube(playEl, s.youtube.id).then((p) => (media = p)).catch(() => (playEl.innerHTML = String(html`<a class="lnk" href="${s.youtube.url}" target="_blank" rel="noopener">${tr("viewer.open_youtube")}</a>`)));
  } else if (s.media.expired) {
    playEl.innerHTML = String(html`<p class="sub" style="margin-top:10px">${tr("viewer.expired")}</p>`);
  } else if (local) {
    playEl.innerHTML = String(html`<div class="localplay"><p class="sub">${tr("viewer.local_student")}</p><label class="b">${tr("viewer.open_my_video")}<input type="file" id="localFile" accept="${s.media.fileType === "video" ? "video/*" : "audio/*"}" hidden></label></div>`);
    api.mediaAccess(s.media.id).then((a) => showLeft(a.downloads)).catch(() => {});
    playEl.querySelector("#localFile").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (media?.src?.startsWith("blob:")) URL.revokeObjectURL(media.src);
      const m = document.createElement(s.media.fileType === "audio" ? "audio" : "video");
      m.controls = true;
      m.preload = "metadata";
      m.src = URL.createObjectURL(file);
      const wrap = playEl.querySelector(".localplay");
      wrap.replaceChildren(m);
      const again = document.createElement("label");
      again.className = "lnk";
      again.textContent = tr("viewer.open_other");
      again.append(e.target);
      wrap.append(again);
      media = m;
    });
  } else {
    api.mediaAccess(s.media.id).then((a) => {
      playEl.innerHTML = String(s.media.fileType === "image" ? html`<img src="${a.url}" alt="${tr("viewer.image_alt")}" style="max-width:100%;margin-top:12px">` : html`<a class="lnk" href="${a.url}" target="_blank" rel="noopener">${tr("viewer.open_new_window")}</a>`);
    }).catch(() => {});
  }

  el.querySelector("#rsSide").addEventListener("click", (e) => {
    const seek = e.target.closest("[data-seek]");
    if (seek && media) {
      media.currentTime = Number(seek.dataset.seek) / 1000;
      media.play?.().catch?.(() => {});
    }
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const run = {
      score: async () => {
        const a = await api.mediaAccess(s.score.id);
        window.open(a.url, "_blank", "noopener");
      },
      saveall: async () => pages.forEach((_, i) => setTimeout(() => save(i), i * 400)),
      complete: async () => {
        if (!(await confirmDialog({ title: tr("ov.confirm_title"), body: tr("ov.confirm_body"), ok: tr("ov.confirm_ok") }))) return;
        await api.completeOrder(o.id);
        toast(tr("ov.confirmed"));
        reload();
      },
      reviewconfirm: async () => {
        const v = await reviewDialog(o, false);
        if (!v) return;
        await api.completeOrder(o.id);
        await api.review(o.id, v).catch((err) => toast(err.message));
        toast(tr("ov.confirmed"));
        reload();
      },
      review: async () => {
        const v = await reviewDialog(o, true);
        if (!v) return;
        await api.review(o.id, v);
        toast(tr("orders.175"));
        reload();
      },
      fixreq: async () => {
        const v = await fixRequestDialog();
        if (!v) return;
        await api.fixRequest(o.id, v);
        toast(tr("orders.098"));
        reload();
      },
      fixescalate: async () => {
        if (await askEscalate(o)) reload();
      },
      issue: async () => {
        const reason = await issueDialog();
        if (!reason) return;
        await api.reportFeedback(o.id, reason);
        toast(tr("orders.180"));
        reload();
      },
    }[b.dataset.act];
    if (run) busy(b, run);
  });
}
