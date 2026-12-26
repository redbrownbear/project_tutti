// 대시보드(어드민 v8) — 오늘 현황 12칸 · 마감 임박 · 최근 작업 기록 · 오늘 처리할 일 · 금액 규칙. 숫자는 모두 서버가 센 실제 값.
import { api } from "../api.js";
import { auditText } from "../audit.js";
import { label, ORDER_STATUS } from "../labels.js";
import { dateText, html, raw, view, won } from "../shared/ui.js";
import { dday, krw, orderNo } from "./kit.js";
import { openOrder } from "./orders.js";

const monthName = (m) => (m ? `${Number(m.slice(5))}월 확정분` : "");

export async function dashboardPage(el) {
  const draw = () =>
    view(el, () => Promise.all([api.dashboard(), api.auditLogs(), api.policies(), api.feePolicies()]), ([d, { logs }, { settings }, { policies }]) => {
      const kpi = (name, value, href, hint, warn) => html`<a class="kpi ${warn ? "warn" : ""}" href="${href}"><span>${name}</span><b>${value}</b><i>${hint}</i></a>`;
      const cnt = (n) => html`${Number(n ?? 0).toLocaleString("ko-KR")}<small>건</small>`;
      const todo = [
        ["환불 대기 다시 시도", d.refundRequested, "#/payments?tab=refunds"],
        ["분쟁 결정", d.disputes, "#/reports?tab=disputes"],
        ["선생님 심사", d.pendingExperts, "#/experts"],
        ["경력 서류 확인", d.pendingDocuments, "#/documents"],
        ["소개 영상 검수", d.pendingMedia, "#/videos"],
        ["이름 가리기 심사", d.pendingAnonymity, "#/anonymity"],
        ["대표 경력 한 줄 확인", d.pendingCareerLines, "#/career-lines"],
        ["악보 검수", d.pendingNotes, "#/notes"],
        ["문의 답변", d.openInquiries, "#/inquiries"],
        ["학생 신고 확인", Math.max(0, (d.openReports ?? 0) - (d.disputes ?? 0)), "#/reports?tab=student"],
        ["답변 기한 지난 보완 요청", d.fixLate, "#/fix-requests"],
        ["점수 없이 도착한 주문", d.scoreMissing, "#/orders?view=score_missing"],
        ["콩쿠르 일정 후보 확인", d.pendingCandidates, "#/schedules"],
        ["지우지 못한 파일", d.deleteFailed, "#/files?tab=failed"],
      ].filter(([, n]) => n);
      return html`<div class="kpis">
          ${kpi("오늘 결제액", krw(d.paidTodayKrw), "#/payments", "승인 기준 · 실패 · 테스트 제외")}
          ${kpi("이번 달 결제액", krw(d.paidMonthKrw), "#/payments", "1일 ~ 오늘")}
          ${kpi("신규 신청(오늘)", cnt(d.critToday), "#/orders", "악보 코멘트")}
          ${kpi("진행 중 코멘트", cnt(d.activeCrit), "#/orders?view=active", "수락 대기 · 자료 요청 · 작성 중")}
          ${kpi("마감 임박(하루 안)", cnt(d.urgent), "#/orders?view=urgent", "수락 기한 · 도착 마감", d.urgent)}
          ${kpi("기한 초과(이번 달)", cnt(d.expiredMonth), "#/payments?tab=auto", "자동 전액 환불", d.expiredMonth)}
          ${kpi("환불 대기", cnt(d.refundRequested), "#/payments?tab=refunds", "결제 취소가 안 끝남", d.refundRequested)}
          ${kpi("분쟁 대기", cnt(d.disputes), "#/reports?tab=disputes", "도착 후 문제 신고", d.disputes)}
          ${kpi("선생님 심사 대기", cnt(d.pendingExperts), "#/experts", "가입 심사")}
          ${kpi("소개 영상 검수 대기", cnt(d.pendingMedia), "#/videos", "승인해야 프로필에 보임")}
          ${kpi("답변 대기 문의", cnt(d.openInquiries), "#/inquiries", "1:1 문의")}
          ${kpi("다음 정산 예정액", krw(d.nextPayout?.netKrw), d.nextPayout ? `#/settlements?month=${d.nextPayout.month}` : "#/settlements", d.nextPayout ? `${monthName(d.nextPayout.month)} · ${d.nextPayout.payAt ? `${dateText(d.nextPayout.payAt)} 지급` : "지급일 미정"}` : "지급 전 정산이 없어요")}
        </div>
        <div class="cols"><div>
          <div class="card"><h3>마감 임박 · 답 없는 건 <a href="#/orders?view=urgent">주문에서 보기 →</a></h3><div class="lis">${d.urgentOrders?.length
            ? d.urgentOrders.map((o) => {
                const [n, c] = label(ORDER_STATUS, o.status);
                return html`<a class="li" href="#/orders" data-order="${o.id}">${dday(o.dueAt)}<span class="chip ${c}">${n}</span><span class="gr">${o.expertName ?? "-"} 선생님 · ${o.title ?? "코멘트"}</span><small>${orderNo(o.id)}</small></a>`;
              })
            : html`<div class="li"><span class="cnt">임박한 주문이 없어요</span></div>`}</div></div>
          <div class="card"><h3>최근 작업 기록 <a href="#/operators?tab=logs">전체 보기 →</a></h3><div class="lis">${logs.length
            ? logs.slice(0, 6).map((l) => html`<div class="li"><small>${dateText(l.createdAt, true).slice(5)}</small><span class="gr">${auditText(l)}</span><small>${l.actor ?? (l.actorId ? `회원 ${l.actorId.slice(0, 8)}` : "시스템")}</small></div>`)
            : html`<div class="li"><span class="cnt">기록이 없어요</span></div>`}</div></div>
        </div><div>
          <div class="card"><h3>오늘 처리할 일</h3><div class="lis">${todo.length
            ? todo.map(([n, c, href]) => html`<a class="li" href="${href}"><span class="gr">${n}</span><span class="chip r">${c}건</span></a>`)
            : html`<div class="li"><span class="cnt">처리할 일이 없어요</span></div>`}</div></div>
          <div class="card"><h3>금액 규칙 요약 <a href="#/policies">정책에서 바꾸기 →</a></h3><div style="line-height:1.8">${rules(settings, policies)}</div></div>
        </div></div>`;
    });
  await draw();
  el.onclick = (e) => {
    const a = e.target.closest("[data-order]");
    if (!a) return;
    e.preventDefault();
    openOrder(a.dataset.order, draw);
  };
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
    "자료를 다시 요청하면 마감이 멈춰요",
    "정산 확정은 학생 확인 또는 자동 확정 때 · 악보마켓은 결제 즉시",
    typeof v.settlement_payout_day === "number" ? `정산은 다음 달 ${v.settlement_payout_day}일에 지급` : "정산 지급일은 아직 정하지 않았어요",
  ].map((t, i) => html`${i ? raw("<br>") : ""}${t}`);
}
