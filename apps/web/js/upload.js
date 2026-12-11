// 파일 올리기: presign → 저장소에 직접 PUT → complete. 원본은 서버를 거치지 않는다.
import { api } from "./api.js";

/** presign → 저장소에 올리기 → complete. 올린 파일의 media id를 돌려준다. */
export async function uploadOne(f, onLoaded = () => {}, msg = { textContent: "" }, purpose = "submission") {
  return (await uploadMedia(f, { onLoaded, msg, purpose })).id;
}

/**
 * uploadOne과 같지만 올린 파일 정보(media)를 돌려준다. faceBlur면 서버가 얼굴을 가린 뒤에 쓸 수 있다(status processing) —
 * 2026-12-10 회의로 화면에서는 고르지 않고, 서버도 정책값(face_blur_auto_enabled)이 켜져 있을 때만 받는다.
 * 길이를 먼저 읽어 보내서, 상한(90분)을 넘으면 올리기 전에 알려 준다.
 */
export async function uploadMedia(f, { onLoaded = () => {}, msg = { textContent: "" }, purpose = "submission", faceBlur = false } = {}) {
  msg.textContent = `${f.name} 올릴 준비를 하고 있어요…`;
  const durationMs = await mediaDuration(f);
  const pre = await api.presignUpload({
    purpose,
    fileName: f.name,
    mimeType: f.type || "application/octet-stream",
    sizeBytes: f.size,
    ...(durationMs ? { durationMs } : {}),
    ...(faceBlur ? { faceBlur: true } : {}),
  });
  msg.textContent = `${f.name} 올리는 중이에요…`;
  await putFile(pre.upload, f, (p) => onLoaded(p * f.size));
  const { media } = await api.completeUpload({ mediaId: pre.mediaId, ...(durationMs ? { durationMs } : {}) });
  return media;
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
