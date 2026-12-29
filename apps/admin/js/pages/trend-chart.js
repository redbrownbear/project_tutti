// 대시보드 추이 그래프(어드민 v8 12.27) — 월별(한 해 12칸) / 년별 × 매출액 · 수익 / 신청 건수 / 신규 회원.
// 막대 하나가 한 달(또는 한 해). 매출액 막대 안의 진한 부분이 레슨링크 수익(수수료 − 추천 보상)이다.
// 색만으로 구분하지 않게 범례 · 막대 위 값(가장 큰 칸과 마지막 칸) · 마우스를 올리면 뜨는 값 · 「표로 보기」를 함께 둔다.
import { api } from "../api.js";
import { html, raw, won } from "../shared/ui.js";

const METRICS = [["money", "매출액 · 수익"], ["orders", "신청 건수"], ["signups", "신규 회원"]];
const UNIT = { orders: "건", signups: "명" };
const W = 760;
const H = 270;
const PAD = { l: 56, r: 8, t: 24, b: 32 };

const valueOf = (p, metric) => (metric === "money" ? Math.max(0, p.salesKrw) : p[metric]);
const label = (key, by) => (by === "month" ? `${Number(key.slice(5))}월` : `${key}년`);
/** 축 · 막대 위에 쓰는 짧은 금액(279만 · 1.2억) */
function short(n, metric) {
  if (metric !== "money") return n.toLocaleString("ko-KR");
  if (n >= 1e8) return `${(n / 1e8).toFixed(n >= 1e9 ? 0 : 1).replace(/\.0$/, "")}억`;
  if (n >= 1e4) return `${Math.round(n / 1e4).toLocaleString("ko-KR")}만`;
  return n.toLocaleString("ko-KR");
}
/** 눈금 간격: 네 칸 안에 들어오는 1 · 2 · 2.5 · 5 × 10ⁿ. 건수는 1보다 잘게 나누지 않는다 */
function niceStep(top, whole) {
  const rough = top / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * pow >= rough) * pow;
  return whole ? Math.max(1, Math.ceil(step)) : step;
}

