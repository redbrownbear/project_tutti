// 선생님 모드 — 주문 관리(대시보드 · 받은 요청) · 마이페이지. 상품 관리는 pro-services.js, 정산은 pro-settle.js. 승인된 선생님만 들어온다.
import { api } from "../api.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { kstText } from "../lesson-ui.js";
import { logout, refreshMe, session } from "../session.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { renderCredentialEditor } from "./credentials.js";
import { renderOrderList } from "./order-list.js";
import { renderProfileFields } from "./profile-fields.js";
import { renderAnonymity, renderV14Editor } from "./profile-v14.js";
import { tutorialDialog } from "../onboarding.js";

export async function proHomePage(el) {
  const name = session.expert?.displayName || session.me?.displayName || "";
  el.innerHTML = String(html`<section class="tdash"><div class="wrap"><div><div class="eyebrow">Teacher</div><h1>${teacherName(name)},<br>${tr("pro.001")}</h1></div>
    <div class="kpi" id="kpi"></div></div></section>
    <div class="wrap"><div class="cols" style="padding-top:34px"><div class="pn"><h3>${tr("pro.002")}</h3><div id="todo"></div><p style="margin-top:14px"><a class="lnk" href="/pro/requests">${tr("pro.003")}</a></p></div>
    <div><div class="pn"><h3>${tr("pro.004")}</h3><div id="lq"></div><p style="margin-top:14px"><a class="lnk" href="/pro/lessons">${tr("pro.005")}</a></p></div><div class="pn"><h3>${tr("pro.006")}</h3><div id="st"></div></div></div></div></div>`);
  // 승인 뒤 처음 온 선생님: 이용 안내(앱 v14 선생님 5장)를 한 번 보여 준다
  api.myProfile().then(({ profile }) => profile && !profile.tutorial?.teacher && tutorialDialog("teacher")).catch(() => {});
  const kpi = el.querySelector("#kpi");
  await view(el.querySelector("#todo"), () => api.orders({ role: "expert", kind: "crit", limit: 50 }), ({ orders }) => {
    const n = (s) => orders.filter((o) => o.status === s).length;
    kpi.innerHTML = String(html`<div>${tr("pro.007")}<b>${n("submitted")}</b></div><div>${tr("pro.008")}<b>${n("in_review")}</b></div><div>${tr("pro.009")}<b>${n("feedback_completed") + n("completed")}</b></div>`);
    // 새 요청 · 작성 중 · 학생 보완 요청(답 기한이 있다) · 자료 보완 도착
    const todo = orders.filter((o) => o.status === "submitted" || o.status === "in_review" || o.fixRequestOpen);
    const tag = (o) => (o.fixRequestOpen ? ["r", tr("pro.010")] : o.status === "submitted" ? ["k", o.resubmittedAfterRevision ? tr("pro.011") : tr("pro.007")] : ["y", tr("pro.008")]);
    return todo.length
      ? html`<div class="lst">${todo.map((o) => html`<a href="/orders/${o.id}"><span class="st ${tag(o)[0]}">${tag(o)[1]}</span><div class="gr"><b>${o.service?.title ?? tr("pro.012")}</b><small>${td(o.service?.category?.name) ?? ""} · ${MEDIA_TYPE[o.service?.mediaType] ?? ""}</small></div><span class="chev"></span></a>`)}</div>`
      : state.empty(tr("pro.013"));
  });
  view(el.querySelector("#lq"), () => api.lessons("expert"), ({ orders }) => {
    const ls = orders.filter((o) => o.status === "awaiting_confirmation" || o.status === "scheduled");
    return ls.length
      ? html`<div class="lst">${ls.map((o) => html`<a href="/orders/${o.id}"><span class="st ${o.status === "scheduled" ? "k" : "y"}">${o.status === "scheduled" ? tr("pro.014") : tr("pro.015")}</span><div class="gr"><b>${o.service?.title ?? tr("pro.016")}</b><small>${o.lessonSummary ? `${o.lessonSummary.buyerName ? tr("pro.017", { buyerName: o.lessonSummary.buyerName }) : tr("pro.018")} · ${kstText(o.lessonSummary.startsAt)} ${o.lessonSummary.mode === "offline" ? tr("pro.019") : tr("pro.020")}` : tr("pro.021", { amount: won(o.amountKrw), created: dateText(o.createdAt) })}</small></div><span class="chev"></span></a>`)}</div>`
      : state.empty(tr("pro.022"));
  });
  view(el.querySelector("#st"), () => api.settlements(), ({ totals }) =>
    html`<dl class="kv"><dt>${tr("pro.023")}</dt><dd>${won(totals.pendingKrw)}</dd><dt>${tr("pro.024")}</dt><dd>${won(totals.payableKrw)}</dd><dt>${tr("pro.025")}</dt><dd>${won(totals.paidKrw)}</dd></dl><p style="margin-top:12px"><a class="lnk" href="/pro/settle">${tr("pro.026")}</a></p>`,
  );
}

