// 선생님 마이페이지 — 웹 시안 v16(2026-12-22): 왼쪽 섹션 메뉴 + 섹션 카드(항목 · 값 표): 가입 항목 그대로(기본 · 연락처 · 분야 · 가르치는 학생 · 학력 · 경력 · 수상 · 내 소개 · 증명 서류 · 공개 설정).
// 섹션마다 「수정」 = 가운데 팝업(가입의 그 단계 칸). 학력 · 경력 · 수상을 바꾸면 그 증명 서류를 함께 올려야 저장된다(운영팀이 서류로 다시 확인).
// 주문 관리는 pro-orders.js, 상품 관리(접수 설정 포함)는 pro-services.js, 정산은 pro-settle.js. 승인된 선생님만 들어온다.
import { api } from "../api.js";
import { refreshMe } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, html, raw, toast, view } from "../shared/ui.js";
import { DOC_KIND } from "./credentials.js";
import { editStep } from "./ob-edit.js";
import { renderAnonymity } from "./profile-v14.js";
import { LEVELS, TYPES, levelName } from "../onboarding.js";
import { AGE_NAMES } from "./teacher-view.js";

const DOC_ST = { pending: [t("credentials.013"), "y"], verified: [t("credentials.014"), "g"], rejected: [t("credentials.015"), "r"] };
const mask = (s, keep = 4) => (s ? `${"•".repeat(Math.max(0, s.length - keep))}${s.slice(-keep)}` : "");
// 휴대폰은 가운데를 가린다(시안 v16: 010-****-5678)
const maskPhone = (s) => { const d = String(s ?? "").replace(/\D/g, ""); return d.length >= 9 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : mask(d); };

const KST_MD = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { timeZone: "Asia/Seoul", month: "long", day: "numeric" }) : "");
const DEGREE = { hs: t("degree.hs"), un: t("degree.un"), ms: t("degree.ms"), dr: t("degree.dr") };
const ROLE = { full: t("role.full"), assoc: t("role.assoc"), adjunct: t("role.adjunct"), lecturer: t("role.lecturer"), arts_school: t("role.arts_school") };
const DEG_ORDER = { hs: 0, un: 1, ms: 2, dr: 3 };
const NAV = [["base", "ob.s_basic"], ["ct", "ob.contact"], ["field", "join.s_field"], ["who", "v15.target"], ["edu", "teacher.education"], ["car", "join.s_career"], ["me", "ob.s_intro"], ["doc", "ob.s_docs"], ["set", "my.public"]];

