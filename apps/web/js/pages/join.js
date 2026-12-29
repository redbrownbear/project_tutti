// 선생님 가입 — 시안 web v16(12.21 수정분): 전체 화면 7단계 + 임시저장, 제출 완료 화면.
//  - 가입 중(작성 중 · 반려)에는 머리줄 없이 화면 전체에 단계를 보여 준다(#ob16). 위 줄(이전 · 임시저장 시각)과 진행 막대는 고정, 아래만 스크롤.
//  - 「다음」은 그 단계 필수 항목을 확인하고(빠진 게 있으면 무엇이 빠졌는지 아래에 보여 준다) 서버에 저장한다.
//    「임시저장」은 단계와 입력을 서버(expert_onboarding_drafts)에 두고, 다시 들어오면 그 단계부터 이어 쓴다. 심사 신청하면 지운다.
//  - 심사 중: 「제출했어요」(로그인할 때마다 이 화면). 승인 뒤 화면 · 시작 준비 3단계는 ob-setup.js.
// 칸 · 값 모으기는 ob-form.js(마이페이지 「수정」 팝업 ob-edit.js와 같이 쓴다). 값 검사는 서버가 다시 한다(experts/profileFields.ts · onboarding.ts).
import { api } from "../api.js";
import { clearRef, storedRef } from "../referral.js";
import { go } from "../router.js";
import { refreshMe, session } from "../session.js";
import { busy, confirmDialog, html, raw, toast, view } from "../shared/ui.js";
import { t } from "../shared/i18n.js";
import { checkPhoto, uploadOne } from "../upload.js";
import { youtubeId } from "./credentials.js";
import { STEPS, br, careerPopup, check, docName, docsHtml, errBox, formState, grp, hasCareer, loadSchools, markErrors, missing, onChange, onClick, onInput, profileBody, ready, stepBody } from "./ob-form.js";
import { approvedView, setupView } from "./ob-setup.js";
import { aboutHtml, ageBandOf, careerHtml, heroChips, heroSub } from "./teacher-view.js";
import { pic, teacherCard } from "./v6-parts.js";

const DOC_REJECTED = t("credentials.015");
// 화면마다 새 상자에 그린다(같은 el에 붙인 이벤트가 다음 화면에 남지 않게)
const fresh = (host) => {
  const d = document.createElement("div");
  host.replaceChildren(d);
  return d;
};
const hhmm = (iso) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });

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
    const back = () => joinPage(el);
    if (opts.setup) return setupView(el, data, opts.setup, back);
    if (s.hasProduct && (s.hasAccount || s.accountAvailable === false)) return go("/pro", { replace: true });
    return approvedView(el, data, back);
  }
  return onboardingView(el, data, opts);
}

// ───────────────────────── 학생에게 보이는 모습(카드 · 상세) ─────────────────────────
/** 화면 값으로 만든 선생님 정보(공개 API 모양) */
export function previewTc(F, profile, categories) {
  return {
    ...(profile ?? {}),
    ...profileBody(F),
    displayName: F.nm.trim() || profile?.displayName || "",
    id: profile?.id ?? "me",
    photoUrl: F.photoUrl,
    photoId: null,
    categories: categories.filter((c) => F.cats.includes(c.id)),
    stats: { reviewCount: 0, commentCount: 0, favoriteCount: 0 },
    isNew: true,
  };
}
const detailHtml = (tc, video) => html`<div class="w5F tpv6"><div class="fpr"><div class="fin">
    <div class="id"><span class="av">${pic(tc)}</span><div><h1>${tc.displayName ?? ""}${tc.englishName ? html`<em class="w15rom">${tc.englishName}</em>` : ""}</h1>
      ${tc.headline ? html`<p class="tl">${tc.headline}</p>` : ""}<p class="sm">${heroSub(tc, ageBandOf(tc.birthYear))}</p>${heroChips(tc)}</div></div>
    <div class="kp kp3"><div><i>★</i><span><small>${t("teacher.v6_kp_reviews")}</small><b>0</b></span></div><div><i class="p">♪</i><span><small>${t("teacher.total_comments")}</small><b>0</b></span></div><div><i class="g">♥</i><span><small>${t("v15.kp_fav")}</small><b>0</b></span></div></div>
  </div></div>
  <div class="fin fpb"><aside class="sn">${[t("teacher.v6_about"), t("tv.sec_career"), t("v15.sec_comment"), t("v15.sec_notes"), t("teacher.v6_reviews")].map((n, i) => html`<button type="button" class="${i === 0 ? "on" : ""}" tabindex="-1">${n}</button>`)}</aside><div class="mc"><section><h2>${t("teacher.v6_about")}</h2>${aboutHtml(tc, video && youtubeId(video) ? [{ url: video }] : [])}</section>
    <section><h2>${t("tv.sec_career")}</h2><p class="w15ok wt">${t("v17a.doc_wait")}</p>${careerHtml(tc, { verified: false, schools: [] })}</section></div></div></div>`;
