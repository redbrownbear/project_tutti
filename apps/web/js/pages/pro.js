// 선생님 마이페이지 — 웹 시안 v16(2026-12-22): 왼쪽 섹션 메뉴 + 섹션 카드(항목 · 값 표): 가입 항목 그대로(기본 · 연락처 · 분야 · 가르치는 학생 · 학력 · 경력 · 수상 · 내 소개 · 증명 서류 · 공개 설정).
// 섹션마다 「수정」 = 가운데 팝업(가입의 그 단계 칸). 학력 · 경력 · 수상을 바꾸면 그 증명 서류를 함께 올려야 저장된다(운영팀이 서류로 다시 확인).
// 주문 관리는 pro-orders.js, 상품 관리(접수 설정 포함)는 pro-services.js, 정산은 pro-settle.js. 승인된 선생님만 들어온다.
import { api } from "../api.js";
import { isProfRole, teachRole } from "../labels.js";
import { refreshMe } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, html, raw, toast, view } from "../shared/ui.js";
import { editStep } from "./ob-edit.js";
import { renderAnonymity } from "./profile-v14.js";
import { LEVELS, TYPES, levelName, levelValues } from "../onboarding.js";
import { AGE_NAMES } from "./teacher-view.js";
import { formState, profileBody } from "./ob-form.js";
import { openViewPicker, pickerButton } from "./view-picker.js";

const DOC_ST = { pending: [t("credentials.013"), "y"], verified: [t("v17a.doc_ok"), "g"], rejected: [t("credentials.015"), "r"] };
const mask = (s, keep = 4) => (s ? `${"•".repeat(Math.max(0, s.length - keep))}${s.slice(-keep)}` : "");
// 휴대폰은 가운데를 가린다(시안 v16: 010-****-5678)
const maskPhone = (s) => { const d = String(s ?? "").replace(/\D/g, ""); return d.length >= 9 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : mask(d); };

const KST_MD = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { timeZone: "Asia/Seoul", month: "long", day: "numeric" }) : "");
const DEGREE = { hs: t("degree.hs"), un: t("degree.un"), ms: t("degree.ms"), dr: t("v17a.deg_dr") };
const SCHOOL = { hs: t("degree.hs"), un: t("v17a.sch_un"), ms: t("o16.sch_ms"), dr: t("v17a.deg_dr") };
const GENRE = { classical: t("genre.classical"), popular: t("genre.popular"), gugak: t("genre.gugak") };
const DEG_ORDER = { hs: 0, un: 1, ms: 2, dr: 3 };
const NAV = [["sh", "mp.student_view"], ["base", "ob.s_basic"], ["ct", "ob.contact"], ["field", "join.s_field"], ["who", "v15.target"], ["edu", "teacher.education"], ["car", "join.s_career"], ["me", "ob.s_intro"], ["doc", "ob.s_docs"], ["set", "my.public"]];

/** 고친 학력 · 경력을 운영팀이 확인하는 중이거나 되돌아왔을 때(이때 아래 칸은 고친 내용이다) */
const careerNote = (r) => {
  const back = r.status === "returned";
  return html`<div class="v17cen${back ? " bad" : ""}" role="status"><b>${t(back ? "v17e.ce_back" : "v17e.ce_wait")}</b>${back && r.note ? html`<p>${r.note}</p>` : ""}<small>${t(back ? "v17e.ce_back_d" : "v17e.ce_wait_d")}</small></div>`;
};

