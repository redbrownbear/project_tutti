// PDF → 쪽 이미지(JPEG). 악보마켓 올리기에서 쓴다: 서버는 쪽 이미지만 받으므로 PDF는 선생님 브라우저에서 쪽마다 그림으로 바꿔 올린다.
// pdf.js(Mozilla, Apache-2.0)를 PDF를 고를 때에만 CDN에서 불러온다. 버전을 고정해 둔다.
import { t } from "./shared/i18n.js";

const CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";
// 쪽 이미지 가로 픽셀(A4 기준 약 190dpi — 인쇄해도 음표 · 필기가 또렷하다)
const PAGE_WIDTH = 1600;
export const PDF_MAX_PAGES = 60;

let lib;
function load() {
  lib ??= import(`${CDN}legacy/build/pdf.min.mjs`).then(
    (m) => {
      // 워커 파일이 다른 출처(CDN)라 바로는 못 띄운다 — 같은 출처의 작은 스크립트가 불러오게 한다
      const src = URL.createObjectURL(new Blob([`import "${CDN}legacy/build/pdf.worker.min.mjs";`], { type: "text/javascript" }));
      m.GlobalWorkerOptions.workerPort = new Worker(src, { type: "module" });
      return m;
    },
    (err) => {
      lib = undefined;
      throw err;
    },
  );
  return lib;
}

/** PDF 쪽수만 센다. 못 읽으면(암호 · 깨진 파일 · 오래 걸림) null */
export async function pdfPageCount(file) {
  const count = async () => {
    const task = (await load()).getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    try {
      return (await task.promise).numPages;
    } finally {
      await task.destroy().catch(() => {});
    }
  };
  return Promise.race([count().catch(() => null), new Promise((r) => setTimeout(() => r(null), 8000))]);
}

/**
 * PDF 파일을 쪽마다 JPEG 파일로 바꾼다.
 * @param {File} file
 * @param {(done: number, total: number) => void} [onProgress]
 * @param {number} [first] 앞에서부터 이만큼만(미리보기용). 0이면 전부
 * @returns {Promise<File[]>}
 */
export async function pdfToImages(file, onProgress, first = 0) {
  let pdfjs;
  try {
    pdfjs = await load();
  } catch {
    throw new Error(t("mk.pdf_load_failed"));
  }
  let task;
  let doc;
  try {
    task = pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      cMapUrl: `${CDN}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${CDN}standard_fonts/`,
      wasmUrl: `${CDN}wasm/`,
    });
    doc = await task.promise;
  } catch (err) {
    await task?.destroy().catch(() => {});
    throw new Error(err?.name === "PasswordException" ? t("mk.pdf_locked") : t("mk.pdf_unreadable"));
  }
  try {
    if (!first && doc.numPages > PDF_MAX_PAGES) throw new Error(t("mk.pdf_too_long", { n: PDF_MAX_PAGES }));
    const out = [];
    const last = first ? Math.min(first, doc.numPages) : doc.numPages;
    for (let i = 1; i <= last; i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: PAGE_WIDTH / page.getViewport({ scale: 1 }).width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) throw new Error(t("mk.pdf_unreadable"));
      out.push(new File([blob], `page-${String(i).padStart(3, "0")}.jpg`, { type: "image/jpeg" }));
      page.cleanup();
      onProgress?.(i, last);
    }
    return out;
  } finally {
    await task.destroy().catch(() => {});
  }
}
