// 선생님 정산 화면과 정산 받을 계좌 등록(페이플 정산지급대행 — 서버 설정이 토스면 토스 셀러).
import { api } from "../api.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";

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
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Settlement</div><h1>${tr("pro.006")}</h1><p>${tr("v15.settle_sub")}</p></div><div class="pn" id="pa" style="margin-bottom:16px"></div><div style="padding-bottom:80px" id="st"></div></div>`);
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
};

/** 정산 계좌 — 페이플(실명조회) 또는 토스 셀러로 등록. 계좌번호는 지급대행 회사에만 보내고 화면에는 끝 4자리만 */
function renderPayoutAccount(box) {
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