export async function proProfilePage(el) {
  el.className = "tv";
  el.innerHTML = String(html`<div class="wrap w15nt"><div class="pgh"><div class="eyebrow">My Page</div><h1>${t("hd.mypage")}</h1><p>${t("mp.sub")}</p></div>
    <div class="w15mp"><nav class="w15mn">${NAV.map(([k, n]) => html`<a href="#w15m-${k}" data-mn="${k}">${t(n)}</a>`)}</nav><div class="w15mc" id="mp"></div></div></div>`);
  const box = el.querySelector("#mp");
  let cur = null;
  let photoUrl = null;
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
      const levels1 = TYPES.filter(([k]) => k === "hobby" && goals.includes(k)).flatMap(([k]) => levelValues(k, levels[k]).filter((l) => LEVELS[k].includes(l)).map((l) => levelName(k, l)));
      const cats = p.categories ?? [];
      const big = [...new Set(cats.map((x) => { const c1 = d.categories.find((y) => y.id === x.id); return c1?.parentId ?? x.id; }))].map((id) => d.categories.find((x) => x.id === id)).filter(Boolean);
      const genres = [...new Set(cats.map((x) => x.genre ?? d.categories.find((y) => y.id === x.id)?.genre).filter(Boolean))];
      return html`
        <section class="pn w15ms" id="w15m-sh"><div class="phd"><h3>${t("mp.sh_title")}</h3></div>${pickerButton()}</section>
        ${sec("base", "basic", t("ob.s_basic"), "", [
          [t("ob.photo"), html`<span id="mpph"><span class="w15mph ini">${(p.displayName ?? "").slice(0, 1)}</span></span>`],
          [t("join.name"), html`${p.displayName}${p.englishName ? html` <span class="w15no">· ${p.englishName}</span>` : ""}`],
          [t("credentials.032"), p.gender === "female" ? t("credentials.034") : p.gender === "male" ? t("credentials.035") : ""],
          [t("mp.birth"), p.birthYear ? html`${p.birthYear}${age >= 10 ? html` <span class="w15no">· ${t("mp.age_shown", { n: age })}</span>` : ""}` : ""],
        ])}
        ${sec("ct", "contact", t("ob.contact"), t("mp.contact_hidden"), [
          [t("mp.phone"), maskPhone(contact.phone ?? "")],
          [t("ob.email"), contact.email ?? ""],
          [t("my.email_public"), html`<div class="trow"><span><small>${t("my.email_public_hint")}</small></span><button type="button" class="tsw${contact.emailPublic ? " on" : ""}" role="switch" aria-checked="${String(Boolean(contact.emailPublic))}" aria-label="${t("my.email_public")}" data-mail${contact.email ? "" : raw(" disabled")}></button></div>`],
        ])}
        ${sec("field", "field", t("join.s_field"), "", [
          [t("o16.big"), big.map((x) => td(x.name)).join(" · ")],
          ...(genres.length ? [[t("o16.genre"), genres.map((g) => GENRE[g] ?? g).join(" · ")]] : []),
          [t("mp.instrument"), chs(cats.map((x) => td(x.name)))],
        ])}
        ${sec("who", "target", t("v15.target"), "", [
          [t("tv.target_type"), chs(TYPES.filter(([k]) => goals.includes(k)).map(([, n]) => n))],
          ...(levels1.length ? [[t("tv.target_level"), chs(levels1)]] : []),
          [t("tv.target_age"), chs((p.teachAges ?? []).map((a) => AGE_NAMES[a] ?? a))],
        ])}
        ${p.careerReview ? careerNote(p.careerReview) : ""}
        ${sec("edu", "edu", t("teacher.education"), t("mp.recheck"), [
          [t("mp.degree"), c.degree ? (DEGREE[c.degree] ?? c.degree) : ""],
          [t("mp.schools"), edu.length ? html`<div class="w15sls">${edu.map((e) => html`<span class="w15sl"><small>${SCHOOL[e.level] ?? ""}</small>${e.school}${e.major ? ` · ${e.major}` : ""}${e.status === "enrolled" ? ` ${t("teacher.enrolled")}` : e.status === "completed" ? ` ${t("teacher.completed_course")}` : ""}</span>`)}</div>` : ""],
          ...((c.extraEducation ?? []).length ? [[t("o16.ex_h"), html`<div class="w15sls">${c.extraEducation.map((e) => html`<span class="w15sl"><small>${e.course ?? ""}</small>${e.school}</span>`)}</div>`]] : []),
        ])}
        ${sec("car", "career", t("join.s_career"), t("mp.recheck"), [
          [t("mp.awards"), lines((c.awards ?? []).map((x) => html`${x.title}${x.year ? ` (${x.year})` : ""}${x.intl ? html` <em class="w15b ln">${t("teacher.intl")}</em>` : ""}`))],
          [t("mp.judging"), lines(c.judging ?? [])],
          [t("mp.performing"), lines([...(c.performing ?? []), c.management].filter(Boolean))],
          [t("mp.teaching"), lines((c.teaching ?? []).map((x) => html`${x.school} ${isProfRole(x.role) ? html`<em class="w15b">${t("mp.prof")}</em>` : teachRole(x.role)}`))],
        ])}
        ${sec("me", "intro", t("ob.s_intro"), "", [
          [t("join.headline"), p.headline],
          [t("join.bio"), p.bio ? html`<p class="w15pre">${p.bio}</p>` : ""],
          [t("tv.style"), p.teachingStyle ? html`<p class="w15pre">${p.teachingStyle}</p>` : ""],
          [t("tv.intro_video"), (creds.media ?? []).length ? html`<span class="w15no">${(creds.media ?? []).map((m) => (m.hiddenAt ? `${m.url} (${t("pro.media_hidden")}${m.hiddenReason ? ` · ${m.hiddenReason}` : ""})` : m.url)).join(" · ")}</span>` : ""],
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
    renderAnonymity(el.querySelector("#anon"), { name: cur.p.displayName ?? "", photoId: cur.p.photoId });
    if (cur.p.photoId) api.mediaAccess(cur.p.photoId).then((r) => ((photoUrl = r.url), el.querySelector("#mpph").innerHTML = String(html`<img class="w15mph" src="${r.url}" alt="">`))).catch(() => {});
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
    if (e.target.closest("[data-shopen]")) {
      // 학생 화면마다 무엇을 보일지: 고르고 닫으면 바로 저장된다(운영팀 확인은 필요 없다 — 적은 내용은 그대로)
      const F = formState({ profile: cur.p, contact: cur.contact, categories: cur.categories, video: (cur.creds.media ?? []).find((m) => m.status !== "rejected")?.url });
      F.photoUrl = photoUrl;
      return openViewPicker({ F, profile: cur.p, categories: cur.categories, schools: cur.creds.schools ?? [], onClose: (changed) => (changed ? busy(null, async () => {
        cur.p = (await api.updateExpertProfile({ studentView: profileBody(F).studentView })).profile;
        toast(t("sh.saved"));
      }) : null) });
    }
    const f = e.target.closest("[data-file]");
    if (f) return busy(f, async () => window.open((await api.mediaAccess(f.dataset.file)).url, "_blank", "noopener"));
    const ed = e.target.closest("[data-edit]");
    if (!ed) return;
    // 「수정」: 가입의 그 단계 칸을 팝업으로 연다(ob-edit.js — 학력 · 경력을 바꾸면 증명 서류를 함께 올린다)
    editStep(ed.dataset.edit, cur, redraw);
  });
}
