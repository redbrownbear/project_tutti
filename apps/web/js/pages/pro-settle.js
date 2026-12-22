// 선생님 정산 화면과 정산 받을 계좌 등록(페이플 정산지급대행 — 서버 설정이 토스면 토스 셀러).
import { api } from "../api.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { session } from "../session.js";

const SETTLE = {
  pending: [tr("pro.023"), "y"],
  payable: [tr("pro.024"), "k"],
  processing: [tr("pro.088"), "y"],
  paid: [tr("pro.025"), "g"],
  failed: [tr("pro.089"), "r"],
  held: [tr("pro.090"), "r"],
  cancelled: [tr("pro.091"), "m"],
  adjusted: [tr("pro.settle_adjusted"), "r"],
};
const PRODUCT = { crit: tr("pro.012"), lesson: tr("pro.092"), note: tr("pro.093") };

// 웹 v15 ⑧ 정산 화면: 다음 지급 · 그다음 지급 · 받는 계좌 / 월별 막대 / 기간 · 상품 · 상태 · 검색 / 합계 4칸 / 건별 · 일별 · 월별(펼침) / 엑셀 · 지급명세서
// 「정산 예정」 = 학생 확인 전(서버에 아직 정산 줄이 없다), 이 화면의 줄은 정산이 확정된 것부터. 3.3% 원천징수 · 지급일은 가정(정책 확정 전)
const KST = (iso) => new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
const ym = (iso) => KST(iso).toISOString().slice(0, 7);
const ymd = (iso) => KST(iso).toISOString().slice(0, 10);
export async function proSettlePage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><h1>${tr("pro.006")}</h1><p>${tr("v15.settle_sub")}</p></div>
    <div class="stop" id="stop"></div><div class="pn" id="pa" style="margin-bottom:16px"></div><div id="self"></div><div style="padding-bottom:80px" id="st"></div></div>`);
  renderPayoutAccount(el.querySelector("#pa"));
  renderSelfSettlement(el.querySelector("#self"));
  const data = await view(el.querySelector("#st"), () => api.settlements(), () => "");
  if (!data) return;
  const all = data.settlements;
  const sum = (xs) => xs.reduce((a, x) => a + x.netKrw, 0);
  const payable = all.filter((x) => x.status === "payable" || x.status === "processing");
  const pending = all.filter((x) => x.status === "pending");
  const firstDate = (xs) => xs.map((x) => x.payableAt).filter(Boolean).sort()[0];
  el.querySelector("#stop").innerHTML = String(html`<div class="pn sum"><small class="note">${tr("st.next")}</small><b>${won(sum(payable))}</b>${firstDate(payable) ? html`<small class="note">${tr("pro.097", { payable: dateText(firstDate(payable)) })}</small>` : ""}</div>
    <div class="pn sum"><small class="note">${tr("st.after")}</small><b>${won(sum(pending))}</b>${firstDate(pending) ? html`<small class="note">${tr("pro.097", { payable: dateText(firstDate(pending)) })}</small>` : ""}</div>
    <div class="pn sum"><small class="note">${tr("pro.025")}</small><b>${won(sum(all.filter((x) => x.status === "paid")))}</b><small class="note">${tr("st.tax_note")}</small></div>`);
  const f = { period: "all", product: "", status: "", q: "", mode: "item" };
  const now = new Date().toISOString();
  const months = [...Array(6)].map((_, i) => {
    const d = KST(now);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - (5 - i));
    return d.toISOString().slice(0, 7);
  });
  const inPeriod = (x) => {
    const m = ym(x.confirmedAt);
    if (f.period === "this") return m === months[5];
    if (f.period === "last") return m === months[4];
    if (f.period === "3m") return months.slice(3).includes(m);
    return true;
  };
  const shown = () => {
    const w = f.q.replace(/\s+/g, "").toLowerCase();
    return all.filter((x) => x.status !== "cancelled" && inPeriod(x) && (!f.product || x.productType === f.product) && (!f.status || x.status === f.status) && (!w || (x.orderTitle ?? "").replace(/\s+/g, "").toLowerCase().includes(w)));
  };
  const box = el.querySelector("#st");
  const draw = () => {
    const xs = shown();
    const byMonth = months.map((m) => [m, sum(all.filter((x) => x.status !== "cancelled" && ym(x.confirmedAt) === m))]);
    const max = Math.max(1, ...byMonth.map(([, v]) => v));
    const groups = f.mode === "item" ? null : [...xs.reduce((mp, x) => {
      const k = f.mode === "day" ? ymd(x.confirmedAt) : ym(x.confirmedAt);
      mp.set(k, [...(mp.get(k) ?? []), x]);
      return mp;
    }, new Map())];
    const row = (s) => html`<tr><td data-l="${tr("pro.098")}">${dateText(s.confirmedAt)}</td><td class="ttl"><a href="/orders/${s.orderId}">${s.orderTitle ?? tr("pro.095")}</a>${s.isTest ? html` <span class="pill">${tr("pro.096")}</span>` : ""}</td><td data-l="${tr("pro.042")}">${PRODUCT[s.productType] ?? s.productType}</td><td class="r" data-l="${tr("pro.099")}">${won(s.grossKrw)}</td><td class="r" data-l="${tr("pro.100")}">${won(s.feeKrw)}</td><td class="r" data-l="${tr("pro.101")}"><b>${won(s.netKrw)}</b></td>
      <td data-l="${tr("pro.043")}">${raw(`<span class="st ${SETTLE[s.status]?.[1] ?? "m"}">${SETTLE[s.status]?.[0] ?? s.status}</span>`)}</td><td data-l="${tr("pro.102")}">${s.paidAt ? dateText(s.paidAt) : s.payableAt ? tr("pro.097", { payable: dateText(s.payableAt) }) : ""}</td></tr>`;
    const head = html`<thead><tr><th>${tr("pro.098")}</th><th>${tr("pro.095")}</th><th>${tr("pro.042")}</th><th class="r">${tr("pro.099")}</th><th class="r">${tr("pro.100")}</th><th class="r">${tr("pro.101")}</th><th>${tr("pro.043")}</th><th>${tr("pro.102")}</th></tr></thead>`;
    const sel = (k, opts) => html`<select class="inp" data-f="${k}">${opts.map(([v, n]) => html`<option value="${v}"${f[k] === v ? raw(" selected") : ""}>${n}</option>`)}</select>`;
    box.innerHTML = String(html`<div class="pn"><h3>${tr("st.monthly")}</h3><div class="stbars">${byMonth.map(([m, v]) => html`<div><i style="height:${Math.round((v / max) * 100)}%"></i><b>${v ? won(v) : ""}</b><small>${Number(m.slice(5))}${tr("st.month_suffix")}</small></div>`)}</div></div>
      <div class="stfl">${sel("period", [["all", tr("st.p_all")], ["this", tr("st.p_this")], ["last", tr("st.p_last")], ["3m", tr("st.p_3m")]])}${sel("product", [["", tr("po.all_products")], ["crit", PRODUCT.crit], ["note", PRODUCT.note]])}${sel("status", [["", tr("st.all_status")], ...["pending", "payable", "processing", "paid", "held", "failed"].map((k) => [k, SETTLE[k][0]])])}
        <input class="inp" data-q placeholder="${tr("po.search")}" value="${f.q}"></div>
      <div class="sums">${[[tr("pro.099"), xs.reduce((a, x) => a + x.grossKrw, 0)], [tr("pro.100"), xs.reduce((a, x) => a + x.feeKrw, 0)], [tr("pro.101"), sum(xs)], [tr("pro.025"), sum(xs.filter((x) => x.status === "paid"))]].map(([k, v]) => html`<div class="pn sum"><small class="note">${k}</small><b>${won(v)}</b></div>`)}</div>
      <div class="row" style="justify-content:space-between;margin:6px 0 10px;flex-wrap:wrap;gap:8px"><div class="gtabs" style="margin:0">${[["item", tr("st.m_item")], ["day", tr("st.m_day")], ["month", tr("st.m_month")]].map(([k, n]) => html`<button type="button" data-mode="${k}" class="${f.mode === k ? "on" : ""}">${n}</button>`)}</div>
        <span class="row" style="gap:8px"><button type="button" class="b sm" data-csv>${tr("po.excel")}</button><button type="button" class="b sm" data-stmt>${tr("st.statement")}</button></span></div>
      ${!xs.length ? state.empty(tr("pro.103"), tr("pro.104")) : groups
        ? html`${groups.map(([k, g]) => html`<details class="pn stg"><summary><b>${k}</b><span>${tr("st.n_items", { n: g.length })}</span><b>${won(sum(g))}</b></summary><div class="tblw"><table class="tbl stk">${head}<tbody>${g.map(row)}</tbody></table></div></details>`)}`
        : html`<div class="tblw"><table class="tbl stk">${head}<tbody>${xs.map(row)}</tbody></table></div>`}`);
  };
  draw();
  box.addEventListener("change", (e) => {
    const k = e.target.dataset.f;
    if (k) ((f[k] = e.target.value), draw());
  });
  box.addEventListener("input", (e) => {
    if (!e.target.matches("[data-q]")) return;
    clearTimeout(box._t);
    box._t = setTimeout(() => {
      f.q = e.target.value;
      draw();
      const i = box.querySelector("[data-q]");
      i.focus();
      i.setSelectionRange(i.value.length, i.value.length);
    }, 300);
  });
  box.addEventListener("click", (e) => {
    const m = e.target.closest("[data-mode]");
    if (m) return ((f.mode = m.dataset.mode), draw());
    const rows = () => [[tr("pro.098"), tr("pro.095"), tr("pro.042"), tr("pro.099"), tr("pro.100"), tr("pro.101"), tr("pro.043"), tr("pro.102")], ...shown().map((s) => [ymd(s.confirmedAt), s.orderTitle ?? "", PRODUCT[s.productType] ?? s.productType, s.grossKrw, s.feeKrw, s.netKrw, SETTLE[s.status]?.[0] ?? s.status, s.paidAt ? ymd(s.paidAt) : s.payableAt ? ymd(s.payableAt) : ""])];
    if (e.target.closest("[data-csv]")) {
      const csv = rows().map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
      a.download = `lessonlink-settlements-${ymd(now)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    // 지급명세서: 고른 조건의 정산 내역을 인쇄용 창으로(PDF로 저장 가능)
    if (e.target.closest("[data-stmt]")) {
      const w = window.open("", "_blank");
      if (!w) return toast(tr("st.popup_blocked"));
      const r = rows();
      w.document.write(String(html`<!doctype html><meta charset="utf-8"><title>${tr("st.statement")}</title><style>body{font:13px sans-serif;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;text-align:left}</style>
        <h2>${tr("st.statement")}</h2><p>${session.expert?.displayName ?? ""} · ${ymd(now)}</p><p>${tr("st.tax_note")}</p><table><tr>${r[0].map((x) => html`<th>${x}</th>`)}</tr>${r.slice(1).map((x) => html`<tr>${x.map((y) => html`<td>${typeof y === "number" ? won(y) : y}</td>`)}</tr>`)}</table>`));
      w.document.close();
      w.print();
    }
  });
}