const cardHtml = (tc) => html`<div class="w5g4f obpvc">${teacherCard(tc, { loggedIn: true })}</div>`;
/** 7단계 「학생에게 이렇게 보여요」: 크게 보기 버튼(카드 · 상세를 전체 화면으로) */
const previewHtml = () => html`<div class="w15pv"><button type="button" class="w15big" data-pvbig><span><b>${t("ob.preview_big")}</b><small>${t("o16.pv_big_sub")}</small></span><u>›</u></button></div>`;
/** 실제 크기 미리보기(전체 화면). 탭: 선생님 상세 화면 · 선생님 찾기 카드 */
export function bigPreview(tc, video = "") {
  let tab = "pd";
  const ov = document.createElement("div");
  ov.id = "ob16pv";
  ov.setAttribute("role", "dialog");
  ov.setAttribute("aria-label", t("o16.pv_title"));
  const draw = () => {
    ov.innerHTML = String(html`<div class="hd"><span><b>${t("o16.pv_title")}</b> <small>${t("o16.pv_real")}</small></span><div class="tb"><button type="button" data-pvt="pd" class="${tab === "pd" ? "on" : ""}">${t("o16.pv_detail")}</button><button type="button" data-pvt="cd" class="${tab === "cd" ? "on" : ""}">${t("o16.pv_card_tab")}</button></div><button type="button" class="x" data-pvx>${t("common.close")}</button></div>
      <div class="sc">${tab === "cd" ? html`<div class="cd"><div class="w5Fx">${cardHtml(tc)}</div></div>` : html`<div class="pg"><div class="w5Fx">${detailHtml(tc, video)}</div></div>`}</div>`);
  };
  const onKey = (e) => e.key === "Escape" && close();
  const close = () => (document.removeEventListener("keydown", onKey, true), ov.remove());
  ov.addEventListener("click", (e) => {
    const m = e.target.closest("[data-pvt]");
    if (m) return ((tab = m.dataset.pvt), draw());
    if (e.target.closest("[data-pvx]")) return close();
    if (e.target.closest("a, [data-href]")) e.preventDefault();
  });
  document.addEventListener("keydown", onKey, true);
  draw();
  document.body.append(ov);
}

