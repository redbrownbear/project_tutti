// 파일 올리기: presign → 저장소에 직접 PUT → complete. 원본은 서버를 거치지 않는다.
import { api } from "./api.js";

/** presign → 저장소에 올리기 → complete. 올린 파일의 media id를 돌려준다. */
export async function uploadOne(f, onLoaded = () => {}, msg = { textContent: "" }, purpose = "submission") {
  msg.textContent = `${f.name} 올릴 준비를 하고 있어요…`;
  const pre = await api.presignUpload({ purpose, fileName: f.name, mimeType: f.type || "application/octet-stream", sizeBytes: f.size });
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