// 지급대행에 쓰는 금융결제원 은행 코드(세 자리, 페이플 · 토스 같음)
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
  // 페이플: 실명조회로 확인됨 / 이체가 거절돼 다시 확인해야 함
  VERIFIED: [tr("pro.135"), "g", ""],
  REVERIFY_REQUIRED: [tr("pro.payple_reverify"), "r", tr("pro.payple_reverify_note")],
  // 자체 정산: 회사가 직접 이체할 계좌가 등록됨
  REGISTERED: [tr("pro.self_registered"), "g", ""],
};

/** 정산 계좌 — 페이플(실명조회) 또는 토스 셀러로 등록. 계좌번호는 지급대행 회사에만 보내고 화면에는 끝 4자리만 */
export function renderPayoutAccount(box) {
  let provider = "toss";
  const draw = () =>
    view(box, () => api.payoutAccount(), ({ account: a, available, provider: pv }) => {
      provider = pv ?? "toss";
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
    if (provider === "payple") return savePayple(b, draw);
    if (provider === "bank") return saveBank(b, draw);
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

/** 페이플: 은행 · 계좌번호 · 예금주 · 생년월일(법인은 사업자번호)로 실명조회 */
async function savePayple(b, draw) {
  const v = await confirmDialog({
    title: tr("pro.145"),
    body: tr("pro.payple_body"),
    fields: [
      { key: "businessType", label: tr("pro.147"), type: "select", options: BIZ, value: "INDIVIDUAL" },
      { key: "bankCode", label: tr("pro.148"), type: "select", options: BANKS, value: "004" },
      { key: "accountNumber", label: tr("pro.149"), required: true },
      { key: "holderName", label: tr("pro.150"), required: true },
      { key: "holderInfo", label: tr("pro.payple_holder_info"), required: true },
      { key: "companyName", label: tr("pro.payple_company") },
    ],
    ok: tr("pro.156"),
  });
  if (!v) return;
  const digits = (x) => String(x ?? "").replace(/\D/g, "");
  const info = digits(v.holderInfo);
  if (info.length !== (v.businessType === "CORPORATE" ? 10 : 6)) {
    toast(tr("pro.payple_info_invalid"));
    return;
  }
  const body = { businessType: v.businessType, bankCode: v.bankCode, accountNumber: digits(v.accountNumber), holderName: v.holderName, holderInfo: info };
  if (v.businessType === "CORPORATE" && v.companyName) body.companyName = v.companyName;
  await busy(b, async () => {
    await api.savePayoutAccount(body);
    toast(tr("pro.158"));
    draw();
  });
}

/** 자체 정산: 은행 · 계좌번호 · 예금주만(관리자가 지급 승인 때 세무 정보의 실명과 함께 확인) */
async function saveBank(b, draw) {
  const v = await confirmDialog({
    title: tr("pro.145"),
    body: tr("pro.self_bank_body"),
    fields: [
      { key: "bankCode", label: tr("pro.148"), type: "select", options: BANKS, value: "004" },
      { key: "accountNumber", label: tr("pro.149"), required: true },
      { key: "holderName", label: tr("pro.150"), required: true },
    ],
    ok: tr("pro.156"),
  });
  if (!v) return;
  const body = { bankCode: v.bankCode, accountNumber: String(v.accountNumber ?? "").replace(/\D/g, ""), holderName: v.holderName.trim() };
  await busy(b, async () => {
    await api.savePayoutAccount(body);
    toast(tr("pro.158"));
    draw();
  });
}

const PAYOUT_ST = {
  pending: [tr("pro.self_st_preparing"), "y"],
  reviewing: [tr("pro.self_st_preparing"), "y"],
  approved: [tr("pro.self_st_preparing"), "y"],
  processing: [tr("pro.self_st_transferring"), "y"],
  unknown: [tr("pro.self_st_transferring"), "y"],
  completed: [tr("pro.025"), "g"],
  failed: [tr("pro.089"), "r"],
  canceled: [tr("pro.091"), "m"],
};

/** 자체 정산(정책이 켜져 있을 때만): 세무 정보(소득 구분 · 실명 · 원천징수 동의)와 지급 내역(원천세 · 차감 포함) */
function renderSelfSettlement(box) {
  let profile = null;
  const draw = () =>
    view(box, () => api.selfSettlement(), ({ enabled, registrationOpen, taxProfile, payouts, adjustments }) => {
      profile = taxProfile;
      if (!enabled) return raw("");
      const open = adjustments.filter((a) => a.status === "open").reduce((s, a) => s + a.amountKrw, 0);
      return html`<div class="pn" style="margin-bottom:16px"><h3>${tr("pro.self_tax_title")}</h3>
          ${taxProfile
            ? html`<dl class="kv"><dt>${tr("pro.self_income_type")}</dt><dd>${tr(taxProfile.incomeType === "business" ? "pro.self_income_business" : "pro.self_income_other")}</dd>
                <dt>${tr("pro.self_legal_name")}</dt><dd>${taxProfile.legalName}</dd></dl>`
            : html`<p class="note">${registrationOpen === false ? tr("pro.self_tax_closed") : tr("pro.self_tax_none")}</p>`}
          ${registrationOpen === false ? "" : html`<p style="margin-top:12px"><button type="button" class="b dk" data-tax>${taxProfile ? tr("pro.self_tax_edit") : tr("pro.self_tax_register")}</button></p>`}</div>
        <div class="pn" style="margin-bottom:16px"><h3>${tr("pro.self_payouts")}</h3>
          ${open < 0 ? html`<p class="note" style="margin-bottom:8px">${tr("pro.self_open_adjust", { amount: won(-open) })}</p>` : ""}
          ${payouts.length
            ? html`<div class="tblw"><table class="tbl stk"><thead><tr><th>${tr("pro.098")}</th><th class="r">${tr("pro.self_gross")}</th><th class="r">${tr("pro.self_deduction")}</th><th class="r">${tr("pro.self_withholding")}</th><th class="r">${tr("pro.self_amount")}</th><th>${tr("pro.043")}</th></tr></thead><tbody>${payouts.map(
                (p) => html`<tr><td data-l="${tr("pro.098")}">${dateText(p.completedAt ?? p.createdAt)}</td><td class="r" data-l="${tr("pro.self_gross")}">${won(p.grossKrw)}</td><td class="r" data-l="${tr("pro.self_deduction")}">${p.adjustmentKrw ? won(p.adjustmentKrw) : "-"}</td>
                  <td class="r" data-l="${tr("pro.self_withholding")}">${won(p.withholdingIncomeKrw + p.withholdingLocalKrw)}</td><td class="r" data-l="${tr("pro.self_amount")}"><b>${won(p.amountKrw)}</b></td>
                  <td data-l="${tr("pro.043")}">${raw(`<span class="st ${PAYOUT_ST[p.status]?.[1] ?? "m"}">${PAYOUT_ST[p.status]?.[0] ?? p.status}</span>`)}</td></tr>`,
              )}</tbody></table></div>`
            : html`<p class="note">${tr("pro.self_no_payouts")}</p>`}</div>`;
    });
  draw();
  box.onclick = async (e) => {
    const b = e.target.closest("[data-tax]");
    if (!b) return;
    const v = await confirmDialog({
      title: tr("pro.self_tax_title"),
      body: tr("pro.self_tax_body"),
      fields: [
        { key: "incomeType", label: tr("pro.self_income_type"), type: "select", options: [["business", tr("pro.self_income_business")], ["other", tr("pro.self_income_other")]], value: profile?.incomeType ?? "business" },
        { key: "legalName", label: tr("pro.self_legal_name"), required: true, value: profile?.legalName ?? "" },
        { key: "consent", type: "checkbox", text: tr("pro.self_consent") },
      ],
      ok: tr("pro.156"),
    });
    if (!v) return;
    if (!v.consent) return toast(tr("pro.self_consent_required"));
    await busy(b, async () => {
      await api.saveTaxProfile({ incomeType: v.incomeType, legalName: v.legalName.trim(), consent: true });
      toast(tr("pro.158"));
      draw();
    });
  };
}
