// 정산 — 상태별 목록과 지급대행 요청(지금은 페이플, 서버 설정에 따라 토스).
// 지급 가능 정산은 '지급 요청'으로 선생님별로 묶어 보낸다. 페이플은 바로 이체, 토스는 상점관리자 승인 뒤 이체.
// 지급대행 계약 전 · 예외 상황에는 직접 이체 뒤 '수동 지급 완료'로 기록할 수 있다.
import { api } from "../api.js";
import { bankPayoutsList, taxRulesList } from "./bank-payouts.js";
import { taxReportPage } from "./tax-report.js";
import { busy, confirmDialog, dateText, esc, html, raw, state, toast, view, won } from "../shared/ui.js";

const TABS = [
  ["payable", "지급 가능"],
  ["processing", "지급 중"],
  ["pending", "지급일 전"],
  ["paid", "지급 완료"],
  ["held", "보류"],
  ["failed", "실패"],
  ["cancelled", "취소(환불)"],
  ["adjusted", "지급 뒤 환불(차감)"],
  ["payouts", "지급 요청 내역"],
  ["bank", "자체 정산 지급"],
  ["taxreport", "세금 신고"],
  ["tax", "원천징수 세율"],
];
const CHIP = { payable: "a", processing: "k", pending: "", paid: "g", adjusted: "r", held: "k", failed: "r", cancelled: "" };
const NAME = Object.fromEntries(TABS);
const KIND = { crit: "코멘트", lesson: "1:1 레슨", note: "코멘트 노트" };
const PAYOUT = {
  creating: ["요청 전송 안 됨", "r"],
  approval_pending: ["토스 승인 대기", "a"],
  requested: ["예약됨 · 실행 대기", "k"],
  in_progress: ["이체 중", "k"],
  completed: ["완료", "g"],
  failed: ["실패", "r"],
  canceled: ["취소", ""],
};

/** 한국 시간 내일 yyyy-MM-dd */
function seoulTomorrow() {
  return new Date(Date.now() + 9 * 3600_000 + 86400_000).toISOString().slice(0, 10);
}

