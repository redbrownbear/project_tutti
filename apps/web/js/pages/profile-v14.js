// 앱 v14 선생님 프로필 항목: 영문 이름(성별 · 출생연도는 경력 · 인증 서류 칸에 이미 있다) / 레슨 대상 · 레벨 · 나이 · 방식 / 학력 / 재직 · 출강 · 수상 · 심사 · 연주 · 매니지먼트 /
// 대표 경력 한 줄 · 전문 분야 태그 · 가르치는 방식. 선생님 가입(join)과 선생님 프로필(pro)이 같이 쓴다.
// 값 검사(글자 수 · 개수 · 보기)는 서버가 다시 한다(experts/profileFields.ts).
import { api } from "../api.js";
import { pop, popClose, popHead } from "./tv16.js";
import { LEVELS, TYPES, levelName, levelValues } from "../onboarding.js";
import { t as tr } from "../shared/i18n.js";
import { busy, html, raw, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";

// 대표 경력 한 줄 확인 상태(admin v7)
const LINE_STATUS = { pending: tr("profile_v14.001"), verified: tr("profile_v14.002"), fix_requested: tr("profile_v14.003") };

const AGES = [["kid", tr("profile_v14.004")], ["ele", tr("profile_v14.005")], ["teen", tr("profile_v14.006")], ["univ", tr("profile_v14.007")], ["adult", tr("profile_v14.008")], ["senior", tr("profile_v14.009")]];
const DEGREES = [["hs", tr("profile_v14.013")], ["un", tr("profile_v14.014")], ["ms", tr("profile_v14.015")], ["dr", tr("profile_v14.016")]];
const DEG_PICK = [["un", tr("profile_v14.014")], ["ms", tr("profile_v14.015")], ["dr", tr("profile_v14.016")]];
/** 저장된 최종 학위(없으면 적힌 학교 중 가장 높은 것) */
const degOf = (c) => {
  if (c?.degree && c.degree !== "hs") return c.degree;
  const lv = (c?.education ?? []).map((x) => x.level);
  return lv.includes("dr") ? "dr" : lv.includes("ms") ? "ms" : lv.includes("un") ? "un" : null;
};
const slotsOf = (deg) => ({ un: 2, ms: 3, dr: 4 })[deg] ?? 2;
const EDU_STATUS = [["graduated", tr("profile_v14.017")], ["completed", tr("profile_v14.018")], ["enrolled", tr("profile_v14.019")]];
const ROLES = [["full", tr("profile_v14.020")], ["assoc", tr("profile_v14.021")], ["adjunct", tr("profile_v14.022")], ["lecturer", tr("profile_v14.023")], ["arts_school", tr("profile_v14.024")]];
// 전문 분야 값은 서버에 한국어 그대로 저장한다. 화면 글자만 specName()으로 바꾼다
const SPECIALTIES = ["입시", "콩쿠르", "기초", "테크닉", "음악 해석", "초견", "이론 · 화성", "앙상블", "반주", "무대 · 오디션", "유학 준비", "취미 · 성인"];
const SPEC_LABEL = { "입시": tr("profile_v14.025"), "콩쿠르": tr("profile_v14.026"), "기초": tr("profile_v14.027"), "테크닉": tr("profile_v14.028"), "음악 해석": tr("profile_v14.029"), "초견": tr("profile_v14.030"), "이론 · 화성": tr("profile_v14.031"), "앙상블": tr("profile_v14.032"), "반주": tr("profile_v14.033"), "무대 · 오디션": tr("profile_v14.034"), "유학 준비": tr("profile_v14.035"), "취미 · 성인": tr("profile_v14.036") };
const specName = (s) => SPEC_LABEL[s] ?? s;
const ANON_REASONS = [["dual_job", tr("profile_v14.037")], ["org_rule", tr("profile_v14.038")], ["safety", tr("profile_v14.039")], ["other", tr("profile_v14.040")]];

const chk = (on) => (on ? raw(" checked") : "");
const sel = (on) => (on ? raw(" selected") : "");
const dis = (on) => (on ? "" : raw(" disabled"));
const box = (name, value, label, on, editable, type = "checkbox") => html`<label class="chip"><input type="${type}" name="${name}" value="${value}"${chk(on)}${dis(editable)}> ${label}</label>`;

const teachRow = (t = {}, e = true) => html`<div class="row" data-row="teach" style="gap:6px;margin-top:6px"><input class="inp" data-f="school" maxlength="60" placeholder="${tr("profile_v14.041")}" value="${t.school ?? ""}" style="flex:1"${dis(e)}>
  <select class="inp" data-f="role" style="width:auto"${dis(e)}>${ROLES.map(([k, n]) => html`<option value="${k}"${sel(t.role === k)}>${n}</option>`)}</select></div>`;
const awardRow = (a = {}, e = true) => html`<div class="row" data-row="award" style="gap:6px;margin-top:6px"><input class="inp" data-f="title" maxlength="80" placeholder="${tr("profile_v14.042")}" value="${a.title ?? ""}" style="flex:1"${dis(e)}>
  <input class="inp" data-f="year" inputmode="numeric" maxlength="4" placeholder="${tr("profile_v14.043")}" value="${a.year ?? ""}" style="width:72px"${dis(e)}><label class="chip"><input type="checkbox" data-f="intl"${chk(a.intl)}${dis(e)}> ${tr("profile_v14.044")}</label></div>`;

/** 가입 · 프로필 화면에 넣을 칸들(구역별). p는 GET /experts/profile의 profile(없으면 빈 값) */
export function v14Sections(p, editable = true) {
  const c = p?.career ?? {};
  const goals = new Set(p?.lessonGoals ?? []);
  const edu = Object.fromEntries((c.education ?? []).map((x) => [x.level, x]));
  return {
    basic: html`<label class="lab">${tr("profile_v14.045")} <small class="note">${tr("profile_v14.046")}</small></label><input class="inp" id="v14en" maxlength="50" placeholder="${tr("profile_v14.047")}" value="${p?.englishName ?? ""}"${dis(editable)}>
      <p class="note" style="margin-top:6px">${tr("profile_v14.048")}</p>`,
    target: html`<h4 style="margin:0 0 8px">${tr("v15.target")} <small class="note">${tr("profile_v14.051")}</small></h4><div class="chips" id="v14goals">${TYPES.map(([k, n, sub]) => html`<label class="chip" title="${sub}"><input type="checkbox" name="v14goal" value="${k}"${chk(goals.has(k))}${dis(editable)}> ${n}</label>`)}</div>
      <div id="v14levels">${TYPES.map(([k, n]) => html`<div data-lv="${k}" ${goals.has(k) ? "" : raw("hidden")}><h4 style="margin:12px 0 6px">${tr("profile_v14.049", { n: n })}</h4><div class="chips">${LEVELS[k].map((l) => box(`v14lv-${k}`, l, levelName(k, l), levelValues(k, p?.lessonLevels?.[k]).includes(l), editable))}</div></div>`)}</div>
      <h4 style="margin:16px 0 8px">${tr("profile_v14.052")} <small class="note">${tr("profile_v14.053")}</small></h4><div class="chips">${AGES.map(([k, n]) => box("v14age", k, n, (p?.teachAges ?? []).includes(k), editable))}</div>`,
    // 최종 학위에 맞춰 출신 학교 칸 수가 바뀐다(학사 2 · 석사 3 · 박사 · 최고연주자 4 — 웹 v6)
    edu: html`<span class="lab" style="margin-top:0">${tr("profile_v14.057")} <small class="note">${tr("profile_v14.046")}</small></span><div class="chips" id="v14deg">${DEG_PICK.map(([k, n]) => box("v14deg", k, n, degOf(c) === k, editable, "radio"))}</div>
      <p class="note" style="margin:10px 0 6px">${tr("profile_v14.058")}</p>${DEGREES.map(([k, n], i) => html`<div class="row" data-edu="${k}" style="gap:6px;margin-top:6px;align-items:center" ${i < slotsOf(degOf(c)) ? "" : raw("hidden")}><span style="width:110px">${n}</span>
      <input class="inp" data-f="school" maxlength="60" placeholder="${tr("profile_v14.055")}" value="${edu[k]?.school ?? ""}" style="flex:1"${dis(editable)}><input class="inp" data-f="major" maxlength="40" placeholder="${tr("profile_v14.056")}" value="${edu[k]?.major ?? ""}" style="width:120px"${dis(editable)}>
      <select class="inp" data-f="status" style="width:auto"${dis(editable)}>${EDU_STATUS.map(([s, sn]) => html`<option value="${s}"${sel((edu[k]?.status ?? "graduated") === s)}>${sn}</option>`)}</select></div>`)}`,
    career: html`<h4 style="margin:0 0 4px">${tr("profile_v14.060")}</h4><div id="v14teach">${(c.teaching?.length ? c.teaching : [{}]).map((t) => teachRow(t, editable))}</div>${editable ? html`<button type="button" class="lnk" data-add="teach" style="margin-top:6px">${tr("profile_v14.059")}</button>` : ""}
      <h4 style="margin:16px 0 4px">${tr("profile_v14.061")}</h4><div id="v14award">${(c.awards?.length ? c.awards : [{}]).map((a) => awardRow(a, editable))}</div>${editable ? html`<button type="button" class="lnk" data-add="award" style="margin-top:6px">${tr("profile_v14.059")}</button>` : ""}
      <label class="lab">${tr("profile_v14.062")} <small class="note">${tr("profile_v14.063")}</small></label><textarea class="inp" id="v14judge" rows="2" placeholder="${tr("profile_v14.064")}"${dis(editable)}>${(c.judging ?? []).join("\n")}</textarea>
      <label class="lab">${tr("profile_v14.065")} <small class="note">${tr("profile_v14.063")}</small></label><textarea class="inp" id="v14perf" rows="2" placeholder="${tr("profile_v14.066")}"${dis(editable)}>${(c.performing ?? []).join("\n")}</textarea>
      <label class="lab">${tr("profile_v14.067")} <small class="note">${tr("profile_v14.046")}</small></label><input class="inp" id="v14mgmt" maxlength="80" value="${c.management ?? ""}"${dis(editable)}>
      <p class="note" style="margin-top:8px">${tr("profile_v14.068")}</p>`,
    intro: html`<label class="lab">${tr("profile_v14.070")} <small class="note">${tr("profile_v14.071")}</small></label><input class="inp" id="v14line" maxlength="16" placeholder="${tr("profile_v14.072")}" value="${p?.careerLine ?? ""}"${dis(editable)}>
      ${p?.careerLine ? html`<p class="note" style="margin-top:4px">${LINE_STATUS[p.careerLineStatus] ?? ""}${p.careerLineStatus === "fix_requested" && p.careerLineNote ? ` · ${p.careerLineNote}` : ""}</p>` : html`<p class="note" style="margin-top:4px">${tr("profile_v14.069")}</p>`}
      <h4 style="margin:16px 0 8px">${tr("profile_v14.073")} <small class="note">${tr("profile_v14.074")}</small></h4><div class="chips" id="v14spec">${SPECIALTIES.map((s) => box("v14spec", s, `#${specName(s)}`, (p?.specialties ?? []).includes(s), editable))}</div>
      <label class="lab">${tr("profile_v14.075")} <small class="note">${tr("profile_v14.076")}</small></label><textarea class="inp" id="v14style" maxlength="400" placeholder="${tr("profile_v14.077")}"${dis(editable)}>${p?.teachingStyle ?? ""}</textarea>`,
  };
}

/** 칸들의 동작(레벨 칸 열고 닫기 · 줄 추가 · 전문 분야 5개 제한)을 붙인다 */
export function bindV14(root) {
  root.addEventListener("change", (e) => {
    const t = e.target;
    if (t.name === "v14goal") root.querySelector(`[data-lv="${t.value}"]`).hidden = !t.checked;
    if (t.name === "v14deg") root.querySelectorAll("[data-edu]").forEach((r, i) => (r.hidden = i >= slotsOf(t.value)));
    if (t.name === "v14spec" && t.checked && root.querySelectorAll('input[name="v14spec"]:checked').length > 5) {
      t.checked = false;
      toast(tr("profile_v14.078"));
    }
  });
  root.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (!add) return;
    const list = root.querySelector(add.dataset.add === "teach" ? "#v14teach" : "#v14award");
    if (list.children.length >= (add.dataset.add === "teach" ? 8 : 20)) return toast(tr("profile_v14.079"));
    list.insertAdjacentHTML("beforeend", String(add.dataset.add === "teach" ? teachRow() : awardRow()));
  });
}

/** PATCH /experts/profile로 보낼 값 */
export function collectV14(root) {
  const v = (id) => root.querySelector(id)?.value.trim() ?? "";
  const checked = (name) => [...root.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => x.value);
  const lines = (id) => v(id).split("\n").map((l) => l.trim()).filter(Boolean);
  const goals = checked("v14goal");
  const ages = checked("v14age");
  const education = [...root.querySelectorAll("[data-edu]:not([hidden])")]
    .map((r) => ({ level: r.dataset.edu, school: r.querySelector('[data-f="school"]').value.trim(), major: r.querySelector('[data-f="major"]').value.trim(), status: r.querySelector('[data-f="status"]').value }))
    .filter((x) => x.school)
    .map((x) => (x.major ? x : { level: x.level, school: x.school, status: x.status }));
  const order = DEGREES.map(([k]) => k);
  const picked = checked("v14deg")[0];
  const degree = picked ?? education.reduce((best, x) => (order.indexOf(x.level) > order.indexOf(best ?? "") ? x.level : best), null);
  const teaching = [...root.querySelectorAll('[data-row="teach"]')].map((r) => ({ school: r.querySelector('[data-f="school"]').value.trim(), role: r.querySelector('[data-f="role"]').value })).filter((x) => x.school);
  const awards = [...root.querySelectorAll('[data-row="award"]')]
    .map((r) => {
      const title = r.querySelector('[data-f="title"]').value.trim();
      const year = r.querySelector('[data-f="year"]').value.trim();
      if (year && !/^\d{4}$/.test(year)) throw new Error(tr("profile_v14.080"));
      return { title, ...(year ? { year: Number(year) } : {}), ...(r.querySelector('[data-f="intl"]').checked ? { intl: true } : {}) };
    })
    .filter((x) => x.title);
  const levels = {};
  for (const g of goals) {
    const ls = checked(`v14lv-${g}`);
    if (ls.length) levels[g] = ls;
  }
  return {
    englishName: v("#v14en") || null,
    lessonGoals: goals,
    lessonLevels: Object.keys(levels).length ? levels : null,
    // 비워 두면 보내지 않는다(서버는 빈 목록을 받지 않음 · 고르라는 안내는 화면이 단계에 맞춰 한다)
    ...(ages.length ? { teachAges: ages } : {}),
    // 웹 v15: 레슨 방식은 고르지 않는다(첫 출시는 악보 코멘트만) — 코멘트로 저장한다
    lessonModes: ["comment"],
    career: { degree, education, teaching, awards, judging: lines("#v14judge"), performing: lines("#v14perf"), management: v("#v14mgmt") || null },
    careerLine: v("#v14line") || null,
    specialties: checked("v14spec"),
    teachingStyle: v("#v14style") || null,
  };
}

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

/** 소개(랜딩) 화면에 내 사진을 쓰는 동의(선택). 가입 「내 소개」와 마이페이지 「내 소개」 고치기에서 같이 쓴다 */
export const landingPhotoField = (on) => html`<label class="mptg" style="margin-top:0"><input type="checkbox" id="lph"${on ? raw(" checked") : ""}><span><b>${tr("ob.landing_agree")}</b><small class="note">${tr("ob.landing_note")}</small></span></label>`;
