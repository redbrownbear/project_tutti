// 선생님 마이페이지 — 웹 v15 ⑧(2026-12-20 시안): 가입 항목 그대로(기본 · 연락처 · 분야 · 가르치는 학생 · 학력 · 경력 · 수상 · 내 소개 · 증명 서류 · 공개 설정).
// 섹션마다 「수정」 = 가운데 팝업(가입의 그 단계 칸). 학력 · 경력 · 수상을 바꾸면 그 증명 서류를 함께 올려야 저장된다(운영팀이 서류로 다시 확인).
// 주문 관리는 pro-orders.js, 상품 관리(접수 설정 포함)는 pro-services.js, 정산은 pro-settle.js. 승인된 선생님만 들어온다.
import { api } from "../api.js";
import { refreshMe } from "../session.js";
import { t, td } from "../shared/i18n.js";
import { busy, html, raw, toast, view } from "../shared/ui.js";
import { PHOTO_ACCEPT, checkPhoto, uploadOne } from "../upload.js";
import { DOC_KIND, youtubeId } from "./credentials.js";
import { bindV14, collectV14, landingPhotoField, renderAnonymity, v14Sections } from "./profile-v14.js";
import { careerHtml, targetTable } from "./teacher-view.js";
import { pic } from "./v6-parts.js";

const DOC_ST = { pending: [t("credentials.013"), "y"], verified: [t("credentials.014"), "g"], rejected: [t("credentials.015"), "r"] };
const mask = (s, keep = 4) => (s ? `${"•".repeat(Math.max(0, s.length - keep))}${s.slice(-keep)}` : "");
const maskMail = (m) => (m ? m.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => `${a}${"•".repeat(b.length)}${c}`) : "");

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

export async function proProfilePage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${t("hd.mypage")}</h1><p>${t("my.sub")}</p></div><div id="mp" style="padding-bottom:80px"></div></div>`);
  const box = el.querySelector("#mp");
  let cur = null;
  const draw = () =>
    view(box, async () => {
      const [{ profile }, ob, creds, { categories }] = await Promise.all([api.myExpertProfile(), api.expertOnboarding(), api.expertDocuments(), api.categories()]);
      return { p: profile, contact: ob.contact ?? {}, creds, categories };
    }, (d) => {
      cur = d;
      const { p, contact, creds } = d;
      const sec = (key, title, body, edit = true) => html`<section class="obc mps"><div class="mph"><h3>${title}</h3>${edit ? html`<button type="button" class="b sm" data-edit="${key}">${t("my.edit")}</button>` : ""}</div>${body}</section>`;
      const row = (k, v) => html`<dt>${k}</dt><dd>${v || html`<span class="note">${t("my.empty")}</span>`}</dd>`;
      const c = p.career ?? {};
      return html`<div class="mpw">
        ${sec("basic", t("ob.s_basic"), html`<div class="obph"><span class="obpic" id="mpph">${pic({ displayName: p.displayName })}</span><dl class="kv tvt" style="flex:1">${row(t("join.name"), p.displayName)}${row(t("profile_v14.045"), p.englishName)}${row(t("credentials.032"), p.gender === "female" ? t("credentials.034") : p.gender === "male" ? t("credentials.035") : "")}${row(t("credentials.031"), p.birthYear ? String(p.birthYear) : "")}</dl></div>`)}
        ${sec("contact", t("ob.contact"), html`<dl class="kv tvt">${row(t("ob.phone"), mask(contact.phone ?? ""))}${row(t("ob.email"), maskMail(contact.email ?? ""))}</dl>
          <label class="mptg"><input type="checkbox" class="tgl" id="emailPub"${contact.emailPublic ? raw(" checked") : ""}${contact.email ? "" : raw(" disabled")}><span><b>${t("my.email_public")}</b><small class="note">${t("my.email_public_hint")}</small></span></label>`)}
        ${sec("field", t("join.s_field"), html`<div class="chips">${(p.categories ?? []).map((x) => html`<span class="chip">${td(x.name)}</span>`)}</div>`)}
        ${sec("target", t("v15.target"), targetTable(p) || html`<p class="note">${t("my.empty")}</p>`)}
        ${sec("edu", t("teacher.education"), careerHtml({ career: { degree: c.degree, education: c.education ?? [] } }, { verified: false, schools: [] }))}
        ${sec("career", t("join.s_career"), careerHtml({ career: { teaching: c.teaching, awards: c.awards, judging: c.judging, performing: c.performing, management: c.management } }, { verified: false, schools: [] }))}
        ${sec("intro", t("ob.s_intro"), html`<dl class="kv tvt">${row(t("join.headline"), p.headline)}${row(t("profile_v14.070"), p.careerLine)}${row(t("profile_v14.073"), (p.specialties ?? []).map((x) => `#${td(x)}`).join(" "))}${row(t("join.bio"), p.bio)}${row(t("tv.style"), p.teachingStyle)}${row(t("tv.intro_video"), (creds.media ?? []).map((m) => m.url).join(" · "))}${row(t("ob.landing_title"), p.landingPhoto ? t("ob.landing_on") : t("ob.landing_off"))}</dl>`)}
        ${sec("docs", t("ob.s_docs"), creds.documents.length
          ? html`<div class="lst">${creds.documents.map((x) => html`<div><span class="st ${DOC_ST[x.status]?.[1] ?? "m"}">${DOC_ST[x.status]?.[0] ?? x.status}</span><div class="gr"><b>${DOC_KIND[x.kind]} · ${x.title}</b>${x.reviewNote ? html`<small>${x.reviewNote}</small>` : ""}</div><button type="button" class="b sm" data-file="${x.fileId}">${t("my.view_file")}</button></div>`)}</div>`
          : html`<p class="note">${t("credentials.025")}</p>`, false)}
        <section class="obc mps"><div class="mph"><h3>${t("my.public")}</h3></div><p class="note" style="margin:-4px 0 12px">${t("my.public_sub")}</p><div id="anon"></div></section>
        <p style="margin-top:8px"><a class="lnk" href="/teachers/${p.id}">${t("pro.190")}</a></p></div>`;
    });
  await draw();
  if (!cur) return;
  renderAnonymity(el.querySelector("#anon"));
  const drawPhoto = () => cur.p.photoId && api.mediaAccess(cur.p.photoId).then((r) => (el.querySelector("#mpph").innerHTML = String(html`<span class="w5pic ph"><img src="${r.url}" alt=""></span>`))).catch(() => {});
  drawPhoto();

  const redraw = async () => {
    await refreshMe();
    await draw();
    renderAnonymity(el.querySelector("#anon"));
    drawPhoto();
  };
  el.addEventListener("change", (e) => {
    if (e.target.id !== "emailPub") return;
    const on = e.target.checked;
    busy(null, async () => {
      await api.setExpertContact({ phone: cur.contact.phone, email: cur.contact.email, emailPublic: on });
      cur.contact.emailPublic = on;
      toast(on ? t("my.email_on") : t("my.email_off"));
    });
  });
  el.addEventListener("click", async (e) => {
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

