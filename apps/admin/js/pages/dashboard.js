// 대시보드(어드민 v8 12.27) — 돈 다섯 칸 · 오늘 건수 네 칸 · 추이 그래프 · 마감 임박 · 최근 작업 기록 · 오늘 처리할 일 · 금액 규칙.
// 숫자는 모두 서버가 센 실제 값.
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { auditParts } from "../audit.js";
import { label, ORDER_STATUS } from "../labels.js";
import { html, raw, view, won } from "../shared/ui.js";
import { dday, krw, kstToday, orderNo, WEEKDAY } from "./kit.js";
import { openOrder } from "./orders.js";
import { bindChart, chartHtml } from "./trend-chart.js";

/** 정산 묶음 이름 → 「12월 확정분」(달 정산) · 「12.21 주 확정분」(주 정산, 그 주 첫날) */
const monthName = (m) => (!m ? "" : m.length === 7 ? `${Number(m.slice(5))}월 확정분` : `${m.slice(5).replace("-", ".")} 주 확정분`);

const cnt = (n) => html`${Number(n ?? 0).toLocaleString("ko-KR")}<small>건</small>`;

export async function dashboardPage(el) {
  const today = kstToday();
  const monthKey = today.date.slice(0, 7);
  // 다시 신청한 학생 비율은 최근 90일 동안 확인을 마친 코멘트 기준
  const from90 = new Date(Date.parse(today.date) - 90 * 86400_000).toISOString().slice(0, 10);
  let chart = null;
  const draw = () =>
    view(
      el,
      () => Promise.all([api.dashboard(), api.auditLogs(), api.policies(), api.feePolicies(), api.salesTrend({ by: "month", year: today.year }), api.statsSummary({ from: today.date, to: today.date }), api.statsSummary({ from: from90, to: today.date })]),
      ([d, { logs }, { settings }, { policies }, trend, day, recent]) => {
        chart = { by: "month", metric: "money", data: trend, table: false };
        const kpi = (name, value, href, hint, warn) => html`<a class="kpi ${warn ? "warn" : ""}" href="${href}"><span>${name}</span><b>${value}</b><i>${hint}</i></a>`;
        const cur = trend.points.find((p) => p.key === monthKey);
        // 먼저 할 일 = 돈 · 분쟁 · 기한이 걸린 일, 오늘 안에 = 심사 · 검수 · 답변
        const first = [
          ["환불 요청 다시 시도", d.refundRequested, "#/payments?tab=refunds"],
          ["분쟁 결정", d.disputes, "#/reports?tab=disputes"],
          ["학생 신고 확인", Math.max(0, (d.openReports ?? 0) - (d.disputes ?? 0)), "#/reports?tab=student"],
          ["답변 기한 지난 보완 요청", d.fixLate, "#/fix-requests"],
        ].filter(([, n]) => n);
        const later = [
          ["선생님 심사", d.pendingExperts, "#/experts"],
          ["경력 서류 확인", d.pendingDocuments, "#/documents"],
          ["고친 학력 · 경력 확인", d.pendingCareerEdits, "#/documents"],
          ["소개 영상 검수", d.pendingMedia, "#/videos"],
          ["이름 가리기 심사", d.pendingAnonymity, "#/anonymity"],
          ["악보마켓 이름 옆 경력 확인", d.pendingCareerLines, "#/career-lines"],
          ["악보 검수", d.pendingNotes, "#/notes"],
          ["문의 답변", d.openInquiries, "#/inquiries"],
          ["목록에 없는 학교", d.unlistedSchools, "#/schools?tab=unlisted"],
          ["점수 · 한마디 없이 도착한 주문", d.scoreMissing, "#/orders?view=score_missing"],
          ["지우지 못한 파일", d.deleteFailed, "#/files?tab=failed"],
        ].filter(([, n]) => n);
        const todo = (title, list) => (list.length ? html`<div class="td">${title}</div>${list.map(([n, c, href]) => html`<a class="li" href="${href}"><span class="gr">${n}</span><span class="chip r">${c}건</span></a>`)}` : "");
        return html`<div class="kpis k5">
          ${kpi("오늘 매출액", krw(day.netSalesKrw), "#/payments", "결제액 − 환불")}
          ${kpi("이번 달 매출액", krw(cur?.salesKrw), "#/payments", `결제액 − 환불 · ${Number(today.date.slice(8))}일까지`)}
          ${kpi("이번 달 레슨링크 수익", krw(cur?.ourKrw), `#/sales?year=${today.year}&month=${today.month}`, `수수료 ${won(cur?.feeKrw ?? 0)} − 추천 보상 ${won(cur?.rewardKrw ?? 0)}`)}
          ${kpi("다음 정산 예정액", krw(d.nextPayout?.netKrw), d.nextPayout ? `#/settlements?month=${d.nextPayout.month}` : "#/settlements", d.nextPayout ? `${monthName(d.nextPayout.month)} · ${d.nextPayout.payAt ? `${dateText(d.nextPayout.payAt).replaceAll("-", "-\u2060")} 지급` : "지급일 미정"}` : "지급 전 정산이 없어요")}
          ${kpi("다시 신청한 학생", recent.reorderRate == null ? "—" : html`${Math.round(recent.reorderRate * 100)}<small>%</small>`, "#/stats", "60일 안에 다시 신청")}
        </div>
        <div class="kp2">
          ${kpi("신규 신청 (오늘)", cnt(d.critToday), "#/orders", "")}
          ${kpi("진행 중 코멘트", cnt(d.activeCrit), "#/orders?view=active", "")}
          ${kpi("마감 임박", cnt(d.urgent), "#/orders?view=urgent", "", d.urgent)}
          ${kpi("기한 초과", cnt(d.expiredMonth), "#/payments?tab=auto", "", d.expiredMonth)}
        </div>
        <div class="cols"><div>
          <div class="card ch" id="chart">${chartHtml(chart)}</div>
          <div class="card"><h3>마감 임박 · 답 없는 건 <a href="#/orders?view=urgent">주문에서 보기 →</a></h3><div class="lis">${d.urgentOrders?.length
            ? d.urgentOrders.map((o) => {
                const [n, c] = label(ORDER_STATUS, o.status);
                return html`<a class="li" href="#/orders" data-order="${o.id}">${dday(o.dueAt, o.status === "submitted" ? "수락 " : "")}<small>${dateText(o.dueAt).slice(5)}까지</small><span class="chip ${c}">${n}</span><span class="gr">${o.expertName ?? "-"} 선생님 · ${o.title ?? "코멘트"}</span><small>${orderNo(o.id)}</small></a>`;
              })
            : html`<div class="li"><span class="cnt">임박한 주문이 없어요</span></div>`}</div></div>
          <div class="card"><h3>최근 작업 기록 <a href="#/operators?tab=logs">전체 보기 →</a></h3><div class="lis">${logs.length
            ? logs.slice(0, 6).map((l) => html`<div class="li"><small>${stampText(l.createdAt)}</small><span class="gr"><b>${auditParts(l)[0]}</b>${auditParts(l)[1]}</span><small>${l.actor ?? (l.actorId ? `회원 ${l.actorId.slice(0, 8)}` : "시스템")}</small></div>`)
            : html`<div class="li"><span class="cnt">기록이 없어요</span></div>`}</div></div>
        </div><div>
          <div class="card"><h3>오늘 처리할 일</h3><div class="lis">${first.length || later.length
            ? html`${todo("먼저 할 일", first)}${todo("오늘 안에", later)}`
            : html`<div class="li"><span class="cnt">처리할 일이 없어요</span></div>`}</div></div>
          <div class="card"><details><summary>금액 규칙 요약</summary><div>${rules(settings, policies)}</div></details></div>
        </div></div>`;
      },
    );
  await draw();
  bindChart(el, () => chart);
  el.onclick = (e) => {
    const a = e.target.closest("[data-order]");
    if (!a) return;
    e.preventDefault();
    openOrder(a.dataset.order, draw);
  };
}

/** 정산 주기 한 줄 — 주 1회 정산이 켜져 있고 두 요일이 다 있으면 주 정산, 아니면 달 정산(서버 lib/settlementCycle.ts와 같은 기준) */
function payCycle(v) {
  const [start, pay] = [v.settlement_week_start, v.settlement_week_payday];
  if (v.settlement_weekly === true && WEEKDAY[start] && WEEKDAY[pay]) return `정산은 주 1회 — ${WEEKDAY[start]}요일부터 7일 확정분을 다음 주 ${WEEKDAY[pay]}요일에 지급`;
  return typeof v.settlement_payout_day === "number" ? `정산은 다음 달 ${v.settlement_payout_day}일에 지급` : "정산 지급일은 아직 정하지 않았어요";
}

/** 지금 정책값으로 적은 요약(값을 코드에 적지 않는다) */
function rules(settings, fees) {
  const v = Object.fromEntries(settings.map((s) => [s.key, s.value]));
  const fee = (k) => {
    const f = fees.find((x) => !x.effectiveTo && x.productType === k) ?? fees.find((x) => !x.effectiveTo && !x.productType);
    if (!f) return "정하지 않음";
    return [f.fixedKrw ? `1건 ${won(f.fixedKrw)}` : "", f.rateBp ? `${f.rateBp / 100}%` : ""].filter(Boolean).join(" + ") || "없음";
  };
  const days = (h) => (typeof h === "number" ? (h % 24 ? `${h}시간` : `${h / 24}일`) : "정하지 않은 기한");
  return [
    "악보 코멘트 가격은 선생님이 정해요",
    `수수료 — 코멘트 ${fee("crit")} · 악보마켓 ${fee("note")}`,
    `결제 후 ${days(v.order_accept_hours)} 안에 수락 → 수락한 날부터 ${days(v.order_feedback_deadline_hours)} 안에 도착, 넘으면 자동 전액 환불`,
    v.material_fix_reply_days ? `자료를 다시 요청하면 마감이 멈추고, ${v.material_fix_reply_days}일 안에 안 올리면 코멘트 없이 정산` : "자료를 다시 요청하면 학생이 올릴 때까지 기한 없이 기다려요",
    "정산 확정은 학생 확인 또는 자동 확정 때 · 악보마켓은 결제 즉시",
    payCycle(v),
  ].map((t, i) => html`${i ? raw("<br>") : ""}${t}`);
}
