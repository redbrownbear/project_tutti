// 세무 자료(어드민 v8 12.27) — 달별 합계(매출액 · 수수료 · 레슨링크 수익 · 원천징수 · 선생님 지급액)와
// 달마다 신고에 쓰는 자료(지급을 마친 정산의 선생님별 명세 · 신고용 엑셀 · 신고 완료 표시), 원천징수 세율.
// 매출 쪽은 정산이 확정된 달, 원천징수 · 지급액은 지급을 마친 달로 센다(둘은 한 달쯤 어긋난다).
import { api } from "../api.js";
import { html, raw, state, view, won } from "../shared/ui.js";
import { taxRulesList } from "./bank-payouts.js";
import { downloadCsv, krw, kstToday, link, onTabs, select, tabsHtml, yearOptions } from "./kit.js";
import { taxReportPage } from "./tax-report.js";

const TABS = [["months", "달별 합계"], ["report", "달별 신고 자료"], ["rules", "원천징수 세율"]];

export async function taxPage(el, { query }) {
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : "months";
  el.innerHTML = String(html`${tabsHtml(TABS, tab)}<div id="list"></div>`);
  onTabs(el, (k) => (location.hash = link("/tax", { tab: k === "months" ? "" : k })));
  const listEl = el.querySelector("#list");
  if (tab === "report") return taxReportPage(listEl);
  if (tab === "rules") return taxRulesList(listEl);
  return monthsList(listEl, query.year);
}

async function monthsList(el, yearQuery) {
  let year = /^\d{4}$/.test(yearQuery ?? "") ? Number(yearQuery) : kstToday().year;
  let months = [];
  const draw = () =>
    view(el, () => api.taxMonths(year), (r) => {
      months = r.months;
      const sum = (k) => months.reduce((a, m) => a + m[k], 0);
      const used = months.filter((m) => m.count || m.paidPeople);
      return html`<div class="bar">${select("year", "해", yearOptions(r.years.includes(year) ? r.years : [year, ...r.years], false), String(year))}
          <span class="cnt">매출 · 수수료는 정산이 확정된 달, 원천징수 · 지급액은 지급을 마친 달 기준이에요</span><span class="sp"></span><button type="button" class="btn p" data-csv${used.length ? "" : raw(" disabled")}>엑셀 내려받기</button></div>
        <div class="kpis">
          <div class="kpi"><span>매출액(정산 확정분)</span><b>${krw(sum("grossKrw"))}</b><i>${year}년 · ${sum("count").toLocaleString("ko-KR")}건</i></div>
          <div class="kpi"><span>레슨링크 수익</span><b>${krw(sum("ourKrw"))}</b><i>수수료 ${won(sum("feeKrw"))} − 추천 보상 ${won(sum("rewardKrw"))}</i></div>
          <div class="kpi"><span>원천징수</span><b>${krw(sum("withheldKrw"))}</b><i>소득세 + 지방소득세 · 지급을 마친 정산</i></div>
          <div class="kpi"><span>선생님 지급액</span><b>${krw(sum("paidKrw"))}</b><i>세금 뗀 뒤 보낸 돈${sum("businessPaidKrw") ? ` · 이 중 원천징수 안 한 지급 ${won(sum("businessPaidKrw"))}` : ""}</i></div>
        </div>
        ${used.length
          ? html`<div class="tw"><table class="t"><colgroup><col style="width:80px"><col style="width:80px"><col style="width:70px"><col><col><col><col><col><col><col style="width:128px"></colgroup><thead><tr><th>달</th><th class="num">선생님</th><th class="num">건수</th><th class="num">매출액</th><th class="num">수수료</th><th class="num">추천 보상</th><th class="num">레슨링크 수익</th><th class="num">원천징수</th><th class="num">선생님 지급액</th><th></th></tr></thead>
            <tbody>${used.map((m) => html`<tr><td><b>${Number(m.month.slice(5))}월</b></td><td class="num">${m.experts}명</td><td class="num">${m.count}건</td><td class="num">${won(m.grossKrw)}</td><td class="num">${won(m.feeKrw)}</td><td class="num">${m.rewardKrw ? won(m.rewardKrw) : "—"}</td>
              <td class="num"><b>${won(m.ourKrw)}</b></td><td class="num">${won(m.withheldKrw)}</td><td class="num">${won(m.paidKrw)}${m.heldKrw ? html`<br><small>보류 ${won(m.heldKrw)}</small>` : ""}</td>
              <td class="act">${m.count ? html`<a class="btn s" href="${link("/settlements", { month: m.month })}">정산 묶음</a>` : ""}</td></tr>`)}</tbody></table></div>`
          : state.empty(`${year}년에 확정된 정산이 없어요`)}`;
    });
  await draw();
  el.onchange = (e) => {
    if (!e.target.matches("[name=year]")) return;
    year = Number(e.target.value);
    draw();
  };
  el.onclick = (e) => {
    if (!e.target.closest("[data-csv]")) return;
    downloadCsv(
      `lessonlink-tax-${year}`,
      ["달", "선생님 수", "건수", "매출액", "수수료", "추천 보상", "레슨링크 수익", "원천징수", "선생님 지급액", "원천징수 안 한 지급", "지급 인원", "보류"],
      months.map((m) => [m.month, m.experts, m.count, m.grossKrw, m.feeKrw, m.rewardKrw, m.ourKrw, m.withheldKrw, m.paidKrw, m.businessPaidKrw, m.paidPeople, m.heldKrw]),
    );
  };
}