export async function proRequestsPage(el, { query }) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Requests</div><h1>${tr("pro.027")}</h1><p>${tr("pro.028")}</p></div><div id="list"></div></div>`);
  await renderOrderList(el.querySelector("#list"), { role: "expert", tab: query.tab, base: "/pro/requests" });
}

/** 같은 곡 재신청 할인 켬 · 끔(비율은 운영 정책, 웹 v4 #21) */
function renderRepeatDiscount(box) {
  const draw = () =>
    view(box, () => api.repeatDiscount(), ({ repeatDiscount: r }) => {
      if (!r.pct) return html`<p class="note">${tr("pro.162")}</p>`;
      return html`<p style="margin-bottom:10px">${raw(`<span class="st ${r.enabled ? "g" : "m"}">${r.enabled ? tr("pro.163") : tr("pro.164")}</span>`)} <small class="note">${tr("pro.167", { pct: r.pct })}</small></p>
        <p class="note" style="margin-bottom:12px">${tr("pro.168", { pct: r.pct })}</p>
        <button type="button" class="b w ${r.enabled ? "" : "dk"}" id="rpToggle" data-to="${r.enabled ? "0" : "1"}">${r.enabled ? tr("pro.165") : tr("pro.166")}</button>`;
    });
  draw();
  box.addEventListener("click", (e) => {
    const b = e.target.closest("#rpToggle");
    if (!b) return;
    busy(b, async () => {
      await api.setRepeatDiscount(b.dataset.to === "1");
      toast(b.dataset.to === "1" ? tr("pro.169") : tr("pro.170"));
      draw();
    });
  });
}

/** 접수 설정 — 주간 한도 · 잠시 멈춤 */
function renderIntake(box) {
  const draw = () =>
    view(box, () => api.acceptQuota(), ({ intake: i }) => {
      const tag = i.paused ? [tr("pro.171"), "r"] : i.accepting ? [tr("pro.172"), "g"] : [tr("pro.173"), "y"];
      return html`<p style="margin-bottom:12px">${raw(`<span class="st ${tag[1]}">${tag[0]}</span>`)} <small class="note">${tr("pro.177", { thisWeekCount: i.thisWeekCount })}${i.weeklyLimit ? ` ${tr("pro.174", { weeklyLimit: i.weeklyLimit })}` : ""}</small></p>
        <label class="lab">${tr("pro.178")}</label><input class="inp" id="wl" type="number" min="1" max="1000" value="${i.weeklyLimit ?? ""}">
        <p class="note" style="margin:6px 0 12px">${tr("pro.179")}</p>
        <div style="display:grid;gap:8px"><button type="button" class="b w" id="wlSave">${tr("pro.180")}</button>
        <button type="button" class="b w ${i.paused ? "dk" : ""}" id="pause" data-to="${i.paused ? "0" : "1"}">${i.paused ? tr("pro.175") : tr("pro.176")}</button></div>`;
    });
  draw();
  box.addEventListener("click", (e) => {
    const save = e.target.closest("#wlSave");
    const pause = e.target.closest("#pause");
    if (save)
      busy(save, async () => {
        const raw = box.querySelector("#wl").value.trim();
        await api.setAcceptQuota({ weeklyLimit: raw === "" ? null : Number(raw) });
        toast(tr("pro.087"));
        draw();
      });
    if (pause)
      busy(pause, async () => {
        await api.setAcceptQuota({ paused: pause.dataset.to === "1" });
        toast(pause.dataset.to === "1" ? tr("pro.181") : tr("pro.182"));
        draw();
      });
  });
}

export async function proProfilePage(el) {
  const p = session.expert ?? {};
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Teacher Profile</div><h1>${p.displayName ?? tr("pro.183")}</h1><p>${(p.categories ?? []).map((c) => td(c.name)).join(" · ")}</p></div>
    <div class="cols"><div>
      <div class="pn"><h3>${tr("pro.184")}</h3>
        <label class="lab">${tr("pro.185")}</label><input class="inp" id="dn" maxlength="30" value="${p.displayName ?? ""}">
        <label class="lab">${tr("pro.186")} <small class="note">${tr("pro.187")}</small></label><input class="inp" id="hl" maxlength="40" value="${p.headline ?? ""}">
        <label class="lab">${tr("pro.188")} <small class="note">${tr("pro.189")}</small></label><textarea class="inp" id="bio" maxlength="800">${p.bio ?? ""}</textarea>
        <p class="row" style="margin-top:16px;justify-content:flex-end"><a class="b" href="/teachers/${p.id}">${tr("pro.190")}</a><button type="button" class="b dk" id="save">${tr("pro.086")}</button></p></div>
      <div class="pn"><h3>${tr("pro.191")} <small>${tr("pro.192")}</small></h3><div id="v14"></div></div>
      <div class="pn"><h3>${tr("pro.193")}</h3><div id="fields"></div></div>
      <div class="pn"><h3>${tr("pro.194")}</h3><div id="anon"></div></div>
      <div class="pn"><h3>${tr("pro.195")}</h3><div id="docs"></div></div>
    </div><aside><div class="pn"><h3>${tr("pro.196")}</h3><div id="quota"></div></div>
      <div class="pn"><h3>${tr("pro.197")}</h3><div id="repeat"></div></div>
      <a class="b w" href="/">${tr("pro.198")}</a><button type="button" class="b w" id="logout" style="margin-top:8px">${tr("pro.199")}</button></aside></div></div>`);
  el.querySelector("#logout").addEventListener("click", (e) => busy(e.currentTarget, logout));
  renderCredentialEditor(el.querySelector("#docs"));
  renderProfileFields(el.querySelector("#fields"));
  renderV14Editor(el.querySelector("#v14"));
  renderAnonymity(el.querySelector("#anon"));
  renderIntake(el.querySelector("#quota"));
  renderRepeatDiscount(el.querySelector("#repeat"));
  el.querySelector("#save").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const v = (id) => el.querySelector(id).value.trim();
      // 이름을 비우면 저장되지 않으니 성공처럼 보이지 않게 막는다(QA M-3)
      if (!v("#dn")) return toast(tr("pro.200"));
      await api.updateExpertProfile({ displayName: v("#dn"), headline: v("#hl"), bio: v("#bio") });
      await refreshMe();
      toast(tr("pro.087"));
    }),
  );
}
