// 자료 올리기 — 서버가 내준 업로드 주소(Signed URL)로 바로 올리고, 끝나면 제출물로 등록한다.
// 순서: POST /uploads/presign → PUT(저장소) → POST /uploads/complete → POST /orders/:id/submissions
// 영상은 파일 대신 유튜브 링크로 낼 수 있다(선생님이 화면 안에서 재생).
// 얼굴 모자이크(2026-12-11 사용자 결정으로 다시 켬): 고르면 서버가 처리한 뒤(미리보기로 확인) 제출한다.
// 처리 중에 화면을 닫아도 다시 열면 이어진다. 관리자가 정책(face_blur_auto_enabled)으로 끌 수 있다.
// 앱 v14 코멘트 신청 5단계: ① 업로드(익명 기본 켬, 얼굴 가려짐 확인) ② 곡 정보 · 목적 ③ 질문 ④ 점수 받기 ⑤ 확인.
import { api } from "../api.js";
import { uploadMedia, uploadOne } from "../upload.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { busy, bytesText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { t as tr } from "../shared/i18n.js";
import { go } from "../router.js";
import { startPayment } from "../pay-flow.js";
import { youtubeEmbed, youtubeIdOf } from "../youtube.js";

// 처음 올릴 때 · 선생님이 보완을 요청했을 때 올릴 수 있다(서버 submissions 서비스와 같은 조건)
const OPEN = ["waiting_submission", "revision_requested"];
// 코멘트는 결제 전에 먼저 올린다(영상 길이로 금액이 정해짐, 2026-12-10 회의)
const canUpload = (o) => OPEN.includes(o.status) || (o.status === "pending_payment" && (o.service?.kind ?? "crit") === "crit");
/** "3:25" · "3분 25초" → 초(모르면 null) */
export function parseLength(v) {
  const t = String(v ?? "").trim();
  let m = t.match(/^(\d{1,3}):([0-5]?\d)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = t.match(/^(?:(\d{1,3})\s*분)?\s*(?:(\d{1,2})\s*초)?$/);
  if (m && (m[1] || m[2])) return Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
  return null;
}

const PURPOSES = [["univ_exam", tr("purpose.univ_exam")], ["arts_school_exam", tr("purpose.arts_school_exam")], ["competition", tr("schedule.competition")], ["recital", tr("purpose.recital")], ["hobby", tr("purpose.hobby")], ["other", tr("media.other")]];
const QUICK = [tr("submit.q1"), tr("submit.q2"), tr("submit.q3"), tr("submit.q4"), tr("submit.q5")];
const SCORE_ITEMS = [tr("score.accuracy"), tr("score.rhythm"), tr("score.tone"), tr("score.pedal"), tr("score.interpretation")];

export async function submitPage(el, { params }) {
  const data = await view(
    el,
    async () => {
      const { order } = await api.order(params.id);
      // 얼굴 모자이크 중이거나 끝난, 아직 내지 않은 영상(다시 열었을 때 이어 쓰기)
      const pending = order.service?.mediaType === "video" ? await api.pendingUploads().then((r) => r.items).catch(() => []) : [];
      return { order, pending };
    },
    ({ order: o }) => {
      if (o.myRole !== "buyer" || !canUpload(o)) {
        return html`<div class="wrap pgh">${state.empty(tr("submit.cannot_upload"), tr("submit.cannot_upload_sub"), html`<a class="b" href="/orders/${o.id}">${tr("submit.to_order")}</a>`)}</div>`;
      }
      const video = o.service?.mediaType === "video";
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/orders/${o.id}">${o.status === "pending_payment" ? tr("submit.to_pay") : tr("submit.order_detail")}</a><div class="eyebrow">Upload</div>
        <h1>${tr("submit.title", { kind: MEDIA_TYPE[o.service?.mediaType] ?? tr("request.material") })}</h1>
        <p>${o.service?.title ?? ""} · ${teacherName(o.service?.expertDisplayName)}. ${tr("submit.only_teacher")}</p>
        ${video || o.service?.mediaType === "audio" ? html`<p class="note" style="margin-top:8px"><b>${video ? tr("request.one_piece_video") : tr("request.one_piece_audio")}</b> ${tr("submit.one_piece_body")}</p>` : ""}</div>
        <div class="cols"><div>
          <div class="pn"><label class="lab" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="anon" checked style="margin-top:3px"><span><b>${tr("submit.send_anon")}</b><br><small class="note">${tr("submit.anon_note")}${video ? ` ${tr("submit.anon_video")}` : ""}</small></span></label></div>
          <div id="pendingBox"></div>
          <div class="pn" id="srcPanel"><h3><i>1</i>${video ? tr("submit.upload_video") : tr("submit.upload_file")}</h3>
            <ul class="note" style="margin:0 0 12px 18px;line-height:1.7"><li>${tr("submit.tip_sound")}</li>${video ? html`<li>${tr("submit.tip_posture")}</li>` : html`<li>${tr("submit.tip_audio")}</li>`}<li>${video ? tr("submit.one_per_video") : tr("submit.one_per_audio")}</li></ul>
            ${video ? html`<div class="tabs" id="src"><button type="button" class="on" data-src="file">${tr("submit.upload_file")}</button><button type="button" data-src="youtube">${tr("submit.youtube_link")}</button></div>` : ""}
            <div id="srcFile">
              <label class="drop" id="drop"><input type="file" id="file" accept="${video ? "video/*" : "audio/*,.m4a,.mp3,.wav"}"><b>${tr("submit.pick_file")}</b><br><small class="note">${video ? tr("submit.video_limit") : tr("submit.audio_limit")}</small></label>
              <div id="picked"></div>
              ${video ? html`<label class="lab" style="display:flex;gap:8px;align-items:flex-start;margin-top:14px"><input type="checkbox" id="blur" style="margin-top:3px"><span><b>${tr("submit.blur")}</b><br><small class="note">${tr("submit.blur_note")}</small></span></label>` : ""}
            </div>
            ${video ? html`<div id="srcYoutube" hidden>
              <input class="inp" id="yt" inputmode="url" placeholder="https://youtu.be/..." autocomplete="off">
              ${o.status === "pending_payment" ? html`<input class="inp" id="ytLen" style="margin-top:8px" placeholder="${tr("submit.yt_len")}" autocomplete="off"><p class="note" style="margin-top:6px">${tr("submit.yt_len_note")}</p>` : ""}
              <p class="note" style="margin-top:8px">${tr("submit.yt_note")}</p>
              <div id="ytPreview" style="margin-top:12px"></div>
              <label class="lab" id="ytFaceRow" style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="ytFace" style="margin-top:3px"><span><b>${tr("submit.no_face")}</b><br><small class="note">${tr("submit.no_face_note")}</small></span></label></div>` : ""}
          </div>
          <div class="pn"><h3><i>2</i>${tr("submit.piece_info")}</h3>
            <div class="crow2"><input class="inp" id="composer" maxlength="60" placeholder="${tr("submit.composer")}" autocomplete="off"><input class="inp" id="piece" maxlength="100" placeholder="${o.status === "revision_requested" ? tr("submit.piece") : tr("submit.piece_required")}" autocomplete="off"></div>
            <input class="inp" id="movement" maxlength="60" style="margin-top:8px" placeholder="${tr("submit.movement")}" autocomplete="off">
            ${o.service?.perMinuteKrw ? html`<p class="note" style="margin-top:8px">${o.service?.length ? `${tr("submit.uploaded_len", { m: Math.floor(o.service.length.durationSec / 60), s: o.service.length.durationSec % 60 })} ` : ""}${tr("submit.len_rule", { min: o.service?.length?.includedMin ?? 4, price: won(o.service.perMinuteKrw) })}</p>` : ""}
            <h4 style="margin-top:12px">${tr("submit.purpose")}</h4><p class="chips" id="purpose">${PURPOSES.map(([k, n]) => html`<button type="button" class="chip" data-p="${k}">${n}</button>`)}</p></div>
          <div class="pn"><h3><i>3</i>${tr("submit.questions")} <small>${tr("submit.optional_500")}</small></h3>
            <p class="chips" id="quick">${QUICK.map((q) => html`<button type="button" class="chip" data-q="${q}">${q}</button>`)}</p>
            <textarea class="inp" id="note" maxlength="500" style="margin-top:8px" placeholder="${tr("submit.note_placeholder")}"></textarea><small class="note" id="noteCount">0 / 500</small></div>
          <div class="pn"><h3><i>4</i>${tr("submit.item_scores")}</h3><label class="lab" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="wantScores" checked style="margin-top:3px"><span><b>${tr("submit.get_scores")}</b> <small class="note">${tr("submit.no_extra")}</small><br><small class="note">${tr("submit.scores_note", { items: SCORE_ITEMS.join(" · ") })}</small></span></label></div>
          <div class="pn"><h3><i>5</i>${tr("submit.score_title")} <small>${tr("submit.score_optional")}</small></h3>
            <label class="drop"><input type="file" id="score" accept="application/pdf,image/*"><b>${tr("submit.pick_score")}</b><br><small class="note">${tr("submit.score_note")}</small></label>
            <div id="pickedScore"></div></div>
        </div><aside class="stick"><div class="pn"><h3>${tr("submit.confirm")}</h3><dl class="kv" id="summary"></dl>
          <button type="button" class="b dk w" id="send" disabled>${o.status === "pending_payment" ? tr("submit.upload_check_price") : tr("submit.upload_submit")}</button>
          <div class="prog" hidden id="prog"><i></i></div>
          <p class="note" style="margin-top:12px" id="msg">${tr("submit.pick_to_submit")}</p>
          ${o.status === "pending_payment" ? html`<button type="button" class="b w" style="margin-top:12px" id="payNoVideo">${tr("submit.pay_no_video", { amount: won(o.service?.priceKrw ?? o.amountKrw) })}</button><p class="note" style="margin-top:6px">${tr("submit.pay_no_video_note")}</p>` : ""}
        </div></aside></div></div>`;
    },
  );
  if (!data?.order || !canUpload(data.order)) return;
  const beforePay = data.order.status === "pending_payment";
  // 영상 없이 결제: 기본 금액(2026-12-15 사용자). 이미 결제 전에 낸 영상이 있으면 그 길이로 정해진 금액이라 주문 화면에서 결제한다
  el.querySelector("#payNoVideo")?.addEventListener("click", (e) => busy(e.currentTarget, () => startPayment(data.order.id)));

  const fileEl = el.querySelector("#file");
  const sendBtn = el.querySelector("#send");
  const msg = el.querySelector("#msg");
  const prog = el.querySelector("#prog");
  const scoreEl = el.querySelector("#score");
  const blurEl = el.querySelector("#blur");
  const ytEl = el.querySelector("#yt");
  const ytLenEl = el.querySelector("#ytLen");
  const anonEl = el.querySelector("#anon");
  const ytFaceEl = el.querySelector("#ytFace");
  const pieceEl = el.querySelector("#piece");
  const noteEl = el.querySelector("#note");
  const needPiece = data.order.status !== "revision_requested";
  const isVideo = data.order.service?.mediaType === "video";
  let purpose = null;
  // 얼굴 가린 영상을 미리보기로 확인했는지(익명일 때만 필요)
  let blurChecked = false;
  let source = "file";
  let file = null;
  let score = null;
  let ytId = null;
  // 얼굴 모자이크가 끝나 제출만 남은 영상
  let readyMediaId = null;
  let polling = null;

  const setProgress = (ratio) => (prog.firstElementChild.style.width = `${Math.round(Math.min(1, ratio) * 100)}%`);
  /** 익명이면 얼굴 확인이 끝났는지: 영상 파일은 가린 영상 미리보기 확인, 유튜브는 '얼굴이 나오지 않음' 체크, 녹음은 얼굴이 없다 */
  const faceOk = () => !anonEl.checked || !isVideo || (source === "youtube" ? !!ytFaceEl?.checked : !readyMediaId || blurChecked);
  function drawSummary() {
    const o = data.order;
    const p = PURPOSES.find(([k]) => k === purpose)?.[1];
    const piece = [el.querySelector("#composer").value.trim(), pieceEl.value.trim(), el.querySelector("#movement").value.trim()].filter(Boolean).join(" · ");
    el.querySelector("#summary").innerHTML = String(html`<dt>${tr("common.teacher")}</dt><dd>${teacherName(o.service?.expertDisplayName)}</dd>
      <dt>${tr("submit.sender")}</dt><dd>${anonEl.checked ? tr("submit.anonymous") : tr("submit.my_name")}</dd><dt>${tr("submit.piece_k")}</dt><dd>${piece || "-"}</dd>${p ? html`<dt>${tr("submit.purpose")}</dt><dd>${p}</dd>` : ""}
      <dt>${tr("submit.scores_k")}</dt><dd>${el.querySelector("#wantScores").checked ? tr("submit.yes_scores") : tr("submit.no_scores")}</dd>
      <dt>${beforePay ? tr("request.base_amount") : tr("request.pay_amount")}</dt><dd>${won(beforePay ? o.service?.priceKrw ?? o.amountKrw : o.amountKrw)}</dd>
      ${beforePay && o.service?.perMinuteKrw ? html`<dt>${tr("submit.extra")}</dt><dd>${tr("submit.extra_rule", { min: o.service?.length?.includedMin ?? 4, price: won(o.service.perMinuteKrw) })}</dd>` : ""}`);
  }
  function refreshButton() {
    drawSummary();
    if (blurEl) {
      // 익명이면 얼굴 가리기를 끌 수 없다
      if (anonEl.checked) blurEl.checked = true;
      blurEl.disabled = anonEl.checked || !!readyMediaId;
    }
    if (ytFaceEl) el.querySelector("#ytFaceRow").hidden = !anonEl.checked;
    const pieceMissing = needPiece && !pieceEl.value.trim();
    if (readyMediaId) {
      sendBtn.disabled = pieceMissing || !faceOk();
      sendBtn.textContent = tr("submit.submit_as_is");
      msg.textContent = pieceMissing ? tr("submit.need_piece") : !faceOk() ? tr("submit.check_faces") : tr("submit.confirm_submit");
      return;
    }
    const ytLen = beforePay ? parseLength(ytLenEl?.value) : 1;
    sendBtn.textContent = beforePay ? (source === "youtube" ? tr("submit.link_check_price") : tr("submit.upload_check_price")) : source === "youtube" ? tr("submit.link_submit") : blurEl?.checked ? tr("submit.upload_blur") : tr("submit.upload_submit");
    sendBtn.disabled = (source === "youtube" ? !ytId || !ytLen || !faceOk() : !file) || pieceMissing;
    const done = beforePay ? tr("submit.done_before_pay") : tr("submit.done_after_pay");
    msg.textContent =
      pieceMissing ? tr("submit.need_piece")
        : source === "youtube"
        ? !ytId ? tr("submit.need_yt") : !ytLen ? tr("submit.need_yt_len") : !faceOk() ? tr("submit.need_no_face") : done
        : !file ? tr("submit.pick_to_submit")
        : blurEl?.checked ? tr("submit.blur_then")
        : done;
  }

  el.querySelector("#src")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-src]");
    if (!b || readyMediaId) return;
    source = b.dataset.src;
    el.querySelectorAll("#src [data-src]").forEach((x) => x.classList.toggle("on", x === b));
    el.querySelector("#srcFile").hidden = source !== "file";
    el.querySelector("#srcYoutube").hidden = source !== "youtube";
    refreshButton();
  });
  ytEl?.addEventListener("input", () => {
    const id = youtubeIdOf(ytEl.value);
    if (id === ytId) return;
    ytId = id;
    el.querySelector("#ytPreview").innerHTML = id ? youtubeEmbed(id, tr("submit.video_to_send")) : ytEl.value.trim() ? String(html`<p class="note">${tr("submit.not_youtube")}</p>`) : "";
    refreshButton();
  });
  blurEl?.addEventListener("change", refreshButton);
  anonEl.addEventListener("change", refreshButton);
  ytFaceEl?.addEventListener("change", refreshButton);
  el.querySelector("#wantScores").addEventListener("change", refreshButton);
  for (const id of ["#composer", "#piece", "#movement"]) el.querySelector(id).addEventListener("input", refreshButton);
  el.querySelector("#purpose").addEventListener("click", (e) => {
    const b = e.target.closest("[data-p]");
    if (!b) return;
    purpose = purpose === b.dataset.p ? null : b.dataset.p;
    el.querySelectorAll("#purpose [data-p]").forEach((x) => x.classList.toggle("on", x.dataset.p === purpose));
    refreshButton();
  });
  const count = () => (el.querySelector("#noteCount").textContent = `${noteEl.value.length} / 500`);
  noteEl.addEventListener("input", count);
  el.querySelector("#quick").addEventListener("click", (e) => {
    const b = e.target.closest("[data-q]");
    if (!b) return;
    const add = b.dataset.q;
    if (noteEl.value.includes(add)) return;
    noteEl.value = (noteEl.value.trim() ? `${noteEl.value.trim()}\n` : "") + add;
    noteEl.value = noteEl.value.slice(0, 500);
    count();
  });
  ytLenEl?.addEventListener("input", refreshButton);
  scoreEl.addEventListener("change", () => {
    score = scoreEl.files?.[0] ?? null;
    el.querySelector("#pickedScore").innerHTML = score ? String(html`<div class="up" style="margin-top:12px"><div class="gr"><b>${score.name}</b><small>${bytesText(score.size)} · ${score.type || tr("submit.unknown_type")}</small></div></div>`) : "";
  });
  fileEl.addEventListener("change", () => {
    file = fileEl.files?.[0] ?? null;
    el.querySelector("#picked").innerHTML = file ? String(html`<div class="up" style="margin-top:12px"><div class="gr"><b>${file.name}</b><small>${bytesText(file.size)} · ${file.type || tr("submit.unknown_type")}</small></div></div>`) : "";
    refreshButton();
  });
  refreshButton();

  const lock = (on) => {
    for (const x of [fileEl, scoreEl, blurEl, ytEl, anonEl]) if (x) x.disabled = on;
  };

  // 얼굴 모자이크 기다리기: 5초마다 진행률을 본다. 끝나면 미리보기 + 제출 버튼
  function waitForBlur(mediaId) {
    lock(true);
    sendBtn.disabled = true;
    prog.hidden = false;
    clearInterval(polling);
    const box = el.querySelector("#pendingBox");
    const tick = async () => {
      if (!el.isConnected) return clearInterval(polling);
      let st;
      try {
        st = await api.uploadStatus(mediaId);
      } catch {
        return; // 잠깐 끊겨도 다음에 다시 본다
      }
      const m = st.media;
      if (m.status === "processing") {
        setProgress(st.progress ?? 0);
        msg.textContent = tr("submit.blurring", { pct: Math.round((st.progress ?? 0) * 100) });
        return;
      }
      clearInterval(polling);
      if (m.status === "uploaded") {
        readyMediaId = mediaId;
        setProgress(1);
        msg.textContent = tr("submit.blurred");
        const { url } = await api.mediaAccess(mediaId);
        box.innerHTML = String(html`<div class="pn"><h3>${tr("submit.blur_preview")}</h3><video controls preload="metadata" src="${url}" style="width:100%"></video>
          <p class="note" style="margin-top:8px">${tr("submit.blur_missed")}</p>
          ${anonEl.checked ? html`<label class="lab" style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="blurOk" style="margin-top:3px"><span><b>${tr("submit.blur_ok")}</b></span></label>` : ""}</div>`);
        el.querySelector("#blurOk")?.addEventListener("change", (e) => {
          blurChecked = e.target.checked;
          refreshButton();
        });
        // 영상은 정해졌으니 고르는 칸은 숨기고, 악보 · 남길 말은 여기서 함께 낸다
        el.querySelector("#srcPanel").hidden = true;
        scoreEl.disabled = false;
        refreshButton();
      } else {
        msg.textContent = tr("submit.blur_failed");
        box.innerHTML = "";
        prog.hidden = true;
        lock(false);
        refreshButton();
      }
    };
    tick();
    polling = setInterval(tick, 5000);
  }

  // 다시 열었을 때: 처리 중이거나 끝난 영상이 있으면 이어 간다(가장 최근 것)
  const resume = data.pending?.find((p) => p.media.status === "processing" || p.media.status === "uploaded");
  if (resume) {
    el.querySelector("#pendingBox").innerHTML = String(html`<div class="pn"><p class="note">${tr("submit.pending_blur")}</p></div>`);
    waitForBlur(resume.media.id);
  }

  sendBtn.addEventListener("click", async () => {
    sendBtn.disabled = true;
    lock(true);
    prog.hidden = false;
    const note = noteEl.value.trim();
    const extra = {
      anonymous: anonEl.checked,
      ...(anonEl.checked ? { faceConfirmed: faceOk() } : {}),
      wantScores: el.querySelector("#wantScores").checked,
      ...(el.querySelector("#composer").value.trim() ? { composer: el.querySelector("#composer").value.trim() } : {}),
      ...(pieceEl.value.trim() ? { pieceTitle: pieceEl.value.trim() } : {}),
      ...(el.querySelector("#movement").value.trim() ? { movement: el.querySelector("#movement").value.trim() } : {}),
      ...(purpose ? { purpose } : {}),
    };
    try {
      let body;
      if (readyMediaId) {
        body = { mediaId: readyMediaId };
      } else if (source === "youtube") {
        body = { youtubeUrl: ytEl.value.trim(), ...(beforePay ? { youtubeDurationSec: parseLength(ytLenEl?.value) } : {}) };
      } else {
        if (!file) return;
        msg.textContent = tr("submit.preparing");
        const total = file.size || 1;
        const media = await uploadMedia(file, { onLoaded: (loaded) => setProgress(loaded / total), msg, faceBlur: !!blurEl?.checked || (isVideo && anonEl.checked) });
        if (media.status === "processing") {
          setProgress(0);
          waitForBlur(media.id);
          return;
        }
        body = { mediaId: media.id };
      }
      // 악보에서 실패하면 어느 파일이 문제인지 알려 준다(QA L-17)
      const scoreMediaId = score
        ? await uploadOne(score, () => {}, msg).catch((e) => {
            throw new Error(tr("submit.score_failed", { name: score.name, reason: e?.message ?? tr("lesson.upload_failed") }));
          })
        : null;
      await api.submit(params.id, { ...body, ...extra, ...(scoreMediaId ? { scoreMediaId } : {}), ...(note ? { note } : {}) });
      toast(beforePay ? tr("submit.uploaded_pay") : tr("submit.submitted"));
      go(`/orders/${params.id}`);
    } catch (err) {
      msg.textContent = err?.message ?? tr("submit.retry");
      lock(!!readyMediaId);
      if (readyMediaId) scoreEl.disabled = false;
      sendBtn.disabled = false;
    }
  });
}
