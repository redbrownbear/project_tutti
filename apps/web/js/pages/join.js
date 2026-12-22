// 선생님 가입 — 웹 v15 ③⑤⑦(2026-12-20 시안): 머리줄 아래 전체 화면 7단계 + 임시저장, 제출 완료 화면, 승인 뒤 시작 준비 3단계.
//  - 가입 중(작성 중 · 반려)에는 머리줄 · 바닥글을 숨기고(body.onb) 720px 가운데 흰 카드로 단계를 보여 준다.
//  - 「다음」은 그 단계 필수 항목을 확인하고 서버에 저장한다. 「임시저장」은 단계와 입력을 서버(expert_onboarding_drafts)에 두고, 다시 들어오면 그 단계부터 이어 쓴다. 심사 신청하면 지운다.
//  - 심사 중: 「제출했어요」(확인 버튼 없음, 로그인할 때마다 이 화면). 승인 뒤: 악보 코멘트 상품 · 정산 계좌를 만들 때까지 선생님 메뉴 잠김(시작 준비 화면).
// 값 검사는 서버가 다시 한다(experts/profileFields.ts · onboarding.ts).
import { api } from "../api.js";
import { clearRef, storedRef } from "../referral.js";
import { go } from "../router.js";
import { refreshMe, session } from "../session.js";
import { busy, confirmDialog, html, raw, state, toast, view, won } from "../shared/ui.js";
import { t, td } from "../shared/i18n.js";
import { PHOTO_ACCEPT, checkPhoto, uploadOne } from "../upload.js";
import { youtubeId } from "./credentials.js";
import { proNotePage } from "./pro-note.js";
import { renderPayoutAccount } from "./pro-settle.js";
import { bindV14, collectV14, landingPhotoField, v14Sections } from "./profile-v14.js";
import { aboutHtml, ageBandOf, careerHtml, heroChips, heroSub } from "./teacher-view.js";
import { pic, teacherCard } from "./v6-parts.js";

const STEPS = [t("ob.s_basic"), t("join.s_field"), t("v15.target"), t("teacher.education"), t("join.s_career"), t("ob.s_intro"), t("ob.s_docs")];
// 단계마다 걸리는 시간(분) — 남은 시간 안내용
const MINUTES = [2, 1, 1, 1, 2, 3, 2];
const DOC_KINDS = [
  ["education", t("ob.doc_edu"), t("ob.doc_edu_hint")],
  ["employment", t("ob.doc_career"), t("ob.doc_career_hint")],
  ["award", t("ob.doc_award"), t("ob.doc_award_hint")],
];
const DOC_ST = { pending: [t("credentials.013"), "y"], verified: [t("credentials.014"), "g"], rejected: [t("credentials.015"), "r"] };
const chk = (on) => (on ? raw(" checked") : "");
// 화면마다 새 상자에 그린다(같은 el에 붙인 이벤트가 다음 화면에 남지 않게)
const fresh = (host) => {
  const d = document.createElement("div");
  host.replaceChildren(d);
  return d;
};
const hhmm = (iso) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });

// 가입 중 · 심사 중 계좌 등록은 자체 정산(provider 'bank')에서만 된다. 지급대행은 승인된 선생님만 받는다
const canAccount = (data) => data.acct?.available === true && data.acct.provider === "bank";
const accountCard = (data) => html`<section class="obc"><div id="pa"></div>${data.acct.account ? "" : html`<p class="note" style="margin-top:10px">${t("ob.a_later")}</p>`}</section>`;

export async function joinPage(el, opts = {}) {
  const data = await view(
    el,
    async () => {
      const [{ categories }, mine, ob, acct] = await Promise.all([
        api.categories(),
        api.myExpertProfile().catch((err) => {
          if (err.status === 404) return { profile: null };
          throw err;
        }),
        api.expertOnboarding().catch(() => ({ contact: null, draft: null })),
        api.payoutAccount().catch(() => null),
      ]);
      return { categories, profile: mine.profile ?? null, setup: mine.setup ?? null, contact: ob.contact, draft: ob.draft, acct };
    },
    () => "",
  );
  if (!data) return;
  const st = data.profile?.status;
  // 이 화면에서 받은 심사 상태가 머리줄 · 화면 이동 판단에 쓰는 값과 다르면(그사이 승인 · 반려됨) 맞춘다
  if ((data.profile?.status ?? null) !== (session.expert?.status ?? null) || (st === "approved" && JSON.stringify(data.setup) !== JSON.stringify(session.setup))) await refreshMe().catch(() => {});
  if (st === "pending") return submittedView(el, data);
  if (st === "suspended") {
    el.innerHTML = String(html`<div class="wrap pgh"><h1>${t("header.become_teacher")}</h1><p>${t("join.locked")}</p></div>`);
    return;
  }
  if (st === "approved") {
    const s = data.setup ?? {};
    if (opts.setup) return setupView(el, data, opts.setup);
    if (s.hasProduct && (s.hasAccount || s.accountAvailable === false)) return go("/pro", { replace: true });
    return approvedView(el, data);
  }
  return onboardingView(el, data, opts);
}

