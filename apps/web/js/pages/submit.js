// 자료 올리기 — 서버가 내준 업로드 주소(Signed URL)로 바로 올리고, 끝나면 제출물로 등록한다.
// 순서: POST /uploads/presign → PUT(저장소) → POST /uploads/complete → POST /orders/:id/submissions
import { api } from "../api.js";
import { MEDIA_TYPE } from "../labels.js";
import { bytesText, html, state, toast, view } from "../shared/ui.js";

export async function submitPage(el, { params }) {
  const data = await view(
    el,
    () => api.order(params.id),
    ({ order: o }) => {
      if (o.myRole !== "buyer" || o.status !== "waiting_submission") {
        return html`<div class="wrap pgh">${state.empty("지금은 자료를 올릴 수 없어요", "결제가 끝나고 아직 자료를 올리지 않은 주문에서만 올릴 수 있어요.", html`<a class="b" href="#/orders/${o.id}">주문으로</a>`)}</div>`;
      }
      return html`<div class="wrap"><div class="pgh"><a class="back" href="#/orders/${o.id}">주문 상세</a><div class="eyebrow">Upload</div>
        <h1>${MEDIA_TYPE[o.service?.mediaType] ?? "자료"}을(를) 올려 주세요</h1>
        <p>${o.service?.title ?? ""} · ${o.service?.expertDisplayName ?? ""} 선생님. 올린 파일은 신청한 선생님만 볼 수 있어요.</p></div>
        <div class="cols"><div>
          <div class="pn"><h3><i>1</i>파일</h3>
            <label class="drop" id="drop"><input type="file" id="file"><b>파일 고르기</b><br><small class="note">올릴 수 있는 형식과 크기는 서버 설정을 따라요. 맞지 않으면 바로 알려 드려요.</small></label>
            <div id="picked"></div></div>
          <div class="pn"><h3><i>2</i>악보 <small>선택 · PDF나 사진</small></h3>
            <label class="drop"><input type="file" id="score" accept="application/pdf,image/*"><b>악보 고르기</b><br><small class="note">선생님이 이 악보 위에 직접 필기해 드려요.</small></label>
            <div id="pickedScore"></div></div>
          <div class="pn"><h3><i>3</i>선생님께 남길 말 <small>선택</small></h3><textarea class="inp" id="note" maxlength="1000" placeholder="특히 봐 주었으면 하는 마디나 고민을 적어 주세요"></textarea></div>
        </div><aside class="stick"><div class="pn">
          <button type="button" class="b dk w" id="send" disabled>올리고 제출하기</button>
          <div class="prog" hidden id="prog"><i></i></div>
          <p class="note" style="margin-top:12px" id="msg">파일을 고르면 제출할 수 있어요.</p>
        </div></aside></div></div>`;
    },
  );
  if (!data?.order || data.order.status !== "waiting_submission") return;

  const fileEl = el.querySelector("#file");
  const sendBtn = el.querySelector("#send");
  const msg = el.querySelector("#msg");
  const prog = el.querySelector("#prog");
  const scoreEl = el.querySelector("#score");
  let file = null;
  let score = null;
  scoreEl.addEventListener("change", () => {
    score = scoreEl.files?.[0] ?? null;
    el.querySelector("#pickedScore").innerHTML = score ? String(html`<div class="up" style="margin-top:12px"><div class="gr"><b>${score.name}</b><small>${bytesText(score.size)} · ${score.type || "형식 모름"}</small></div></div>`) : "";
  });
  fileEl.addEventListener("change", () => {
    file = fileEl.files?.[0] ?? null;
    el.querySelector("#picked").innerHTML = file ? String(html`<div class="up" style="margin-top:12px"><div class="gr"><b>${file.name}</b><small>${bytesText(file.size)} · ${file.type || "형식 모름"}</small></div></div>`) : "";
    sendBtn.disabled = !file;
    msg.textContent = file ? "제출하면 선생님에게 새 요청으로 전달돼요." : "파일을 고르면 제출할 수 있어요.";
  });

  sendBtn.addEventListener("click", async () => {
    if (!file) return;
    sendBtn.disabled = true;
    fileEl.disabled = true;
    scoreEl.disabled = true;
    prog.hidden = false;
    try {
      msg.textContent = "올릴 준비를 하고 있어요…";
      const total = file.size + (score?.size ?? 0) || 1;
      const mediaId = await uploadOne(file, (loaded) => (prog.firstElementChild.style.width = `${Math.round((loaded / total) * 100)}%`), msg);
      const scoreMediaId = score
        ? await uploadOne(score, (loaded) => (prog.firstElementChild.style.width = `${Math.round(((file.size + loaded) / total) * 100)}%`), msg)
        : null;
      const note = el.querySelector("#note").value.trim();
      await api.submit(params.id, { mediaId, ...(scoreMediaId ? { scoreMediaId } : {}), ...(note ? { note } : {}) });
      toast("제출했어요. 선생님이 확인하면 알림이 가요.");
      location.hash = `#/orders/${params.id}`;
    } catch (err) {
      msg.textContent = err?.message ?? "올리지 못했어요. 다시 시도해 주세요.";
      sendBtn.disabled = false;
      fileEl.disabled = false;
      scoreEl.disabled = false;
    }
  });
}

/** presign → 저장소에 올리기 → complete. 올린 파일의 media id를 돌려준다. */
async function uploadOne(f, onLoaded, msg) {
  msg.textContent = `${f.name} 올릴 준비를 하고 있어요…`;
  const pre = await api.presignUpload({ purpose: "submission", fileName: f.name, mimeType: f.type || "application/octet-stream", sizeBytes: f.size });
  msg.textContent = `${f.name} 올리는 중이에요…`;
  await putFile(pre.upload, f, (p) => onLoaded(p * f.size));
  const durationMs = await mediaDuration(f);
  await api.completeUpload({ mediaId: pre.mediaId, ...(durationMs ? { durationMs } : {}) });
  return pre.mediaId;
}

function putFile(upload, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method || "PUT", upload.url);
    for (const [k, v] of Object.entries(upload.headers ?? {})) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`파일을 올리지 못했어요 (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error("네트워크 연결을 확인해 주세요."));
    xhr.send(file);
  });
}

/** 영상 · 녹음이면 길이를 읽어 서버에 알린다(못 읽으면 보내지 않음). */
function mediaDuration(file) {
  if (!/^(audio|video)\//.test(file.type)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const m = document.createElement(file.type.startsWith("video") ? "video" : "audio");
    const url = URL.createObjectURL(file);
    const done = (v) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    m.preload = "metadata";
    m.onloadedmetadata = () => done(Number.isFinite(m.duration) ? Math.round(m.duration * 1000) : null);
    m.onerror = () => done(null);
    setTimeout(() => done(null), 5000);
    m.src = url;
  });
}
