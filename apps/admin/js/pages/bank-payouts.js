// 자체 정산 지급(2026-12-21 기획서 v1.0) — 회사 계좌에서 선생님 계좌로 직접 이체.
// 지급 묶음 만들기 → 검토 → 승인 → 대량이체 파일 내려받기(기업뱅킹에 올림) → 은행 결과 입력(성공 · 실패 · 모름).
// 자동 송금이 켜져 있으면(정책 bank_auto_transfer_enabled + 송금 업체 연결) 승인하는 즉시 이체하고 결과도 자동으로 들어온다.
// 결과를 모르면 '모름'으로 두고 은행 내역을 확인한 뒤 성공 · 실패를 넣는다. 정책 self_settlement_enabled가 켜져 있어야 묶음을 만든다.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { busy, confirmDialog, esc, html, raw, state, toast, view, won } from "../shared/ui.js";

const ST = {
  pending: ["검토 전", "a"],
  reviewing: ["검토 중", "k"],
  approved: ["승인됨 · 이체 전", "k"],
  processing: ["이체 중(결과 입력 필요)", "k"],
  unknown: ["결과 모름 · 은행 확인 필요", "r"],
  completed: ["완료", "g"],
  failed: ["실패", "r"],
  canceled: ["취소", ""],
};
const INCOME = { business: "사업소득", other: "기타소득" };

