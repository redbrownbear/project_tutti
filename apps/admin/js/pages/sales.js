// 매출 분석(어드민 v8 12.27) — 선생님별 · 과목별 매출과 수수료. 정산이 확정된 주문만 센다(취소된 정산 · 테스트 정산 제외).
// 레슨링크 수익 = 수수료 − 추천 보상. 숫자는 모두 서버가 더한 실제 값이고, 화면에서는 이름 찾기와 순서만 바꾼다.
import { api } from "../api.js";
import { GENRE } from "../labels.js";
import { html, state, view, won } from "../shared/ui.js";
import { downloadCsv, instrumentOptions, krw, kstToday, link, MONTH_OPTIONS, onFilter, onTabs, select, tabsHtml, yearOptions } from "./kit.js";

const TABS = [["teacher", "선생님별"], ["category", "과목별"]];
const SORTS = [
  ["gross", "매출액 높은 순", (r) => r.grossKrw],
  ["our", "레슨링크 수익 높은 순", (r) => r.ourKrw],
  ["count", "건수 많은 순", (r) => r.critCount + r.noteCount],
];
const PRODUCTS = [["", "상품 전체"], ["crit", "악보 코멘트"], ["note", "악보마켓"]];
const pct = (v) => `${(v * 100).toFixed(1)}%`;