// ───────────────────────── 「어디에 보여요?」(내 소개 단계) ─────────────────────────
// 칸 → [제목 문구, 이름, 비었을 때 예시, [[탭, 설명, 화면(pd 상세 · cd 카드), 표시할 자리]]]
const WHERE = {
  short: ["v17a.wh_title1", "join.headline", "v17a.wh_ex_short", [["v17a.wh_tab_pd", "v17a.wh_short_pd", "pd", ".fpr .tl"], ["v17a.wh_tab_cd", "v17a.wh_short_cd", "cd", ".w17cb q"]]],
  intro: ["v17a.wh_title2", "o16.intro", "v17a.wh_ex_intro", [["v17a.wh_tab_pd", "v17a.wh_intro", "pd", ".abt"]]],
  yt: ["v17a.wh_title2", "tv.intro_video", "", [["v17a.wh_tab_pd", "v17a.wh_yt", "pd", ".w15yt"]]],
};
/** 적은 내용이 학생 화면 어디에 보이는지: 선생님 상세 · 카드를 그대로 그리고 그 자리만 밝게 보여 준다. tcOf(F)는 화면 값 → 선생님 정보 */
export function wherePopup(key, F, tcOf, opener) {
  const [title, nameKey, sample, spots] = WHERE[key];
  const empty = !F[key].trim() || (key === "yt" && !youtubeId(F.yt));
  const f = { ...F, nm: F.nm.trim() || t("join.name"), ...(empty && sample ? { [key]: t(sample) } : {}) };
  const tc = tcOf(f);
  const video = key === "yt" && empty ? "https://youtu.be/dQw4w9WgXcQ" : f.yt;
  const name = t(nameKey);
  let at = 0;
  const ov = document.createElement("div");
  ov.id = "w17wh";
  const place = () => {
    const vw = ov.querySelector(".vw");
    const box = vw.firstElementChild;
    const page = box.firstElementChild;
    const spot = box.lastElementChild;
    const el = page.querySelector(spots[at][3]);
    spot.hidden = !el;
    if (!el) return;
    if (spots[at][2] === "pd" && window.innerWidth > 760) page.style.zoom = vw.clientWidth / 1100;
    const a = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const left = Math.max(3, a.left - b.left - 6);
    Object.assign(spot.style, { left: `${left}px`, top: `${a.top - b.top - 6}px`, width: `${Math.min(a.width + 12, b.width - left - 3)}px`, height: `${a.height + 12}px` });
    spot.classList.toggle("rt", a.right - b.left + 18 + spot.firstElementChild.offsetWidth < b.width && a.height < 100);
    vw.scrollTop = Math.max(0, a.top - b.top - (vw.clientHeight - Math.min(a.height, vw.clientHeight - 80)) / 2);
  };
  const draw = () => {
    const [, desc, kind] = spots[at];
    ov.innerHTML = String(html`<div class="bx" role="dialog" aria-modal="true" aria-labelledby="w17whT"><div class="hd"><h3 id="w17whT">${t(title, { name })}</h3><button type="button" class="x" data-whx aria-label="${t("common.close")}">✕</button></div>
      ${spots.length > 1 ? html`<div class="tb">${spots.map(([n], i) => html`<button type="button" data-whp="${i}" aria-pressed="${String(i === at)}"${i === at ? raw(' class="on"') : ""}>${t(n)}</button>`)}</div>` : ""}
      <p>${t(desc)}${empty ? html` <em>${t("v17a.wh_empty")}</em>` : ""}</p><div class="vw ${kind}" tabindex="0" role="img" aria-label="${t(desc)}"><div class="in"><div class="w5Fx" inert>${kind === "cd" ? teacherCard(tc, { loggedIn: true }) : detailHtml(tc, video)}</div><i class="sp"><b>${name}</b></i></div></div>
      <div class="ft"><button type="button" class="ok" data-whx>${t("common.ok")}</button></div></div>`);
    place();
    (ov.querySelector(".tb .on") ?? ov.querySelector(".ok")).focus({ preventScroll: true });
  };
  const close = () => {
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", place);
    ov.remove();
    opener?.focus({ preventScroll: true });
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      const L = [...ov.querySelectorAll(".bx button, .vw")];
      const i = L.indexOf(document.activeElement);
      if (i < 0 || i === (e.shiftKey ? 0 : L.length - 1)) {
        e.preventDefault();
        L[e.shiftKey ? L.length - 1 : 0].focus();
      }
    }
  };
  ov.addEventListener("click", (e) => {
    const p = e.target.closest("[data-whp]");
    if (p) return ((at = Number(p.dataset.whp)), draw());
    if (e.target === ov || e.target.closest("[data-whx]")) close();
  });
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", place);
  document.body.append(ov);
  draw();
}

