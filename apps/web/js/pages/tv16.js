// 선생님 메뉴 공통 도우미 — 웹 시안 v16(2026-12-22). 날짜 · D-day · 팝업(#opm) · 주문에 딸린 자료 불러오기.
// 날짜 계산은 한국 시간(KST) 달력 기준. 화면 값은 모두 서버에서 받은 것만 쓴다.
import { api } from "../api.js";
import { t } from "../shared/i18n.js";
import { html, raw } from "../shared/ui.js";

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
export const flow = (steps) => html`<ol class="opflow">${steps.map(([n, c, s]) => html`<li class="${c}"><i></i><b>${n}</b><small>${s ?? ""}</small></li>`)}</ol>`;

/** 곡 이름: 제출에 적은 곡 → 없으면 상품 이름 */
export const pieceTitle = (o, sub) => sub?.piece?.title || o.service?.title || "";
export const whoText = (sub) => (sub?.anonymous ? t("po.anon") : "");
export { raw };
