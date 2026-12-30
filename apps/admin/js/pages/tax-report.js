// 세금 신고 — 한 달 동안 지급을 마친 자체 정산의 원천세 합계와 선생님별 명세, 신고용 엑셀(CSV), 신고 완료 표시.
// 화면에는 주민등록번호를 가려서 보여 주고, 원문은 사유를 적고 내려받는 파일에만 들어간다(서버가 감사 기록을 남긴다).
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { busy, confirmDialog, html, raw, state, toast, view, won } from "../shared/ui.js";

const INCOME = { business: "사업소득", other: "기타소득" };
const FILING = {
  withholding: ["원천세 신고 · 납부", "홈택스 › 세금신고 › 원천세 신고에 아래 합계의 인원 · 지급액 · 소득세를 넣고, 소득세를 내요."],
  local: ["지방소득세 신고 · 납부", "위택스 › 지방소득세 › 특별징수 신고에 아래 합계의 지방소득세를 넣고 내요."],
  statement: ["간이지급명세서 제출", "홈택스 › 지급명세 · 자료 · 공익법인 › 일용 · 간이지급명세서 › 직접작성 제출에서 '거주자의 사업소득'을 고르고, 내려받은 엑셀의 선생님별 내용을 넣어요."],
};

/** 한국 시간 기준 n달 전 YYYY-MM */
function monthBack(n) {
  const d = new Date(Date.now() + 9 * 3600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)).toISOString().slice(0, 7);
}

export function taxReportPage(listEl) {
  let month = monthBack(1); // 이번 달에 신고할 것은 지난달 지급분
  const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const draw = () =>
    view(listEl, () => api.taxReport(month), ({ report: r }) => {
      const warn = [
        r.missingRrn ? `신고 정보가 없는 선생님 ${r.missingRrn}명 · ${r.missingRrnExperts.map((x) => x.name ?? "이름 없음").join(", ")}` : "",
        r.totals.length && !r.businessCode ? "업종코드가 정해지지 않았어요(정책)" : "",
      ].filter(Boolean);
      const taxed = r.rows.some((x) => x.withheld);
      return html`<div class="bar"><select class="sel" data-month aria-label="지급한 달">${Array.from({ length: 13 }, (_, i) => monthBack(i)).map((m) => html`<option value="${m}"${m === month ? raw(" selected") : ""}>${m.replace("-", "년 ")}월 지급분</option>`)}</select>
          <span class="cnt">지급을 마친 날 기준</span><span class="sp"></span>
          ${taxed ? html`<button type="button" class="btn p" data-dl>신고용 엑셀 내려받기</button>` : ""}</div>
        ${warn.length ? html`<p class="cnt" style="margin-bottom:10px">${warn.join(" · ")}</p>` : ""}
        <div class="tw" style="margin-bottom:12px"><table class="t"><thead><tr><th>신고</th><th style="width:170px">기한</th><th style="width:180px">상태</th><th style="width:170px"></th></tr></thead>
          <tbody>${r.filings.map((f) => {
            const late = !f.filedAt && taxed && f.dueDate < today();
            return html`<tr><td class="wr"><b>${FILING[f.kind][0]}</b><br><span class="cnt" style="white-space:normal">${FILING[f.kind][1]}</span></td><td>${f.dueDate}<br><span class="cnt">휴일이면 다음 평일</span></td>
              <td>${f.filedAt ? html`<span class="chip g">완료</span> <span class="cnt">${dateText(f.filedAt)}${f.note ? ` · ${f.note}` : ""}</span>` : taxed ? html`<span class="chip ${late ? "r" : "a"}">${late ? "기한 지남" : "할 일"}</span>` : html`<span class="chip">신고할 지급 없음</span>`}</td>
              <td>${f.filedAt ? html`<button type="button" class="btn s" data-undo="${f.kind}">완료 취소</button>` : taxed ? html`<button type="button" class="btn s" data-done="${f.kind}">신고 완료로 표시</button>` : ""}</td></tr>`;
          })}</tbody></table></div>
        ${r.totals.length ? html`<div class="tw" style="margin-bottom:12px"><table class="t"><thead><tr><th>소득 구분</th><th class="num">인원</th><th class="num">지급액</th><th class="num">소득세</th><th class="num">지방소득세</th></tr></thead>
          <tbody>${r.totals.map((t) => html`<tr><td>${INCOME[t.incomeType]}</td><td class="num">${t.people}명</td><td class="num">${won(t.paidKrw)}</td><td class="num"><b>${won(t.incomeTaxKrw)}</b></td><td class="num"><b>${won(t.localTaxKrw)}</b></td></tr>`)}</tbody></table></div>` : ""}
        ${r.rows.length ? html`<div class="tw"><table class="t"><thead><tr><th>선생님</th><th>등록번호</th><th class="num">지급액</th><th class="num">소득세</th><th class="num">지방소득세</th><th class="num">실지급액</th></tr></thead>
          <tbody>${r.rows.map((x) => html`<tr><td><b>${x.legalName ?? x.expertName ?? "-"}</b><br><span class="cnt">${x.taxpayerKind === "business" ? "사업자" : INCOME[x.incomeType]}${x.withheld ? "" : " · 원천징수 안 함"} · 지급 ${x.payoutCount}건</span></td>
            <td>${x.taxpayerKind === "business" ? x.bizNumber ?? "-" : x.rrnMasked ?? html`<span class="chip r">없음</span>`}</td><td class="num">${won(x.paidKrw)}</td><td class="num">${won(x.incomeTaxKrw)}</td><td class="num">${won(x.localTaxKrw)}</td><td class="num"><b>${won(x.netKrw)}</b></td></tr>`)}</tbody></table></div>` : state.empty("이 달에 지급을 마친 정산이 없어요")}`;
    });
  draw();
  listEl.onchange = (e) => {
    if (!e.target.matches("[data-month]")) return;
    month = e.target.value;
    draw();
  };
  listEl.onclick = async (e) => {
    const dl = e.target.closest("[data-dl]");
    if (dl) {
      const v = await confirmDialog({
        title: "신고용 엑셀 내려받기",
        body: "주민등록번호 전체가 들어 있어요. 누가 언제 왜 받았는지 기록이 남아요.<br>신고를 마치면 PC에서 파일을 지워 주세요.",
        fields: [{ key: "reason", label: "받는 이유", required: true, value: `${month} 지급분 세금 신고` }],
        ok: "내려받기",
      });
      if (!v) return;
      await busy(dl, async () => {
        const r = await api.exportTaxReport(month, v.reason);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
        a.download = `lessonlink-tax-${month}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        toast(r.missingRrn ? `${r.count}명 중 ${r.missingRrn}명은 등록번호가 없어요` : `${r.count}명 자료를 받았어요`);
      });
      return;
    }
    const b = e.target.closest("[data-done], [data-undo]");
    if (!b) return;
    const kind = b.dataset.done ?? b.dataset.undo;
    const filed = !!b.dataset.done;
    const v = await confirmDialog(
      filed
        ? { title: `${FILING[kind][0]} 완료`, body: `${month} 지급분 신고를 마쳤나요?`, fields: [{ key: "note", label: "접수번호 · 메모(선택)" }], ok: "완료로 표시" }
        : { title: "완료 취소", body: "다시 '할 일'로 돌려요.", ok: "되돌리기" },
    );
    if (!v) return;
    await busy(b, async () => {
      await api.setTaxFiling(month, kind, { filed, ...(v.note?.trim() ? { note: v.note.trim() } : {}) });
      toast("저장했어요");
      draw();
    });
  };
}
