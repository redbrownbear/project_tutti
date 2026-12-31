// 어드민 v8 화면 조각 — 탭 · 작은 표 · 주문번호 · 이름 가림 · 남은 날.
import { GENRE } from "../labels.js";
import { html, raw } from "../shared/ui.js";

/** 탭 줄. tabs = [값, 이름, 개수?]. 누르면 go(값) */
export function tabsHtml(tabs, cur) {
  return html`<div class="tabs" role="tablist">${tabs.map(([k, n, c]) => html`<button type="button" role="tab" aria-selected="${k === cur ? "true" : "false"}" class="${k === cur ? "on" : ""}" data-tab="${k}">${n}${c == null ? "" : html`<i>${c}</i>`}</button>`)}</div>`;
}
export function onTabs(el, go) {
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) go(b.dataset.tab);
  });
}
/** 탭 이름 옆 개수를 나중에 채운다(목록을 먼저 보이고). counts = {탭 값: 수} */
export function fillCounts(el, counts) {
  for (const b of el.querySelectorAll(".tabs [data-tab]")) {
    const n = counts[b.dataset.tab];
    if (n == null) continue;
    const i = b.querySelector("i") ?? b.appendChild(document.createElement("i"));
    i.textContent = n;
  }
}
/** 상태마다 목록을 따로 받는 화면의 탭 개수. jobs = {탭 값: () => 응답}, key = 목록이 든 칸. 다음 쪽이 있거나 상한만큼 왔으면 「200+」 */
export function countTabs(el, jobs, key, cap = 200) {
  for (const [k, load] of Object.entries(jobs))
    load().then((r) => {
      const n = r[key].length;
      fillCounts(el, { [k]: r.nextCursor || n >= cap ? `${n}+` : n });
    }, () => {});
}
/** 빈 값은 빼고 주소를 만든다 */
export function link(path, params = {}) {
  const p = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  return `#${path}${p.size ? `?${p}` : ""}`;
}
export const select = (name, label, options, cur) =>
  html`<select class="sel" name="${name}" aria-label="${label}">${options.map(([k, n]) => html`<option value="${k}"${k === cur ? raw(" selected") : ""}>${n}</option>`)}</select>`;
/** 요일 이름. 정책값의 요일은 1 = 월 … 7 = 일 */
export const WEEKDAY = ["", "월", "화", "수", "목", "금", "토", "일"];

/**
 * 악기(과목) 고르기 목록 — 주문 · 매출 분석 · 추천인 순위가 같이 쓴다.
 * 숨긴 분야는 빼고(지금 고른 것은 남긴다), 장르를 안 골랐으면 「클래식 · 피아노」처럼 장르를 붙여 같은 이름을 구분한다.
 */
export function instrumentOptions(categories, { genre = "", keep = "" } = {}) {
  const music = categories.find((c) => c.slug === "music");
  return categories
    .filter((c) => c.parentId && (c.isActive || c.id === keep) && (genre ? c.genre === genre : c.parentId === music?.id))
    .map((c) => [c.id, genre || !c.genre ? c.name : `${GENRE[c.genre]} · ${c.name}`]);
}

/** 고르면 바로 거르는 줄. 글자 칸은 Enter로 */
export function onFilter(form, go) {
  const send = () => go(Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim()])));
  form.addEventListener("submit", (e) => (e.preventDefault(), send()));
  // 글자를 적고 칸을 벗어나도 거른다(찾기 단추가 없다)
  form.addEventListener("change", (e) => e.target.matches("select, input.q") && send());
}

/** 사유 고르기 + 글 칸. 저장할 때는 reasonText로 「고른 사유. 적은 글」 한 줄로 잇는다 */
export const reasonFields = (options, { label = "사유", note = "자세한 내용", required = false, placeholder = "", value = "" } = {}) => [
  { key: "why", label, type: "select", options: options.map((t) => [t, t]), value: options[0] },
  ...(note ? [{ key: "note", label: note, type: "textarea", required, placeholder, value }] : []),
];
export const reasonText = (v) => [v.why, v.note?.trim()].filter(Boolean).join(". ");
/** 창에 적은 사유가 서버가 받는 길이를 넘으면 창 안에서 알린다 */
export const maxText = (max, text = reasonText) => (v) => (text(v).length > max ? `사유와 글을 합쳐 ${max}자까지 적을 수 있어요.` : null);

