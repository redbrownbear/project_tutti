// 선생님 공개 설정(이름 가리기 신청) — 선생님 마이페이지(pro)가 쓴다.
// 가입 · 수정 칸은 ob-form.js(웹 v16)로 옮겼다. 값 검사는 서버가 다시 한다(experts/profileFields.ts).
import { api } from "../api.js";
import { t as tr } from "../shared/i18n.js";
import { busy, html, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";

const ANON_REASONS = [["dual_job", tr("profile_v14.037")], ["org_rule", tr("profile_v14.038")], ["safety", tr("profile_v14.039")], ["other", tr("profile_v14.040")]];

/** 이름 가리기(웹 시안 v16): 공개 설정 칸에 상태 한 줄 + 버튼. 신청은 팝업(사유 · 자세한 사유 10~300자 · 증빙 선택 · 동의) → 심사 중 → 승인/반려 */
export function renderAnonymity(el, { name = "", photoId = null } = {}) {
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
  const openForm = async () => {
    const masked = `${[...name][0] ?? ""}OO`;
    const url = photoId ? await api.mediaAccess(photoId).then((r) => r.url).catch(() => "") : "";
    const face = (hide) => html`<span class="ph${hide ? " bl" : ""}">${url ? html`<img src="${url}" alt="">` : html`<i>${[...name][0] ?? ""}</i>`}</span>`;
    const ov = document.createElement("div");
    ov.id = "w15an";
    ov.innerHTML = String(html`<div class="bx" role="dialog" aria-modal="true" aria-label="${tr("profile_v14.105")}">
      <div class="tp"><b>${tr("profile_v14.105")}</b><button type="button" class="x" data-anx aria-label="${tr("common.close")}">✕</button></div>
      <div class="bd"><div class="pv"><div class="c">${face(false)}<div><small>${tr("an.now")}</small><b>${tr("an.teacher", { name })}</b></div></div><span class="ar" aria-hidden="true">→</span><div class="c on">${face(true)}<div><small>${tr("an.after")}</small><b>${tr("an.teacher", { name: masked })}</b></div></div></div>
        <p class="nt">${tr("an.note")}</p>
        <div class="g"><div class="lb"><b>${tr("an.reason")}</b><em>${tr("ps.required")}</em></div>${ANON_REASONS.map(([k, n]) => html`<button type="button" class="rd" data-anr="${k}" aria-pressed="false"><i></i>${n}</button>`)}</div>
        <div class="g"><div class="lb"><b>${tr("an.detail")}</b><em>${tr("an.detail_req")}</em></div><textarea class="inp" id="anonDetail" rows="4" maxlength="300" aria-label="${tr("an.detail")}" placeholder="${tr("an.detail_ph")}"></textarea><small class="w15cnt" id="anonCnt">0 / 300</small></div>
        <div class="g"><div class="lb"><b>${tr("an.file")}</b><span>${tr("an.file_sub")}</span></div><input type="file" id="anonFile" accept="application/pdf,image/*" hidden><div data-anf></div></div>
        <label class="ag"><input type="checkbox" id="anonAgree"> <span>${tr("an.agree")}</span></label><p class="er" id="anonErr" role="alert"></p></div>
      <div class="ft"><button type="button" class="b" data-anx>${tr("common.cancel")}</button><button type="button" class="b dk" data-anon-send disabled>${tr("an.submit")}</button></div></div>`);
    const $ = (s) => ov.querySelector(s);
    let reason = "";
    let file = null;
    let sent = false;
    const close = () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("ob16lock");
      ov.remove();
      if (sent) draw();
    };
    const onKey = (e) => e.key === "Escape" && close();
    const sync = () => {
      const v = $("#anonDetail").value;
      $("#anonCnt").textContent = `${v.length} / 300`;
      $("[data-anon-send]").disabled = !(reason && v.trim().length >= 10 && $("#anonAgree").checked);
    };
    const drawFile = () =>
      ($("[data-anf]").innerHTML = String(file ? html`<div class="fl"><i>${/pdf$/i.test(file.type) ? "PDF" : "IMG"}</i><span>${file.name}</span><button type="button" class="b sm" data-anfx>${tr("an.file_del")}</button></div>` : html`<button type="button" class="up" data-anfp>＋ ${tr("an.file_btn")}</button>`));
    ov.addEventListener("input", (e) => e.target.id === "anonDetail" && sync());
    ov.addEventListener("change", (e) => {
      if (e.target.id === "anonFile") {
        file = e.target.files?.[0] ?? file;
        e.target.value = "";
        return drawFile();
      }
      sync();
    });
    ov.addEventListener("click", async (e) => {
      if (e.target === ov || e.target.closest("[data-anx]")) return close();
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.anr) {
        reason = b.dataset.anr;
        ov.querySelectorAll("[data-anr]").forEach((x) => (x.classList.toggle("on", x === b), x.setAttribute("aria-pressed", String(x === b))));
        return sync();
      }
      if ("anfp" in b.dataset) return $("#anonFile").click();
      if ("anfx" in b.dataset) return (file = null), drawFile();
      if (!("anonSend" in b.dataset)) return;
      b.disabled = true;
      try {
        const fileId = file ? await uploadOne(file, undefined, undefined, "verification") : null;
        await api.requestAnonymity({ reason, detail: $("#anonDetail").value.trim(), agree: true, ...(fileId ? { fileId } : {}) });
        sent = true;
        const bx = $(".bx");
        bx.classList.add("sm");
        bx.innerHTML = String(html`<div class="dn"><span class="ck">✓</span><h4>${tr("profile_v14.109")}</h4><p>${tr("an.done")}<br>${tr("an.done2")}</p><button type="button" class="b dk" data-anx>${tr("common.ok")}</button></div>`);
        bx.querySelector("button").focus();
      } catch (err) {
        $("#anonErr").textContent = err?.message ?? tr("common.failed");
        b.disabled = false;
      }
    });
    drawFile();
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("ob16lock");
    document.body.append(ov);
    $(".tp .x").focus();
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