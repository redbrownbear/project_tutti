// 정산(어드민 v8) — 정산 묶음(확정된 달) · 선생님별 명세 · 건별 정산과 지급대행 요청(지금은 페이플, 서버 설정에 따라 토스).
// 지급 가능 정산은 '지급 요청'으로 선생님별로 묶어 보낸다. 페이플은 바로 이체, 토스는 상점관리자 승인 뒤 이체.
// 지급대행 계약 전 · 예외 상황에는 직접 이체 뒤 '수동 지급 완료'로 기록할 수 있다.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { bankPayoutsList } from "./bank-payouts.js";
import { payoutChecksList } from "./payout-checks.js";
import { settlementDocsList } from "./settlement-docs.js";
import { BIZ, KIND, SETTLEMENT_STATUS } from "../labels.js";
import { busy, confirmDialog, esc, html, raw, state, toast, view, won } from "../shared/ui.js";
import { fillCounts, link, mini, onFilter, onTabs, select, tabsHtml, WEEKDAY } from "./kit.js";
import { openPanel } from "./panel.js";

const TABS = [["batches", "정산 묶음"], ["experts", "선생님별 명세"], ["items", "건별 정산 · 지급"], ["payouts", "지급 요청 내역"], ["checks", "본인 · 계좌 확인"], ["bank", "자체 정산 지급"], ["docs", "정산 서류"]];
/** 세금 신고 · 원천징수 세율은 「세무 자료」로 옮겼다(예전 주소는 그쪽으로 보낸다) */
const MOVED = { taxreport: "report", tax: "rules" };
const ITEMS = ["payable", "processing", "pending", "paid", "held", "failed", "cancelled", "adjusted"];
const CHIP = { payable: "a", processing: "k", pending: "", paid: "g", adjusted: "r", held: "k", failed: "r", cancelled: "" };
const NAME = SETTLEMENT_STATUS;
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
  const moved = MOVED[query.tab] ?? MOVED[query.status];
  if (moved) return location.replace(link("/tax", { tab: moved }));
  // 예전 주소(?status=payable · ?status=bank)도 받는다
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : ITEMS.includes(query.status) ? "items" : TABS.some(([k]) => k === query.status) ? query.status : "batches";
  const status = ITEMS.includes(query.status) ? query.status : "payable";
  el.innerHTML = String(html`${tabsHtml(TABS, tab)}<div id="list"></div>`);
  el.querySelector(".tabs").insertAdjacentHTML("beforeend", `<span class="tr"><a class="btn" href="#/policies?tab=정산" data-cycle>정산 주기 설정</a></span>`);
  onTabs(el, (k) => (location.hash = link("/settlements", { tab: k === "batches" ? "" : k })));
  const listEl = el.querySelector("#list");
  if (tab === "batches") return batchList(listEl, query.month);
  if (tab === "experts") return expertList(listEl, query);
  if (tab === "payouts") return payoutsList(listEl);
  if (tab === "bank") return bankPayoutsList(listEl);
  if (tab === "checks") return payoutChecksList(listEl);
  if (tab === "docs") return settlementDocsList(listEl);
  return itemList(listEl, status);
}

const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
/** 묶음 이름 → 대상 기간의 첫날 · 끝날(YYYY-MM-DD). 달 정산은 YYYY-MM, 주 정산은 그 주 첫날 YYYY-MM-DD가 이름이다 */
function batchDays(key) {
  if (key.length === 7) {
    const [y, m] = key.split("-").map(Number);
    return [`${key}-01`, `${key}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`];
  }
  return [key, new Date(Date.parse(`${key}T00:00:00Z`) + 6 * 86400_000).toISOString().slice(0, 10)];
}
const thisYear = () => today().slice(0, 4);
/** 「12.01~12.31」. 올해가 아니면 앞에 해를 붙인다 */
const batchRange = (key) => (key.startsWith(thisYear()) ? "" : `${key.slice(0, 4)}.`) + batchDays(key).map((d) => d.slice(5).replace("-", ".")).join("~");
/** 대상 기간이 아직 안 끝난 묶음 */
const isOpen = (key) => batchDays(key)[1] >= today();
/** 지금 정산 주기를 짧게(값은 정책에서 읽는다) */
const cycleText = (c) =>
  c?.kind === "weekly"
    ? `정산 주 설정 · ${WEEKDAY[c.weekStart]}~${WEEKDAY[((c.weekStart + 5) % 7) + 1]} · ${WEEKDAY[c.payWeekday]}요일 지급`
    : `정산 달 설정 · 1일~말일 · ${c?.payDay ? `다음 달 ${c.payDay}일 지급` : "지급일 정하지 않음"}`;
