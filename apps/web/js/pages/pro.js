// 선생님 모드 — 주문 관리(대시보드 · 받은 요청) · 상품 관리 · 정산 · 마이페이지. 승인된 선생님만 들어온다.
import { api } from "../api.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { kstText } from "../lesson-ui.js";
import { logout, refreshMe, session } from "../session.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, confirmDialog, dateText, esc, html, raw, state, toast, view, won } from "../shared/ui.js";
import { renderCredentialEditor } from "./credentials.js";
import { renderMyNotes } from "./notes.js";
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

const STATUS = { active: [tr("pro.029"), "g"], paused: [tr("pro.030"), "m"], deleted: [tr("pro.031"), "m"] };

export async function proServicesPage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Products</div><h1>${tr("pro.032")}</h1><p>${tr("pro.033")}</p></div>
    <div style="padding-bottom:80px"><p style="text-align:right;margin-bottom:12px"><button type="button" class="b" id="addLesson">${tr("pro.034")}</button> <button type="button" class="b dk" id="add">${tr("pro.035")}</button></p><div id="list"></div>
    <div class="pn" style="margin-top:16px"><h3>${tr("pro.036")} <small class="note">${tr("pro.037")}</small></h3><div id="more"></div></div></div></div>`);
  const listEl = el.querySelector("#list");
  let categories = session.expert?.categories ?? [];
  let mine = [];
  const draw = () =>
    view(listEl, () => api.myServices(), ({ services }) => {
      mine = services;
      const shown = services.filter((s) => s.status !== "deleted");
      return shown.length
        ? html`<div class="tblw"><table class="tbl stk"><thead><tr><th>${tr("pro.047")}</th><th>${tr("pro.041")}</th><th>${tr("pro.042")}</th><th>${tr("pro.043")}</th><th class="r">${tr("pro.044")}</th><th></th></tr></thead><tbody>${shown.map(
            (s) => html`<tr><td class="ttl"><b>${s.title}</b></td><td data-l="${tr("pro.041")}">${td(s.category?.name) ?? ""}</td><td data-l="${tr("pro.042")}">${s.kind === "lesson" ? lessonText(s.lessonOptions) : tr("pro.038", { mediaType: MEDIA_TYPE[s.mediaType] ?? s.mediaType })}</td><td data-l="${tr("pro.043")}">${raw(`<span class="st ${STATUS[s.status][1]}">${STATUS[s.status][0]}</span>`)}</td><td class="r" data-l="${tr("pro.044")}">${won(s.priceKrw)}${s.perMinuteKrw ? html`<br><small class="note">${tr("pro.039", { perMinute: won(s.perMinuteKrw) })}</small>` : ""}</td>
              <td class="r acts" style="white-space:nowrap"><button type="button" class="b sm" data-edit="${s.id}" data-title="${s.title}" data-price="${s.priceKrw}" data-per-min="${s.perMinuteKrw ?? ""}" data-media="${s.mediaType}" data-desc="${s.description ?? ""}" data-kind="${s.kind}">${tr("pro.045")}</button> <button type="button" class="b sm" data-toggle="${s.id}" data-to="${s.status === "active" ? "paused" : "active"}">${s.status === "active" ? tr("pro.030") : tr("pro.040")}</button> <button type="button" class="b sm rd" data-del="${s.id}" data-title="${s.title}">${tr("pro.046")}</button></td></tr>`,
          )}</tbody></table></div>`
        : state.empty(tr("pro.048"), tr("pro.049"));
    });
  draw();
  renderMyNotes(el.querySelector("#more"));
  el.querySelector("#addLesson").addEventListener("click", async () => {
    if (!categories.length) {
      await refreshMe();
      categories = session.expert?.categories ?? [];
    }
    if (!categories.length) return toast(tr("pro.050"));
    const asked = confirmDialog({
      title: tr("pro.051"),
      body: tr("pro.052"),
      fields: [
        { key: "categoryId", label: tr("pro.041"), type: "select", options: categories.map((c) => [c.id, td(c.name)]), value: categories[0].id },
        { key: "title", label: tr("pro.053"), required: true, placeholder: tr("pro.054") },
        { key: "durationMin", label: tr("pro.055"), type: "number", required: true, value: 60 },
        { key: "offline", label: tr("pro.056"), type: "number" },
        { key: "location", label: tr("pro.057"), placeholder: tr("pro.058") },
        { key: "online", label: tr("pro.059"), type: "number" },
        { key: "weekdays", label: tr("pro.060") },
        { key: "timeNote", label: tr("pro.061"), placeholder: tr("pro.062") },
        { key: "description", label: tr("pro.063"), type: "textarea" },
      ],
      ok: tr("pro.064"),
    });
    // 온라인 기본 가격(시안): 대면 − 2만 원, 최소 5만 원. 화면 기본값일 뿐이고 고칠 수 있다
    const ov = [...document.querySelectorAll(".dialog-ov")].pop();
    const offIn = ov?.querySelector('[data-k="offline"]');
    const onIn = ov?.querySelector('[data-k="online"]');
    let onTouched = false;
    onIn?.addEventListener("input", () => (onTouched = true));
    offIn?.addEventListener("input", () => {
      const off = Number(offIn.value);
      if (!onTouched && off > 0) onIn.value = String(Math.max(Math.round((off - 20000) / 1000) * 1000, 50000));
    });
    const v = await asked;
    if (!v) return;
    if (v.offline == null && v.online == null) return toast(tr("pro.065"));
    if ([v.offline, v.online].some((p) => p != null && p % 1000 !== 0)) return toast(tr("pro.066"));
    if (v.offline != null && !v.location) return toast(tr("pro.067"));
    const DAYS = "일월화수목금토";
    const EN_DAYS = ["su", "mo", "tu", "we", "th", "fr", "sa"];
    const JA_DAYS = "日月火水木金土";
    const dayIndex = (d) => (DAYS.includes(d[0]) ? DAYS.indexOf(d[0]) : JA_DAYS.includes(d[0]) ? JA_DAYS.indexOf(d[0]) : EN_DAYS.indexOf(d.slice(0, 2).toLowerCase()));
    const lessonOptions = {
      durationMin: v.durationMin,
      weekdays: [...new Set((v.weekdays ?? "").split(/[,\s]+/).map((d) => dayIndex(d.trim())).filter((i) => i >= 0))].sort(),
      ...(v.offline != null ? { offline: { priceKrw: v.offline, location: v.location } } : {}),
      ...(v.online != null ? { online: { priceKrw: v.online } } : {}),
      ...(v.timeNote ? { timeNote: v.timeNote } : {}),
    };
    await busy(null, async () => {
      const prices = [v.offline, v.online].filter((x) => x != null);
      const body = { kind: "lesson", categoryId: v.categoryId, title: v.title, mediaType: "other", priceKrw: Math.min(...prices), lessonOptions };
      if (v.description) body.description = v.description;
      await api.createService(body);
      toast(tr("pro.069"));
      draw();
    });
  });

  el.querySelector("#add").addEventListener("click", async () => {
    if (!categories.length) {
      await refreshMe();
      categories = session.expert?.categories ?? [];
    }
    if (!categories.length) return toast(tr("pro.050"));
    const v = await confirmDialog({
      title: tr("pro.070"),
      fields: [
        { key: "categoryId", label: tr("pro.041"), type: "select", options: categories.map((c) => [c.id, td(c.name)]), value: categories[0].id },
        { key: "title", label: tr("pro.053"), required: true, placeholder: tr("pro.071") },
        { key: "mediaType", label: tr("pro.072"), type: "select", options: Object.entries(MEDIA_TYPE), value: "video" },
        { key: "priceKrw", label: tr("pro.073"), type: "number", required: true },
        { key: "perMinuteKrw", label: tr("pro.074"), type: "number", placeholder: tr("pro.075") },
        { key: "description", label: tr("pro.063"), type: "textarea" },
      ],
      body: tr("pro.076"),
      ok: tr("pro.064"),
    });
    if (!v) return;
    await busy(null, async () => {
      const body = { categoryId: v.categoryId, title: v.title, mediaType: v.mediaType, priceKrw: v.priceKrw };
      if (v.perMinuteKrw && ["video", "audio"].includes(v.mediaType)) body.perMinuteKrw = v.perMinuteKrw;
      if (v.description) body.description = v.description;
      await api.createService(body);
      toast(tr("pro.077"));
      draw();
    });
  });
  listEl.addEventListener("click", async (e) => {
    const ed = e.target.closest("[data-edit]");
    const tg = e.target.closest("[data-toggle]");
    const del = e.target.closest("[data-del]");
    if (del) {
      if (!(await confirmDialog({ title: tr("pro.078"), body: tr("pro.079", { title: esc(del.dataset.title) }), ok: tr("pro.046"), danger: true }))) return;
      await busy(del, async () => {
        await api.updateService(del.dataset.del, { status: "deleted" });
        toast(tr("pro.080"));
        draw();
      });
      return;
    }
    if (ed) {
      const lessonKind = ed.dataset.kind === "lesson";
      const o = mine.find((x) => x.id === ed.dataset.edit)?.lessonOptions ?? null;
      const v = await confirmDialog({
        title: tr("pro.081"),
        body: lessonKind ? tr("pro.082") : "",
        fields: [
          { key: "title", label: tr("pro.053"), required: true, value: ed.dataset.title },
          ...(lessonKind
            ? [
                { key: "offline", label: tr("pro.083"), type: "number", value: o?.offline?.priceKrw ?? "" },
                { key: "location", label: tr("pro.057"), value: o?.offline?.location ?? "" },
                { key: "online", label: tr("pro.084"), type: "number", value: o?.online?.priceKrw ?? "" },
                { key: "timeNote", label: tr("pro.061"), value: o?.timeNote ?? "" },
              ]
            : [
                { key: "priceKrw", label: tr("pro.073"), type: "number", required: true, value: ed.dataset.price },
                ...(["video", "audio"].includes(ed.dataset.media)
                  ? [{ key: "perMinuteKrw", label: tr("pro.085"), type: "number", value: ed.dataset.perMin }]
                  : []),
              ]),
          { key: "description", label: tr("pro.063"), type: "textarea", value: ed.dataset.desc },
        ],
        ok: tr("pro.086"),
      });
      if (!v) return;
      let lessonOptions;
      if (lessonKind && o) {
        if (v.offline == null && v.online == null) return toast(tr("pro.065"));
        if (v.offline != null && !v.location) return toast(tr("pro.067"));
        lessonOptions = {
          durationMin: o.durationMin,
          weekdays: o.weekdays ?? [],
          ...(v.offline != null ? { offline: { priceKrw: v.offline, location: v.location } } : {}),
          ...(v.online != null ? { online: { priceKrw: v.online } } : {}),
          ...(v.timeNote ? { timeNote: v.timeNote } : {}),
        };
      }
      await busy(ed, async () => {
        await api.updateService(ed.dataset.edit, { title: v.title, ...(lessonKind ? (lessonOptions ? { lessonOptions } : {}) : { priceKrw: v.priceKrw, ...(["video", "audio"].includes(ed.dataset.media) ? { perMinuteKrw: v.perMinuteKrw || null } : {}) }), description: v.description });
        toast(tr("pro.087"));
        draw();
      });
    }
    if (tg) {
      await busy(tg, async () => {
        await api.updateService(tg.dataset.toggle, { status: tg.dataset.to });
        draw();
      });
    }
  });
}

const SETTLE = {
  pending: [tr("pro.023"), "y"],
  payable: [tr("pro.024"), "k"],
  processing: [tr("pro.088"), "y"],
  paid: [tr("pro.025"), "g"],
  failed: [tr("pro.089"), "r"],
  held: [tr("pro.090"), "r"],
  cancelled: [tr("pro.091"), "m"],
};
const PRODUCT = { crit: tr("pro.012"), lesson: tr("pro.092"), note: tr("pro.093") };

export async function proSettlePage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Settlement</div><h1>${tr("pro.006")}</h1><p>${tr("pro.094")}</p></div><div class="pn" id="pa" style="margin-bottom:16px"></div><div style="padding-bottom:80px" id="st"></div></div>`);
  renderPayoutAccount(el.querySelector("#pa"));
  await view(el.querySelector("#st"), () => api.settlements(), ({ settlements, totals }) =>
    html`<div class="sums">${[
      [tr("pro.023"), totals.pendingKrw],
      [tr("pro.024"), totals.payableKrw + (totals.processingKrw ?? 0)],
      [tr("pro.025"), totals.paidKrw],
    ].map(([k, v]) => html`<div class="pn sum"><small class="note">${k}</small><b>${won(v)}</b></div>`)}</div>
    ${settlements.length
      ? html`<div class="tblw"><table class="tbl stk"><thead><tr><th>${tr("pro.098")}</th><th>${tr("pro.095")}</th><th>${tr("pro.042")}</th><th class="r">${tr("pro.099")}</th><th class="r">${tr("pro.100")}</th><th class="r">${tr("pro.101")}</th><th>${tr("pro.043")}</th><th>${tr("pro.102")}</th></tr></thead><tbody>${settlements.map(
          (s) => html`<tr><td data-l="${tr("pro.098")}">${dateText(s.confirmedAt)}</td><td class="ttl"><a href="/orders/${s.orderId}">${s.orderTitle ?? tr("pro.095")}</a>${s.isTest ? html` <span class="pill">${tr("pro.096")}</span>` : ""}</td><td data-l="${tr("pro.042")}">${PRODUCT[s.productType] ?? s.productType}</td><td class="r" data-l="${tr("pro.099")}">${won(s.grossKrw)}</td><td class="r" data-l="${tr("pro.100")}">${won(s.feeKrw)}</td><td class="r" data-l="${tr("pro.101")}"><b>${won(s.netKrw)}</b></td>
            <td data-l="${tr("pro.043")}">${raw(`<span class="st ${SETTLE[s.status]?.[1] ?? "m"}">${SETTLE[s.status]?.[0] ?? s.status}</span>`)}</td><td data-l="${tr("pro.102")}">${s.paidAt ? dateText(s.paidAt) : s.payableAt ? tr("pro.097", { payable: dateText(s.payableAt) }) : ""}</td></tr>`,
        )}</tbody></table></div>`
      : state.empty(tr("pro.103"), tr("pro.104"))}
`,
  );
}

