// 선생님 공개 설정(이름 가리기 신청) — 선생님 마이페이지(pro)가 쓴다.
// 가입 · 수정 칸은 ob-form.js(웹 v16)로 옮겼다. 값 검사는 서버가 다시 한다(experts/profileFields.ts).
import { api } from "../api.js";
import { pop, popClose, popHead } from "./tv16.js";
import { t as tr } from "../shared/i18n.js";
import { busy, html, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";

const ANON_REASONS = [["dual_job", tr("profile_v14.037")], ["org_rule", tr("profile_v14.038")], ["safety", tr("profile_v14.039")], ["other", tr("profile_v14.040")]];

/** 이름 가리기(웹 시안 v16): 공개 설정 칸에 상태 한 줄 + 버튼. 신청은 팝업(사유 · 자세한 사유 10~300자 · 증빙 선택 · 동의) → 심사 중 → 승인/반려 */
export function renderAnonymity(el) {
  if (!el) return;
  const draw = () =>
    view(el, () => api.anonymity(), ({ anonymity: a }) => {
      if (a.status === "pending")
        return html`<div class="trow"><span><b>${tr("an.pending")} <span class="st y">${tr("ps.reviewing")}</span></b><small>${tr("profile_v14.090", { requested: dateNote(a.requestedAt), maskedName: a.maskedName ?? tr("profile_v14.088") })} ${tr("an.until")}</small></span><button type="button" class="b sm" data-anon-cancel>${tr("profile_v14.091")}</button></div>`;
      if (a.status === "approved")
        return html`<div class="trow"><span><b>${tr("an.on")} <span class="st g">${tr("an.approved")}</span></b><small>${tr("profile_v14.093", { maskedName: a.maskedName ?? "" })} · ${tr("an.keep")}</small></span><button type="button" class="b sm" data-anon-cancel>${tr("an.back")}</button></div>`;
      if (a.status === "rejected" || a.status === "revoked")
        return html`<div class="trow"><span><b>${tr("an.real")} <span class="st r">${a.status === "revoked" ? tr("profile_v14.095") : tr("an.rejected")}</span></b><small>${a.reviewNote ? `${tr("an.reason_was", { note: a.reviewNote })} · ` : ""}${tr("profile_v14.097")}</small></span><button type="button" class="b sm" data-anon-open>${tr("an.again")}</button></div>`;
      return html`<div class="trow"><span><b>${tr("an.real")}</b><small>${tr("an.real_sub")}</small></span><button type="button" class="b sm" data-anon-open>${tr("profile_v14.105")}</button></div>`;
    });
  const openForm = () => {
    const box = pop(String(html`${popHead(tr("profile_v14.105"))}<div class="bd"><p class="nt" style="margin-top:0">${tr("profile_v14.098")}</p>
      <span class="lb">${tr("an.reason")} <em class="rq">${tr("ps.required")}</em></span>${ANON_REASONS.map(([k, n], i) => html`<button type="button" class="rd${i === 0 ? " on" : ""}" data-anr="${k}"><i></i>${n}</button>`)}
      <label class="lb" for="anonDetail">${tr("an.detail")} <em class="rq">${tr("an.detail_req")}</em></label><textarea class="inp" id="anonDetail" style="width:100%" rows="4" maxlength="300" placeholder="${tr("an.detail_ph")}"></textarea><small class="note" id="anonCnt" style="display:block;text-align:right;font-size:12px">0 / 300</small>
      <label class="lb" for="anonFile">${tr("an.file")} <small class="note" style="font-weight:400">${tr("an.file_sub")}</small></label><input type="file" id="anonFile" accept="application/pdf,image/*">
      <label class="w15ok"><input type="checkbox" id="anonAgree"><span>${tr("an.agree")}</span></label><p class="er" id="anonErr"></p></div>
      <div class="ft"><button type="button" class="b" data-opx>${tr("common.cancel")}</button><button type="button" class="b dk" data-anon-send disabled>${tr("an.submit")}</button></div>`));
    const send = box.querySelector("[data-anon-send]");
    const sync = () => {
      const n = box.querySelector("#anonDetail").value.trim().length;
      box.querySelector("#anonCnt").textContent = `${box.querySelector("#anonDetail").value.length} / 300`;
      send.disabled = !(n >= 10 && box.querySelector("#anonAgree").checked);
    };
    let reason = ANON_REASONS[0][0];
    box.addEventListener("click", (e) => {
      const r = e.target.closest("[data-anr]");
      if (!r) return;
      reason = r.dataset.anr;
      box.querySelectorAll("[data-anr]").forEach((x) => x.classList.toggle("on", x === r));
    });
    box.addEventListener("input", sync);
    box.addEventListener("change", sync);
    send.addEventListener("click", async () => {
      send.disabled = true;
      try {
        const f = box.querySelector("#anonFile").files?.[0];
        const fileId = f ? await uploadOne(f, undefined, undefined, "verification") : null;
        await api.requestAnonymity({ reason, detail: box.querySelector("#anonDetail").value.trim(), agree: true, ...(fileId ? { fileId } : {}) });
        popClose();
        toast(tr("profile_v14.109"));
        draw();
      } catch (err) {
        box.querySelector("#anonErr").textContent = err?.message ?? tr("common.failed");
        send.disabled = false;
      }
    });
  };
  el.addEventListener("click", (e) => {
    const cancel = e.target.closest("[data-anon-cancel]");
    if (cancel)
      return busy(cancel, async () => {
        await api.cancelAnonymity();
        toast(tr("profile_v14.106"));
        draw();
      });
    if (e.target.closest("[data-anon-open]")) openForm();
  });
  draw();
}

const dateNote = (iso) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" }) : "");