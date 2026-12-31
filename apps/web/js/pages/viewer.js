// 제출물 보기 · 코멘트 — 원본은 5분짜리 보기 주소로 재생하고, 영상 · 녹음 원본은 정해진 횟수만큼 내려받을 수 있다.
// 선생님은 작성 중(in_review)일 때 시간 · 위치 · 일반 코멘트와 쪽별 필기 이미지 · 평점 · 한줄평을 남긴다.
// 수강생은 코멘트가 도착한 뒤에 필기 이미지 · 평점을 본다(서버가 그 전에는 주지 않는다).
import { imslpBox } from "../imslp.js";
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { t as tr } from "../shared/i18n.js";
import { busy, confirmDialog, dateText, html, msText, raw, state, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";
import { mountYoutube } from "../youtube.js";
import { go } from "../router.js";
import { proWritePage } from "./pro-write.js";
import { buyerResultHtml, isBuyerResult, mountBuyerResult } from "./result-buyer.js";

/** 선생님이 코멘트를 쓸 수 있는 때: 작성 중, 또는 보낸 뒤 학생 보완 요청에 답하는 동안 */
const SCORE_KEYS = ["accuracy", "rhythm", "tone", "pedal", "interpretation"].map((k) => [k, tr(`score.${k}`)]);
const PURPOSE = { univ_exam: tr("purpose.univ_exam"), arts_school_exam: tr("purpose.arts_school_exam"), competition: tr("schedule.competition"), recital: tr("purpose.recital"), hobby: tr("purpose.hobby"), other: tr("media.other") };
/** 앱 v14 신청 정보: 곡 · 목적 · 익명 · 점수 요청 */
function requestInfo(s) {
  const piece = [s.piece?.composer, s.piece?.title, s.piece?.movement].filter(Boolean).join(" · ");
  const bits = [piece, s.piece?.purpose ? tr("viewer.purpose", { p: PURPOSE[s.piece.purpose] ?? s.piece.purpose }) : "", s.anonymous ? tr("viewer.anonymous") : "", s.wantScores ? tr("viewer.want_scores") : ""].filter(Boolean);
  return bits.length ? html`<p class="chips" style="margin-top:6px">${bits.map((b) => html`<span class="chip">${b}</span>`)}</p>` : "";
}
const writable = (o) => o.myRole === "expert" && (o.status === "in_review" || (o.status === "feedback_completed" && o.fixRequestOpen));

export async function viewerPage(el, { params }) {
  // 선생님: 쓸 수 있으면 시안 v16 코멘트 쓰기 화면(pro-write.js), 아니면 주문 상세에서 본다
  const pre = await api.submission(params.id).then(async ({ submission: s }) => ({ s, order: (await api.order(s.orderId)).order })).catch(() => null);
  if (pre?.order?.myRole === "expert" && (pre.order.service?.kind ?? "crit") === "crit") {
    if (!writable(pre.order)) return go(`/orders/${pre.order.id}`, { replace: true });
    return proWritePage(el, { ...pre, comments: (await api.comments(pre.s.id).catch(() => ({ comments: [] }))).comments ?? [] });
  }
  const data = await view(
    el,
    async () => {
      const s = pre?.s ?? (await api.submission(params.id)).submission;
      const [{ comments }, order] = await Promise.all([api.comments(s.id), pre?.order ?? api.order(s.orderId).then((r) => r.order)]);
      // 코멘트가 도착한 학생은 결과 화면(웹 v16, result-buyer.js) — 자동 확인 일수는 선생님 정보에 실려 온다
      const autoDays = isBuyerResult(order) ? await api.expert(order.expertId).then((r) => r.expert?.policies?.order_auto_confirm_days ?? null).catch(() => null) : null;
      return { s, comments, order, autoDays };
    },
    ({ s, order }) => {
      if (isBuyerResult(order)) return buyerResultHtml({ s, order });
      const expert = order.myRole === "expert";
      const canWrite = writable(order);
      return html`<div class="wrap"><div class="pgh" style="padding-bottom:20px"><a class="back" href="/orders/${s.orderId}">${tr("submit.order_detail")}</a>
        <div class="eyebrow">${expert ? "Write Comments" : "Comments"}</div><h1>${tr("viewer.nth_submission", { n: s.seq })} · ${MEDIA_TYPE[s.media.fileType] ?? s.media.fileType}</h1>
        ${requestInfo(s)}
        ${s.note ? html`<p style="white-space:pre-line">${tr("viewer.student_question", { q: s.note })}</p>` : ""}
        ${s.youtube ? html`<p class="note">${tr("viewer.youtube_note")} <a href="${s.youtube.url}" target="_blank" rel="noopener">${tr("viewer.open_youtube")}</a></p>` : ""}
        ${!s.youtube && !s.media.expired && (s.media.fileType === "video" || s.media.fileType === "audio") ? html`<p><button type="button" class="b sm" id="dl">${tr("viewer.download")}</button> <small class="note">${tr("viewer.download_note")}</small></p>` : ""}</div>
        <div class="cols"><div>
          <div class="pn player" id="player">${s.media.expired ? state.empty(tr("viewer.expired"), tr("viewer.expired_sub")) : state.loading(tr("viewer.opening"))}</div>
          ${s.score ? html`<div class="pn"><h3>${tr("viewer.uploaded_score")}</h3><div id="score">${s.score.expired ? state.empty(tr("viewer.score_expired")) : state.loading(tr("viewer.score_opening"))}</div></div>` : s.scoreImslp ? html`<div class="pn"><h3>${tr("viewer.uploaded_score")}</h3>${imslpBox(s, "margin:0")}</div>` : ""}
          <div class="pn"><h3>${tr("viewer.pages_title")}</h3><div id="pages"></div></div>
        </div><aside class="stick">
          <div class="pn"><h3>${tr("viewer.comments")} <small id="cnt"></small></h3><div id="list"></div></div>
          ${canWrite ? html`<div class="pn"><h3>${tr("viewer.write")}</h3>
            <textarea class="inp" id="body" maxlength="5000" placeholder="${s.media.fileType === "image" ? tr("viewer.ph_image") : tr("viewer.ph_time")}"></textarea>
            <div class="row" style="margin-top:10px">${s.media.fileType === "audio" || s.media.fileType === "video" ? html`<input class="inp" id="at" placeholder="0:00" inputmode="numeric" aria-label="${tr("viewer.at_label")}" style="width:76px"><button type="button" class="b sm dk" data-add="time">${tr("viewer.add_time")}</button>` : ""}<button type="button" class="b sm" data-add="general">${tr("viewer.add_general")}</button></div>
            ${s.media.fileType === "audio" || s.media.fileType === "video" ? html`<p class="note" style="margin-top:8px">${tr("viewer.time_hint")}</p>` : ""}
            ${order.fixRequestOpen ? html`<p class="note" style="margin-top:8px">${tr("viewer.fix_hint")}</p>` : ""}</div>` : ""}
        </aside></div></div>`;
    },
  );
  if (!data) return;
  if (isBuyerResult(data.order)) {
    window.dispatchEvent(new CustomEvent("lessonlink:role", { detail: data.order.myRole }));
    return mountBuyerResult(el, data, () => viewerPage(el, { params }));
  }
  const { s } = data;
  let comments = data.comments ?? [];
  const canWrite = writable(data.order);
  window.dispatchEvent(new CustomEvent("lessonlink:role", { detail: data.order.myRole }));
  // 수강생은 코멘트가 도착하기 전에는 필기 · 평점을 받지 못한다(서버가 주지 않음) — '없어요' 대신 기다리는 안내
  const waiting = s.order.myRole !== "expert" && !["feedback_completed", "completed"].includes(s.order.status);
  const playerEl = el.querySelector("#player");
  let media = null;
  let pos = null;

  const pagesEl = el.querySelector("#pages");
  let feedback = data.order.feedback;
  // 필기 쪽은 첨부(attachment) + 쪽 번호가 있는 코멘트다
  async function drawPages() {
    const pages = comments.filter((c) => c.attachment && c.pageNo).sort((a, b) => a.pageNo - b.pageNo);
    const urls = await Promise.all(pages.map((c) => api.mediaAccess(c.attachment.mediaId).then((a) => a.url).catch(() => null)));
    const rule = data.order.ratingRule ?? { max: 10, step: 0.5 };
    const RATINGS = Array.from({ length: Math.round(rule.max / rule.step) + 1 }, (_, i) => +(i * rule.step).toFixed(2));
    pagesEl.innerHTML = String(html`
      ${feedback?.rating != null || feedback?.headline
        ? html`<div class="kv" style="margin-bottom:14px">${feedback.rating != null ? html`<div style="font-family:var(--wm);font-size:34px">${feedback.rating}<small class="note" style="font-size:14px"> / ${rule.max}</small></div>` : ""}${feedback.headline ? html`<p class="quote">“${feedback.headline}”</p>` : ""}</div>`
        : canWrite || waiting ? "" : html`<p class="note" style="margin-bottom:10px">${tr("viewer.no_feedback")}</p>`}
      ${feedback?.scores && !canWrite ? html`<dl class="kv" style="margin-bottom:14px">${SCORE_KEYS.filter(([k]) => feedback.scores[k] != null).map(([k, n]) => html`<dt>${n}</dt><dd>${feedback.scores[k]} / 100</dd>`)}</dl>` : ""}
      ${canWrite
        ? html`<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:14px"><select class="inp" id="rt" style="width:auto"><option value="">${tr("viewer.no_rating")}</option>${RATINGS.map((r) => html`<option value="${r}" ${feedback?.rating === r ? raw("selected") : ""}>${r}</option>`)}</select>
            <input class="inp" id="hl" maxlength="40" placeholder="${tr("viewer.headline_ph")}" value="${feedback?.headline ?? ""}" style="flex:1;min-width:200px"><button type="button" class="b sm dk" id="saveFb">${tr("viewer.save_feedback")}</button></div>
          ${s.wantScores || feedback?.scores ? html`<div style="margin-bottom:14px"><p class="note" style="margin-bottom:6px">${s.wantScores ? tr("viewer.scores_requested") : tr("viewer.scores")}</p><div class="crow2">${SCORE_KEYS.map(([k, n]) => html`<label class="lab" style="display:flex;gap:6px;align-items:center"><span style="flex:1">${n}</span><input class="inp" data-score="${k}" type="number" min="0" max="100" step="1" inputmode="numeric" value="${feedback?.scores?.[k] ?? ""}" style="width:80px"></label>`)}</div></div>` : ""}
          <div class="row" style="gap:8px;margin-bottom:14px"><label class="b sm" style="cursor:pointer">${tr("viewer.upload_pages")}<input type="file" id="pg" accept="image/jpeg,image/png" multiple hidden></label><small class="note">${tr("viewer.upload_pages_note")}</small></div>`
        : ""}
      ${pages.length
        ? html`${pages.map((c, i) => html`<figure style="margin:0 0 14px"><figcaption class="note">${tr("viewer.page_n", { n: c.pageNo })}${canWrite ? html` · <button type="button" class="lnk" data-del="${c.id}">${tr("viewer.delete")}</button>` : ""}</figcaption>${urls[i] ? html`<img src="${urls[i]}" alt="${tr("viewer.page_note_alt", { n: c.pageNo })}" style="width:100%;border:1px solid var(--line)">` : html`<p class="sub">${tr("viewer.page_failed")}</p>`}</figure>`)}`
        : state.empty(canWrite ? tr("viewer.no_pages_writer") : waiting ? tr("viewer.waiting_pages") : tr("viewer.no_pages"))}`);
    pagesEl.querySelector("#saveFb")?.addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        const rv = pagesEl.querySelector("#rt").value;
        const scoreEls = [...pagesEl.querySelectorAll("[data-score]")];
        const scores = {};
        for (const x of scoreEls) {
          if (x.value === "") continue;
          const v = Number(x.value);
          if (!Number.isInteger(v) || v < 0 || v > 100) throw new Error(tr("viewer.score_range"));
          scores[x.dataset.score] = v;
        }
        ({ feedback } = await api.saveFeedback(s.orderId, {
          rating: rv === "" ? null : Number(rv),
          headline: pagesEl.querySelector("#hl").value.trim() || null,
          ...(scoreEls.length ? { scores: Object.keys(scores).length ? scores : null } : {}),
        }));
        toast(tr("viewer.saved_feedback"));
        drawPages();
      }),
    );
    pagesEl.querySelector("#pg")?.addEventListener("change", async (e) => {
      const files = [...e.target.files];
      let next = Math.max(0, ...pages.map((c) => c.pageNo)) + 1;
      for (const f of files) {
        try {
          toast(tr("viewer.uploading_page", { n: next }));
          const mediaId = await uploadOne(f, undefined, undefined, "feedback_page");
          const { comment } = await api.addComment(s.id, { targetType: "general", attachmentFileId: mediaId, pageNo: next });
          comments = comments.concat(comment);
          next += 1;
        } catch (err) {
          toast(err?.message ?? tr("viewer.upload_failed"));
          break;
        }
      }
      drawComments();
      drawPages();
    });
  }
  drawPages();

  function drawComments() {
    el.querySelector("#cnt").textContent = String(comments.filter((c) => !(c.attachment && c.pageNo)).length);
    const sorted = comments.filter((c) => !(c.attachment && c.pageNo)).sort((a, b) => (a.atMs ?? -1) - (b.atMs ?? -1));
    el.querySelector("#list").innerHTML = String(
      sorted.length
        ? html`<div>${sorted.map(
            (c) => html`<div class="cmt">${c.targetType === "time" ? html`<button type="button" class="at" data-seek="${c.atMs}">${msText(c.atMs)}</button>` : c.targetType === "position" ? html`<span class="at">${tr("viewer.at_position")}</span>` : html`<span class="at">${tr("viewer.at_general")}</span>`}
              ${c.body ?? (c.voice ? tr("viewer.voice") : "")}
              <br><small class="note">${dateText(c.createdAt, true)}</small>${canWrite ? html` <button type="button" class="lnk" data-del="${c.id}">${tr("viewer.delete")}</button>` : ""}</div>`,
          )}</div>`
        : state.empty(canWrite ? tr("viewer.no_comments_writer") : waiting ? tr("viewer.waiting_comments") : tr("viewer.no_comments")),
    );
  }
  drawComments();

  // 악보 원본은 선생님이 내려받아 필기할 수 있다(연주 영상은 재생만).
  if (s.score && !s.score.expired) {
    view(el.querySelector("#score"), () => api.mediaAccess(s.score.id), (a) =>
      s.score.fileType === "image"
        ? html`<img src="${a.url}" alt="${tr("viewer.uploaded_score")}" style="max-width:100%"><p style="margin-top:8px"><a class="b sm" href="${a.url}" target="_blank" rel="noopener">${tr("viewer.open_original")}</a></p>`
        : html`<a class="b" href="${a.url}" target="_blank" rel="noopener">${tr("viewer.open_pdf")}</a>`,
    );
  }

  // 원본 내려받기 횟수(2026-12-10 회의: 약 5번, 정책값). 서버가 남은 횟수를 같이 준다(null이면 제한 없음)
  const dlBtn = el.querySelector("#dl");
  let dlLeft = null;
  const showLeft = (d) => {
    if (!dlBtn || !d) return;
    dlLeft = d.remaining ?? null;
    dlBtn.textContent = dlLeft === null ? tr("viewer.download") : dlLeft > 0 ? tr("viewer.download_left", { n: dlLeft }) : tr("viewer.download_used");
    dlBtn.disabled = dlLeft === 0;
  };
  dlBtn?.addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const a = await api.mediaAccess(s.media.id, true);
      showLeft(a.downloads);
      location.href = a.url; // 저장소가 파일로 내려 준다(재생 대신 저장)
    }).then(() => dlBtn && (dlBtn.disabled = dlLeft === 0)),
  );

  if (s.youtube) {
    mountYoutube(playerEl, s.youtube.id)
      .then((p) => (media = p))
      .catch(() => (playerEl.innerHTML = String(html`<p class="sub">${tr("viewer.yt_failed")}</p><a class="b" href="${s.youtube.url}" target="_blank" rel="noopener">${tr("viewer.open_youtube")}</a>`)));
  } else if (!s.media.expired) {
    // 영상 · 음성은 서버에서 흘려 보내지 않는다(볼 때마다 전송 비용). 선생님 · 수강생 모두 가진 파일(내려받은 원본, 수강생은 올린 원본)을 열어 재생한다(2026-12-11 결정)
    const localPlay = s.media.fileType === "video" || s.media.fileType === "audio";
    view(playerEl, () => api.mediaAccess(s.media.id), (a) => {
      showLeft(a.downloads);
      const t = s.media.fileType;
      if (localPlay)
        return html`<div class="localplay"><p class="sub">${data.order.myRole === "expert" ? tr("viewer.local_expert") : tr("viewer.local_student")}</p>
          <label class="b dk">${data.order.myRole === "expert" ? tr("viewer.open_downloaded") : tr("viewer.open_my_video")}<input type="file" id="localFile" accept="${t === "video" ? "video/*" : "audio/*"}" hidden></label></div>`;
      if (t === "video") return html`<video controls controlsList="nodownload" preload="metadata" src="${a.url}"></video>`;
      if (t === "audio") return html`<audio controls controlsList="nodownload" preload="metadata" src="${a.url}"></audio>`;
      if (t === "image") return html`<img src="${a.url}" alt="${tr("viewer.image_alt")}" style="cursor:${canWrite ? "crosshair" : "default"}">`;
      return html`<p class="sub">${tr("viewer.unsupported")}</p><a class="b" href="${a.url}" target="_blank" rel="noopener">${tr("viewer.open_new_window")}</a>`;
    }).then(() => {
      playerEl.querySelector("#localFile")?.addEventListener("change", (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        if (media?.src?.startsWith("blob:")) URL.revokeObjectURL(media.src);
        const tag = s.media.fileType === "audio" ? "audio" : "video";
        const m = document.createElement(tag);
        m.controls = true;
        m.preload = "metadata";
        m.src = URL.createObjectURL(f);
        const wrap = playerEl.querySelector(".localplay");
        wrap.replaceChildren(m);
        const again = document.createElement("label");
        again.className = "lnk";
        again.textContent = tr("viewer.open_other");
        again.append(e.target);
        wrap.append(again);
        media = m;
      });
      media = playerEl.querySelector("video, audio");
      const img = playerEl.querySelector("img");
      if (img && canWrite) {
        img.addEventListener("click", (e) => {
          const r = img.getBoundingClientRect();
          pos = { positionX: +((e.clientX - r.left) / r.width).toFixed(4), positionY: +((e.clientY - r.top) / r.height).toFixed(4) };
          addComment("position");
        });
      }
    });
  }

  async function addComment(type, btn) {
    const body = el.querySelector("#body").value.trim();
    if (!body) {
      toast(tr("viewer.need_body"));
      return;
    }
    const input = { targetType: type, body };
    if (type === "time") {
      // 시간 칸(분:초)을 적었으면 그 시간, 아니면 재생 중인 시간. 재생기가 없으면 시간을 꼭 적어야 한다
      const typed = el.querySelector("#at")?.value.trim();
      const m = typed ? /^(?:(\d+):)?(\d{1,2}):(\d{2})$|^(\d+)$/.exec(typed) : null;
      if (typed && !m) return void toast(tr("viewer.time_format"));
      if (m) input.atMs = (m[4] != null ? Number(m[4]) : (Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]))) * 1000;
      else if (media) input.atMs = Math.round(media.currentTime * 1000);
      else return void toast(tr("viewer.no_player"));
    }
    if (type === "position") Object.assign(input, pos);
    await busy(btn, async () => {
      const { comment } = await api.addComment(s.id, input);
      comments = comments.concat(comment);
      el.querySelector("#body").value = "";
      if (el.querySelector("#at")) el.querySelector("#at").value = "";
      drawComments();
    });
  }

  el.addEventListener("click", async (e) => {
    const seek = e.target.closest("[data-seek]");
    if (seek && media) {
      media.currentTime = Number(seek.dataset.seek) / 1000;
      media.play().catch(() => {});
    }
    const add = e.target.closest("[data-add]");
    if (add) addComment(add.dataset.add, add);
    const del = e.target.closest("[data-del]");
    if (del && (await confirmDialog({ title: tr("viewer.delete_title"), ok: tr("viewer.delete"), danger: true }))) {
      await busy(del, async () => {
        await api.deleteComment(del.dataset.del);
        comments = comments.filter((c) => c.id !== del.dataset.del);
        drawComments();
        drawPages();
      });
    }
  });
}