// 토스페이먼츠 지급대행에 쓰는 금융결제원 은행 코드(세 자리)
const BANKS = [
  ["004", tr("pro.105")], ["088", tr("pro.106")], ["020", tr("pro.107")], ["081", tr("pro.108")], ["011", tr("pro.109")], ["003", tr("pro.110")],
  ["090", tr("pro.111")], ["092", tr("pro.112")], ["089", tr("pro.113")], ["023", tr("pro.114")], ["027", tr("pro.115")], ["002", tr("pro.116")],
  ["007", tr("pro.117")], ["071", tr("pro.118")], ["045", tr("pro.119")], ["048", tr("pro.120")], ["012", tr("pro.121")], ["031", tr("pro.122")],
  ["032", tr("pro.123")], ["039", tr("pro.124")], ["034", tr("pro.125")], ["037", tr("pro.126")], ["035", tr("pro.127")], ["050", tr("pro.128")], ["064", tr("pro.129")],
];
const BANK_NAME = Object.fromEntries(BANKS);
const BIZ = [["INDIVIDUAL", tr("pro.130")], ["INDIVIDUAL_BUSINESS", tr("pro.131")], ["CORPORATE", tr("pro.132")]];
const SELLER = {
  APPROVAL_REQUIRED: [tr("pro.133"), "r", tr("pro.134")],
  PARTIALLY_APPROVED: [tr("pro.135"), "g", tr("pro.136")],
  KYC_REQUIRED: [tr("pro.137"), "y", tr("pro.138")],
  APPROVED: [tr("pro.135"), "g", ""],
};

