// 정산 서류 — 선생님이 올린 사업자등록증 · 통장 사본을 열어 보고 확인 · 반려한다(2026-12-27).
// 사업자등록증은 선생님이 적은 사업자등록번호 · 상호 · 대표자와, 통장 사본은 예금주와 견줘 본다.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { busy, confirmDialog, html, raw, state, toast, view } from "../shared/ui.js";

const TYPE = { business_registration: "사업자등록증", bankbook: "통장 사본" };
const STATUS = [["pending", "확인 대기"], ["verified", "확인함"], ["rejected", "반려"]];
const CHIP = { pending: "a", verified: "g", rejected: "r" };
const bizNo = (n) => (n ? `${n.slice(0, 3)}-${n.slice(3, 5)}-${n.slice(5)}` : "");

export function settlementDocsList(listEl) {
  let status = "pending";
  const draw = () =>
    view(listEl, () => api.settlementDocuments(status), ({ documents }) => html`<div class="bar"><select class="sel" data-status aria-label="상태">${STATUS.map(([k, l]) => html`<option value="${k}"${k === status ? raw(" selected") : ""}>${l}</option>`)}</select><span class="sp"></span>
        <span class="cnt">${documents.length}건 · 개인은 통장 사본, 사업자는 사업자등록증과 통장 사본을 올려요. 꼭 받아야 지급할지는 정책에서 정해요.</span></div>
      ${documents.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:18%"><col style="width:120px"><col><col style="width:120px"><col style="width:100px"><col style="width:220px"></colgroup><thead><tr><th>선생님</th><th>서류</th><th>견줘 볼 내용</th><th>올린 날</th><th>상태</th><th></th></tr></thead>
            <tbody>${documents.map((d) => html`<tr><td><b>${d.expertName ?? "-"}</b> <span class="chip">${d.taxpayerKind === "business" ? "사업자" : "개인"}</span></td><td>${TYPE[d.type] ?? d.type}</td>
              <td style="white-space:normal">${d.type === "business_registration" ? html`${bizNo(d.bizNumber) || "번호 없음"} · ${d.bizName ?? "상호 없음"} · 대표자 ${d.bizOwner ?? "없음"}` : html`예금주 ${d.holderName ?? "계좌 없음"}`}${d.reviewNote ? html`<br><span class="cnt">사유: ${d.reviewNote}</span>` : ""}</td>
              <td>${dateText(d.createdAt)}</td><td><span class="chip ${CHIP[d.status]}">${STATUS.find(([k]) => k === d.status)?.[1] ?? d.status}</span></td>
              <td><button type="button" class="btn s" data-file="${d.id}">열어 보기</button>${d.status === "pending" ? html` <button type="button" class="btn s p" data-ok="${d.id}">확인</button> <button type="button" class="btn s d" data-no="${d.id}">반려</button>` : ""}</td></tr>`)}</tbody></table></div>`
        : state.empty("올라온 정산 서류가 없어요")}`);
  draw();
  listEl.onchange = (e) => {
    if (!e.target.matches("[data-status]")) return;
    status = e.target.value;
    draw();
  };
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-file],[data-ok],[data-no]");
    if (!b) return;
    if (b.dataset.file) return busy(b, async () => window.open((await api.settlementDocumentFile(b.dataset.file)).url, "_blank", "noopener"));
    if (b.dataset.ok) return busy(b, async () => (await api.verifySettlementDocument(b.dataset.ok), toast("서류를 확인했어요"), draw()));
    const v = await confirmDialog({ title: "서류 반려", body: "사유는 선생님에게 알림으로 가요.", fields: [{ key: "reason", label: "사유", type: "textarea", required: true }], ok: "반려", danger: true });
    if (v) await busy(b, async () => (await api.rejectSettlementDocument(b.dataset.no, v.reason), toast("반려했어요"), draw()));
  };
}