// ───────────────────────── 가입 7단계 ─────────────────────────
function onboardingView(host, data, opts) {
  document.body.classList.add("onb");
  const el = fresh(host);
  const draft = data.draft;
  const prof = data.profile;
  // 임시저장 값이 서버 값보다 나중 것이라 위에 덮는다
  const F = formState({
    profile: prof,
    form: draft?.data?.form,
    contact: draft?.data?.contact ?? data.contact,
    photoId: draft?.data?.photoId,
    video: draft?.data?.video,
    categories: data.categories,
    referralCode: draft?.data?.form?.referralCode ?? storedRef(),
  });
  let S = Math.min(Math.max(Number(opts.step ?? draft?.step ?? 0) || 0, 0), STEPS.length - 1);
  let profile = prof;
  let savedAt = draft?.savedAt ?? null;
  let errs = [];
  let errStep = -1;
  let docs = [];
  let schools = [];
  const refEditable = !prof?.referrer && (!prof || (prof.status === "draft" && !prof.reviewNote));
  const last = STEPS.length - 1;
  const ctx = () => ({
    categories: data.categories,
    schools,
    docs,
    invite: prof?.referrer
      ? grp(t("join.referrer"), "", -1, html`<p class="obcap" style="margin:0">${t("join.referred_by", { name: prof.referrer.displayName || t("join.unnamed") })}</p>`)
      : refEditable
        ? grp(t("ob.invite_code"), "", 0, html`<input class="obin" data-obf="ref" maxlength="16" placeholder="${t("ob.invite_placeholder")}" value="${F.ref}" autocapitalize="characters" autocomplete="off"><p class="obcap" data-refinfo></p>`)
        : "",
    docsHtml: docsHtml(F, docs, { rejected: DOC_REJECTED }),
    preview: S === last ? previewHtml() : "",
  });
  const left = () => STEPS.slice(S).reduce((a, s) => a + s.m, 0);
  const frame = () => {
    const st = STEPS[S];
    errs = errStep === S ? missing(F, S, ctx()) : [];
    return html`<div id="ob16" class="obA">
      <div class="obtop"><button type="button" class="obhp${S ? "" : " dim"}" data-obback>‹ ${t("common.prev")}</button><span class="sp"></span>${savedAt ? html`<span class="sv" data-sv><b class="w15t">${hhmm(savedAt)}</b> ${t("o16.saved")}</span>` : html`<span class="sv" data-sv></span>`}</div>
      <div class="obbA"><div class="seg">${STEPS.map((_, i) => html`<i class="${i < S ? "dn" : i === S ? "on" : ""}"></i>`)}</div><div class="nm">${STEPS.map((s, i) => html`<span class="${i < S ? "dn" : i === S ? "on" : ""}">${s.n}</span>`)}</div>
        <div class="lb"><b>${S + 1} / ${STEPS.length} · ${st.n}</b><span>${t("join.minutes_left", { n: left() })}</span></div></div>
      <div class="obsc" id="obsc">
        ${prof?.status === "draft" && prof.reviewNote ? html`<div class="obalert"><b>${t("join.revoked")}</b><p>${prof.reviewNote}</p><p>${t("join.revoked_body")}</p></div>` : ""}
        ${prof?.status === "rejected" && prof.reviewNote ? html`<div class="obalert"><b>${t("join.reject_reason")}</b><p>${prof.reviewNote}</p></div>` : ""}
        <div class="obq"><h2>${br(st.q)}</h2>${st.d ? html`<p>${st.d}</p>` : ""}</div>${stepBody(F, S, ctx())}${errBox(errs)}
        <div class="obft"><button type="button" class="obtmp" data-obtmp>${t("ob.save_draft")}</button><button type="button" class="obnext" data-obnext${ready(F, S, ctx()) ? "" : raw(" data-obno")}>${S === last ? t("join.apply") : t("common.next")}</button></div>
      </div></div>`;
  };
  const nextState = () => el.querySelector("[data-obnext]")?.toggleAttribute("data-obno", !ready(F, S, ctx()));
  /** 빠진 항목 안내가 떠 있으면 지금 값으로 다시 맞춘다(채운 항목은 목록 · 빨간 테두리에서 빠진다) */
  const refreshErr = () => {
    if (errStep !== S) return;
    errs = missing(F, S, ctx());
    const old = el.querySelector(".oberr");
    if (old) old.outerHTML = String(errBox(errs));
    el.querySelectorAll(".oberrf, .oberrg").forEach((x) => x.classList.remove("oberrf", "oberrg"));
    markErrors(el, errs);
  };
  /** keep: 스크롤 · 입력 위치를 그대로 두고 다시 그린다 */
  const draw = (keep = false) => {
    const sc = el.querySelector("#obsc");
    const y = keep && sc ? sc.scrollTop : 0;
    const a = document.activeElement;
    const k = keep && el.contains(a) ? a.dataset?.obf : null;
    el.innerHTML = String(frame());
    el.querySelector("#obsc").scrollTop = y;
    if (errs.length) markErrors(el, errs);
    if (k) el.querySelector(`[data-obf="${k}"]`)?.focus();
    if (S === 0 && el.querySelector("[data-refinfo]")) checkRef();
  };
  const goStep = (to) => {
    S = to;
    draw();
    if (S === last) loadDocs();
    if (STEPS[S].k === "car" && !schools.length) loadSchools().then((xs) => xs.length && ((schools = xs), STEPS[S].k === "car" && draw(true)));
  };

  // ── 사진 ──
  if (F.photoId)
    api.mediaAccess(F.photoId).then((r) => {
      F.photoUrl = r.url;
      if (S === 0 || S === last) draw(true);
    }).catch(() => {});
  const pickPhoto = async (input) => {
    const file = input.files?.[0];
    if (!file) return;
    await busy(null, async () => {
      checkPhoto(file);
      const id = await uploadOne(file, undefined, el.querySelector("[data-obphm]") ?? undefined, "profile");
      if (profile) await api.setExpertPhoto(id);
      F.photoId = id;
      F.photoUrl = URL.createObjectURL(file);
    });
    draw(true);
  };

  // ── 초대코드 ──
  const checkRef = async () => {
    const info = el.querySelector("[data-refinfo]");
    const code = F.ref.trim();
    if (!info || !code) return;
    try {
      const { referrer } = await api.referralCode(code);
      if (info.isConnected) info.textContent = t("join.ref_found", { name: referrer.displayName || t("join.unnamed") });
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) return;
      if (info.isConnected) info.textContent = err.status === 400 ? t("ob.invite_own") : t("ob.invite_not_found");
      if (code.toUpperCase() === storedRef()) clearRef();
    }
  };

  // ── 임시저장 ──
  const draftData = () => ({ form: profileBody(F), contact: { phone: F.tel.trim(), email: F.em.trim() }, photoId: F.photoId, video: F.yt.trim() });
  const saveDraft = async (nextStep = S) => {
    const r = await api.saveOnboardingDraft(nextStep, draftData());
    savedAt = r?.draft?.savedAt ?? new Date().toISOString();
    const sv = el.querySelector("[data-sv]");
    if (sv) sv.innerHTML = String(html`<b class="w15t bl">${hhmm(savedAt)}</b> ${t("o16.saved")}`);
  };

  // ── 서버에 저장(다음 · 심사 신청) ──
  const save = async () => {
    const body = profileBody(F);
    profile = (profile ? await api.updateExpertProfile(body) : await api.createExpertProfile(body)).profile;
    if (profile.referrer) clearRef();
    if (S === 0) {
      await api.setExpertContact({ phone: F.tel.replace(/\D/g, ""), email: F.em.trim() });
      if (F.photoId && profile.photoId !== F.photoId) profile = { ...profile, photoId: (await api.setExpertPhoto(F.photoId)).photoId };
    }
    if (STEPS[S].k === "me" && F.yt.trim()) {
      const { media } = await api.expertDocuments();
      if (!media.some((m) => m.url === F.yt.trim())) await api.addExpertMedia({ url: F.yt.trim(), title: t("tv.intro_video") });
    }
  };

  // ── 7단계: 증명 서류 ──
  const drawDocs = () => {
    const box = el.querySelector("[data-obdocs]");
    if (!box) return;
    box.innerHTML = String(docsHtml(F, docs, { rejected: DOC_REJECTED }));
    refreshErr();
    nextState();
  };
  const loadDocs = () => api.expertDocuments().then((c) => ((docs = c.documents), drawDocs())).catch((err) => toast(err?.message ?? t("common.failed")));

  el.addEventListener("input", (e) => {
    const tg = e.target;
    if (!onInput(F, tg, el)) return;
    refreshErr();
    nextState();
  });
  el.addEventListener("change", (e) => {
    const tg = e.target;
    if (tg.matches("[data-obphoto]")) return void pickPhoto(tg);
    if (tg.dataset.obf === "ref") return void checkRef();
    if (tg.matches("[data-kind]")) {
      const file = tg.files?.[0];
      if (!file) return;
      return void busy(null, async () => {
        const fileId = await uploadOne(file, undefined, undefined, "verification");
        await api.addExpertDocument({ kind: tg.dataset.kind, title: `${docName(tg.dataset.kind)} · ${file.name}`.slice(0, 100), fileId });
        toast(t("credentials.066"));
        await loadDocs();
      });
    }
    if (!onChange(F, tg)) return;
    refreshErr();
    nextState();
  });
  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-pvbig]")) return bigPreview(previewTc(F, profile, data.categories), F.yt);
    if (e.target.closest("[data-obpv] a, [data-obpv] [data-href]")) return e.preventDefault();
    const del = e.target.closest("[data-deldoc]");
    if (del) {
      e.preventDefault();
      if (await confirmDialog({ title: t("credentials.067"), body: t("credentials.055"), ok: t("credentials.023"), danger: true })) busy(del, async () => (await api.deleteExpertDocument(del.dataset.deldoc), loadDocs()));
      return;
    }
    const c = e.target.closest("button");
    if (!c || !el.contains(c)) return;
    if (c.dataset.whb) return wherePopup(c.dataset.whb, F, (f) => previewTc(f, profile, data.categories), c);
    if ("obback" in c.dataset) return S > 0 ? goStep(S - 1) : go("/");
    if ("obtmp" in c.dataset)
      return busy(c, async () => {
        await saveDraft();
        toast(t("ob.draft_saved"));
      });
    if ("obnext" in c.dataset)
      return busy(c, async () => {
        if (STEPS[S].k === "car" && !hasCareer(F)) return careerPopup();
        const m = missing(F, S, ctx());
        if (m.length) {
          errStep = S;
          draw(true);
          return el.querySelector(".oberrg, .oberrf")?.scrollIntoView({ block: "center", behavior: "smooth" });
        }
        errStep = -1;
        await save();
        if (S < last) {
          await saveDraft(S + 1).catch(() => {});
          return goStep(S + 1);
        }
        await api.submitExpertProfile();
        await refreshMe();
        document.body.classList.remove("onb");
        joinPage(host);
      });
    const r = onClick(F, c, ctx());
    if (!r) return;
    if (r.toast) return toast(r.toast);
    draw(true);
  });

  goStep(S);
  if (draft && opts.step === undefined) setTimeout(() => toast(t("o16.draft_loaded", { time: hhmm(draft.savedAt) })), 300);
}

// ───────────────────────── 제출 완료(심사 중) ─────────────────────────
function submittedView(el, data) {
  document.body.classList.remove("onb");
  el.innerHTML = String(html`<div id="ob16" class="obA dn"><div class="obdone"><div class="ok">${check(34)}</div><h3>${t("ob.done_title")}</h3><p>${raw(t("o16.done_body"))}</p>
    <div class="nx"><b>${t("o16.done_next")}</b><ol><li>${t("ob.setup1")}</li>${data.acct?.available === false ? "" : html`<li>${t("ob.setup2")}</li>`}<li>${t("o16.done_market")}</li></ol></div>
    <p class="obwait">${t("o16.done_every_login")}</p></div></div>`);
}
