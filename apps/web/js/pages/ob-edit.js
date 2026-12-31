// 선생님 마이페이지 「수정」 팝업 — 시안 web v16 「내 정보 수정」: 가입의 그 단계 칸(ob-form.js)을 가운데 팝업으로 열어 고친다.
// 학력 · 경력 · 수상을 바꾸면 그 증명 서류를 함께 올려야 저장된다(운영팀이 서류로 다시 확인할 때까지 학생 화면에는 예전 내용). 나머지는 저장하면 바로 보인다.
import { api } from "../api.js";
import { t } from "../shared/i18n.js";
import { busy, html, raw, toast } from "../shared/ui.js";
import { checkPhoto, uploadOne } from "../upload.js";
import { wherePopup } from "./join.js";
import { DOCS, STEPS, careerPopup, check, docName, docNeed, errBox, formState, grp, hasCareer, loadSchools, markErrors, missing, onChange, onClick, onInput, profileBody, stepBody } from "./ob-form.js";
import { previewTc } from "./view-picker.js";

const EDIT_STEP = { basic: 0, contact: 0, field: 1, target: 2, edu: 3, career: 4, intro: 5 };
/**
 * 가입의 그 단계 칸을 가운데 팝업으로 열어 고친다(시안 「내 정보 수정」).
 * 학력 · 경력 · 수상을 바꾸면 그 증명 서류를 함께 올려야 저장된다(운영팀이 서류로 다시 확인).
 * cur: { p(내 프로필), contact, creds({ documents, media }), categories }, onSaved: 저장한 뒤 부른다
 */