export async function salesPage(el, { query }) {
  const by = query.by === "category" ? "category" : "teacher";
  const today = kstToday();
  // 처음에는 올해. 「전체 연도」를 고르면 year=all로 온다
  const year = query.year === "all" ? "" : /^\d{4}$/.test(query.year ?? "") ? query.year : String(today.year);
  const month = year && /^([1-9]|1[0-2])$/.test(query.month ?? "") ? query.month : "";
  const product = PRODUCTS.some(([k]) => k === query.product) ? query.product : "";
  const genre = GENRE[query.genre] ? query.genre : "";
  const categoryId = query.categoryId ?? "";
  const sort = SORTS.find(([k]) => k === query.sort) ?? SORTS[0];
  const q = (query.q ?? "").trim();
  const params = { by: by === "teacher" ? "" : by, year: year || "all", month, product, genre, categoryId, sort: sort === SORTS[0] ? "" : sort[0], q };
  const go = (n) => (location.hash = link("/sales", { ...params, ...n }));

  el.innerHTML = String(html`${tabsHtml(TABS, by)}<form class="bar" id="f"></form><div id="list"></div>`);
  onTabs(el, (k) => go({ by: k === "teacher" ? "" : k, q: "" }));
  const form = el.querySelector("#f");
  const drawFilter = (years, categories) =>
    (form.innerHTML = String(html`${by === "teacher" ? html`<input class="in q" name="q" value="${q}" placeholder="선생님 이름 검색" aria-label="선생님 이름 검색">` : ""}
      ${select("year", "해", yearOptions(years), year)}${year ? select("month", "달", MONTH_OPTIONS, month) : ""}
      ${select("product", "상품", PRODUCTS, product)}${select("genre", "장르", [["", "장르 전체"], ...Object.entries(GENRE)], genre)}
      ${select("categoryId", "과목", [["", "과목 전체"], ...instrumentOptions(categories, { genre, keep: categoryId })], categoryId)}
      ${select("sort", "순서", SORTS.map(([k, n]) => [k, n]), sort[0])}<span class="sp"></span><button type="button" class="btn p" data-csv>엑셀 내려받기</button>`));
  drawFilter([today.year], []);
  onFilter(form, (v) => go({ ...v, year: v.year || "all", month: v.year ? v.month ?? "" : "", sort: v.sort === SORTS[0][0] ? "" : v.sort }));

  const listEl = el.querySelector("#list");
  let shown = [];
  let total = null;
  await view(
    listEl,
    () => Promise.all([api.sales({ by, year, month, product, genre, categoryId }), api.categories()]),
    ([r, { categories }]) => {
      drawFilter(r.years, categories);
      total = r.total;
      shown = r.rows.filter((x) => !q || (x.name ?? "").includes(q)).sort((a, b) => sort[2](b) - sort[2](a));
      const period = year ? `${year}년${month ? ` ${month}월` : ""}` : "전체 연도";
      const kpis = html`<div class="kpis">
        <div class="kpi"><span>매출액</span><b>${krw(total.grossKrw)}</b><i>${period}</i></div>
        <div class="kpi"><span>레슨링크 수익</span><b>${krw(total.ourKrw)}</b><i>수수료 ${won(total.feeKrw)} − 추천 보상 ${won(total.rewardKrw)}</i></div>
        <div class="kpi"><span>선생님 몫</span><b>${krw(total.expertKrw)}</b><i>추천 보상은 따로</i></div>
        <div class="kpi"><span>${by === "teacher" ? "상위 3명 비중" : "상위 3과목 비중"}</span><b>${total.top3Share == null ? "—" : html`${Math.round(total.top3Share * 100)}<small>%</small>`}</b><i>코멘트 ${total.critCount.toLocaleString("ko-KR")}건 · 악보 ${total.noteCount.toLocaleString("ko-KR")}건</i></div>
      </div>`;
      if (!shown.length) return html`${kpis}${state.empty(q ? "찾는 선생님이 없어요" : "이 기간에 확정된 정산이 없어요")}`;
      const share = (x) => (total.grossKrw > 0 ? x.grossKrw / total.grossKrw : 0);
      return html`${kpis}<div class="tw"><table class="t" style="min-width:1120px"><colgroup><col style="width:70px"><col><col style="width:11%"><col style="width:80px"><col style="width:80px"><col style="width:11%"><col style="width:10%"><col style="width:9%"><col style="width:11%"><col style="width:150px"></colgroup>
        <thead><tr><th>순위</th><th>${by === "teacher" ? "선생님" : "과목"}</th><th>${by === "teacher" ? "과목" : "선생님"}</th><th class="num">코멘트</th><th class="num">악보</th><th class="num">매출액</th><th class="num">수수료</th><th class="num">추천 보상</th><th class="num">레슨링크 수익</th><th>비중</th></tr></thead>
        <tbody>${shown.map((x, i) => html`<tr${by === "teacher" && x.id ? html` data-href="${link("/users", { tab: "experts", q: x.id })}"` : ""}><td>${i < 3 ? html`<b class="rk">${i + 1}</b>` : html`<span class="rk n">${i + 1}</span>`}</td><td><b>${x.name ?? "-"}</b>${by === "category" && GENRE[x.subject] ? html` <small>${GENRE[x.subject]}</small>` : ""}</td>
          <td>${by === "teacher" ? x.subject ?? "—" : `${x.teachers}명`}</td><td class="num">${x.critCount}건</td><td class="num">${x.noteCount}건</td><td class="num"><b>${won(x.grossKrw)}</b></td><td class="num">${won(x.feeKrw)}</td>
          <td class="num">${x.rewardKrw ? won(x.rewardKrw) : "—"}</td><td class="num">${won(x.ourKrw)}</td><td><span class="sh"><u><i style="width:${Math.round(share(x) * 100)}%"></i></u>${pct(share(x))}</span></td></tr>`)}</tbody></table></div>`;
    },
  );
  el.onclick = (e) => {
    if (e.target.closest("[data-csv]")) {
      downloadCsv(
        `lessonlink-sales-${by}-${year || "all"}${month ? `-${month.padStart(2, "0")}` : ""}`,
        ["순위", by === "teacher" ? "선생님" : "과목", by === "teacher" ? "과목" : "장르", "코멘트 건수", "악보 건수", "매출액", "수수료", "추천 보상", "레슨링크 수익", "비중(%)"],
        shown.map((x, i) => [i + 1, x.name ?? "", by === "teacher" ? x.subject ?? "" : GENRE[x.subject] ?? "", x.critCount, x.noteCount, x.grossKrw, x.feeKrw, x.rewardKrw, x.ourKrw, total?.grossKrw ? ((x.grossKrw / total.grossKrw) * 100).toFixed(1) : "0"]),
      );
      return;
    }
    const tr = e.target.closest("tr[data-href]");
    if (tr) location.hash = tr.dataset.href;
  };
}
