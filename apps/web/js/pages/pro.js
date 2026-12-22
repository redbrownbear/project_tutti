// 선생님 마이페이지 — 웹 시안 v16(2026-12-22): 왼쪽 섹션 메뉴 + 섹션 카드(항목 · 값 표): 가입 항목 그대로(기본 · 연락처 · 분야 · 가르치는 학생 · 학력 · 경력 · 수상 · 내 소개 · 증명 서류 · 공개 설정).
// 섹션마다 「수정」 = 가운데 팝업(가입의 그 단계 칸). 학력 · 경력 · 수상을 바꾸면 그 증명 서류를 함께 올려야 저장된다(운영팀이 서류로 다시 확인).
// 주문 관리는 pro-orders.js, 상품 관리(접수 설정 포함)는 pro-services.js, 정산은 pro-settle.js. 승인된 선생님만 들어온다.
import { api } from "../api.js";
import { refreshMe } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, html, raw, toast, view } from "../shared/ui.js";
import { PHOTO_ACCEPT, checkPhoto, uploadOne } from "../upload.js";
import { DOC_KIND, youtubeId } from "./credentials.js";
import { bindV14, collectV14, landingPhotoField, renderAnonymity, v14Sections } from "./profile-v14.js";
import { LEVELS, TYPES, levelName } from "../onboarding.js";
import { AGE_NAMES } from "./teacher-view.js";

const DOC_ST = { pending: [t("credentials.013"), "y"], verified: [t("credentials.014"), "g"], rejected: [t("credentials.015"), "r"] };
const mask = (s, keep = 4) => (s ? `${"•".repeat(Math.max(0, s.length - keep))}${s.slice(-keep)}` : "");
// 휴대폰은 가운데를 가린다(시안 v16: 010-****-5678)
const maskPhone = (s) => { const d = String(s ?? "").replace(/\D/g, ""); return d.length >= 9 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : mask(d); };

/** 가운데 팝업: body html + 저장(onSave가 오류를 던지면 창을 닫지 않고 안내) */
function editModal(title, body, onSave, bind = () => {}) {
  const ov = document.createElement("div");
  ov.className = "dialog-ov";
  ov.innerHTML = String(html`<div class="dialog wide" role="dialog" aria-modal="true" aria-label="${title}"><h3>${title}</h3><div class="mb">${body}</div><p class="err" data-err></p>
    <div class="acts"><button type="button" class="b" data-x>${t("common.close")}</button><button type="button" class="b dk" data-ok>${t("pro.086")}</button></div></div>`);
  const onKey = (e) => e.key === "Escape" && close();
  const close = () => (document.removeEventListener("keydown", onKey), ov.remove());
  document.addEventListener("keydown", onKey);
  ov.addEventListener("click", async (e) => {
    if (e.target === ov || e.target.closest("[data-x]")) return close();
    const ok = e.target.closest("[data-ok]");
    if (!ok || ok.disabled) return;
    ok.disabled = true;
    ov.querySelector("[data-err]").textContent = "";
    try {
      await onSave(ov);
      close();
    } catch (err) {
      ov.querySelector("[data-err]").textContent = err?.message ?? t("common.failed");
    } finally {
      ok.disabled = false;
    }
  });
  document.body.append(ov);
  bind(ov);
}

