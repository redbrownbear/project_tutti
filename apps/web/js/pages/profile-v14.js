// 앱 v14 선생님 프로필 항목: 영문 이름(성별 · 출생연도는 경력 · 인증 서류 칸에 이미 있다) / 레슨 대상 · 레벨 · 나이 · 방식 / 학력 / 재직 · 출강 · 수상 · 심사 · 연주 · 매니지먼트 /
// 대표 경력 한 줄 · 전문 분야 태그 · 가르치는 방식. 선생님 가입(join)과 선생님 프로필(pro)이 같이 쓴다.
// 값 검사(글자 수 · 개수 · 보기)는 서버가 다시 한다(experts/profileFields.ts).
import { api } from "../api.js";
import { LEVELS, TYPES, levelName } from "../onboarding.js";
import { t as tr } from "../shared/i18n.js";
import { busy, html, raw, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";

// 대표 경력 한 줄 확인 상태(admin v7)
const LINE_STATUS = { pending: tr("profile_v14.001"), verified: tr("profile_v14.002"), fix_requested: tr("profile_v14.003") };

const AGES = [["kid", tr("profile_v14.004")], ["ele", tr("profile_v14.005")], ["teen", tr("profile_v14.006")], ["univ", tr("profile_v14.007")], ["adult", tr("profile_v14.008")], ["senior", tr("profile_v14.009")]];
const MODES = [["comment", tr("profile_v14.010")], ["online", tr("profile_v14.011")], ["offline", tr("profile_v14.012")]];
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
    target: html`<h4 style="margin:0 0 8px">${tr("profile_v14.050")} <small class="note">${tr("profile_v14.051")}</small></h4><div class="chips" id="v14goals">${TYPES.map(([k, n, sub]) => html`<label class="chip" title="${sub}"><input type="checkbox" name="v14goal" value="${k}"${chk(goals.has(k))}${dis(editable)}> ${n}</label>`)}</div>
      <div id="v14levels">${TYPES.map(([k, n]) => html`<div data-lv="${k}" ${goals.has(k) ? "" : raw("hidden")}><h4 style="margin:12px 0 6px">${tr("profile_v14.049", { n: n })}</h4><div class="chips">${LEVELS[k].map((l) => box(`v14lv-${k}`, l, levelName(k, l), (p?.lessonLevels?.[k] ?? []).includes(l), editable))}</div></div>`)}</div>
      <h4 style="margin:16px 0 8px">${tr("profile_v14.052")} <small class="note">${tr("profile_v14.053")}</small></h4><div class="chips">${AGES.map(([k, n]) => box("v14age", k, n, (p?.teachAges ?? []).includes(k), editable))}</div>
      <h4 style="margin:16px 0 8px">${tr("profile_v14.054")} <small class="note">${tr("profile_v14.051")}</small></h4><div class="chips">${MODES.map(([k, n]) => box("v14mode", k, n, (p?.lessonModes ?? []).includes(k), editable))}</div>`,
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
    lessonModes: checked("v14mode"),
    career: { degree, education, teaching, awards, judging: lines("#v14judge"), performing: lines("#v14perf"), management: v("#v14mgmt") || null },
    careerLine: v("#v14line") || null,
    specialties: checked("v14spec"),
    teachingStyle: v("#v14style") || null,
  };
}

/** 선생님 프로필(pro)의 v14 항목 편집 상자: 저장 버튼까지 */
export function renderV14Editor(el) {
  const draw = () =>
    view(el, () => api.myExpertProfile(), ({ profile: p }) => {
      const s = v14Sections(p, true);
      return html`<h4 style="margin:0 0 8px">${tr("profile_v14.081")}</h4>${s.basic}
        <h4 style="margin:22px 0 8px">${tr("profile_v14.050")}</h4>${s.target}
        <h4 style="margin:22px 0 8px">${tr("profile_v14.082")}</h4>${s.edu}
        <h4 style="margin:22px 0 8px">${tr("profile_v14.083")}</h4>${s.career}
        <h4 style="margin:22px 0 8px">${tr("profile_v14.084")}</h4>${s.intro}
        <p class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="b dk" data-save-v14>${tr("profile_v14.085")}</button></p>`;
    });
  bindV14(el);
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-save-v14]");
    if (!b) return;
    busy(b, async () => {
      if (!el.querySelector('input[name="v14age"]:checked')) throw new Error(tr("profile_v14.086"));
      await api.updateExpertProfile(collectV14(el));
      toast(tr("profile_v14.087"));
      draw();
    });
  });
  draw();
}

