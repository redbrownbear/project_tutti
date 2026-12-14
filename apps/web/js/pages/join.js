// 선생님으로 시작하기 — 웹 v6(앱 v14 A안): 7단계(기본 정보 / 분야 / 레슨 대상 / 학력 / 경력 · 수상 / 소개 / 확인 · 제출)를
// 한 단계씩 보여 준다(칸 막대 + 남은 시간). 「나중에 하기」는 없고, 단계를 넘길 때마다 저장해 마지막 단계에서 서류를 올리고 심사를 신청한다.
import { api } from "../api.js";
import { EXPERT_STATUS } from "../labels.js";
import { clearRef, storedRef } from "../referral.js";
import { refreshMe, session } from "../session.js";
import { busy, html, state, toast, view } from "../shared/ui.js";
import { t, td } from "../shared/i18n.js";
import { renderCredentialEditor } from "./credentials.js";
import { bindV14, collectV14, v14Sections } from "./profile-v14.js";

const STEPS = [t("join.s_basic"), t("join.s_field"), t("join.s_target"), t("teacher.education"), t("join.s_career"), t("join.s_intro"), t("join.s_submit")];
// 단계마다 걸리는 시간(분) — 남은 시간 안내용
const MINUTES = [1, 1, 1, 1, 2, 2, 1];