/** 상세 패널 안 작은 표 */
export function mini(head, rows, empty = "없음") {
  return html`<div class="miniw"><table class="mini"><thead><tr>${head.map((h) => (Array.isArray(h) ? html`<th class="${h[1]}">${h[0]}</th>` : html`<th>${h}</th>`))}</tr></thead>
    <tbody>${rows.length ? rows : html`<tr><td class="empty" colspan="${head.length}">${empty}</td></tr>`}</tbody></table></div>`;
}

/** 학생 · 선생님 화면의 「주문번호」와 같은 여덟 글자 */
export const orderNo = (id) => String(id ?? "").slice(0, 8).toUpperCase();

/** 목록에서는 학생 이름을 가려서 보인다(김하윤 → 김*윤). 상세에서는 그대로 */
export function mask(p) {
  const n = p?.displayName?.trim();
  if (!n) return p?.id ? `회원 ${p.id.slice(0, 4)}` : "-";
  const c = [...n];
  if (c.length === 1) return n;
  if (c.length === 2) return `${c[0]}*`;
  return `${c[0]}${"*".repeat(Math.min(c.length - 2, 3))}${c.at(-1)}`;
}
export const nameOf = (p) => p?.displayName || p?.email || (p?.id ? `회원 ${p.id.slice(0, 8)}` : "-");

const kstDay = (t) => Math.floor((t + 9 * 3600_000) / 86400_000);
/** 마감까지 남은 날(한국 날짜 기준) */
export function dday(iso, lead = "") {
  if (!iso) return html`<span class="cnt">—</span>`;
  const n = kstDay(Date.parse(iso)) - kstDay(Date.now());
  const past = Date.parse(iso) < Date.now();
  return html`<span class="dn ${n <= 1 || past ? "red" : ""}">${past ? "" : lead}${past ? "기한 지남" : n === 0 ? "D-DAY" : `D-${n}`}</span>`;
}
export const daysBetween = (a, b) => (a && b ? Math.max(0, kstDay(Date.parse(b)) - kstDay(Date.parse(a))) : null);
/** 저장된 숫자 번호를 읽기 쉽게(01012345678 → 010-1234-5678). 해외 번호는 그대로 */
export const phoneText = (v) => (/^01\d{8,9}$/.test(v ?? "") ? v.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3") : v);
export const krw = (n) => html`${Number(n ?? 0).toLocaleString("ko-KR").replace("-", "−")}<small>원</small>`;

/** 한국 시간의 오늘(연 · 월 · YYYY-MM-DD) */
export function kstToday() {
  const d = new Date(Date.now() + 9 * 3600_000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, date: d.toISOString().slice(0, 10) };
}
/** 연 · 월 고르는 칸의 선택지 */
export const yearOptions = (years, all = true) => [...(all ? [["", "전체 연도"]] : []), ...years.map((y) => [String(y), `${y}년`])];
export const MONTH_OPTIONS = [["", "1년 전체"], ...Array.from({ length: 12 }, (_, i) => [String(i + 1), `${i + 1}월`])];
/** 지금 보이는 표를 엑셀에서 바로 열리는 CSV로 내려받는다(한글이 깨지지 않게 BOM을 붙인다) */
export function downloadCsv(name, head, rows) {
  // 회원이 적은 글이 = + - @ 로 시작하면 엑셀이 수식으로 읽는다 — 앞에 ' 를 붙여 글자로 둔다(숫자는 그대로). 서버 lib/csv.ts와 같은 규칙
  const cell = (v) => {
    let s = String(v ?? "");
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `${name}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