function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function bankPayoutsList(listEl) {
  let rows = [];
  let auto = false;
  const draw = () =>
    view(listEl, () => api.bankPayouts(), ({ enabled, fileReady, autoTransfer, transferProvider, payouts }) => {
      rows = payouts;
      auto = autoTransfer === true;
      const warn = !enabled
        ? html`<p class="cnt" style="margin-bottom:10px">자체 정산이 꺼져 있어요(정책 '자체 정산 사용').</p>`
        : !fileReady
          ? html`<p class="cnt" style="margin-bottom:10px">계좌 암호화 키(SETTLEMENT_ACCOUNT_KEY)가 서버에 없어 선생님 계좌 등록 · 파일 내보내기가 막혀 있어요.</p>`
          : "";
      const unknown = payouts.filter((p) => p.status === "unknown").length;
      const approved = payouts.filter((p) => p.status === "approved");
      const bar = html`<div class="bar">        ${enabled ? html`<span class="chip ${auto ? "g" : ""}">${["test", "hyphen-test"].includes(transferProvider) ? "연습용 송금(돈이 나가지 않음) " : "자동 송금 "}${auto ? "켜짐" : transferProvider ? "꺼짐" : "업체 연결 전"}</span>` : ""}
        ${payouts.some((p) => p.transferProvider && ["processing", "unknown"].includes(p.status)) ? html`<button type="button" class="btn" data-sync>송금 결과 확인</button>` : ""}
        ${approved.length && !auto ? html`<button type="button" class="btn" data-export>승인된 ${approved.length}건 대량이체 파일</button>` : ""}<span class="sp"></span><span class="cnt">${payouts.length}건${unknown ? ` · 결과 모름 ${unknown}건` : ""}</span>${enabled ? html`<button type="button" class="btn p" data-create>지급 묶음 만들기</button>` : ""}</div>`;
      if (!payouts.length) return html`${warn}${bar}${state.empty("자체 정산 지급이 없어요")}`;
      return html`${warn}${bar}<div class="tw"><table class="t"><colgroup><col><col style="width:12%"><col style="width:12%"><col style="width:12%"><col style="width:12%"><col style="width:14%"><col style="width:16%"></colgroup>
        <thead><tr><th>선생님 · 계좌</th><th class="num">정산 합</th><th class="num">차감</th><th class="num">원천세</th><th class="num">이체 금액</th><th>상태</th><th></th></tr></thead>
        <tbody>${payouts.map((p) => {
          const st = p.status === "processing" && p.transferProvider ? ["송금 중(결과 자동 반영)", "k"] : ST[p.status] ?? [p.status, ""];
          return html`<tr><td class="wr"><b>${p.expertName ?? "-"}</b> <span class="cnt">실명 ${p.legalName ?? "없음"} · ${p.taxpayerKind === "business" ? "사업자" : INCOME[p.incomeType] ?? "-"}</span><br>
              <span class="cnt" style="white-space:normal">${p.bankCode} ${p.accountMasked} · 예금주 ${p.holderName}${p.holderMatches ? (p.holderVerifiedAt ? " (은행 확인됨)" : "") : " (실명과 다름 · 승인 안 됨)"} · 정산 ${p.settlementCount}건${p.adjustmentCount ? ` · 조정 ${p.adjustmentCount}건` : ""} · ${dateText(p.createdAt)}${p.failureReason ? ` · ${p.failureReason}` : ""}</span></td>
            <td class="num">${won(p.grossKrw)}</td><td class="num">${p.adjustmentKrw ? won(p.adjustmentKrw) : "—"}</td><td class="num">${won(p.withholdingIncomeKrw + p.withholdingLocalKrw)}<br><span class="cnt">소득 ${won(p.withholdingIncomeKrw)} · 지방 ${won(p.withholdingLocalKrw)}</span></td>
            <td class="num"><b>${won(p.amountKrw)}</b></td><td><span class="chip ${st[1]}">${st[0]}</span></td><td>${actions(p)}</td></tr>`;
        })}</tbody></table></div>`;
    });
  const actions = (p) => {
    const b = (a, label) => html`<button type="button" class="btn s" data-act="${a}" data-id="${p.id}">${label}</button>`;
    const log = b("events", "이력");
    if (p.status === "pending") return html`${b("review", "검토 시작")} ${b("cancel", "취소")} ${log}`;
    if (p.status === "reviewing") return html`${b("approve", "승인")} ${b("cancel", "취소")} ${log}`;
    if (p.status === "approved") return html`${auto ? b("send", "송금") : ""} ${b("cancel", "취소")} ${log}`;
    if (p.status === "processing" && p.transferProvider) return log;
    if (p.status === "processing" || p.status === "unknown") return html`${b("result", "결과 입력")} ${log}`;
    return log ?? raw("");
  };
  draw();
  listEl.onclick = async (e) => {
    const c = e.target.closest("[data-create]");
    if (c) {
      const ok = await confirmDialog({
        title: "지급 묶음 만들기",
        body: "지급 가능한 정산과 아직 반영 안 된 차감을 선생님별로 모아 지급을 만들어요. 원천세는 지금 세율로 계산해 고정해요.<br>계좌 · 세무 정보가 없거나 차감 뒤 금액이 0원 이하인 선생님은 건너뛰어요(다음으로 이월).",
        ok: "만들기",
      });
      if (!ok) return;
      await busy(c, async () => {
        const r = await api.createBankPayouts();
        const lines = [
          `만듦 ${r.payouts.length}건 · ${won(r.payouts.reduce((a, p) => a + p.amountKrw, 0))}`,
          ...r.skipped.map((s) => `건너뜀: ${esc(s.expertName ?? "선생님")} ${won(s.amountKrw)} — ${esc(s.reason)}`),
        ];
        await confirmDialog({ title: "지급 묶음 결과", body: lines.join("<br>"), ok: "확인", cancel: "닫기" });
        draw();
      });
      return;
    }
    const sy = e.target.closest("[data-sync]");
    if (sy) {
      await busy(sy, async () => {
        const r = await api.syncBankPayouts();
        toast(r.errors ? `${r.checked}건 중 ${r.errors}건은 확인하지 못했어요` : `${r.checked}건을 확인했어요`);
        draw();
      });
      return;
    }
    const x = e.target.closest("[data-export]");
    if (x) {
      const ids = rows.filter((p) => p.status === "approved").map((p) => p.id);
      const ok = await confirmDialog({
        title: "대량이체 파일 내려받기",
        body: `승인된 ${ids.length}건을 파일로 내보내고 '이체 중'으로 바꿔요. 같은 지급은 다시 내보낼 수 없어요.<br>파일은 은행 대량이체 양식에 맞게 확인한 뒤 기업뱅킹에 올리고, 이체가 끝나면 건마다 결과를 넣어 주세요.`,
        ok: "내려받기",
      });
      if (!ok) return;
      await busy(x, async () => {
        const r = await api.exportBankPayouts(ids);
        download(`lessonlink-payouts-${new Date().toISOString().slice(0, 10)}.csv`, r.csv);
        toast(`${r.count}건 · ${won(r.totalKrw)} 파일을 받았어요`);
        draw();
      });
      return;
    }
    const b = e.target.closest("[data-act]");
    const p = b && rows.find((r) => r.id === b.dataset.id);
    if (!p) return;
    const a = b.dataset.act;
    if (a === "events") {
      const { events } = await api.bankPayoutEvents(p.id);
      await confirmDialog({
        title: "지급 이력",
        body: events.map((ev) => `${dateText(ev.createdAt, true)} · ${esc(ST[ev.from]?.[0] ?? ev.from ?? "생성")} → ${esc(ST[ev.to]?.[0] ?? ev.to)}${ev.reason ? ` · ${esc(ev.reason)}` : ""}`).join("<br>") || "이력이 없어요",
        ok: "확인",
        cancel: "닫기",
      });
      return;
    }
    let body = {};
    if (a === "cancel") {
      const v = await confirmDialog({ title: "지급 취소", body: "묶인 정산과 차감은 다시 지급 대상으로 돌아가요.", fields: [{ key: "reason", label: "사유", type: "textarea", required: true }], ok: "취소하기", danger: true });
      if (!v || !v.reason?.trim()) return;
      body = { reason: v.reason.trim() };
    } else if (a === "approve" || a === "send") {
      const ok = await confirmDialog({
        title: auto ? "승인하고 바로 송금" : "지급 승인",
        body: `${esc(p.expertName ?? "선생님")} · ${won(p.amountKrw)}<br>예금주 ${esc(p.holderName)} / 실명 ${esc(p.legalName ?? "-")} · ${p.bankCode} ${p.accountMasked}<br>계좌 · 금액 · 원천세를 확인했나요?${auto ? "<br><b>누르면 회사 계좌에서 바로 나가고 되돌릴 수 없어요.</b>" : ""}`,
        ok: auto ? "송금하기" : "승인",
      });
      if (!ok) return;
    } else if (a === "result") {
      const opts = p.status === "unknown" ? [["success", "성공(은행 내역 확인함)"], ["failed", "실패"]] : [["success", "성공"], ["failed", "실패"], ["unknown", "모름(응답 없음 · 확인 전)"]];
      const v = await confirmDialog({
        title: "은행 이체 결과",
        body: `${esc(p.expertName ?? "선생님")} · ${won(p.amountKrw)}<br>은행 내역을 보고 넣어 주세요. 확실하지 않으면 '모름'으로 두세요.`,
        fields: [
          { key: "result", label: "결과", type: "select", options: opts, value: opts[0][0] },
          { key: "bankRef", label: "은행 거래 번호(선택)" },
          { key: "note", label: "메모(실패 사유 등)", type: "textarea" },
        ],
        ok: "저장",
      });
      if (!v) return;
      body = { result: v.result, ...(v.bankRef?.trim() ? { bankRef: v.bankRef.trim() } : {}), ...(v.note?.trim() ? { note: v.note.trim() } : {}) };
    }
    await busy(b, async () => {
      await api.bankPayoutAction(p.id, a, body);
      toast("저장했어요");
      draw();
    });
  };
}