function plot({ by, metric, data }) {
  const pts = data.points;
  const top = Math.max(0, ...pts.map((p) => valueOf(p, metric)));
  // 값이 하나도 없으면 바닥 줄만 그린다
  const step = top > 0 ? niceStep(top, metric !== "money") : 1;
  const ticks = top > 0 ? Math.ceil(top / step) : 0;
  const max = Math.max(1, ticks * step);
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const slot = pw / pts.length;
  const bw = by === "year" ? Math.min(56, slot * 0.5) : Math.min(30, slot * 0.5);
  const y = (v) => PAD.t + ph - (v / max) * ph;
  const peak = pts.reduce((a, p, i) => (valueOf(p, metric) > valueOf(pts[a], metric) ? i : a), 0);
  // 값이 있는 마지막 칸(이번 달)
  const last = pts.reduce((a, p, i) => (valueOf(p, metric) > 0 ? i : a), -1);
  const grid = Array.from({ length: ticks + 1 }, (_, i) => {
    const v = step * i;
    return `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}" stroke="${i ? "#f0efea" : "#d9d8d1"}"/><text x="${PAD.l - 10}" y="${y(v) + 4}" text-anchor="end" font-size="11.5" fill="#77776f">${i ? short(v, metric) : "0"}</text>`;
  });
  const bars = pts.map((p, i) => {
    const v = valueOf(p, metric);
    const x = PAD.l + slot * i + (slot - bw) / 2;
    const yv = y(v);
    const h = PAD.t + ph - yv;
    // 수익은 매출액 막대의 아래쪽
    const our = metric === "money" ? Math.max(0, Math.min(p.ourKrw, v)) : 0;
    const oh = our > 0 ? Math.max(2, (our / max) * ph) : 0;
    const body =
      v <= 0
        ? ""
        : metric === "money"
          ? `<path class="s" d="${roundTop(x, yv, bw, Math.max(0, h - oh), 5)}"/>${oh ? `<rect class="f" x="${x}" y="${PAD.t + ph - oh}" width="${bw}" height="${oh}"/>` : ""}`
          : `<path class="f" d="${roundTop(x, yv, bw, h, 5)}"/>`;
    const tag = v > 0 && (by === "year" || i === peak || i === last) ? `<text x="${x + bw / 2}" y="${yv - 8}" text-anchor="middle" font-size="12" font-weight="700" fill="#191917">${short(v, metric)}</text>` : "";
    return `<g class="b" data-i="${i}" tabindex="0" role="img" aria-label="${label(p.key, by)} ${tip(p, metric).replace(/<[^>]+>/g, " ")}"><rect class="h" x="${PAD.l + slot * i + 2}" y="${PAD.t}" width="${slot - 4}" height="${ph}" rx="8" fill="transparent"/>${body}${tag}
      <text x="${x + bw / 2}" y="${H - 10}" text-anchor="middle" font-size="12.5" fill="#55554f">${label(p.key, by)}</text></g>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="추이 그래프">${grid.join("")}${bars.join("")}</svg>`;
}
/** 위쪽 모서리만 둥근 막대 */
function roundTop(x, y, w, h, r) {
  if (h <= 0) return "";
  const q = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + q}Q${x},${y} ${x + q},${y}H${x + w - q}Q${x + w},${y} ${x + w},${y + q}V${y + h}Z`;
}
function tip(p, metric) {
  if (metric === "money") return `<b>매출액 ${won(p.salesKrw)}</b>수수료 ${won(p.feeKrw)}<br>추천 보상 −${won(p.rewardKrw)}<br>레슨링크 수익 ${won(p.ourKrw)}`;
  return `<b>${p[metric].toLocaleString("ko-KR")}${UNIT[metric]}</b>`;
}

export function chartHtml(c) {
  const { by, metric, data, table } = c;
  const sum = (k) => data.points.reduce((a, p) => a + p[k], 0);
  const [y0, y1] = [data.points[0], data.points.at(-1)].map((p) => p?.key);
  const period = by === "month" ? `${data.year}년 합계` : y0 === y1 ? `${y0 ?? data.year}년 합계` : `${y0}~${y1}년 합계`;
  const seg = (name, list, cur) => html`<div class="sg" role="group">${list.map(([k, n]) => html`<button type="button" class="${k === cur ? "on" : ""}" aria-pressed="${k === cur ? "true" : "false"}" data-${name}="${k}">${n}</button>`)}</div>`;
  const years = data.years;
  const at = years.indexOf(data.year);
  return html`<div class="hd"><h3>추이</h3>${seg("by", [["month", "월별"], ["year", "년별"]], by)}${seg("metric", METRICS, metric)}<button type="button" class="tg" data-table>${table ? "그래프로 보기" : "표로 보기"}</button></div>
    <div class="big">${metric === "money"
      ? html`<div><small><i></i>매출액</small><b>${won(sum("salesKrw"))}</b></div><div class="q"><small><i></i>레슨링크 수익</small><b>${won(sum("ourKrw"))}</b></div><span>${period}<br>수수료 ${won(sum("feeKrw"))} − 추천 보상 ${won(sum("rewardKrw"))}</span>`
      : html`<b>${sum(metric).toLocaleString("ko-KR")}${UNIT[metric]}</b><span>${period}</span>`}
      ${by === "month" ? html`<span class="yr"><button type="button" data-year="${years[at + 1] ?? ""}" aria-label="이전 해"${years[at + 1] ? "" : raw(" disabled")}>‹</button>${data.year}년<button type="button" data-year="${years[at - 1] ?? ""}" aria-label="다음 해"${at > 0 ? "" : raw(" disabled")}>›</button></span>` : ""}</div>
    ${table
      ? html`<div class="miniw"><table class="mini"><thead><tr><th>${by === "month" ? "달" : "해"}</th>${metric === "money" ? html`<th class="num">매출액</th><th class="num">수수료</th><th class="num">추천 보상</th><th class="num">레슨링크 수익</th>` : html`<th class="num">${METRICS.find(([k]) => k === metric)[1]}</th>`}</tr></thead>
          <tbody>${data.points.map((p) => html`<tr><td>${label(p.key, by)}</td>${metric === "money" ? html`<td class="num">${won(p.salesKrw)}</td><td class="num">${won(p.feeKrw)}</td><td class="num">${won(p.rewardKrw)}</td><td class="num">${won(p.ourKrw)}</td>` : html`<td class="num">${p[metric].toLocaleString("ko-KR")}${UNIT[metric]}</td>`}</tr>`)}</tbody></table></div>`
      : html`<div class="pl">${raw(plot(c))}<div class="tp" hidden></div></div>`}`;
}

/** 그래프 안 단추(월별 · 년별, 보는 값, 해 넘기기, 표로 보기)와 마우스 · 키보드로 값 보기. get()은 지금 그래프 상태 */
export function bindChart(root, get) {
  const box = () => root.querySelector("#chart");
  const redraw = () => (box().innerHTML = String(chartHtml(get())));
  const load = async (by, year) => {
    const c = get();
    c.data = await api.salesTrend({ by, year });
    c.by = by;
    redraw();
  };
  root.addEventListener("click", (e) => {
    const c = get();
    const b = e.target.closest("#chart button");
    if (!c || !b) return;
    if (b.dataset.by && b.dataset.by !== c.by) load(b.dataset.by, c.data.year);
    else if (b.dataset.metric) (c.metric = b.dataset.metric), redraw();
    else if (b.dataset.year) load("month", b.dataset.year);
    else if ("table" in b.dataset) (c.table = !c.table), redraw();
  });
  const show = (e) => {
    const g = e.target.closest?.("#chart .b");
    const tp = box()?.querySelector(".tp");
    if (!tp) return;
    if (!g) return void (tp.hidden = true);
    const c = get();
    const p = c.data.points[Number(g.dataset.i)];
    tp.innerHTML = `${label(p.key, c.by)}${tip(p, c.metric)}`;
    tp.hidden = false;
    const r = g.querySelector(".h").getBoundingClientRect();
    const o = tp.parentElement.getBoundingClientRect();
    const half = tp.offsetWidth / 2;
    tp.style.left = `${Math.min(o.width - half, Math.max(half, r.left - o.left + r.width / 2))}px`;
    tp.style.top = `${Math.max(tp.offsetHeight, (g.querySelector(".s, .f")?.getBoundingClientRect().top ?? r.bottom) - o.top - 8)}px`;
  };
  root.addEventListener("pointermove", show);
  root.addEventListener("focusin", show);
  root.addEventListener("pointerleave", () => box()?.querySelector(".tp")?.setAttribute("hidden", ""));
}