// ───────────────────────── 가입 7단계 ─────────────────────────
function onboardingView(host, data, opts) {
  document.body.classList.add("onb");
  const el = fresh(host);
  const draft = data.draft;
  const f = draft?.data?.form ?? {};
  const prof = data.profile;
  // 임시저장 값이 서버 값보다 나중 것이라 위에 덮는다(이름 · 칸 이름이 같다)
  const p = { ...(prof ?? {}), ...f };
  let step = Math.min(Math.max(Number(opts.step ?? draft?.step ?? 0) || 0, 0), STEPS.length - 1);
  const picked = new Set(f.categoryIds ?? (prof?.categories ?? []).map((c) => c.id));
  const contact = draft?.data?.contact ?? data.contact ?? {};
  let photo = { id: draft?.data?.photoId ?? prof?.photoId ?? null, url: null };
  let video = draft?.data?.video ?? "";
  let profile = prof;
  let savedAt = draft?.savedAt ?? null;
  const refEditable = !prof?.referrer && (!prof || (prof.status === "draft" && !prof.reviewNote));
  const genres = data.categories.filter((c) => !c.parentId);
  const v14 = v14Sections(p, true);
  const card = (title, body, { req = false, opt = false, sub = "" } = {}) =>
    html`<section class="obc"><h3>${title}${req ? html` <i class="rq">${t("join.required")}</i>` : ""}${opt ? html` <i class="op">${t("join.optional")}</i>` : ""}</h3>${sub ? html`<p class="obs">${sub}</p>` : ""}${body}</section>`;
  const lab = (text, { req = false, hint = "" } = {}) => html`<label class="lab">${text}${req ? html` <i class="rq">${t("join.required")}</i>` : ""}${hint ? html` <small class="note">${hint}</small>` : ""}</label>`;

  const panels = [
    // 1 기본 정보 · 연락처
    html`${card(t("ob.s_basic"), html`
        <div class="obph"><span class="obpic" id="phv">${pic({ displayName: p.displayName ?? "" }, "w5pic")}</span><div><b>${t("ob.photo")} <i class="rq">${t("join.required")}</i></b><p class="note" id="phm">${t("ob.photo_hint")}</p>
          <label class="b sm" style="margin-top:8px">${t("ob.photo_pick")}<input type="file" id="phf" accept="${PHOTO_ACCEPT}" hidden></label></div></div>
        ${lab(t("join.name"), { req: true })}<input class="inp" id="dn" maxlength="30" value="${p.displayName ?? ""}">
        ${lab(t("profile_v14.045"), { hint: t("join.optional") })}<input class="inp" id="v14en" maxlength="50" placeholder="${t("profile_v14.047")}" value="${p.englishName ?? ""}">
        <div class="row" style="gap:12px;flex-wrap:wrap"><div style="flex:1;min-width:180px">${lab(t("credentials.032"), { req: true })}<div class="chips">${[["female", t("credentials.034")], ["male", t("credentials.035")]].map(([k, n]) => html`<label class="chip"><input type="radio" name="gd" value="${k}"${chk(p.gender === k)}> ${n}</label>`)}</div></div>
          <div style="flex:1;min-width:180px">${lab(t("credentials.031"), { req: true })}<input class="inp" id="by" inputmode="numeric" maxlength="4" placeholder="1985" value="${p.birthYear ?? ""}"></div></div>`)}
      ${card(t("ob.contact"), html`<p class="obs">${t("ob.contact_why")}</p>
        ${lab(t("ob.phone"), { req: true })}<input class="inp" id="ph" inputmode="tel" maxlength="13" placeholder="010-1234-5678" value="${contact.phone ?? ""}">
        ${lab(t("ob.email"), { req: true })}<input class="inp" id="em" type="email" maxlength="200" placeholder="name@example.com" value="${contact.email ?? ""}">
        <p class="note" style="margin-top:8px">🔒 ${t("ob.contact_hidden")}</p>`)}
      ${prof?.referrer
        ? card(t("join.referrer"), html`<p class="note">${t("join.referred_by", { name: prof.referrer.displayName || t("join.unnamed") })}</p>`)
        : refEditable
          ? card(t("ob.invite_code"), html`<input class="inp" id="ref" maxlength="16" placeholder="${t("ob.invite_placeholder")}" value="${f.referralCode ?? storedRef()}" autocapitalize="characters"><p class="note" id="refInfo" style="margin-top:6px">${t("ob.invite_note")}</p>`, { opt: true })
          : ""}`,
    // 2 분야
    card(t("join.s_field"), genres.length
      ? html`${genres.map((g) => {
          const kids = data.categories.filter((c) => c.parentId === g.id);
          const list = kids.length ? kids : [g];
          const chipsOf = (xs) => html`<div class="chips">${xs.map((c) => html`<button type="button" class="chip${picked.has(c.id) ? " on" : ""}" data-cat="${c.id}">${td(c.name)}</button>`)}</div>`;
          const byGenre = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]].map(([k, n]) => [n, list.filter((c) => c.genre === k)]).filter(([, xs]) => xs.length);
          const rest = list.filter((c) => !c.genre);
          return html`<span class="lab">${td(g.name)}${g.isOpen === false ? ` · ${t("home.coming_soon")}` : ""}</span>${byGenre.map(([n, xs]) => html`<small class="note">${n}</small>${chipsOf(xs)}`)}${rest.length ? chipsOf(rest) : ""}`;
        })}`
      : state.empty(t("home.no_fields")), { req: true, sub: t("join.up_to_10") }),
    // 3 가르치는 학생
    card(t("v15.target"), v14.target, { req: true, sub: t("join.target_note") }),
    // 4 학력
    card(t("teacher.education"), v14.edu, { req: true, sub: t("ob.edu_sub") }),
    // 5 경력 · 수상
    card(t("join.s_career"), v14.career, { req: true, sub: t("ob.career_sub") }),
    // 6 내 소개
    html`${card(t("ob.s_intro"), html`
        ${lab(t("join.headline"), { req: true, hint: t("ob.headline_hint") })}<input class="inp" id="hl" maxlength="40" placeholder="${t("ob.headline_ex")}" value="${p.headline ?? ""}">
        ${v14.intro}
        ${lab(t("join.bio"), { req: true, hint: t("ob.bio_hint") })}<textarea class="inp" id="bio" maxlength="800" rows="6" placeholder="${t("join.bio_placeholder")}">${p.bio ?? ""}</textarea><p class="note" id="bion" style="text-align:right"></p>`)}
      ${card(t("ob.landing_title"), landingPhotoField(p.landingPhoto === true), { opt: true })}
      ${card(t("tv.intro_video"), html`<input class="inp" id="yt" maxlength="300" placeholder="https://youtu.be/…" value="${video}"><p class="note" style="margin-top:6px">${t("ob.video_hint")}</p>`, { opt: true })}`,
    // 7 증명 서류 · 미리보기 · 제출
    html`<section class="obc"><h3>${t("ob.s_docs")} <i class="rq">${t("join.required")}</i></h3><p class="obs">🔒 ${t("ob.docs_private")}</p><div id="docs"></div></section>
      <section class="obc"><h3>${t("ob.preview")}</h3><p class="obs">${t("ob.preview_sub")}</p><div id="pv"></div></section>
      ${canAccount(data) ? accountCard(data) : ""}
      <section class="obc"><label class="lab" style="display:flex;gap:8px;align-items:flex-start;margin:0"><input type="checkbox" id="agree" style="margin-top:3px"><span><b>${t("join.agree")} <i class="rq">${t("join.required")}</i></b><br><small class="note">${t("v15.join_agree_note")}</small></span></label></section>`,
  ];

  el.innerHTML = String(html`<div class="onbw">
    <div class="obtop"><div class="obin"><button type="button" class="obback" id="prev">‹ ${t("common.prev")}</button><span class="obsaved" id="saved"></span></div></div>
    <div class="obprog"><div class="obin" id="prog"></div></div>
    <div class="obbody"><div class="obin">
      ${prof?.status === "draft" && prof.reviewNote ? html`<div class="alert" style="margin-bottom:14px"><b>${t("join.revoked")}</b><p style="margin-top:6px">${prof.reviewNote}</p><p style="margin-top:6px">${t("join.revoked_body")}</p></div>` : ""}
      ${prof?.status === "rejected" && prof.reviewNote ? html`<div class="alert" style="margin-bottom:14px"><b>${t("join.reject_reason")}</b><p style="margin-top:6px">${prof.reviewNote}</p></div>` : ""}
      ${panels.map((x, i) => html`<div class="obpanel" data-p="${i}">${x}</div>`)}
      <div class="obacts"><button type="button" class="b obtmp" id="tmp">${t("ob.save_draft")}</button><button type="button" class="obnext" id="next">${t("common.next")}</button></div>
    </div></div></div>`);
  bindV14(el);
  const acctBox = el.querySelector("#pa");
  if (acctBox) renderPayoutAccount(acctBox);

  // ── 사진 ──
  const drawPhoto = () => {
    el.querySelector("#phv").innerHTML = String(photo.url ? html`<span class="w5pic ph"><img src="${photo.url}" alt=""></span>` : pic({ displayName: el.querySelector("#dn")?.value ?? "" }, "w5pic"));
  };
  if (photo.id) api.mediaAccess(photo.id).then((r) => ((photo.url = r.url), drawPhoto())).catch(() => {});
  el.querySelector("#phf").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const input = e.target;
    const msg = el.querySelector("#phm");
    await busy(input, async () => {
      checkPhoto(file);
      const id = await uploadOne(file, undefined, msg, "profile");
      if (profile) await api.setExpertPhoto(id);
      photo = { id, url: URL.createObjectURL(file) };
      drawPhoto();
    });
    msg.textContent = t("ob.photo_hint");
    input.value = ""; // 실패한 뒤 같은 사진을 다시 골라도 올라가게
  });

  // ── 분야 칩 ──
  el.addEventListener("click", (e) => {
    const c = e.target.closest("[data-cat]");
    if (!c) return;
    if (picked.has(c.dataset.cat)) picked.delete(c.dataset.cat);
    else if (picked.size >= 10) return toast(t("join.max_fields"));
    else picked.add(c.dataset.cat);
    c.classList.toggle("on");
  });
  // 자기소개 글자 수
  const bioEl = el.querySelector("#bio");
  const bioCount = () => (el.querySelector("#bion").textContent = t("ob.chars", { n: bioEl.value.trim().length }));
  bioEl.addEventListener("input", bioCount);
  bioCount();

  // ── 초대코드 ──
  const refEl = el.querySelector("#ref");
  if (refEl) {
    const refInfo = el.querySelector("#refInfo");
    const checkRef = async () => {
      const code = refEl.value.trim();
      if (!code) return;
      try {
        const { referrer } = await api.referralCode(code);
        refInfo.textContent = t("join.ref_found", { name: referrer.displayName || t("join.unnamed") });
      } catch (err) {
        if (err.status !== 404 && err.status !== 400) return;
        refInfo.textContent = err.status === 400 ? t("ob.invite_own") : t("ob.invite_not_found");
        if (code.toUpperCase() === storedRef()) clearRef();
      }
    };
    refEl.addEventListener("change", checkRef);
    checkRef();
  }

  // ── 값 모으기 ──
  const v = (id) => el.querySelector(id)?.value.trim() ?? "";
  const body = () => {
    const b = { categoryIds: [...picked], ...collectV14(el) };
    if (v("#dn")) b.displayName = v("#dn");
    b.headline = v("#hl");
    b.bio = v("#bio");
    const gd = el.querySelector('input[name="gd"]:checked')?.value;
    if (gd) b.gender = gd;
    b.landingPhoto = el.querySelector("#lph").checked;
    if (/^\d{4}$/.test(v("#by"))) b.birthYear = Number(v("#by"));
    if (refEl?.value.trim()) b.referralCode = refEl.value.trim();
    return b;
  };
  const draftData = () => {
    let form;
    try {
      form = body();
    } catch {
      form = { categoryIds: [...picked] };
    }
    return { form, contact: { phone: v("#ph"), email: v("#em") }, photoId: photo.id, video: v("#yt") };
  };
  const showSaved = (flash) => {
    const s = el.querySelector("#saved");
    s.textContent = savedAt ? t("ob.saved_at", { time: hhmm(savedAt) }) : "";
    if (flash) {
      s.classList.remove("fl");
      void s.offsetWidth;
      s.classList.add("fl");
    }
  };
  const saveDraft = async (nextStep = step) => {
    const r = await api.saveOnboardingDraft(nextStep, draftData());
    savedAt = r.draft?.savedAt ?? new Date().toISOString();
    showSaved(true);
  };

  // ── 단계별 필수 항목(서버도 심사 신청 때 다시 본다) ──
  const needKinds = () => {
    const c = profile?.career ?? {};
    const kinds = ["education"];
    if ((c.teaching ?? []).length || (c.judging ?? []).length || (c.performing ?? []).length) kinds.push("employment");
    if ((c.awards ?? []).length) kinds.push("award");
    return kinds;
  };
  let docs = [];
  const check = async () => {
    const has = (name) => el.querySelectorAll(`input[name="${name}"]:checked`).length > 0;
    if (step === 0) {
      if (!v("#dn")) throw new Error(t("join.need_name"));
      if (!photo.id) throw new Error(t("ob.need_photo"));
      if (!has("gd")) throw new Error(t("ob.need_gender"));
      const by = Number(v("#by"));
      if (!/^\d{4}$/.test(v("#by")) || by < 1920 || by > new Date().getFullYear() - 14) throw new Error(t("ob.need_birth"));
      if (!/^0\d{9,10}$/.test(v("#ph").replace(/-/g, ""))) throw new Error(t("ob.need_phone"));
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("#em"))) throw new Error(t("ob.need_email"));
    }
    if (step === 1 && !picked.size) throw new Error(t("join.need_field"));
    if (step === 2) {
      if (!has("v14goal")) throw new Error(t("join.need_target"));
      const goals = [...el.querySelectorAll('input[name="v14goal"]:checked')].map((x) => x.value);
      if (!goals.some((g) => has(`v14lv-${g}`))) throw new Error(t("ob.need_level"));
      if (!has("v14age")) throw new Error(t("join.need_age"));
    }
    if (step === 3 && !has("v14deg")) throw new Error(t("ob.need_degree"));
    if (step === 4) {
      const c = collectV14(el).career;
      if (!c.teaching.length && !c.awards.length && !c.judging.length && !c.performing.length && !c.management) {
        await confirmDialog({ title: t("ob.need_career"), body: t("ob.need_career_body"), ok: t("common.ok"), cancel: t("common.close") });
        return false;
      }
    }
    if (step === 5) {
      if (!v("#hl")) throw new Error(t("ob.need_headline"));
      if (!v("#v14line")) throw new Error(t("ob.need_line"));
      const n = el.querySelectorAll('input[name="v14spec"]:checked').length;
      if (n < 1 || n > 5) throw new Error(t("ob.need_spec"));
      if (v("#bio").length < 30) throw new Error(t("ob.need_bio"));
      if (!v("#v14style")) throw new Error(t("ob.need_style"));
      if (v("#yt") && !youtubeId(v("#yt"))) throw new Error(t("credentials.072"));
    }
    if (step === 6) {
      const missing = needKinds().filter((k) => !docs.some((d) => d.kind === k && d.status !== "rejected"));
      if (missing.length) throw new Error(t("ob.need_docs", { kinds: missing.map((k) => DOC_KINDS.find(([x]) => x === k)[1]).join(" · ") }));
      if (!el.querySelector("#agree").checked) throw new Error(t("join.need_agree"));
    }
    return true;
  };

  // ── 서버에 저장(다음 · 심사 신청) ──
  const save = async () => {
    profile = (profile ? await api.updateExpertProfile(body()) : await api.createExpertProfile(body())).profile;
    if (profile.referrer) clearRef();
    if (step === 0) {
      await api.setExpertContact({ phone: v("#ph"), email: v("#em") });
      if (photo.id && profile.photoId !== photo.id) profile = { ...profile, photoId: (await api.setExpertPhoto(photo.id)).photoId };
    }
    if (step === 5 && v("#yt")) {
      const { media } = await api.expertDocuments();
      if (!media.some((m) => m.url === v("#yt"))) await api.addExpertMedia({ url: v("#yt"), title: t("tv.intro_video") });
    }
  };

  // ── 7단계: 서류 · 미리보기 ──
  const drawDocs = () =>
    view(el.querySelector("#docs"), () => api.expertDocuments(), (c) => {
      docs = c.documents;
      const need = needKinds();
      return html`${DOC_KINDS.filter(([k]) => need.includes(k)).map(([k, name, hint]) => {
        const mine = docs.filter((d) => d.kind === k);
        return html`<div class="obdoc"><div><b>${name}</b><p class="note">${hint}</p>
          ${mine.map((d) => html`<p class="obdf"><span class="st ${DOC_ST[d.status]?.[1] ?? "m"}">${DOC_ST[d.status]?.[0] ?? d.status}</span> ${d.title}${d.reviewNote ? html` <small class="note">· ${d.reviewNote}</small>` : ""} <button type="button" class="lnk" data-deldoc="${d.id}">${t("credentials.023")}</button></p>`)}</div>
          <label class="b sm">${mine.length ? t("ob.add_more") : t("ob.upload")}<input type="file" data-kind="${k}" accept="image/*,application/pdf" hidden></label></div>`;
      })}`;
    });
  const previewTc = () => {
    let b = {};
    try {
      b = body();
    } catch {
      /* 잘못 적은 연도는 미리보기에서 빼고 본다 */
    }
    return {
      ...(profile ?? {}),
      ...b,
      id: profile?.id ?? "me",
      photoUrl: photo.url,
      photoId: null,
      categories: data.categories.filter((c) => picked.has(c.id)),
      stats: { reviewCount: 0, commentCount: 0, favoriteCount: 0 },
      isNew: true,
    };
  };
  const detailHtml = (tc) => html`<div class="w5F tpv6"><div class="fpr"><div class="fin">
      <div class="id"><span class="av">${pic(tc)}</span><div><h1>${tc.displayName ?? ""}</h1>
        ${tc.headline ? html`<p class="tl">${tc.headline}</p>` : ""}<p class="sm">${heroSub(tc, ageBandOf(tc.birthYear))}</p>${heroChips(tc)}</div></div>
      <div class="kp kp3"><div><i>★</i><span><small>${t("teacher.v6_kp_reviews")}</small><b>${t("ob.new_rating")}</b></span></div><div><i class="p">♪</i><span><small>${t("teacher.total_comments")}</small><b>0</b></span></div><div><i class="g">♥</i><span><small>${t("v15.kp_fav")}</small><b>0</b></span></div></div>
    </div></div>
    <div class="fin fpb"><div class="mc" style="width:100%"><section><h2>${t("teacher.v6_about")}</h2>${aboutHtml(tc, video && youtubeId(video) ? [{ url: video }] : [])}</section>
      <section><h2>${t("tv.sec_career")}</h2>${careerHtml(tc, { verified: false, schools: [] })}</section></div></div></div>`;
  const cardHtml = (tc) => html`<div class="w5g4f obpvc">${teacherCard(tc, { loggedIn: true })}</div>`;
  const drawPreview = () => {
    const tc = previewTc();
    el.querySelector("#pv").innerHTML = String(html`<div class="obpvrow"><div>${cardHtml(tc)}</div><div class="obpvd"><div class="obpvz">${detailHtml(tc)}</div></div></div>
      <p style="margin-top:10px"><button type="button" class="lnk" id="pvbig">${t("ob.preview_big")} ⤢</button></p>`);
  };
  const bigPreview = () => {
    const tc = previewTc();
    let mode = "detail";
    const ov = document.createElement("div");
    ov.className = "obbig";
    const draw = () => {
      ov.innerHTML = String(html`<div class="obbigh"><div class="gtabs"><button type="button" data-m="detail" class="${mode === "detail" ? "on" : ""}">${t("ob.pv_detail")}</button><button type="button" data-m="card" class="${mode === "card" ? "on" : ""}">${t("ob.pv_card")}</button></div><button type="button" class="b sm" data-close>${t("common.close")}</button></div>
        <div class="obbigb">${mode === "detail" ? detailHtml(tc) : html`<div class="fin" style="padding:40px 0">${cardHtml(tc)}</div>`}</div>`);
    };
    const onKey = (e) => e.key === "Escape" && close();
    const close = () => (document.removeEventListener("keydown", onKey), ov.remove());
    ov.addEventListener("click", (e) => {
      const m = e.target.closest("[data-m]");
      if (m) return ((mode = m.dataset.m), draw());
      if (e.target.closest("[data-close]")) close();
      if (e.target.closest("a")) e.preventDefault();
    });
    document.addEventListener("keydown", onKey);
    draw();
    document.body.append(ov);
  };
  el.addEventListener("click", async (e) => {
    if (e.target.closest("#pvbig")) return bigPreview();
    if (e.target.closest("#pv a, #pv [data-href]")) return e.preventDefault();
    const del = e.target.closest("[data-deldoc]");
    if (del && (await confirmDialog({ title: t("credentials.067"), body: t("credentials.055"), ok: t("credentials.023"), danger: true })))
      busy(del, async () => (await api.deleteExpertDocument(del.dataset.deldoc), drawDocs()));
  }, true);
  el.addEventListener("change", (e) => {
    const inp = e.target.closest("[data-kind]");
    const file = inp?.files?.[0];
    if (!file) return;
    busy(null, async () => {
      const fileId = await uploadOne(file, undefined, undefined, "verification");
      const name = DOC_KINDS.find(([k]) => k === inp.dataset.kind)[1];
      await api.addExpertDocument({ kind: inp.dataset.kind, title: `${name} · ${file.name}`.slice(0, 100), fileId });
      toast(t("credentials.066"));
      drawDocs();
    });
  });

  // ── 단계 보기 ──
  const left = () => MINUTES.slice(step).reduce((a, b) => a + b, 0);
  const show = () => {
    el.querySelectorAll(".obpanel").forEach((pn) => (pn.hidden = Number(pn.dataset.p) !== step));
    el.querySelector("#prog").innerHTML = String(html`<div class="oblb"><b>${step + 1} / ${STEPS.length} · ${STEPS[step]}</b><span>${t("join.minutes_left", { n: left() })}</span></div>
      <div class="obseg">${STEPS.map((n, i) => html`<div class="${i < step ? "dn" : i === step ? "on" : ""}"><i></i><span>${n}</span></div>`)}</div>`);
    el.querySelector("#prev").classList.toggle("dim", step === 0);
    el.querySelector("#next").textContent = step === STEPS.length - 1 ? t("join.apply") : t("common.next");
    if (step === STEPS.length - 1) {
      drawDocs();
      drawPreview();
    }
  };
  const goStep = (to) => {
    step = to;
    show();
    window.scrollTo({ top: 0 });
  };
  show();
  showSaved(false);
  if (draft && opts.step === undefined) setTimeout(() => toast(t("ob.draft_loaded")), 300);
  el.querySelector("#prev").addEventListener("click", () => (step > 0 ? goStep(step - 1) : go("/")));
  el.querySelector("#tmp").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      await saveDraft();
      toast(t("ob.draft_saved"));
    }),
  );
  el.querySelector("#next").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      if (!(await check())) return;
      await save();
      if (step < STEPS.length - 1) {
        await saveDraft(step + 1).catch(() => {});
        return goStep(step + 1);
      }
      await api.submitExpertProfile();
      await refreshMe();
      document.body.classList.remove("onb");
      joinPage(host);
    }),
  );
}