export function taxRulesList(listEl) {
  const draw = () =>
    view(listEl, () => api.taxRules(), ({ rules }) => html`<div class="bar"><span class="cnt" style="white-space:normal">원천징수 세율. 지급을 만드는 날의 세율이 붙어요. 사업소득은 2027년 1월 1일 지급분부터 2% + 0.2%예요(소득세법 개정).</span><span class="sp"></span>
        <button type="button" class="btn p" data-new>세율 바꾸기</button></div>
      <div class="tw"><table class="t"><thead><tr><th>소득 구분</th><th class="num">소득세</th><th class="num">지방소득세</th><th>적용</th><th>메모</th></tr></thead>
      <tbody>${rules.map((r) => html`<tr><td>${INCOME[r.incomeType] ?? r.incomeType}</td><td class="num">${(r.incomeRateBp / 100).toFixed(2)}%</td><td class="num">${(r.localRateBp / 100).toFixed(2)}%</td>
        <td>${dateText(r.effectiveFrom)} ~ ${r.effectiveTo ? dateText(r.effectiveTo) : ""} ${new Date(r.effectiveFrom) > new Date() ? html`<span class="chip a">예정</span>` : !r.effectiveTo || new Date(r.effectiveTo) > new Date() ? html`<span class="chip g">적용 중</span>` : ""}</td><td class="wr">${r.note ?? ""}</td></tr>`)}</tbody></table></div>`);
  draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-new]");
    if (!b) return;
    // 적어 둔 세율(지금 적용 중인 사업소득)을 기본값으로 보여 준다
    const { rules } = await api.taxRules();
    const current = (type) => rules.find((r) => r.incomeType === type && new Date(r.effectiveFrom) <= new Date() && (!r.effectiveTo || new Date(r.effectiveTo) > new Date()));
    const now = current("business");
    const v = await confirmDialog({
      title: "원천징수 세율 바꾸기",
      fields: [
        { key: "incomeType", label: "소득 구분", type: "select", options: [["business", "사업소득"], ["other", "기타소득"]], value: "business" },
        { key: "incomeRate", label: "소득세(%)", required: true, value: String((now?.incomeRateBp ?? 200) / 100) },
        { key: "localRate", label: "지방소득세(%)", required: true, value: String((now?.localRateBp ?? 20) / 100) },
        { key: "note", label: "메모(근거)", type: "textarea" },
      ],
      ok: "다음",
      validate: (x) => ([x.incomeRate, x.localRate].every((s) => /^\d+(\.\d+)?$/.test(String(s).trim())) ? null : "세율을 숫자로 넣어 주세요."),
    });
    if (!v) return;
    const bp = (s) => Math.round(Number(s) * 100);
    // 저장 전에 지금 값과 새 값을 나란히 보여 준다. 0%는 따로 한 번 더 알린다
    const rateText = (r) => (r ? `소득세 ${r.incomeRateBp / 100}% · 지방소득세 ${r.localRateBp / 100}%` : "없음");
    const next = { incomeRateBp: bp(v.incomeRate), localRateBp: bp(v.localRate) };
    const zero = next.incomeRateBp === 0 || next.localRateBp === 0;
    const sure = await confirmDialog({
      title: "이대로 바꿀까요?",
      body: `${INCOME[v.incomeType]} · 지금 ${rateText(current(v.incomeType))} → 새 값 ${rateText(next)} · 지금부터 만드는 지급에 적용돼요.${zero ? " 0%인 세율이 있어요. 맞는지 꼭 확인해 주세요." : ""}`,
      ok: zero ? "0%로 적용" : "지금부터 적용",
      danger: zero,
    });
    if (!sure) return;
    await busy(b, async () => {
      await api.createTaxRule({ incomeType: v.incomeType, ...next, ...(zero ? { confirmZero: true } : {}), ...(v.note?.trim() ? { note: v.note.trim() } : {}) });
      toast("적용했어요");
      draw();
    });
  };
}