export async function settlementsPage(el, { query }) {
  const tab = NAME[query.status] ? query.status : "payable";
  el.innerHTML = String(html`<div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/settlements?status=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  if (tab === "payouts") return payoutsList(listEl);
  if (tab === "bank") return bankPayoutsList(listEl);
  if (tab === "taxreport") return taxReportPage(listEl);
  if (tab === "tax") return taxRulesList(listEl);

  let rows = [];
  const draw = () =>
    view(listEl, () => api.settlements(tab), ({ settlements }) => {
      rows = settlements;
      if (!settlements.length) return state.empty(`${NAME[tab]} 정산이 없어요`);
      const sum = (k) => settlements.reduce((a, s) => a + Number(s[k] ?? 0), 0);
      const manual = ["payable"]; // 서버는 지급 가능 상태만 수동 지급 완료로 받는다
      return html`<div class="bar"><span class="cnt">${settlements.length}건 · 결제 ${won(sum("grossKrw"))} · 수수료 ${won(sum("feeKrw"))} · 지급액 ${won(sum("netKrw"))}</span>
          ${tab === "payable" ? html`<button type="button" class="btn p" data-payout>지급 요청</button>` : ""}</div>
        <div class="tw"><table class="t"><colgroup><col><col style="width:11%"><col style="width:11%"><col style="width:10%"><col style="width:11%"><col style="width:11%"><col style="width:9%"><col style="width:12%"></colgroup>
        <thead><tr><th>주문</th><th>상품</th><th>결제</th><th>수수료</th><th>지급액</th><th>지급일</th><th>상태</th><th></th></tr></thead>
        <tbody>${settlements.map((s) => html`<tr data-id="${s.id}"><td><b>${s.orderTitle ?? "-"}</b>${s.isTest ? html` <span class="chip">테스트 · 지급 안 함</span>` : ""}<br><span class="cnt">확정 ${dateText(s.confirmedAt)}${s.paidAt ? ` · 지급 ${dateText(s.paidAt)}` : ""}${s.failureReason ? ` · ${s.failureReason}` : ""}</span></td><td>${KIND[s.productType] ?? s.productType}</td><td>${won(s.grossKrw)}</td><td>${won(s.feeKrw)}</td><td><b>${won(s.netKrw)}</b></td><td>${dateText(s.payableAt)}</td><td><span class="chip ${CHIP[s.status] ?? ""}">${NAME[s.status] ?? s.status}</span></td>
          <td>${manual.includes(s.status) ? html`<button type="button" class="btn" data-paid="${s.id}">수동 지급 완료</button>` : raw("")}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const pb = e.target.closest("[data-payout]");
    if (pb) return requestPayouts(pb, draw);
    const b = e.target.closest("[data-paid]");
    const s = b && rows.find((r) => r.id === b.dataset.paid);
    if (!s) return;
    const v = await confirmDialog({
      title: "수동 지급 완료로 기록",
      body: `${esc(s.orderTitle ?? "이 주문")} · ${won(s.netKrw)}<br>지급대행이 아니라 직접 계좌로 보낸 경우에만 눌러 주세요.`,
      fields: [{ key: "note", label: "메모(이체 번호 등, 선택)", type: "textarea" }],
      ok: "지급 완료",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.markSettlementPaid(s.id, v.note?.trim() || undefined);
      toast("지급 완료로 기록했어요");
      draw();
    });
  };
}

async function requestPayouts(btn, redraw) {
  const { provider } = await api.payouts();
  if (provider === "payple") {
    const ok = await confirmDialog({
      title: "페이플로 지급 요청",
      body: "지급 가능한 정산을 선생님별로 모아 페이플 정산지급대행으로 바로 이체해요. 정산 계좌 확인(실명조회)을 마친 선생님만 보내고, 나머지는 건너뛰어요.<br>페이플 이체 가능 잔액이 충분해야 하고, 매일 23:00~01:00에는 이체할 수 없어요. 결과는 '지급 요청 내역'에서 확인해요.",
      ok: "지급",
    });
    if (ok) await sendPayouts(btn, redraw, { scheduleType: "EXPRESS" });
    return;
  }
  const v = await confirmDialog({
    title: "토스로 지급 요청",
    body: "지급 가능한 정산을 선생님별로 모아 토스페이먼츠 지급대행으로 요청해요. 계좌 본인인증을 마친 선생님만 보내고, 나머지는 건너뛰어요.<br>요청 뒤 토스 상점관리자에서 승인해야 실제로 이체돼요(바로 지급은 당일 14:59, 예약 지급은 전날 23:59까지).",
    fields: [
      { key: "scheduleType", label: "방식", type: "select", options: [["SCHEDULED", "예약 지급"], ["EXPRESS", "바로 지급(영업일 08~15시)"]], value: "SCHEDULED" },
      { key: "payoutDate", label: "예약 지급일(예약 지급만)", type: "date", value: seoulTomorrow() },
    ],
    ok: "요청",
  });
  if (!v) return;
  await sendPayouts(btn, redraw, v.scheduleType === "SCHEDULED" ? { scheduleType: "SCHEDULED", payoutDate: v.payoutDate } : { scheduleType: "EXPRESS" });
}

async function sendPayouts(btn, redraw, body) {
  await busy(btn, async () => {
    const r = await api.createPayouts(body);
    const lines = [
      `요청 ${r.payouts.length}건 · ${won(r.payouts.reduce((a, p) => a + p.amountKrw, 0))}`,
      ...r.skipped.map((s) => `건너뜀: ${esc(s.expertName ?? "선생님")} ${won(s.amountKrw)} — ${esc(s.reason)}`),
      ...r.errors.map((x) => `오류: ${esc(x.error)}`),
    ];
    await confirmDialog({ title: "지급 요청 결과", body: lines.join("<br>"), ok: "확인", cancel: "닫기" });
    redraw();
  });
}

function payoutsList(listEl) {
  const draw = () =>
    view(listEl, () => api.payouts(), ({ payouts, available }) => {
      const head = available ? "" : html`<p class="cnt" style="margin-bottom:10px">지급대행이 아직 연결되지 않았어요. 지급대행 계약 뒤 개발 담당이 서버 설정을 마치면 열려요.</p>`;
      if (!payouts.length) return html`${head}${state.empty("지급 요청 내역이 없어요")}`;
      return html`${head}<div class="tw"><table class="t"><colgroup><col><col style="width:13%"><col style="width:14%"><col style="width:10%"><col style="width:16%"><col style="width:12%"></colgroup>
        <thead><tr><th>선생님</th><th>금액</th><th>방식</th><th>정산</th><th>상태</th><th></th></tr></thead>
        <tbody>${payouts.map((p) => {
          const st = PAYOUT[p.status] ?? [p.status, ""];
          const done = ["completed", "failed", "canceled"].includes(p.status);
          return html`<tr><td><b>${p.expertName ?? "-"}</b><br><span class="cnt">요청 ${dateText(p.createdAt)}${p.failureReason ? ` · ${p.failureReason}` : ""}</span></td><td><b>${won(p.amountKrw)}</b></td>
            <td>${p.provider === "payple" ? "페이플" : "토스"} · ${p.scheduleType === "EXPRESS" ? "바로 지급" : `예약 ${p.payoutDate}`}</td><td>${p.settlementCount}건</td><td><span class="chip ${st[1]}">${st[0]}</span></td>
            <td>${done ? raw("") : html`<button type="button" class="btn" data-sync="${p.id}">${p.status === "creating" ? "다시 보내기" : "상태 확인"}</button>`}</td></tr>`;
        })}</tbody></table></div>`;
    });
  draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-sync]");
    if (!b) return;
    await busy(b, async () => {
      const r = await api.syncPayout(b.dataset.sync);
      toast(r.error ? `확인 실패: ${r.error}` : `상태: ${PAYOUT[r.payout.status]?.[0] ?? r.payout.status}`);
      draw();
    });
  };
}