// ───────────────────────── 제출 완료(심사 중) ─────────────────────────
function submittedView(el, data) {
  document.body.classList.remove("onb");
  el.innerHTML = String(html`<div class="obdone"><div class="obdi">
    <i class="obck">✓</i><h1>${t("ob.done_title")}</h1><p class="sub">${t("ob.done_body")}</p>
    <div class="obc" style="text-align:left;margin-top:24px"><h3>${t("ob.done_next")}</h3>
      <ol class="obol"><li>${t("ob.setup1")}</li>${data.acct?.available === false ? "" : html`<li>${t("ob.setup2")}</li>`}<li>${t("ob.setup3")} <small class="note">${t("join.optional")}</small></li></ol></div>
    ${canAccount(data) ? html`<div style="text-align:left;margin-top:14px">${accountCard(data)}</div>` : ""}
    <p class="note" style="margin-top:16px">${t("ob.done_every_login")}</p></div></div>`);
  const acctBox = el.querySelector("#pa");
  if (acctBox) renderPayoutAccount(acctBox);
}

// ───────────────────────── 승인 · 시작 준비 ─────────────────────────
function approvedView(el, data) {
  document.body.classList.remove("onb");
  const s = data.setup ?? {};
  const items = [
    [1, t("ob.setup1"), t("ob.setup1_sub"), s.hasProduct, true],
    // 정산 계좌 등록 창구가 없는 환경이면 필수가 아니다(열리면 정산 화면에서 등록)
    [2, t("ob.setup2"), s.accountAvailable === false ? t("ob.a_soon") : t("ob.setup2_sub"), s.hasAccount, s.accountAvailable !== false],
    [3, t("ob.setup3"), t("ob.setup3_sub"), s.hasNote, false],
  ];
  const next = items.find(([, , , done, req]) => req && !done) ?? items[2];
  el.innerHTML = String(html`<div class="obdone"><div class="obdi">
    <i class="obck">✓</i><h1>${t("ob.ok_title")}</h1><p class="sub">${t("ob.ok_welcome", { name: data.profile.displayName ?? "" })}</p>
    <p style="margin-top:6px"><b>${t("ob.ok_three")}</b></p>
    <div class="obsetup">${items.map(([n, name, sub, done, req]) => html`<div class="obsc${done ? " dn" : ""}"><span class="n">${done ? "✓" : n}</span><div><b>${name}</b> <small class="${req ? "rq" : "note"}">${done ? t("ob.done") : req ? t("join.required") : t("join.optional")}</small><p class="note">${sub}</p></div></div>`)}</div>
    <p class="note" style="margin-top:12px">${t("hd.locked_setup")}</p>
    <button type="button" class="obnext" style="margin-top:18px" data-setup="${next[0]}">${next[1]}</button></div></div>`);
  el.querySelector("[data-setup]").addEventListener("click", (e) => setupView(el, data, Number(e.currentTarget.dataset.setup)));
}

