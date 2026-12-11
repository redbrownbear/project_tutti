// 자료 올리기 — 서버가 내준 업로드 주소(Signed URL)로 바로 올리고, 끝나면 제출물로 등록한다.
// 순서: POST /uploads/presign → PUT(저장소) → POST /uploads/complete → POST /orders/:id/submissions
// 영상은 파일 대신 유튜브 링크로 낼 수 있다(선생님이 화면 안에서 재생).
// 얼굴 모자이크(2026-12-11 사용자 결정으로 다시 켬): 고르면 서버가 처리한 뒤(미리보기로 확인) 제출한다.
// 처리 중에 화면을 닫아도 다시 열면 이어진다. 관리자가 정책(face_blur_auto_enabled)으로 끌 수 있다.
import { api } from "../api.js";
import { uploadMedia, uploadOne } from "../upload.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { bytesText, html, raw, state, toast, view } from "../shared/ui.js";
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
          <div id="pendingBox"></div>
          <div class="pn" id="srcPanel"><h3><i>1</i>${video ? "영상" : "파일"}</h3>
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
              <div id="ytPreview" style="margin-top:12px"></div></div>` : ""}
          </div>
          <div class="pn"><h3><i>2</i>악보 <small>선택 · PDF나 사진</small></h3>
            <label class="drop"><input type="file" id="score" accept="application/pdf,image/*"><b>악보 고르기</b><br><small class="note">선생님이 이 악보 위에 직접 필기해 드려요.</small></label>
            <div id="pickedScore"></div></div>
          <div class="pn"><h3><i>3</i>선생님께 남길 말 <small>선택</small></h3><textarea class="inp" id="note" maxlength="1000" placeholder="특히 봐 주었으면 하는 마디나 고민을 적어 주세요"></textarea></div>
        </div><aside class="stick"><div class="pn">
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
  let source = "file";
  let file = null;
  let score = null;
  let ytId = null;
  // 얼굴 모자이크가 끝나 제출만 남은 영상
  let readyMediaId = null;
  let polling = null;

  const setProgress = (ratio) => (prog.firstElementChild.style.width = `${Math.round(Math.min(1, ratio) * 100)}%`);
  function refreshButton() {
    if (readyMediaId) {
      sendBtn.disabled = false;
      sendBtn.textContent = "이대로 제출하기";
      return;
    }
    const ytLen = beforePay ? parseLength(ytLenEl?.value) : 1;
    sendBtn.textContent = beforePay ? (source === "youtube" ? "링크 내고 금액 확인하기" : "올리고 금액 확인하기") : source === "youtube" ? "링크로 제출하기" : blurEl?.checked ? "올리고 얼굴 가리기" : "올리고 제출하기";
    sendBtn.disabled = source === "youtube" ? !ytId || !ytLen : !file;
    const done = beforePay ? "올리면 길이로 금액이 정해지고, 결제하면 선생님에게 전달돼요." : "제출하면 선생님에게 새 요청으로 전달돼요.";
    msg.textContent =
      source === "youtube"
        ? !ytId ? "유튜브 주소를 넣으면 제출할 수 있어요." : !ytLen ? "영상 길이를 적어 주세요(예: 4:30)." : done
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
    for (const x of [fileEl, scoreEl, blurEl, ytEl]) if (x) x.disabled = on;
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
          <p class="note" style="margin-top:8px">가려지지 않은 얼굴이 있으면 제출하지 말고 다시 올려 주세요(얼굴 모자이크를 끄고 올릴 수도 있어요).</p></div>`);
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
    const note = el.querySelector("#note").value.trim();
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
        const media = await uploadMedia(file, { onLoaded: (loaded) => setProgress(loaded / total), msg, faceBlur: !!blurEl?.checked });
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
      await api.submit(params.id, { ...body, ...(scoreMediaId ? { scoreMediaId } : {}), ...(note ? { note } : {}) });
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
