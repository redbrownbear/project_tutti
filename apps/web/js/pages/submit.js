// 자료 올리기 — 서버가 내준 업로드 주소(Signed URL)로 바로 올리고, 끝나면 제출물로 등록한다.
// 순서: POST /uploads/presign → PUT(저장소) → POST /uploads/complete → POST /orders/:id/submissions
// 영상은 파일 대신 유튜브 링크로 낼 수 있다(선생님이 화면 안에서 재생).
// 얼굴 모자이크(2026-12-11 사용자 결정으로 다시 켬): 고르면 서버가 처리한 뒤(미리보기로 확인) 제출한다.
// 처리 중에 화면을 닫아도 다시 열면 이어진다. 관리자가 정책(face_blur_auto_enabled)으로 끌 수 있다.
// 앱 v14 코멘트 신청 5단계: ① 업로드(익명 기본 켬, 얼굴 가려짐 확인) ② 곡 정보 · 목적 ③ 질문 ④ 점수 받기 ⑤ 확인.
import { api } from "../api.js";
import { uploadMedia, uploadOne } from "../upload.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { bytesText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { go } from "../router.js";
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

const PURPOSES = [["univ_exam", "음대 입시"], ["arts_school_exam", "예중 · 예고 입시"], ["competition", "콩쿠르"], ["recital", "연주회 · 오디션"], ["hobby", "취미"], ["other", "기타"]];
const QUICK = ["전체적으로 어떤지 궁금해요", "테크닉이 부족한 부분을 알려 주세요", "해석 · 표현을 봐 주세요", "템포가 맞는지 봐 주세요", "입시 · 대회에서 통할지 알고 싶어요"];
const SCORE_ITEMS = ["정확성 · 음정", "리듬 · 템포", "음색 · 터치", "페달 · 소리 조절", "해석 · 프레이징"];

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
        return html`<div class="wrap pgh">${state.empty("지금은 자료를 올릴 수 없어요", "결제가 끝나고 아직 자료를 올리지 않았거나, 선생님이 보완을 요청한 주문에서만 올릴 수 있어요.", html`<a class="b" href="/orders/${o.id}">주문으로</a>`)}</div>`;
      }
      const video = o.service?.mediaType === "video";
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/orders/${o.id}">주문 상세</a><div class="eyebrow">Upload</div>
        <h1>${MEDIA_TYPE[o.service?.mediaType] ?? "자료"}을(를) 올려 주세요</h1>
        <p>${o.service?.title ?? ""} · ${teacherName(o.service?.expertDisplayName)}. 올린 파일은 신청한 선생님만 볼 수 있어요.</p>
        ${video || o.service?.mediaType === "audio" ? html`<p class="note" style="margin-top:8px"><b>${video ? "한 영상" : "한 녹음"}에는 한 곡만</b> 담아 주세요. 다른 곡이 섞여 있으면 선생님이 보완을 요청할 수 있어요.</p>` : ""}</div>
        <div class="cols"><div>
          <div class="pn"><label class="lab" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="anon" checked style="margin-top:3px"><span><b>익명으로 보내기</b><br><small class="note">선생님께 이름과 사진이 보이지 않아요.${video ? " 영상 속 얼굴은 자동으로 가리고, 올린 뒤 직접 확인해요." : ""}</small></span></label></div>
          <div id="pendingBox"></div>
          <div class="pn" id="srcPanel"><h3><i>1</i>${video ? "영상" : "파일"} 올리기</h3>
            <ul class="note" style="margin:0 0 12px 18px;line-height:1.7"><li>소리가 잘 들리게 찍어 주세요.</li>${video ? html`<li>팔 · 어깨 · 다리가 함께 보이면 자세까지 봐 드릴 수 있어요.</li>` : html`<li>녹음만 보내면 자세 · 손 모양 코멘트는 어려워요.</li>`}<li>한 ${video ? "영상" : "녹음"}에는 한 곡만 담아 주세요.</li></ul>
            ${video ? html`<div class="tabs" id="src"><button type="button" class="on" data-src="file">파일 올리기</button><button type="button" data-src="youtube">유튜브 링크</button></div>` : ""}
            <div id="srcFile">
              <label class="drop" id="drop"><input type="file" id="file" accept="${video ? "video/*" : "audio/*,.m4a,.mp3,.wav"}"><b>파일 고르기</b><br><small class="note">${video ? "영상은 90분 · 3GB까지 올릴 수 있어요." : "mp3 · m4a · wav 녹음 파일을 90분까지 올릴 수 있어요."}</small></label>
              <div id="picked"></div>
              ${video ? html`<label class="lab" style="display:flex;gap:8px;align-items:flex-start;margin-top:14px"><input type="checkbox" id="blur" style="margin-top:3px"><span><b>얼굴 모자이크</b><br><small class="note">영상 속 얼굴을 자동으로 가려요. 올린 뒤 처리에 영상 길이만큼 시간이 걸릴 수 있고, 끝나면 미리보기로 확인하고 제출해요. 옆얼굴이나 가려진 얼굴은 놓칠 수 있어요. 성악 · 관악처럼 입 모양을 봐야 하는 레슨은 끄는 것을 권해요.</small></span></label>` : ""}
            </div>
            ${video ? html`<div id="srcYoutube" hidden>
              <input class="inp" id="yt" inputmode="url" placeholder="https://youtu.be/..." autocomplete="off">
              ${o.status === "pending_payment" ? html`<input class="inp" id="ytLen" style="margin-top:8px" placeholder="영상 길이 (예: 4:30)" autocomplete="off"><p class="note" style="margin-top:6px">금액을 정하려고 영상 길이를 받아요. 유튜브에 보이는 길이를 그대로 적어 주세요.</p>` : ""}
              <p class="note" style="margin-top:8px">유튜브에 올린 영상 주소를 붙여 넣어 주세요. 선생님이 이 화면 안에서 재생하며 코멘트해요. ‘비공개’ 영상은 재생되지 않으니 ‘일부 공개’로 올려 주세요.</p>
              <div id="ytPreview" style="margin-top:12px"></div>
              <label class="lab" id="ytFaceRow" style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="ytFace" style="margin-top:3px"><span><b>얼굴이 나오지 않는 영상이에요</b><br><small class="note">유튜브 영상은 자동으로 가릴 수 없어서, 익명으로 보낼 때는 확인을 받아요.</small></span></label></div>` : ""}
          </div>
          <div class="pn"><h3><i>2</i>곡 정보</h3>
            <div class="crow2"><input class="inp" id="composer" maxlength="60" placeholder="작곡가 (예: 쇼팽)" autocomplete="off"><input class="inp" id="piece" maxlength="100" placeholder="곡명${o.status === "revision_requested" ? "" : " (필수)"}" autocomplete="off"></div>
            <input class="inp" id="movement" maxlength="60" style="margin-top:8px" placeholder="악장 · 부분 (선택, 예: 1악장 처음~32마디)" autocomplete="off">
            ${o.service?.perMinuteKrw ? html`<p class="note" style="margin-top:8px">${o.service?.length ? html`올린 길이 ${Math.floor(o.service.length.durationSec / 60)}분 ${o.service.length.durationSec % 60}초. ` : ""}기본 ${o.service?.length?.includedMin ?? 4}분까지이고, 넘으면 1분당 ${won(o.service.perMinuteKrw)}이 더해져요. 길이는 올리면 자동으로 재요.</p>` : ""}
            <h4 style="margin-top:12px">목적</h4><p class="chips" id="purpose">${PURPOSES.map(([k, n]) => html`<button type="button" class="chip" data-p="${k}">${n}</button>`)}</p></div>
          <div class="pn"><h3><i>3</i>선생님께 질문 <small>선택 · 500자</small></h3>
            <p class="chips" id="quick">${QUICK.map((q) => html`<button type="button" class="chip" data-q="${q}">${q}</button>`)}</p>
            <textarea class="inp" id="note" maxlength="500" style="margin-top:8px" placeholder="특히 봐 주었으면 하는 마디나 고민을 적어 주세요"></textarea><small class="note" id="noteCount">0 / 500</small></div>
          <div class="pn"><h3><i>4</i>항목별 점수</h3><label class="lab" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="wantScores" checked style="margin-top:3px"><span><b>점수도 받기</b> <small class="note">추가 비용 없음</small><br><small class="note">${SCORE_ITEMS.join(" · ")}를 100점 만점으로 받아요.</small></span></label></div>
          <div class="pn"><h3><i>5</i>악보 <small>선택 · PDF나 사진</small></h3>
            <label class="drop"><input type="file" id="score" accept="application/pdf,image/*"><b>악보 고르기</b><br><small class="note">선생님이 이 악보 위에 직접 필기해 드려요.</small></label>
            <div id="pickedScore"></div></div>
        </div><aside class="stick"><div class="pn"><h3>신청 확인</h3><dl class="kv" id="summary"></dl>
          <button type="button" class="b dk w" id="send" disabled>${o.status === "pending_payment" ? "올리고 금액 확인하기" : "올리고 제출하기"}</button>
          <div class="prog" hidden id="prog"><i></i></div>
          <p class="note" style="margin-top:12px" id="msg">파일을 고르면 제출할 수 있어요.</p>
        </div></aside></div></div>`;
    },
  );
  if (!data?.order || !canUpload(data.order)) return;
  const beforePay = data.order.status === "pending_payment";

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
    el.querySelector("#summary").innerHTML = String(html`<dt>선생님</dt><dd>${teacherName(o.service?.expertDisplayName)}</dd>
      <dt>보내는 이름</dt><dd>${anonEl.checked ? "익명" : "내 이름"}</dd><dt>곡</dt><dd>${piece || "-"}</dd>${p ? html`<dt>목적</dt><dd>${p}</dd>` : ""}
      <dt>점수</dt><dd>${el.querySelector("#wantScores").checked ? "받기" : "안 받기"}</dd>
      <dt>${beforePay ? "기본 금액" : "결제 금액"}</dt><dd>${won(beforePay ? o.service?.priceKrw ?? o.amountKrw : o.amountKrw)}</dd>
      ${beforePay && o.service?.perMinuteKrw ? html`<dt>추가 금액</dt><dd>${o.service?.length?.includedMin ?? 4}분 넘으면 1분당 ${won(o.service.perMinuteKrw)}</dd>` : ""}`);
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
      sendBtn.textContent = "이대로 제출하기";
      msg.textContent = pieceMissing ? "곡명을 적어 주세요." : !faceOk() ? "얼굴이 모두 가려졌는지 확인해 주세요." : "확인했으면 제출해 주세요.";
      return;
    }
    const ytLen = beforePay ? parseLength(ytLenEl?.value) : 1;
    sendBtn.textContent = beforePay ? (source === "youtube" ? "링크 내고 금액 확인하기" : "올리고 금액 확인하기") : source === "youtube" ? "링크로 제출하기" : blurEl?.checked ? "올리고 얼굴 가리기" : "올리고 제출하기";
    sendBtn.disabled = (source === "youtube" ? !ytId || !ytLen || !faceOk() : !file) || pieceMissing;
    const done = beforePay ? "올리면 길이로 금액이 정해지고, 결제하면 선생님에게 전달돼요." : "제출하면 선생님에게 새 요청으로 전달돼요.";
    msg.textContent =
      pieceMissing ? "곡명을 적어 주세요."
        : source === "youtube"
        ? !ytId ? "유튜브 주소를 넣으면 제출할 수 있어요." : !ytLen ? "영상 길이를 적어 주세요(예: 4:30)." : !faceOk() ? "익명으로 보내려면 얼굴이 나오지 않는 영상인지 확인해 주세요." : done
        : !file ? "파일을 고르면 제출할 수 있어요."
        : blurEl?.checked ? "올린 뒤 얼굴을 가리고, 확인한 다음 제출해요."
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
    el.querySelector("#ytPreview").innerHTML = id ? youtubeEmbed(id, "제출할 영상") : ytEl.value.trim() ? `<p class="note">유튜브 영상 주소가 아니에요.</p>` : "";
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
    el.querySelector("#pickedScore").innerHTML = score ? String(html`<div class="up" style="margin-top:12px"><div class="gr"><b>${score.name}</b><small>${bytesText(score.size)} · ${score.type || "형식 모름"}</small></div></div>`) : "";
  });
  fileEl.addEventListener("change", () => {
    file = fileEl.files?.[0] ?? null;
    el.querySelector("#picked").innerHTML = file ? String(html`<div class="up" style="margin-top:12px"><div class="gr"><b>${file.name}</b><small>${bytesText(file.size)} · ${file.type || "형식 모름"}</small></div></div>`) : "";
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
        msg.textContent = `얼굴을 가리는 중이에요(${Math.round((st.progress ?? 0) * 100)}%). 이 화면을 닫아도 계속되고, 끝나면 알림을 드려요.`;
        return;
      }
      clearInterval(polling);
      if (m.status === "uploaded") {
        readyMediaId = mediaId;
        setProgress(1);
        msg.textContent = "얼굴을 가렸어요. 미리보기로 확인하고 제출해 주세요.";
        const { url } = await api.mediaAccess(mediaId);
        box.innerHTML = String(html`<div class="pn"><h3>얼굴을 가린 영상 미리보기</h3><video controls preload="metadata" src="${url}" style="width:100%"></video>
          <p class="note" style="margin-top:8px">가려지지 않은 얼굴이 있으면 제출하지 말고 다시 올려 주세요(익명을 끄면 얼굴 모자이크 없이 올릴 수도 있어요).</p>
          ${anonEl.checked ? html`<label class="lab" style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="blurOk" style="margin-top:3px"><span><b>얼굴이 모두 가려진 것을 확인했어요</b></span></label>` : ""}</div>`);
        el.querySelector("#blurOk")?.addEventListener("change", (e) => {
          blurChecked = e.target.checked;
          refreshButton();
        });
        // 영상은 정해졌으니 고르는 칸은 숨기고, 악보 · 남길 말은 여기서 함께 낸다
        el.querySelector("#srcPanel").hidden = true;
        scoreEl.disabled = false;
        refreshButton();
      } else {
        msg.textContent = "얼굴 가리기를 하지 못했어요. 다시 올리거나 얼굴 모자이크 없이 올려 주세요.";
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
    el.querySelector("#pendingBox").innerHTML = String(html`<div class="pn"><p class="note">${raw("얼굴 모자이크로 올린 영상이 있어요. 이어서 진행해요.")}</p></div>`);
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
        msg.textContent = "올릴 준비를 하고 있어요…";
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
            throw new Error(`악보 파일(${score.name}): ${e?.message ?? "올리지 못했어요."}`);
          })
        : null;
      await api.submit(params.id, { ...body, ...extra, ...(scoreMediaId ? { scoreMediaId } : {}), ...(note ? { note } : {}) });
      toast(beforePay ? "올렸어요. 금액을 확인하고 결제해 주세요." : "제출했어요. 선생님이 확인하면 알림이 가요.");
      go(`/orders/${params.id}`);
    } catch (err) {
      msg.textContent = err?.message ?? "올리지 못했어요. 다시 시도해 주세요.";
      lock(!!readyMediaId);
      if (readyMediaId) scoreEl.disabled = false;
      sendBtn.disabled = false;
    }
  });
}