/** 시작 준비 n단계(1 상품 · 2 정산 계좌 · 3 악보마켓) — 가입과 같은 전체 화면 틀 */
async function setupView(host, data, n) {
  document.body.classList.add("onb");
  const el = fresh(host);
  const names = [t("ob.setup1"), t("ob.setup2"), t("ob.setup3")];
  const frame = (body, acts) => html`<div class="onbw">
    <div class="obtop"><div class="obin"><button type="button" class="obback" data-back>‹ ${t("common.prev")}</button></div></div>
    <div class="obprog"><div class="obin"><div class="oblb"><b>${n} / 3 · ${names[n - 1]}</b><span>${t("ob.setup_left")}</span></div>
      <div class="obseg">${names.map((x, i) => html`<div class="${i + 1 < n ? "dn" : i + 1 === n ? "on" : ""}"><i></i><span>${x}</span></div>`)}</div></div></div>
    <div class="obbody"><div class="obin">${body}<div class="obacts">${acts}</div></div></div></div>`;
  const back = () => {
    document.body.classList.remove("onb");
    joinPage(host);
  };
  const after = async () => {
    await refreshMe();
    if (n < 3) return setupView(host, { ...data, setup: session.setup }, n + 1);
  };
  if (n === 1) {
    const exp = await api.expert(data.profile.id).catch(() => null);
    const incl = exp?.expert?.policies?.crit_included_minutes;
    const cats = data.profile.categories ?? [];
    el.innerHTML = String(frame(html`<section class="obc"><h3>${t("ob.p_how")}</h3><ol class="obol"><li>${t("ob.p_how1")}</li><li>${t("ob.p_how2")}</li><li>${t("ob.p_how3")}</li></ol></section>
      <section class="obc"><h3>${t("ob.p_price")} <i class="rq">${t("join.required")}</i></h3>
        ${cats.length > 1 ? html`<label class="lab">${t("pro.041")}</label><select class="inp" id="cat">${cats.map((c) => html`<option value="${c.id}">${td(c.name)}</option>`)}</select>` : ""}
        <div class="row" style="gap:12px;flex-wrap:wrap"><div style="flex:1;min-width:200px"><label class="lab">${typeof incl === "number" ? t("ob.p_base", { min: incl }) : t("ob.p_base_plain")}</label><input class="inp" id="pb" type="number" min="1000" step="1000" value="50000"></div>
          <div style="flex:1;min-width:200px"><label class="lab">${t("ob.p_per")}</label><input class="inp" id="pm" type="number" min="1000" step="1000" value="10000"></div></div>
        <p class="note" style="margin-top:6px">${t("ob.p_reco")}</p><p class="note" id="pex" style="margin-top:6px"></p></section>
      <section class="obc"><h3>${t("ob.p_week")}</h3><div class="chips">${[["", t("ob.p_unlimited")], ["3", "3"], ["5", "5"], ["10", "10"]].map(([k, nm], i) => html`<label class="chip"><input type="radio" name="wl" value="${k}"${chk(i === 0)}> ${k ? t("ob.p_week_n", { n: nm }) : nm}</label>`)}</div></section>
      <section class="obc"><h3>${t("ob.p_items")}</h3><ul class="obol"><li>${t("tv.get_note")}</li><li>${t("tv.get_answers")}</li><li>${t("tv.get_fix")}</li><li>${t("tv.get_scores")}</li></ul></section>`,
      html`<button type="button" class="obnext" id="go">${t("ob.p_make")}</button>`));
    const ex = () => {
      const b = Number(el.querySelector("#pb").value) || 0;
      const m = Number(el.querySelector("#pm").value) || 0;
      if (typeof incl !== "number") return (el.querySelector("#pex").textContent = "");
      el.querySelector("#pex").textContent = [5, 8, 12].map((x) => `${t("ob.p_min", { n: x })} ${won(b + Math.max(0, x - incl) * m)}`).join(" · ");
    };
    el.addEventListener("input", ex);
    ex();
    el.querySelector("#go").addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        const priceKrw = Number(el.querySelector("#pb").value);
        const perMinuteKrw = Number(el.querySelector("#pm").value);
        if (!(priceKrw >= 1000) || priceKrw % 1000) throw new Error(t("ob.p_unit"));
        if (perMinuteKrw && perMinuteKrw % 1000) throw new Error(t("ob.p_unit"));
        const categoryId = el.querySelector("#cat")?.value ?? cats[0]?.id;
        if (!categoryId) throw new Error(t("pro.050"));
        const cat = cats.find((c) => c.id === categoryId);
        await api.createService({ categoryId, title: t("ob.p_title", { field: td(cat?.name) ?? "" }).trim(), mediaType: "video", priceKrw, ...(perMinuteKrw ? { perMinuteKrw } : {}) });
        const wl = el.querySelector('input[name="wl"]:checked')?.value;
        await api.setAcceptQuota({ weeklyLimit: wl ? Number(wl) : null }).catch(() => {});
        toast(t("pro.077"));
        await after();
      }),
    );
  } else if (n === 2) {
    el.innerHTML = String(frame(html`<section class="obc"><h3>${t("ob.a_who")}</h3><p class="obs">${t("ob.a_tax")}</p></section><section class="obc" id="pa"></section>`,
      html`<button type="button" class="obnext" id="go">${t("common.next")}</button>`));
    renderPayoutAccount(el.querySelector("#pa"));
    el.querySelector("#go").addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        await refreshMe();
        if (!session.setup?.hasAccount && session.setup?.accountAvailable !== false) throw new Error(t("ob.a_need"));
        await after();
      }),
    );
  } else {
    // 웹 v16: 이 자리에서 바로 악보를 올린다(상품 관리 › 악보 올리기와 같은 양식). 건너뛰어도 된다
    el.innerHTML = String(frame(html`<section class="obc"><h3>${t("ob.setup3")} <i class="op">${t("join.optional")}</i></h3><p class="obs">${t("ob.m_body")}</p><ul class="obol" id="mtips" hidden><li>${t("ob.m_1")}</li><li>${t("ob.m_2")}</li><li>${t("ob.m_3")}</li></ul></section><div id="nf"></div>`,
      html`<button type="button" class="b obtmp" id="skip">${t("ob.m_skip")}</button><button type="button" class="obnext" id="go">${t("ob.m_go")}</button>`));
    const finish = (to, msg = t("ob.ready")) => {
      document.body.classList.remove("onb");
      toast(msg);
      go(to);
    };
    const form = await proNotePage(el.querySelector("#nf"), { params: { id: "new" }, embed: true }).catch(() => null);
    // 양식을 띄울 수 없으면(분야 없음 등) 안내만 보이고 올리기 화면으로 보낸다
    if (!form) el.querySelector("#mtips").hidden = false;
    el.querySelector("#skip").addEventListener("click", () => finish("/pro"));
    el.querySelector("#go").addEventListener("click", (e) =>
      form
        ? busy(e.currentTarget, async () => {
            await form.submit();
            finish("/pro/services?tab=market", t("mk.up_submitted"));
          })
        : finish("/pro/notes/new"),
    );
  }
  el.querySelector("[data-back]").addEventListener("click", () => (n > 1 ? setupView(host, data, n - 1) : back()));
}