/** 정산 계좌 — 토스페이먼츠 셀러로 등록. 계좌번호는 토스에만 보내고 화면에는 끝 4자리만 */
function renderPayoutAccount(box) {
  const draw = () =>
    view(box, () => api.payoutAccount(), ({ account: a, available }) => {
      const st = a?.status ? SELLER[a.status] : null;
      return html`<h3>${tr("pro.145")}</h3>
        ${a
          ? html`<dl class="kv"><dt>${tr("pro.140")}</dt><dd>${BANK_NAME[a.bankCode] ?? a.bankCode} ${a.accountMasked} · ${a.holderName}</dd>
              <dt>${tr("pro.043")}</dt><dd>${raw(`<span class="st ${st?.[1] ?? "m"}">${st?.[0] ?? tr("pro.139")}</span>`)}</dd></dl>
              ${st?.[2] ? html`<p class="note" style="margin-top:8px">${st[2]}</p>` : ""}`
          : html`<p class="note">${available ? tr("pro.141") : tr("pro.142")}</p>`}
        ${available ? html`<p style="margin-top:12px"><button type="button" class="b dk" data-acct>${a ? tr("pro.143") : tr("pro.144")}</button></p>` : ""}`;
    });
  draw();
  box.onclick = async (e) => {
    const b = e.target.closest("[data-acct]");
    if (!b) return;
    const v = await confirmDialog({
      title: tr("pro.145"),
      body: tr("pro.146"),
      fields: [
        { key: "businessType", label: tr("pro.147"), type: "select", options: BIZ, value: "INDIVIDUAL" },
        { key: "bankCode", label: tr("pro.148"), type: "select", options: BANKS, value: "004" },
        { key: "accountNumber", label: tr("pro.149"), required: true },
        { key: "holderName", label: tr("pro.150"), required: true },
        { key: "phone", label: tr("pro.151"), required: true, placeholder: "01012345678" },
        { key: "email", label: tr("pro.152"), type: "email", required: true },
        { key: "companyName", label: tr("pro.153") },
        { key: "representativeName", label: tr("pro.154") },
        { key: "businessNumber", label: tr("pro.155") },
      ],
      ok: tr("pro.156"),
    });
    if (!v) return;
    const digits = (x) => String(x ?? "").replace(/\D/g, "");
    const body = {
      businessType: v.businessType,
      bankCode: v.bankCode,
      accountNumber: digits(v.accountNumber),
      holderName: v.holderName,
      phone: digits(v.phone),
      email: v.email,
    };
    if (v.businessType !== "INDIVIDUAL") {
      if (!v.companyName || !v.representativeName || digits(v.businessNumber).length !== 10) {
        toast(tr("pro.157"));
        return;
      }
      body.company = { name: v.companyName, representativeName: v.representativeName, businessRegistrationNumber: digits(v.businessNumber) };
    }
    await busy(b, async () => {
      await api.savePayoutAccount(body);
      toast(tr("pro.158"));
      draw();
    });
  };
}

function lessonText(o) {
  if (!o) return tr("pro.092");
  const m = [o.offline ? tr("pro.159", { price: won(o.offline.priceKrw) }) : "", o.online ? tr("pro.160", { price: won(o.online.priceKrw) }) : ""].filter(Boolean).join(" · ");
  return tr("pro.161", { durationMin: o.durationMin, m: m });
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