export async function proProfilePage(el) {
  el.className = "tv";
  el.innerHTML = String(html`<div class="wrap w15nt"><div class="pgh"><div class="eyebrow">My Page</div><h1>${t("hd.mypage")}</h1><p>${t("mp.sub")}</p><a class="b dk" id="mpview" style="margin-top:16px;display:inline-flex" hidden>${t("mp.view_public")}</a></div>
    <div class="w15mp"><nav class="w15mn">${NAV.map(([k, n]) => html`<a href="#w15m-${k}" data-mn="${k}">${t(n)}</a>`)}</nav><div class="w15mc" id="mp"></div></div></div>`);
  const box = el.querySelector("#mp");
  let cur = null;
  const draw = () =>
    view(box, async () => {
      const [{ profile }, ob, creds, { categories }] = await Promise.all([api.myExpertProfile(), api.expertOnboarding(), api.expertDocuments(), api.categories()]);
      return { p: profile, contact: ob.contact ?? {}, creds, categories };
    }, (d) => {
      cur = d;
      const { p, contact, creds } = d;
      const no = (s = t("mp.none")) => html`<span class="w15no">${s}</span>`;
      const sec = (id, key, title, sub, rows) => html`<section class="pn w15ms" id="w15m-${id}"><div class="phd"><h3>${title}${sub ? html` <small>${sub}</small>` : ""}</h3>${key ? html`<button type="button" class="b sm" data-edit="${key}">${t("my.edit")}</button>` : ""}</div><dl class="w15kv">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v || no()}</dd>`)}</dl></section>`;
      const chs = (xs) => (xs.length ? html`<div class="w15chs">${xs.map((x) => html`<span>${x}</span>`)}</div>` : "");
      const lines = (xs) => (xs.length ? xs.map((x, i) => html`${i ? raw("<br>") : ""}${x}`) : "");
      const c = p.career ?? {};
      const goals = p.lessonGoals ?? [];
      const levels = p.lessonLevels ?? {};
      const edu = [...(c.education ?? [])].sort((a, b) => DEG_ORDER[a.level] - DEG_ORDER[b.level]);
      const age = p.birthYear ? Math.floor((new Date().getFullYear() - p.birthYear) / 10) * 10 : 0;
      const docsOf = (kind) => creds.documents.filter((x) => x.kind === kind);
      const docRow = (xs) => (xs.length ? xs.map((x) => html`<div class="w15df"><button type="button" class="w15dfile" data-file="${x.fileId}"><i>${/\.(jpe?g|png|heic|webp)$/i.test(x.title ?? "") ? "IMG" : "PDF"}</i><span><b>${x.title}</b><small>${[x.createdAt ? t("mp.doc_sent", { date: KST_MD(x.createdAt) }) : "", x.reviewNote, t("mp.doc_open")].filter(Boolean).join(" · ")}</small></span></button><span class="st ${DOC_ST[x.status]?.[1] ?? "m"}">${DOC_ST[x.status]?.[0] ?? x.status}</span></div>`) : no(t("mp.doc_none")));
      const otherDocs = creds.documents.filter((x) => !["education", "employment", "award"].includes(x.kind));
      return html`
        ${sec("base", "basic", t("ob.s_basic"), "", [
          [t("ob.photo"), html`<span id="mpph"><span class="w15mph ini">${(p.displayName ?? "").slice(0, 1)}</span></span>`],
          [t("join.name"), html`${p.displayName}${p.englishName ? html` <span class="w15no">· ${p.englishName}</span>` : ""}`],
          [t("credentials.032"), p.gender === "female" ? t("credentials.034") : p.gender === "male" ? t("credentials.035") : ""],
          [t("mp.birth"), p.birthYear ? html`${p.birthYear}${age >= 10 ? html` <span class="w15no">· ${t("mp.age_shown", { n: age })}</span>` : ""}` : ""],
        ])}
        ${sec("ct", "contact", t("ob.contact"), t("mp.contact_hidden"), [
          [t("mp.phone"), maskPhone(contact.phone ?? "")],
          [t("ob.email"), contact.email ?? ""],
          [t("my.email_public"), html`<div class="trow"><span><small>${t("my.email_public_hint")}</small></span><button type="button" class="tsw${contact.emailPublic ? " on" : ""}" role="switch" aria-checked="${Boolean(contact.emailPublic)}" aria-label="${t("my.email_public")}" data-mail${contact.email ? "" : raw(" disabled")}></button></div>`],
        ])}
        ${sec("field", "field", t("join.s_field"), "", [[t("mp.instrument"), chs((p.categories ?? []).map((x) => td(x.name)))]])}
        ${sec("who", "target", t("v15.target"), "", [
          [t("tv.target_type"), chs(TYPES.filter(([k]) => goals.includes(k)).map(([, n]) => n))],
          [t("tv.target_level"), chs(TYPES.filter(([k]) => goals.includes(k)).flatMap(([k]) => (levels[k] ?? []).filter((l) => LEVELS[k].includes(l)).map((l) => levelName(k, l))))],
          [t("tv.target_age"), chs((p.teachAges ?? []).map((a) => AGE_NAMES[a] ?? a))],
        ])}
        ${sec("edu", "edu", t("teacher.education"), t("mp.recheck"), [
          [t("mp.degree"), c.degree ? (DEGREE[c.degree] ?? c.degree) : ""],
          [t("mp.schools"), edu.length ? html`<div class="w15sls">${edu.map((e) => html`<span class="w15sl"><small>${DEGREE[e.level] ?? ""}</small>${e.school}${e.major ? ` · ${e.major}` : ""}${e.status === "enrolled" ? ` ${t("teacher.enrolled")}` : e.status === "completed" ? ` ${t("teacher.completed_course")}` : ""}</span>`)}</div>` : ""],
        ])}
        ${sec("car", "career", t("join.s_career"), t("mp.recheck"), [
          [t("mp.teaching"), lines((c.teaching ?? []).map((x) => html`${x.school}${ROLE[x.role] ? ` ${ROLE[x.role]}` : ""}${["full", "assoc", "adjunct"].includes(x.role) ? html` <em class="w15b">${t("mp.prof")}</em>` : ""}`))],
          [t("mp.awards"), lines((c.awards ?? []).map((x) => html`${x.title}${x.year ? ` (${x.year})` : ""}${x.intl ? html` <em class="w15b ln">${t("teacher.intl")}</em>` : ""}`))],
          [t("mp.judging"), lines(c.judging ?? [])],
          [t("mp.performing"), [...(c.performing ?? []), c.management].filter(Boolean).join(", ")],
        ])}
        ${sec("me", "intro", t("ob.s_intro"), "", [
          [t("join.headline"), p.headline],
          [t("profile_v14.070"), p.careerLine ? html`${p.careerLine} <span class="w15no">· ${t("mp.line_note")}</span>` : ""],
          [t("profile_v14.073"), chs((p.specialties ?? []).map((x) => td(x)))],
          [t("join.bio"), p.bio ? html`<p class="w15pre">${p.bio}</p>` : ""],
          [t("tv.style"), p.teachingStyle ? html`<p class="w15pre">${p.teachingStyle}</p>` : ""],
          [t("tv.intro_video"), (creds.media ?? []).length ? html`<span class="w15no">${(creds.media ?? []).map((m) => m.url).join(" · ")}</span>` : ""],
          [t("ob.landing_title"), p.landingPhoto ? t("ob.landing_on") : t("ob.landing_off")],
        ])}
        ${sec("doc", "", t("ob.s_docs"), t("mp.docs_sub"), [
          [t("mp.doc_edu"), docRow(docsOf("education"))],
          [t("mp.doc_car"), docRow(docsOf("employment"))],
          [t("mp.doc_aw"), docRow(docsOf("award"))],
          ...(otherDocs.length ? [[t("mp.doc_other"), docRow(otherDocs)]] : []),
          [t("mp.student_view"), p.verified ? `「✓ ${t("tv.verified")}」` : no(t("mp.not_verified"))],
        ])}
        ${sec("set", "", t("my.public"), "", [[t("mp.name_public"), html`<div id="anon"></div>`]])}
        <p class="note" style="margin:6px 0 80px">${t("mp.foot")}</p>`;
    });
  await draw();
  if (!cur) return;
  const after = () => {
    renderAnonymity(el.querySelector("#anon"));
    const a = el.querySelector("#mpview");
    a.href = `/teachers/${cur.p.id}`;
    a.hidden = false;
    if (cur.p.photoId) api.mediaAccess(cur.p.photoId).then((r) => (el.querySelector("#mpph").innerHTML = String(html`<img class="w15mph" src="${r.url}" alt="">`))).catch(() => {});
  };
  after();

  const redraw = async () => {
    await refreshMe();
    await draw();
    after();
  };
  el.addEventListener("click", async (e) => {
    const mn = e.target.closest("[data-mn]");
    if (mn) {
      e.preventDefault();
      return el.querySelector(`#w15m-${mn.dataset.mn}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const ml = e.target.closest("[data-mail]");
    if (ml) {
      const on = !cur.contact.emailPublic;
      return busy(ml, async () => {
        await api.setExpertContact({ phone: cur.contact.phone, email: cur.contact.email, emailPublic: on });
        cur.contact.emailPublic = on;
        ml.classList.toggle("on", on);
        ml.setAttribute("aria-checked", String(on));
        toast(on ? t("my.email_on") : t("my.email_off"));
      });
    }
    const f = e.target.closest("[data-file]");
    if (f) return busy(f, async () => window.open((await api.mediaAccess(f.dataset.file)).url, "_blank", "noopener"));
    const ed = e.target.closest("[data-edit]");
    if (!ed) return;
    // 「수정」: 가입의 그 단계 칸을 팝업으로 연다(ob-edit.js — 학력 · 경력을 바꾸면 증명 서류를 함께 올린다)
    editStep(ed.dataset.edit, cur, redraw);
  });
}