export function editStep(key, cur, onSaved = () => {}) {
  const S = EDIT_STEP[key];
  if (S == null) return;
  const p = cur.p;
  const F = formState({ profile: p, contact: cur.contact, categories: cur.categories });
  const step = STEPS[S];
  const review = step.k === "edu" || step.k === "car";
  const have = cur.creds?.documents ?? [];
  const before = profileBody(F);
  let schools = [];
  let errs = [];
  let showErr = false;
  const picked = {}; // 새로 고른 서류 { kind: File }
  const J = JSON.stringify;
  /** 바꿔서 서류가 필요한 종류 */
  const needDocs = () => {
    const a = before.career;
    const b = profileBody(F).career;
    if (step.k === "edu") return J([a.degree, a.education, a.extraEducation ?? []]) !== J([b.degree, b.education, b.extraEducation]) ? ["education"] : [];
    const out = [];
    if (J([a.teaching, a.performing, a.management]) !== J([b.teaching, b.performing, b.management]) && docNeed(F).includes("employment")) out.push("employment");
    if (J(a.awards) !== J(b.awards) && docNeed(F).includes("award")) out.push("award");
    return out;
  };
  const docBox = () => {
    const list = step.k === "edu" ? ["education"] : docNeed(F).filter((k) => k !== "education");
    if (!list.length) return "";
    const need = needDocs();
    return grp(t("ob.s_docs"), need.length ? t("o16.ed_doc_need") : t("o16.ed_doc_hint"), need.length ? 1 : 0, html`<div class="obdoc">${DOCS.filter(([k]) => list.includes(k)).map(([k, name, hint]) => {
      const f = picked[k];
      const verified = have.some((d) => d.kind === k && d.status === "verified");
      return html`<label class="row${f ? " on" : ""}" data-obdoc="${k}"><span><b>${name}${need.includes(k) && !f ? html` <em class="w15rqd">${t("o16.ed_doc_changed")}</em>` : ""}</b><small>${f ? t("o16.ed_doc_new", { name: f.name }) : verified ? `${hint} · ${t("o16.ed_doc_have")}` : hint}</small></span><em>${f ? check(16) : `＋ ${t("ob.upload")}`}</em><input type="file" data-kind="${k}" accept="image/*,application/pdf" hidden></label>`;
    })}</div>`);
  };
  const ctx = () => ({ categories: cur.categories, schools, landing: true });
  // 연락처만 고칠 때는 연락처만 본다. 연락처를 아직 안 적은 선생님이 기본 정보를 고칠 때는 연락처를 막지 않는다
  const miss = () => {
    const m = missing(F, S, ctx());
    const isContact = ([k]) => k === "tel" || k === "em";
    if (key === "contact") return m.filter(isContact);
    if (key === "basic" && !F.tel.trim() && !F.em.trim()) return m.filter((x) => !isContact(x));
    return m;
  };
  const ok = () => step.k === "car" || miss().length === 0;
  const ov = document.createElement("div");
  ov.className = "ob16ov";
  const frame = () => {
    errs = showErr ? miss() : [];
    return html`<div id="ob16" class="obA ed" role="dialog" aria-modal="true" aria-label="${t("o16.ed_title")}">
      <div class="obtop"><b class="w15edt">${t("o16.ed_title")}</b><span class="sp"></span><button type="button" class="w15edx" data-x aria-label="${t("common.close")}">✕</button></div>
      <div class="obbA w15edb"><div class="lb"><b>${step.n}</b><span>${review ? t("o16.ed_review") : t("o16.ed_now")}</span></div></div>
      <div class="obsc" id="obsc"><div class="obq"><h2>${t("o16.ed_h", { name: step.n })}</h2>${review ? html`<p>${t("o16.ed_review_d")}</p>` : ""}</div>
        ${stepBody(F, S, ctx())}<div data-eddoc>${review ? docBox() : ""}</div>${errBox(errs)}
        <div class="obft"><button type="button" class="obtmp" data-x>${t("common.cancel")}</button><button type="button" class="obnext" data-save${ok() ? "" : raw(" data-obno")}>${t("common.save")}</button></div></div></div>`;
  };
  const nextState = () => ov.querySelector("[data-save]")?.toggleAttribute("data-obno", !ok());
  const drawDocBox = () => {
    const b = ov.querySelector("[data-eddoc]");
    if (b && review) b.innerHTML = String(docBox());
  };
  const draw = (keep = false) => {
    const sc = ov.querySelector("#obsc");
    const y = keep && sc ? sc.scrollTop : 0;
    ov.innerHTML = String(frame());
    ov.querySelector("#obsc").scrollTop = y;
    if (errs.length) markErrors(ov, errs);
  };
  const onKey = (e) => e.key === "Escape" && !document.querySelector("#ob16pop, #w17wh") && close();
  const close = () => (document.removeEventListener("keydown", onKey), ov.remove(), document.documentElement.classList.remove("ob16lock"));
  if (F.photoId) api.mediaAccess(F.photoId).then((r) => ((F.photoUrl = r.url), step.k === "base" && ov.isConnected && draw(true))).catch(() => {});
  if (step.k === "car") loadSchools().then((xs) => xs.length && ((schools = xs), ov.isConnected && draw(true)));

  /** 저장. 운영팀이 다시 확인하는 내용이면 true */
  const save = async () => {
    const b = profileBody(F);
    const c = b.career;
    const phone = F.tel.replace(/\D/g, "");
    const contactChanged = (phone || F.em.trim()) && (phone !== (cur.contact?.phone ?? "") || F.em.trim() !== (cur.contact?.email ?? ""));
    const saveContact = () => api.setExpertContact({ phone, email: F.em.trim(), ...(typeof cur.contact?.emailPublic === "boolean" ? { emailPublic: cur.contact.emailPublic } : {}) });
    if (key === "contact") {
      if (contactChanged) await saveContact();
    } else if (step.k === "base") {
      await api.updateExpertProfile({ displayName: b.displayName, englishName: b.englishName, ...(b.gender ? { gender: b.gender } : {}), ...(b.birthYear ? { birthYear: b.birthYear } : {}) });
      if (F.photoId && F.photoId !== p.photoId) await api.setExpertPhoto(F.photoId);
      if (contactChanged) await saveContact();
    } else if (step.k === "field") await api.updateExpertProfile({ categoryIds: b.categoryIds });
    else if (step.k === "who") await api.updateExpertProfile({ lessonGoals: b.lessonGoals, lessonLevels: b.lessonLevels, ...(b.teachAges ? { teachAges: b.teachAges } : {}) });
    else if (review) {
      const need = needDocs();
      for (const k of Object.keys(picked)) {
        const f = picked[k];
        const fileId = await uploadOne(f, undefined, undefined, "verification");
        await api.addExpertDocument({ kind: k, title: `${docName(k)} · ${f.name}`.slice(0, 100), fileId });
      }
      const { profile } = await api.updateExpertProfile({ studentView: b.studentView, career: step.k === "edu" ? { ...before.career, degree: c.degree, education: c.education, extraEducation: c.extraEducation } : { ...before.career, teaching: c.teaching, awards: c.awards, performing: c.performing, management: c.management } });
      return need.length > 0 || Boolean(profile.careerReview);
    } else {
      await api.updateExpertProfile({ headline: b.headline, bio: b.bio, specialties: b.specialties, teachingStyle: null, landingPhoto: b.landingPhoto });
      if (F.yt.trim() && !(cur.creds?.media ?? []).some((m) => m.url === F.yt.trim())) await api.addExpertMedia({ url: F.yt.trim(), title: t("tv.intro_video") });
    }
    return false;
  };

  ov.addEventListener("input", (e) => {
    if (!onInput(F, e.target, ov)) return;
    e.target.classList.remove("oberrf");
    e.target.closest(".obg")?.classList.remove("oberrg");
    drawDocBox();
    nextState();
  });
  ov.addEventListener("change", (e) => {
    const tg = e.target;
    if (tg.matches("[data-obphoto]")) {
      const file = tg.files?.[0];
      if (!file) return;
      return void busy(null, async () => {
        checkPhoto(file);
        F.photoId = await uploadOne(file, undefined, ov.querySelector("[data-obphm]") ?? undefined, "profile");
        F.photoUrl = URL.createObjectURL(file);
      }).then(() => draw(true));
    }
    if (tg.matches("[data-kind]")) {
      if (tg.files?.[0]) picked[tg.dataset.kind] = tg.files[0];
      return drawDocBox();
    }
    if (onChange(F, tg)) {
      drawDocBox();
      nextState();
    }
  });
  ov.addEventListener("click", (e) => {
    if (e.target === ov || e.target.closest("[data-x]")) return close();
    const c = e.target.closest("button");
    if (!c) return;
    if (c.dataset.whb) return wherePopup(c.dataset.whb, F, (f) => previewTc(f, p, cur.categories), c);
    if ("save" in c.dataset)
      return busy(c, async () => {
        if (step.k === "car" && !hasCareer(F)) return careerPopup();
        if (miss().length) {
          showErr = true;
          draw(true);
          return ov.querySelector(".oberrg, .oberrf")?.scrollIntoView({ block: "center", behavior: "smooth" });
        }
        if (review && needDocs().some((k) => !picked[k])) {
          toast(t("o16.ed_doc_toast"));
          return ov.querySelector(".obdoc")?.scrollIntoView({ block: "center", behavior: "smooth" });
        }
        const recheck = await save();
        close();
        toast(recheck ? t("o16.ed_saved_review") : key === "contact" ? t("pro.087") : t("o16.ed_saved"));
        await onSaved();
      });
    const r = onClick(F, c, ctx());
    if (!r) return;
    if (r.toast) return toast(r.toast);
    draw(true);
    drawDocBox();
  });
  document.addEventListener("keydown", onKey);
  document.documentElement.classList.add("ob16lock");
  document.body.append(ov);
  draw();
  if (key === "contact") ov.querySelector(".w15ct")?.scrollIntoView({ block: "center" });
}
