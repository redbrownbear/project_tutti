// 파일 올리기: presign → 저장소에 직접 PUT → complete. 원본은 서버를 거치지 않는다.
import { api } from "./api.js";
import { t } from "./shared/i18n.js";

// 프로필 사진: 브라우저가 바로 보여 줄 수 있는 형식만(HEIC는 대부분의 브라우저에서 안 보인다)
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";
export function checkPhoto(file) {
  if (!PHOTO_ACCEPT.split(",").includes(file.type)) throw new Error(t("ob.photo_format"));
}

/**
 * 연주 파일 고르기 창이 보여 줄 형식. 서버가 받는 형식(GET /policies/upload의 types, 설정값)만 보여 줘서 고른 뒤에 거절되는 일을 줄인다.
 * 서버 값을 모르면 종류만으로 거른다. kind = 상품의 mediaType(video · audio · image · 그 밖은 악보 = PDF · 사진)
 */
export function playAccept(kind, types = {}) {
  const of = (...names) => names.flatMap((n) => [...(types[n]?.mimeTypes ?? []), ...(types[n]?.extensions ?? []).map((e) => `.${e}`)]).join(",");
  // 영상 코멘트는 녹음 파일로도 낼 수 있다(웹 v17 — 손과 자세가 안 보인다고 알려 준다)
  if (kind === "video") return of("video", "audio") || "video/*,audio/*";
  if (kind === "audio") return of("audio") || "audio/*";
  if (kind === "image") return of("image") || "image/*";
  return of("document", "image") || "application/pdf,image/*";
}

/** presign → 저장소에 올리기 → complete. 올린 파일의 media id를 돌려준다. */
export async function uploadOne(f, onLoaded = () => {}, msg = { textContent: "" }, purpose = "submission") {
  return (await uploadMedia(f, { onLoaded, msg, purpose })).id;
}

/**
 * uploadOne과 같지만 올린 파일 정보(media)를 돌려준다. faceBlur면 서버가 얼굴을 가린 뒤에 쓸 수 있다(status processing)(서버 정책값 face_blur_auto_enabled가 켜져 있을 때만 받는다).
 * 길이를 먼저 읽어 보내서, 상한(90분)을 넘으면 올리기 전에 알려 준다.
 */
export async function uploadMedia(f, { onLoaded = () => {}, msg = { textContent: "" }, purpose = "submission", faceBlur = false } = {}) {
  msg.textContent = t("upload.preparing", { name: f.name });
  const durationMs = await mediaDuration(f);
  const pageCount = purpose === "submission" ? await pagesOf(f) : null;
  const pre = await api.presignUpload({
    purpose,
    fileName: f.name,
    mimeType: f.type || "application/octet-stream",
    sizeBytes: f.size,
    ...(durationMs ? { durationMs } : {}),
    ...(faceBlur ? { faceBlur: true } : {}),
    ...(pageCount ? { pageCount } : {}),
  });
  msg.textContent = t("upload.uploading", { name: f.name });
  await putFile(pre.upload, f, (p) => onLoaded(p * f.size));
  const { media } = await api.completeUpload({ mediaId: pre.mediaId, ...(durationMs ? { durationMs } : {}) });
  return media;
}

/** 고른 연주 파일이 녹음인가(형식 이름이 비어 있으면 확장자로) */
export const isAudioFile = (f) => (f?.type ? f.type.startsWith("audio/") : /\.(mp3|m4a|wav|aac|flac|ogg)$/i.test(f?.name ?? ""));

/** 악보 쪽수: PDF는 세고 사진은 1. 못 세도 올리기는 그대로 한다 */
async function pagesOf(f) {
  if (f.type.startsWith("image/")) return 1;
  if (f.type !== "application/pdf" && !/\.pdf$/i.test(f.name)) return null;
  return import("./pdf-pages.js").then((m) => m.pdfPageCount(f)).catch(() => null);
}

function putFile(upload, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method || "PUT", upload.url);
    for (const [k, v] of Object.entries(upload.headers ?? {})) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(t("upload.failed", { status: xhr.status }))));
    xhr.onerror = () => reject(new Error(t("common.network")));
    xhr.send(file);
  });
}

/** 영상 · 녹음이면 길이를 읽어 서버에 알린다(못 읽으면 보내지 않음). */
export function mediaDuration(file) {
  if (!/^(audio|video)\//.test(file.type)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const m = document.createElement(file.type.startsWith("video") ? "video" : "audio");
    const url = URL.createObjectURL(file);
    const done = (v) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      done(v);
    };
    m.preload = "metadata";
    m.onloadedmetadata = () => {
      if (Number.isFinite(m.duration)) return finish(Math.round(m.duration * 1000));
      // 화면 녹화 webm 등은 길이가 Infinity로 나온다 — 끝으로 넘기면 브라우저가 실제 길이를 계산한다(QA M-13)
      m.ondurationchange = () => {
        if (Number.isFinite(m.duration) && m.duration > 0) finish(Math.round(m.duration * 1000));
      };
      m.ontimeupdate = m.ondurationchange;
      try {
        m.currentTime = 1e7;
      } catch {
        finish(null);
      }
    };
    m.onerror = () => finish(null);
    setTimeout(() => finish(null), 15000);
    m.src = url;
  });
}