/** 접수 설정(상품 관리 › 악보 코멘트): 받기 스위치 · 한 주에 받을 개수 */
export function renderIntake(box) {
  const draw = () =>
    view(box, () => api.acceptQuota(), ({ intake: i }) => html`<label class="mptg" style="margin-top:0"><input type="checkbox" class="tgl" id="intakeOn"${i.paused ? "" : raw(" checked")}><span><b>${i.paused ? t("pro.171") : t("pro.172")}</b><small class="note">${t("pro.177", { thisWeekCount: i.thisWeekCount })}${i.weeklyLimit ? ` ${t("pro.174", { weeklyLimit: i.weeklyLimit })}` : ""}</small></span></label>
      <label class="lab">${t("ob.p_week")}</label><div class="chips">${[["", t("ob.p_unlimited")], ["3", "3"], ["5", "5"], ["10", "10"]].map(([k, n]) => html`<label class="chip"><input type="radio" name="wl" value="${k}"${String(i.weeklyLimit ?? "") === k ? raw(" checked") : ""}> ${k ? t("ob.p_week_n", { n }) : n}</label>`)}</div>`);
  draw();
  box.addEventListener("change", (e) => {
    if (e.target.id === "intakeOn")
      busy(null, async () => {
        await api.setAcceptQuota({ paused: !e.target.checked });
        toast(e.target.checked ? t("pro.182") : t("pro.181"));
        draw();
      });
    if (e.target.name === "wl")
      busy(null, async () => {
        await api.setAcceptQuota({ weeklyLimit: e.target.value ? Number(e.target.value) : null });
        toast(t("pro.087"));
        draw();
      });
  });
}