const proofField = (kind) => html`<div class="pn" style="margin:14px 0 0;padding:14px"><b>${DOC_KIND[kind]}</b> <small class="note">${t("my.proof_hint")}</small><input class="inp" type="file" data-proof="${kind}" accept="image/*,application/pdf" style="margin-top:8px"></div>`;
async function uploadProof(ov, kind, required) {
  const f = ov.querySelector(`[data-proof="${kind}"]`)?.files?.[0];
  if (!f) {
    if (required) throw new Error(t("my.proof_need", { kind: DOC_KIND[kind] }));
    return;
  }
  const fileId = await uploadOne(f, undefined, undefined, "verification");
  await api.addExpertDocument({ kind, title: `${DOC_KIND[kind]} · ${f.name}`.slice(0, 100), fileId });
}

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
    const p = cur.p;
    const v14 = v14Sections(p, true);
    const c = p.career ?? {};
    const k = ed.dataset.edit;
    if (k === "basic") {
      let photoId = null;
      return editModal(t("ob.s_basic"), html`<label class="lab">${t("ob.photo")}</label><input class="inp" type="file" id="mph" accept="${PHOTO_ACCEPT}">
        <label class="lab">${t("join.name")}</label><input class="inp" id="dn" maxlength="30" value="${p.displayName ?? ""}">
        <label class="lab">${t("profile_v14.045")}</label><input class="inp" id="en" maxlength="50" value="${p.englishName ?? ""}">
        <label class="lab">${t("credentials.032")}</label><div class="chips">${[["female", t("credentials.034")], ["male", t("credentials.035")]].map(([g, n]) => html`<label class="chip"><input type="radio" name="gd" value="${g}"${p.gender === g ? raw(" checked") : ""}> ${n}</label>`)}</div>
        <label class="lab">${t("credentials.031")}</label><input class="inp" id="by" inputmode="numeric" maxlength="4" value="${p.birthYear ?? ""}">`, async (ov) => {
        const v = (id) => ov.querySelector(id).value.trim();
        if (!v("#dn")) throw new Error(t("join.need_name"));
        if (!/^\d{4}$/.test(v("#by"))) throw new Error(t("ob.need_birth"));
        const file = ov.querySelector("#mph").files?.[0];
        if (file) checkPhoto(file);
        if (file) photoId = await uploadOne(file, undefined, undefined, "profile");
        await api.updateExpertProfile({ displayName: v("#dn"), englishName: v("#en") || null, gender: ov.querySelector('input[name="gd"]:checked')?.value ?? null, birthYear: Number(v("#by")) });
        if (photoId) await api.setExpertPhoto(photoId);
        toast(t("pro.087"));
        await redraw();
      });
    }
    if (k === "contact")
      return editModal(t("ob.contact"), html`<p class="note">${t("ob.contact_hidden")}</p><label class="lab">${t("ob.phone")}</label><input class="inp" id="ph" value="${cur.contact.phone ?? ""}"><label class="lab">${t("ob.email")}</label><input class="inp" id="em" type="email" value="${cur.contact.email ?? ""}">`, async (ov) => {
        const ph = ov.querySelector("#ph").value.trim();
        const em = ov.querySelector("#em").value.trim();
        if (!/^0\d{9,10}$/.test(ph.replace(/-/g, ""))) throw new Error(t("ob.need_phone"));
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) throw new Error(t("ob.need_email"));
        await api.setExpertContact({ phone: ph, email: em });
        toast(t("pro.087"));
        await redraw();
      });
    if (k === "field") {
      const picked = new Set((p.categories ?? []).map((x) => x.id));
      const leaves = cur.categories.filter((x) => x.parentId || !cur.categories.some((y) => y.parentId === x.id));
      return editModal(t("join.s_field"), html`<div class="chips">${leaves.map((x) => html`<button type="button" class="chip${picked.has(x.id) ? " on" : ""}" data-cat="${x.id}">${td(x.name)}</button>`)}</div>`, async () => {
        if (!picked.size) throw new Error(t("join.need_field"));
        await api.updateExpertProfile({ categoryIds: [...picked] });
        toast(t("pro.087"));
        await redraw();
      }, (ov) => ov.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-cat]");
        if (!b) return;
        if (picked.has(b.dataset.cat)) picked.delete(b.dataset.cat);
        else if (picked.size >= 10) return toast(t("join.max_fields"));
        else picked.add(b.dataset.cat);
        b.classList.toggle("on");
      }));
    }
    if (k === "target")
      return editModal(t("v15.target"), v14.target, async (ov) => {
        const x = collectV14(ov);
        if (!x.lessonGoals.length) throw new Error(t("join.need_target"));
        if (!x.teachAges?.length) throw new Error(t("join.need_age"));
        await api.updateExpertProfile({ lessonGoals: x.lessonGoals, lessonLevels: x.lessonLevels, teachAges: x.teachAges });
        toast(t("pro.087"));
        await redraw();
      }, bindV14);
    if (k === "edu")
      return editModal(t("teacher.education"), html`${v14.edu}${proofField("education")}`, async (ov) => {
        const x = collectV14(ov).career;
        if (!x.degree) throw new Error(t("ob.need_degree"));
        const changed = JSON.stringify([x.degree, x.education]) !== JSON.stringify([c.degree ?? null, c.education ?? []]);
        await uploadProof(ov, "education", changed);
        await api.updateExpertProfile({ career: { ...c, degree: x.degree, education: x.education } });
        toast(changed ? t("my.saved_recheck") : t("pro.087"));
        await redraw();
      }, bindV14);
    if (k === "career")
      return editModal(t("join.s_career"), html`${v14.career}${proofField("employment")}${proofField("award")}`, async (ov) => {
        const x = collectV14(ov).career;
        if (!x.teaching.length && !x.awards.length && !x.judging.length && !x.performing.length && !x.management) throw new Error(t("ob.need_career"));
        const workChanged = JSON.stringify([x.teaching, x.judging, x.performing]) !== JSON.stringify([c.teaching ?? [], c.judging ?? [], c.performing ?? []]);
        const awardChanged = JSON.stringify(x.awards) !== JSON.stringify(c.awards ?? []);
        await uploadProof(ov, "employment", workChanged && (x.teaching.length || x.judging.length || x.performing.length));
        await uploadProof(ov, "award", awardChanged && x.awards.length > 0);
        await api.updateExpertProfile({ career: { ...c, teaching: x.teaching, awards: x.awards, judging: x.judging, performing: x.performing, management: x.management } });
        toast(workChanged || awardChanged ? t("my.saved_recheck") : t("pro.087"));
        await redraw();
      }, bindV14);
    if (k === "intro")
      return editModal(t("ob.s_intro"), html`<label class="lab">${t("join.headline")} <small class="note">${t("ob.headline_hint")}</small></label><input class="inp" id="hl" maxlength="40" value="${p.headline ?? ""}">${v14.intro}
        <label class="lab">${t("join.bio")} <small class="note">${t("ob.bio_hint")}</small></label><textarea class="inp" id="bio" maxlength="800" rows="6">${p.bio ?? ""}</textarea>
        <label class="lab">${t("tv.intro_video")} <small class="note">${t("ob.video_hint")}</small></label><input class="inp" id="yt" maxlength="300" placeholder="https://youtu.be/…">
        <div style="margin-top:16px">${landingPhotoField(p.landingPhoto)}</div>`, async (ov) => {
        const v = (id) => ov.querySelector(id).value.trim();
        const x = collectV14(ov);
        if (!v("#hl")) throw new Error(t("ob.need_headline"));
        if (!x.careerLine) throw new Error(t("ob.need_line"));
        if (x.specialties.length < 1 || x.specialties.length > 5) throw new Error(t("ob.need_spec"));
        if (v("#bio").length < 30) throw new Error(t("ob.need_bio"));
        if (!x.teachingStyle) throw new Error(t("ob.need_style"));
        if (v("#yt") && !youtubeId(v("#yt"))) throw new Error(t("credentials.072"));
        await api.updateExpertProfile({ headline: v("#hl"), bio: v("#bio"), careerLine: x.careerLine, specialties: x.specialties, teachingStyle: x.teachingStyle, landingPhoto: ov.querySelector("#lph").checked });
        if (v("#yt")) await api.addExpertMedia({ url: v("#yt"), title: t("tv.intro_video") });
        toast(t("pro.087"));
        await redraw();
      }, bindV14);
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