/** 묶음의 단계: 집계(지급 전) → 지급 중 → 지급 완료. 정산 하나하나의 상태에서 읽는다 */
const stepOf = (b) => (b.paid === b.count ? 2 : b.processing || b.paid ? 1 : 0);
const STEPS = [["집계", "a"], ["지급 중", "k"], ["지급 완료", "g"]];
const stepChip = (b) => (isOpen(b.month) && !stepOf(b) ? html`<span class="chip">진행 중</span>` : html`<span class="chip ${STEPS[stepOf(b)][1]}">${STEPS[stepOf(b)][0]}</span>`);
const minus = (n) => (n ? `−${won(n)}` : won(0));

async function batchList(el, month) {
  let rows = [];
  const draw = () =>
    view(el, () => api.settlementBatches(), ({ batches, cycle }) => {
      rows = batches;
      const root = el.parentElement;
      fillCounts(root, { batches: rows.length });
      root.querySelector("[data-cycle]").textContent = cycleText(cycle);
      if (!rows.length) return state.empty("확정된 정산이 없어요");
      return html`<div class="tw"><table class="t"><colgroup><col><col style="width:84px"><col style="width:76px"><col style="width:12%"><col style="width:11%"><col style="width:10%"><col style="width:10%"><col style="width:13%"><col style="width:112px"><col style="width:96px"></colgroup>
        <thead><tr><th>${cycle?.kind === "weekly" ? "정산 주" : "정산 달"}</th><th class="num">선생님</th><th class="num">건수</th><th class="num">결제액 합</th><th class="num">수수료 합</th><th class="num">추천 보상</th><th class="num">환불 차감</th><th class="num">정산액</th><th>지급일</th><th>상태</th></tr></thead>
        <tbody>${rows.map((b) => html`<tr data-id="${b.month}"><td><b>${batchRange(b.month)}</b></td><td class="num">${b.experts}명</td><td class="num">${b.count}건</td><td class="num">${won(b.grossKrw)}</td><td class="num">${won(b.feeKrw)}</td><td class="num">${won(b.rewardKrw)}</td><td class="num">${minus(b.adjustedKrw)}</td><td class="num"><b>${won(b.netKrw)}</b>${b.held ? html`<br><small>보류 ${b.held}건</small>` : ""}</td><td>${b.payAt ? dateText(b.payAt) : "정하지 않음"}</td><td>${stepChip(b)}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  el.onclick = (e) => {
    const b = rows.find((r) => r.month === e.target.closest("tr[data-id]")?.dataset.id);
    if (b) openBatch(b);
  };
  const b = rows.find((r) => r.month === month);
  if (b) openBatch(b);
}

async function openBatch(b) {
  const p = openPanel();
  const at = stepOf(b);
  await view(p, () => api.settlementBatch(b.month), (d) => html`<div class="ph"><div><small>정산 묶음</small><h2>정산 ${batchRange(b.month)}${stepChip(b)}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb"><div class="steps">${STEPS.map(([n], i) => html`<span class="${i < at ? "done" : i === at ? "now" : ""}">${i + 1}. ${n}</span>`)}</div>
      ${isOpen(b.month) ? html`<p class="note"><b>기간이 진행 중인 묶음이에요.</b> ${batchDays(b.month)[1]}이 지나야 금액이 정해져요.</p>` : ""}
      <div class="sec"><h4>묶음 합계</h4><dl class="kv"><dt>대상 기간</dt><dd>${batchDays(b.month).join(" ~ ")} <small>확정 · 완료분</small></dd><dt>대상</dt><dd>선생님 ${b.experts}명 · ${b.count}건</dd><dt>결제액 합</dt><dd>${won(b.grossKrw)}</dd><dt>수수료</dt><dd>− ${won(b.feeKrw)}</dd><dt>추천 보상</dt><dd>${b.rewardKrw ? html`${won(b.rewardKrw)} <small>수수료 안에서 추천한 선생님에게</small>` : "없음"}</dd>
        <dt>환불 차감</dt><dd>${b.adjustedKrw ? `− ${won(b.adjustedKrw)} (지급 뒤 환불)` : "없음"}</dd><dt>보류</dt><dd>${b.held ? `${b.held}건` : "없음"}</dd><dt>정산액</dt><dd><b>${won(b.netKrw)}</b> <small>세금은 지급할 때 계산</small></dd><dt>지급일</dt><dd>${b.payAt ? dateText(b.payAt) : "정하지 않음"}</dd></dl></div>
      <div class="sec"><h4>상품별 구성</h4><dl class="kv">${d.kinds.map((k) => html`<dt>${KIND[k.kind] ?? k.kind}</dt><dd>${k.count}건 · 결제 ${won(k.grossKrw)} · 수수료 ${won(k.feeKrw)}</dd>`)}</dl></div>
      <div class="sec"><h4>선생님별 명세</h4>${mini(["선생님", ["건수", "num"], ["환불 차감", "num"], ["정산액", "num"], "상태"], d.experts.map((x) => html`<tr data-href="#/users?tab=experts&q=${x.id}"><td><b>${x.displayName ?? "-"}</b> <small>${BIZ[x.businessType] ?? "계좌 없음"}</small></td><td class="num">${x.count}건</td><td class="num">${x.adjustedKrw ? minus(x.adjustedKrw) : "—"}</td><td class="num">${won(x.netKrw)}</td><td>${expertState(x)}</td></tr>`))}</div></div>
    <div class="pf"><button type="button" class="btn" data-items>건별 정산 · 지급으로 가기</button></div>`);
  p.querySelector("[data-items]")?.addEventListener("click", () => (location.hash = "#/settlements?tab=items"));
}
const expertState = (x) => (x.held ? html`<span class="chip r">보류</span>` : x.paid === x.count ? html`<span class="chip g">지급 완료</span>` : html`<span class="chip a">집계</span>`);

async function expertList(el, { month, q = "", held = "" }) {
  let batches;
  try {
    let cycle;
    ({ batches, cycle } = await api.settlementBatches());
    fillCounts(el.parentElement, { batches: batches.length });
    el.parentElement.querySelector("[data-cycle]").textContent = cycleText(cycle);
  } catch (e) {
    return void (el.innerHTML = String(state.error(e)));
  }
  if (!batches.length) return void (el.innerHTML = String(state.empty("확정된 정산이 없어요")));
  const cur = batches.find((b) => b.month === month) ?? batches[0];
  el.innerHTML = String(html`<form class="bar" id="f"><input class="in q" name="q" value="${q}" placeholder="선생님 검색" aria-label="선생님 검색">${select("month", "정산 묶음", batches.map((b) => [b.month, `정산 묶음 ${batchRange(b.month)} (${isOpen(b.month) && !stepOf(b) ? "진행 중" : STEPS[stepOf(b)][0]})`]), cur.month)}${select("held", "보류 여부", [["", "보류 여부 전체"], ["1", "보류"], ["0", "정상"]], held)}<span class="sp"></span><span class="cnt" id="n"></span></form><div id="rows"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/settlements", { tab: "experts", ...v })));
  const box = el.querySelector("#rows");
  await view(box, () => api.settlementBatch(cur.month), (d) => {
    const experts = d.experts.filter((x) => (!q || (x.displayName ?? "").includes(q)) && (!held || Boolean(x.held) === (held === "1")));
    el.querySelector("#n").textContent = `${experts.length}명`;
    if (!experts.length) return state.empty("조건에 맞는 선생님이 없어요");
    return html`<div class="tw"><table class="t"><colgroup><col><col style="width:90px"><col style="width:130px"><col style="width:120px"><col style="width:120px"><col style="width:130px"><col style="width:100px"></colgroup>
    <thead><tr><th>선생님</th><th class="num">건수</th><th class="num">결제액</th><th class="num">수수료</th><th class="num">환불 차감</th><th class="num">정산액</th><th>상태</th></tr></thead>
    <tbody>${experts.map((x) => html`<tr data-id="${x.id}"><td><b>${x.displayName ?? "-"}</b> <small>${BIZ[x.businessType] ?? "계좌 없음"}</small></td><td class="num">${x.count}건</td><td class="num">${won(x.grossKrw)}</td><td class="num">${won(x.feeKrw)}</td><td class="num">${minus(x.adjustedKrw)}</td><td class="num"><b>${won(x.netKrw)}</b></td><td>${expertState(x)}</td></tr>`)}</tbody></table></div>`;
  });
  box.onclick = (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) location.hash = `#/users?tab=experts&q=${tr.dataset.id}`;
  };
}

async function itemList(el, tab) {
  el.innerHTML = String(html`<form class="bar" id="f"><input type="hidden" name="tab" value="items">${select("status", "상태", ITEMS.map((k) => [k, NAME[k]]), tab)}</form><div id="rows"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/settlements", v)));
  const listEl = el.querySelector("#rows");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.settlements(tab), ({ settlements }) => {
      rows = settlements;
      if (!settlements.length) return state.empty(`${NAME[tab]} 정산이 없어요`);
      const sum = (k) => settlements.reduce((a, s) => a + Number(s[k] ?? 0), 0);
      const manual = ["payable"]; // 서버는 지급 가능 상태만 수동 지급 완료로 받는다
      return html`<div class="bar"><span class="cnt">${settlements.length}건 · 결제 ${won(sum("grossKrw"))} · 수수료 ${won(sum("feeKrw"))} · 지급액 ${won(sum("netKrw"))}</span>
          ${tab === "payable" ? html`<button type="button" class="btn p" data-payout>지급 요청</button>` : ""}</div>
        <div class="tw"><table class="t"><colgroup><col><col style="width:110px"><col style="width:84px"><col style="width:100px"><col style="width:96px"><col style="width:104px"><col style="width:104px"><col style="width:100px"><col style="width:156px"></colgroup>
        <thead><tr><th>주문</th><th>선생님</th><th>상품</th><th class="num">결제</th><th class="num">수수료</th><th class="num">정산액</th><th>지급일</th><th>상태</th><th></th></tr></thead>
        <tbody>${settlements.map((s) => html`<tr><td class="wr"><b>${s.orderTitle ?? "-"}</b>${s.isTest ? html` <span class="chip">테스트 · 지급 안 함</span>` : ""}<br><span class="cnt">확정 ${dateText(s.confirmedAt)}${s.paidAt ? ` · 지급 ${dateText(s.paidAt)}` : ""}${s.failureReason ? ` · ${s.failureReason}` : ""}</span></td><td>${s.expertName ?? "-"}</td><td>${KIND[s.productType] ?? s.productType}</td><td class="num">${won(s.grossKrw)}</td><td class="num">${won(s.feeKrw)}</td><td class="num"><b>${won(s.netKrw)}</b></td><td>${dateText(s.payableAt)}</td><td><span class="chip ${CHIP[s.status] ?? ""}">${NAME[s.status] ?? s.status}</span></td>
          <td>${manual.includes(s.status) ? html`<button type="button" class="btn s" data-paid="${s.id}">수동 지급 완료</button>` : raw("")}</td></tr>`)}</tbody></table></div>`;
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