/** 이름 가리기 신청(앱 v14): 없음 → 신청(사유 · 설명 10~300자 · 증빙 선택 · 동의) → 심사 중 → 승인/반려 */
export function renderAnonymity(el) {
  const draw = () =>
    view(el, () => api.anonymity(), ({ anonymity: a }) => {
      if (a.status === "pending")
        return html`<p><span class="st y">${tr("profile_v14.089")}</span></p><p class="note" style="margin-top:8px">${tr("profile_v14.090", { requested: dateNote(a.requestedAt), maskedName: a.maskedName ?? tr("profile_v14.088") })}</p>
          <p style="margin-top:10px"><button type="button" class="b sm" data-anon-cancel>${tr("profile_v14.091")}</button></p>`;
      if (a.status === "approved")
        return html`<p><span class="st g">${tr("profile_v14.092")}</span></p><p class="note" style="margin-top:8px">${tr("profile_v14.093", { maskedName: a.maskedName ?? "" })} </p>
          <p style="margin-top:10px"><button type="button" class="b sm" data-anon-cancel>${tr("profile_v14.094")}</button></p>`;
      return html`${a.status === "rejected" || a.status === "revoked" ? html`<div class="alert" style="margin-bottom:10px"><b>${a.status === "revoked" ? tr("profile_v14.095") : tr("profile_v14.096")}</b>${a.reviewNote ? html`<p style="margin-top:4px">${a.reviewNote}</p>` : ""}<p style="margin-top:4px">${tr("profile_v14.097")}</p></div>` : ""}
        <p class="note">${tr("profile_v14.098")}</p>
        <h4 style="margin:12px 0 6px">${tr("profile_v14.099")}</h4><div class="chips">${ANON_REASONS.map(([k, n], i) => html`<label class="chip"><input type="radio" name="anonReason" value="${k}"${chk(i === 0)}> ${n}</label>`)}</div>
        <label class="lab">${tr("profile_v14.100")} <small class="note">${tr("profile_v14.101")}</small></label><textarea class="inp" id="anonDetail" maxlength="300"></textarea>
        <label class="lab">${tr("profile_v14.102")} <small class="note">${tr("profile_v14.103")}</small></label><input type="file" id="anonFile" accept="application/pdf,image/*">
        <label class="lab" style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="anonAgree" style="margin-top:3px"><span>${tr("profile_v14.104")}</span></label>
        <p style="margin-top:10px"><button type="button" class="b dk sm" data-anon-send>${tr("profile_v14.105")}</button></p>`;
    });
  el.addEventListener("click", (e) => {
    const cancel = e.target.closest("[data-anon-cancel]");
    if (cancel)
      return busy(cancel, async () => {
        await api.cancelAnonymity();
        toast(tr("profile_v14.106"));
        draw();
      });
    const send = e.target.closest("[data-anon-send]");
    if (!send) return;
    busy(send, async () => {
      const detail = el.querySelector("#anonDetail").value.trim();
      if (detail.length < 10) throw new Error(tr("profile_v14.107"));
      if (!el.querySelector("#anonAgree").checked) throw new Error(tr("profile_v14.108"));
      const f = el.querySelector("#anonFile").files?.[0];
      const fileId = f ? await uploadOne(f, undefined, undefined, "verification") : null;
      await api.requestAnonymity({ reason: el.querySelector('input[name="anonReason"]:checked').value, detail, agree: true, ...(fileId ? { fileId } : {}) });
      toast(tr("profile_v14.109"));
      draw();
    });
  });
  draw();
}

const dateNote = (iso) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" }) : "");
