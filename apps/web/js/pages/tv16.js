// 선생님 메뉴 공통 도우미 — 웹 시안 v16(2026-12-22). 날짜 · D-day · 팝업(#opm) · 주문에 딸린 자료 불러오기.
// 날짜 계산은 한국 시간(KST) 달력 기준. 화면 값은 모두 서버에서 받은 것만 쓴다.
import { imslpBox } from "../imslp.js";
import { api } from "../api.js";
import { t } from "../shared/i18n.js";
import { html, raw, won } from "../shared/ui.js";

const KST = 9 * 3600 * 1000;
const kd = (iso) => new Date((iso instanceof Date ? iso.getTime() : Date.parse(iso)) + KST);
/** KST 달력으로 며칠째인지 */
export const kday = (iso) => Math.floor(kd(iso).getTime() / 864e5);
/** 오늘부터 남은 날 수(KST 달력) */
export const dleft = (iso) => kday(iso) - kday(new Date());
/** D-3 · 오늘까지 · 기한 지남 */
export const dday = (iso) => {
  const n = dleft(iso);
  return n < 0 ? t("po.d_over") : n === 0 ? t("po.d_today") : `D-${n}`;
};
/** 12월 9일 */
export const md = (iso) => (iso ? t("po.md", { m: kd(iso).getUTCMonth() + 1, d: kd(iso).getUTCDate() }) : "—");
/** 12.9 */
export const sd = (iso) => (iso ? `${kd(iso).getUTCMonth() + 1}.${kd(iso).getUTCDate()}` : "—");
export const kmonth = (iso) => kd(iso).getUTCMonth() + 1;
export const kym = (iso) => `${kd(iso).getUTCFullYear()}-${String(kd(iso).getUTCMonth() + 1).padStart(2, "0")}`;
export const kymd = (iso) => `${kym(iso)}-${String(kd(iso).getUTCDate()).padStart(2, "0")}`;
export const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString();
export const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, "0")}`;
/** 영상 5:10 / 녹음 3:12 */
export const mediaText = (type, sec) => (sec ? `${type === "audio" ? t("po.audio") : t("po.video")} ${mmss(sec)}` : type === "audio" ? t("po.audio") : t("po.video"));

/** 시안 팝업(#opm). 닫기: ✕ · [data-opx] · 바탕 · Esc. onClose는 닫힐 때 한 번 */
export function pop(inner, { small = false, onClose } = {}) {
  popClose();
  const o = document.createElement("div");
  o.id = "opm";
  o.innerHTML = `<div class="bx${small ? " sm" : ""}" role="dialog" aria-modal="true">${inner}</div>`;
  const key = (e) => e.key === "Escape" && close();
  function close() {
    document.removeEventListener("keydown", key);
    o.remove();
    onClose?.();
  }
  o._close = close;
  o.addEventListener("click", (e) => (e.target === o || e.target.closest("[data-opx]")) && close());
  document.addEventListener("keydown", key);
  document.body.append(o);
  return o;
}
export function popClose() {
  document.getElementById("opm")?._close?.();
}
export const popHead = (title) => html`<div class="tp"><b>${title}</b><button type="button" class="x" data-opx aria-label="${t("common.close")}">✕</button></div>`;

/** 여러 요청을 n개씩 나눠 보낸다(주문마다 자료를 받을 때 서버에 몰리지 않게) */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]).catch(() => null);
    }
  }));
  return out;
}

/** 주문의 가장 최근 제출(곡 · 익명 · 점수 요청 · 연주 · 악보). 수락 전에는 서버가 주지 않아 null */
export async function latestSubmission(orderId) {
  const { submissions = [] } = await api.submissions(orderId);
  return submissions.length ? submissions.reduce((a, b) => (b.seq > a.seq ? b : a)) : null;
}

/** 코멘트 목록 → 코멘트 노트 쪽(이미지) · 글 답 */
export function splitComments(comments = []) {
  const pages = comments.filter((c) => c.attachment && c.pageNo != null).sort((a, b) => a.pageNo - b.pageNo);
  const answers = comments.filter((c) => !c.attachment && (c.body || c.voice));
  return { pages, answers };
}

/** 진행 단계 막대(번호 동그라미). steps = [[이름, 'dn'|'cur'|'', 작은 글]] */
export const flow = (steps, cls = "") => html`<ol class="opflow ${cls}">${steps.map(([n, c, s]) => html`<li class="${c}"><i></i><b>${n}</b><small>${s ?? ""}</small></li>`)}</ol>`;

/** 곡 이름: 제출에 적은 곡 → 없으면 상품 이름 */
export const pieceTitle = (o, sub) => sub?.piece?.title || o.piece?.title || o.service?.title || "";
/** 취소 · 환불된 이유 → [칩, 한 줄] */
export const cancelWhy = (o) => {
  const k = { accept_timeout: "acc", deliver_timeout: "late", buyer: "self" }[o.endReason] ?? "etc";
  return [t(`v17c.po_cx_${k}`), t(`v17c.po_cx_${k}_w`)];
};
/** 선생님 화면의 학생 이름: 익명 신청이면 「익명 학생」, 아니면 서버가 가운데를 가려 준 이름(o.studentName). 자료를 안 낸 주문은 빈칸 */
export const whoText = (o, sub) => (o?.anonymous || sub?.anonymous ? t("po.anon") : (o?.studentName ?? ""));
/** 아직 확정 전인 주문의 정산 예정 금액 줄(서버가 지금 수수료로 계산해 준다). 줄 수 없으면 빈 값 */
export const expectedRow = (o) => (typeof o?.expectedNetKrw === "number" ? html`<dt>${t("po.accept_k_amount")}</dt><dd>${won(o.expectedNetKrw)}</dd>` : "");
export { raw };

const PURPOSE = { univ_exam: "purpose.univ_exam", arts_school_exam: "purpose.arts_school_exam", competition: "schedule.competition", recital: "purpose.recital", hobby: "purpose.hobby", other: "media.other" };
export const purposeText = (sub) => (sub?.piece?.purpose ? t(PURPOSE[sub.piece.purpose] ?? "media.other") : "");

/** 자료 보완 요청 사유(시안 v16 네 가지). 서버에는 글로 보낸다 */
export const REVISION_REASONS = ["od.rr_score", "od.rr_cut", "od.rr_mixed", "od.rr_sound"];
/** 「자료 보완 요청」 · 「다시 보완 요청」 팝업. 사유를 고르면 요청을 보내고 true */
export function revisionPop(orderId, { again = false } = {}) {
  return new Promise((resolve) => {
    let sent = false;
    const box = pop(String(html`${popHead(again ? t("od.rr_again_title") : t("od.rr_title"))}<div class="bd"><p class="nt">${again ? t("od.rr_again_note") : t("od.rr_note")}</p>${REVISION_REASONS.map((k, i) => html`<button type="button" class="rd" data-rr="${i}"><i></i>${t(k)}</button>`)}</div>
      <div class="ft"><button type="button" class="b" data-opx>${t("common.cancel")}</button><button type="button" class="b dk" data-rr-go disabled>${again ? t("od.rr_again_go") : t("od.rr_go")}</button></div>`), { small: true, onClose: () => resolve(sent) });
    let pick = -1;
    box.addEventListener("click", async (e) => {
      const r = e.target.closest("[data-rr]");
      if (r) {
        pick = Number(r.dataset.rr);
        box.querySelectorAll("[data-rr]").forEach((x) => x.classList.toggle("on", x === r));
        box.querySelector("[data-rr-go]").disabled = false;
        return;
      }
      const g = e.target.closest("[data-rr-go]");
      if (!g || pick < 0 || g.disabled) return;
      g.disabled = true;
      try {
        await api.requestFix(orderId, t(REVISION_REASONS[pick]));
        sent = true;
        popClose();
      } catch (err) {
        g.disabled = false;
        box.querySelector(".nt").textContent = err?.message ?? t("common.failed");
      }
    });
  });
}

/** 학생이 보낸 연주 · 악보 상자. 연주는 내려받은 파일을 열어 듣는다(서버가 흘려 보내지 않음, 2026-12-11 결정) */
export function materialBox(s, part = "") {
  const m = s.media;
  const sec = m?.durationMs ? m.durationMs / 1000 : 0;
  const yt = s.youtube;
  const perf = html`<div class="cwpl"><span class="pl" aria-hidden="true">▶</span><div><b>${t("od.perf")} ${sec ? mediaText(m.fileType, sec) : ""}</b><small>${yt ? t("od.perf_yt") : m?.expired ? t("viewer.expired") : t("od.perf_note")}</small></div></div>
    ${yt ? html`<p style="margin-top:10px"><a class="b sm" href="${yt.url}" target="_blank" rel="noopener">${t("viewer.open_youtube")}</a></p>` : m && !m.expired && ["video", "audio"].includes(m.fileType) ? html`<div class="cwdl"><button type="button" class="b sm" data-media-dl="${m.id}">${t("viewer.download")}</button><label class="b sm">${t("viewer.open_downloaded")}<input type="file" data-media-open accept="${m.fileType === "video" ? "video/*" : "audio/*"}" hidden></label></div><div data-media-play></div>` : ""}`;
  if (part === "perf") return html`${perf}<div class="cwwv" aria-hidden="true">${raw("<i></i>".repeat(47))}</div>`;
  const score = html`${s.score ? html`<div class="cwfile"${part ? "" : raw(' style="margin-top:12px"')}><span>${s.score.mimeType === "application/pdf" ? "PDF" : "IMG"}</span><div><b>${t("od.score_file")}</b><small>${s.score.expired ? t("viewer.score_expired") : [s.score.pageCount ? t("v17d.pages_n", { n: s.score.pageCount }) : "", t("od.score_sub")].filter(Boolean).join(" · ")}</small></div>${s.score.expired ? "" : html`<button type="button" class="b sm" data-score-dl="${s.score.id}">${t("od.dl")}</button>`}</div>` : imslpBox(s)}`;
  return part ? score : html`${perf}${score}`;
}
/** materialBox 안 버튼 동작(내려받기 · 내려받은 파일 열기 · 악보 내려받기). root에 한 번만 건다 */
export function bindMaterial(root) {
  root.addEventListener("click", async (e) => {
    const dl = e.target.closest("[data-media-dl]");
    const sc = e.target.closest("[data-score-dl]");
    if (!dl && !sc) return;
    const b = dl ?? sc;
    if (b.disabled) return;
    b.disabled = true;
    try {
      const a = await api.mediaAccess(dl ? dl.dataset.mediaDl : sc.dataset.scoreDl, !!dl);
      if (dl) {
        const left = a.downloads?.remaining ?? null;
        dl.textContent = left === null ? t("viewer.download") : left > 0 ? t("viewer.download_left", { n: left }) : t("viewer.download_used");
        location.href = a.url;
        if (left === 0) return;
      } else window.open(a.url, "_blank", "noopener");
    } catch (err) {
      const { toast } = await import("../shared/ui.js");
      toast(err?.message ?? t("common.failed"));
    }
    b.disabled = false;
  });
  root.addEventListener("change", (e) => {
    const inp = e.target.closest("[data-media-open]");
    const f = inp?.files?.[0];
    if (!f) return;
    const box = inp.closest(".pn, .cwref, body").querySelector("[data-media-play]");
    const old = box.querySelector("video, audio");
    if (old?.src?.startsWith("blob:")) URL.revokeObjectURL(old.src);
    const m = document.createElement(f.type.startsWith("audio") ? "audio" : "video");
    m.controls = true;
    m.preload = "metadata";
    m.src = URL.createObjectURL(f);
    m.style.cssText = "width:100%;margin-top:12px;border-radius:8px";
    box.replaceChildren(m);
  });
}

/** 코멘트 노트 쪽 그림(작은 그림). hit = 강조할 쪽 번호 */
export async function pageThumbs(pages, hit = null) {
  const urls = await Promise.all(pages.map((c) => api.mediaAccess(c.attachment.mediaId).then((a) => a.url).catch(() => null)));
  return html`<div class="oppgs">${pages.map((c, i) => html`<div class="oppg${hit === c.pageNo ? " hit" : ""}">${urls[i] ? html`<a href="${urls[i]}" target="_blank" rel="noopener"><img src="${urls[i]}" alt="p.${c.pageNo}" loading="lazy"></a>` : ""}<small>p.${c.pageNo}${hit === c.pageNo ? ` · ${t("v17e.fix_page_hit")}` : ""}</small></div>`)}</div>`;
}