export async function joinPage(el, opts = {}) {
  let step = Math.min(Math.max(Number(opts.step) || 0, 0), STEPS.length - 1);
  const data = await view(
    el,
    async () => {
      const [{ categories }, { profile, preregistrationOpen }] = await Promise.all([
        api.categories(),
        api.myExpertProfile().catch((err) => {
          if (err.status === 404) return { profile: null };
          throw err;
        }),
      ]);
      return { categories, profile, preregistrationOpen: preregistrationOpen === true };
    },
    ({ categories, profile: p, preregistrationOpen }) => {
      const st = p?.status;
      const editable = !p || st === "draft" || st === "rejected";
      // 추천 코드는 심사를 한 번도 받지 않은 작성 중일 때만 넣을 수 있다(서버도 막는다)
      const refEditable = !p?.referrer && (!p || (st === "draft" && !p.reviewNote));
      const picked = new Set((p?.categories ?? []).map((c) => c.id));
      const genres = categories.filter((c) => !c.parentId);
      const v14 = v14Sections(p, editable);
      return html`<div class="wrap"><div class="pgh"><a class="back" href="/my">${t("nav.my")}</a><div class="eyebrow">Teacher Application</div>
        <h1>${st === "approved" ? t("join.approved_title") : st === "pending" ? t("join.pending_title") : t("header.become_teacher")}</h1>
        <p>${st === "pending" ? t("join.pending_body") : st === "approved" ? t("join.approved_body") : t("join.start_body")}</p>
        ${st ? html`<p style="margin-top:12px"><span class="st ${EXPERT_STATUS[st]?.[1] ?? "m"}">${EXPERT_STATUS[st]?.[0] ?? st}</span>${p.preregistered ? html` <span class="st g">${t("join.prereg")}</span>` : ""}</p>` : ""}</div>
        ${preregistrationOpen && st !== "approved" ? html`<div class="alert gd" style="margin-bottom:16px"><b>${t("join.prereg_title")}</b><p style="margin-top:6px">${t("join.prereg_body")}</p></div>` : ""}
        ${st === "pending" || st === "approved" ? html`<div class="pn" style="margin-bottom:16px"><h3>${t("join.next_todo")}</h3><ol style="margin:0 0 0 18px;line-height:1.9"><li>${t("join.todo_products")}${st === "approved" ? html` <a class="lnk" href="/pro/services">${t("join.go")}</a>` : ` ${t("join.after_approval")}`}</li><li>${t("join.todo_times")}${st === "approved" ? html` <a class="lnk" href="/pro/lessons">${t("join.go")}</a>` : ` ${t("join.after_approval")}`}</li><li>${t("join.todo_account")}${st === "approved" ? html` <a class="lnk" href="/pro/settle">${t("join.go")}</a>` : ` ${t("join.after_approval")}`}</li></ol></div>` : ""}
        ${editable ? html`<div class="jbar" id="jbar"></div>` : ""}
        ${st === "draft" && p.reviewNote ? html`<div class="alert" style="margin-bottom:16px"><b>${t("join.revoked")}</b><p style="margin-top:6px">${p.reviewNote}</p><p style="margin-top:6px">${t("join.revoked_body")}</p></div>` : ""}
        ${st === "rejected" && p.reviewNote ? html`<div class="alert" style="margin-bottom:16px"><b>${t("join.reject_reason")}</b><p style="margin-top:6px">${p.reviewNote}</p></div>` : ""}
        <div class="cols"><div>
          <div class="pn" id="js1"><h3><i>1</i>${t("join.s_basic")}</h3>
            <label class="lab">${t("join.name")} <i class="rq">${t("join.required")}</i></label><input class="inp" id="dn" maxlength="30" value="${p?.displayName ?? ""}" ${editable ? "" : "disabled"}>
            ${v14.basic}
            <label class="lab">${t("join.headline")} <i class="op">${t("join.optional")}</i> <small class="note">${t("join.headline_hint")}</small></label><input class="inp" id="hl" maxlength="40" value="${p?.headline ?? ""}" ${editable ? "" : "disabled"}></div>
          <div class="pn" id="js2"><h3><i>2</i>${t("join.s_field")} <i class="rq">${t("join.required")}</i> <small>${t("join.up_to_10")}</small></h3>${
            genres.length
              ? genres.map((g) => {
                  const kids = categories.filter((c) => c.parentId === g.id);
                  const list = kids.length ? kids : [g];
                  const chipsOf = (xs) => html`<div class="chips">${xs.map((c) => html`<button type="button" class="chip${picked.has(c.id) ? " on" : ""}" data-cat="${c.id}" ${editable ? "" : "disabled"}>${td(c.name)}</button>`)}</div>`;
                  // 음악은 장르(클래식 · 실용음악 · 국악)별로 묶어 보여 준다
                  const byGenre = [["classical", t("genre.classical")], ["popular", t("genre.popular")], ["gugak", t("genre.gugak")]].map(([k, n]) => [n, list.filter((c) => c.genre === k)]).filter(([, xs]) => xs.length);
                  const rest = list.filter((c) => !c.genre);
                  return html`<span class="lab">${td(g.name)}${g.isOpen === false ? ` · ${t("home.coming_soon")}` : ""}</span>${byGenre.map(([n, xs]) => html`<small class="note">${n}</small>${chipsOf(xs)}`)}${rest.length ? chipsOf(rest) : ""}`;
                })
              : state.empty(t("home.no_fields"))
          }</div>
          <div class="pn" id="js3"><h3><i>3</i>${t("join.target_method")} <i class="rq">${t("join.required")}</i></h3><p class="note" style="margin:-8px 0 12px">${t("join.target_note")}</p>${v14.target}</div>
          <div class="pn" id="js4"><h3><i>4</i>${t("teacher.education")} <i class="op">${t("join.optional")}</i></h3>${v14.edu}</div>
          <div class="pn" id="js5"><h3><i>5</i>${t("join.s_career")} <i class="op">${t("join.optional")}</i></h3>${v14.career}</div>
          <div class="pn" id="js6"><h3><i>6</i>${t("join.s_intro")} <i class="op">${t("join.optional")}</i></h3>${v14.intro}
            <label class="lab">${t("join.bio")} <i class="op">${t("join.optional")}</i> <small class="note">${t("join.bio_hint")}</small></label><textarea class="inp" id="bio" maxlength="800" ${editable ? "" : "disabled"} placeholder="${t("join.bio_placeholder")}">${p?.bio ?? ""}</textarea></div>
          <div class="pn" id="js7"><h3><i>7</i>${t("join.s_submit")}</h3><h4 style="margin:0 0 8px">${t("join.docs")} <small class="note">${t("join.docs_hint")}</small></h4><div id="docs"></div>
            ${editable ? html`<label class="lab" style="display:flex;gap:8px;align-items:flex-start;margin-top:14px"><input type="checkbox" id="agree" style="margin-top:3px"><span><b>${t("join.agree")} <i class="rq">${t("join.required")}</i></b><br><small class="note">${t("join.agree_note")}</small></span></label>` : ""}</div>
          ${p?.referrer
            ? html`<div class="pn" data-step="0"><h3>${t("join.referrer")}</h3><p class="note">${t("join.referred_by", { name: p.referrer.displayName || t("join.unnamed") })}</p></div>`
            : refEditable
              ? html`<div class="pn" data-step="0"><h3>${t("join.ref_code")} <i class="op">${t("join.optional")}</i></h3><input class="inp" id="ref" maxlength="16" placeholder="${t("join.ref_placeholder")}" value="${storedRef()}" autocapitalize="characters">
                  <p class="note" id="refInfo" style="margin-top:6px">${t("join.ref_note")}</p></div>`
              : ""}
        </div><aside class="stick"><div class="pn">
          ${editable ? html`<ol class="jsteps" id="jsteps">${STEPS.map((n, i) => html`<li data-i="${i}">${n}</li>`)}</ol>
            <div class="row" style="gap:8px;margin-top:14px"><button type="button" class="b" id="prev">${t("common.prev")}</button><button type="button" class="b dk" style="flex:1" id="next">${t("common.next")}</button></div>
            <p class="note" style="margin-top:12px">${t("join.save_note")}</p>`
            : st === "approved" ? html`<a class="b dk w" href="/pro">${t("join.to_teacher_mode")}</a>` : html`<p class="note">${t("join.locked")}</p>`}
        </div></aside></div></div>`;
    },
  );
  if (!data) return;
  // 이 화면에서 받은 심사 상태가 머리줄 · 화면 이동 판단에 쓰는 값과 다르면(그사이 승인 · 반려됨) 맞춘다
  if ((data.profile?.status ?? null) !== (session.expert?.status ?? null)) refreshMe().catch(() => {});
  // 추천 코드: 주인 이름을 보여 주고, 저장해 둔 코드가 없는 코드면 지운다
  const refEl = el.querySelector("#ref");
  const refInfo = el.querySelector("#refInfo");
  const checkRef = async () => {
    const code = refEl.value.trim();
    if (!code) return;
    try {
      const { referrer } = await api.referralCode(code);
      refInfo.textContent = t("join.ref_found", { name: referrer.displayName || t("join.unnamed") });
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) return;
      refInfo.textContent = err.status === 400 ? t("join.own_code") : t("join.ref_not_found");
      if (code.toUpperCase() === storedRef()) clearRef();
    }
  };
  if (refEl) {
    refEl.addEventListener("change", checkRef);
    checkRef();
  }
  if (data.profile) renderCredentialEditor(el.querySelector("#docs"), { editable: data.profile.status !== "pending" && data.profile.status !== "suspended" });
  else el.querySelector("#docs").innerHTML = String(html`<p class="sub">${t("join.save_first")}</p>`);
  let profile = data.profile;
  const picked = new Set((profile?.categories ?? []).map((c) => c.id));
  bindV14(el);
  el.onclick = (e) => {
    const c = e.target.closest("[data-cat]");
    if (!c || c.disabled) return;
    if (picked.has(c.dataset.cat)) picked.delete(c.dataset.cat);
    else if (picked.size >= 10) return toast(t("join.max_fields"));
    else picked.add(c.dataset.cat);
    c.classList.toggle("on");
  };
  const body = () => {
    const v = (id) => el.querySelector(id).value.trim();
    const b = { categoryIds: [...picked], ...collectV14(el) };
    if (v("#dn")) b.displayName = v("#dn");
    b.headline = v("#hl");
    b.bio = v("#bio");
    if (refEl?.value.trim()) b.referralCode = refEl.value.trim();
    return b;
  };
  const save = async () => {
    profile = (profile ? await api.updateExpertProfile(body()) : await api.createExpertProfile(body())).profile;
    // 추천한 분이 기록됐으면 이 기기에 저장해 둔 코드는 더 쓰지 않는다
    if (profile.referrer) clearRef();
  };
  if (!el.querySelector("#jbar")) return;

  // ── 단계 보기(웹 v6 A안) ──
  const panels = [...Array(STEPS.length)].map((_, i) => el.querySelector(`#js${i + 1}`));
  const left = () => MINUTES.slice(step).reduce((a, b) => a + b, 0);
  const show = () => {
    panels.forEach((pn, i) => (pn.hidden = i !== step));
    el.querySelectorAll("[data-step]").forEach((x) => (x.hidden = Number(x.dataset.step) !== step));
    el.querySelector("#jbar").innerHTML = String(html`<div class="seg">${STEPS.map((_, i) => html`<i class="${i < step ? "dn" : i === step ? "on" : ""}"></i>`)}</div>
      <div class="lb"><b>${step + 1} / ${STEPS.length} · ${STEPS[step]}</b><span>${t("join.minutes_left", { n: left() })}</span></div>`);
    el.querySelectorAll("#jsteps li").forEach((li, i) => (li.className = i < step ? "dn" : i === step ? "on" : ""));
    el.querySelector("#prev").hidden = step === 0;
    el.querySelector("#next").textContent = step === STEPS.length - 1 ? t("join.apply") : t("common.next");
  };
  // 단계마다 필수 항목(서버도 심사 신청 때 다시 본다)
  const check = () => {
    const has = (name) => el.querySelectorAll(`input[name="${name}"]:checked`).length > 0;
    if (step === 0 && !el.querySelector("#dn").value.trim()) throw new Error(t("join.need_name"));
    if (step === 1 && !picked.size) throw new Error(t("join.need_field"));
    if (step === 2 && !has("v14goal")) throw new Error(t("join.need_target"));
    if (step === 2 && !has("v14age")) throw new Error(t("join.need_age"));
    if (step === 2 && !has("v14mode")) throw new Error(t("join.need_method"));
    if (step === STEPS.length - 1 && !el.querySelector("#agree")?.checked) throw new Error(t("join.need_agree"));
  };
  const go = (to) => {
    step = to;
    show();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  show();
  el.querySelector("#prev").addEventListener("click", () => step > 0 && go(step - 1));
  el.querySelector("#next").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      check();
      const first = !profile;
      await save();
      if (step < STEPS.length - 1) {
        // 처음 저장하면 서류 · 영상 칸이 열리도록 화면을 다시 그린다
        if (first) return joinPage(el, { step: step + 1 });
        return go(step + 1);
      }
      await api.submitExpertProfile();
      await refreshMe();
      toast(t("join.applied"));
      joinPage(el);
    }),
  );
}
