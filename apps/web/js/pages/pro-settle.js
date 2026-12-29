// 선생님 정산 화면과 정산 받을 계좌 등록(페이플 정산지급대행 — 서버 설정이 토스면 토스 셀러).
import { api } from "../api.js";
import { t as tr, td } from "../shared/i18n.js";
import { busy, confirmDialog, dateText, esc, html, raw, toast, view, won } from "../shared/ui.js";
import { session } from "../session.js";
import { uploadOne } from "../upload.js";
import { kym, kymd, md } from "./tv16.js";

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

// 웹 시안 v16 정산 화면: 다음 지급 · 그다음 지급 · 받는 계좌 / 월별 막대(누르면 그달만) / 기간 · 상품 · 상태 · 검색 / 합계 4칸 / 건별(펼침) · 일별 합계 · 월별 합계 / 엑셀 · 지급명세서
// 이 화면의 줄은 정산이 확정된 것부터다(서버에 그 전 정산 줄이 없다). 「정산 예정」 칸은 진행 중 주문의 결제 금액만 보여 준다(확정 전 수수료는 서버가 주지 않음).
const sumOf = (xs, k) => xs.reduce((a, x) => a + (x[k] ?? 0), 0);
const OK = ["pending", "payable"]; // 시안의 「정산 확정」 = 확정됐고 아직 안 보낸 것
const stOf = (s) => (OK.includes(s.status) ? [tr("st.confirmed"), "g"] : s.status === "paid" ? [tr("pro.025"), "m"] : (SETTLE[s.status] ?? [s.status, "m"]));
export async function proSettlePage(el) {
  el.className = "tv";
  el.innerHTML = String(html`<div class="wrap opw"><div class="pgh"><h1>${tr("pro.006")}</h1><p>${tr("v15.settle_sub")}</p></div>
    <div class="oppay"><div class="nx" id="pnx"></div><div id="pn2"></div><div class="ac" id="pa"></div></div><div id="st"></div><div id="self" style="margin-top:18px"></div>
    <p class="note" style="margin:14px 0 80px">${tr("st.foot")} · ${tr("st.tax_note")}</p></div>`);
  let acct = null;
  renderPayoutAccount(el.querySelector("#pa"), { card: true, onData: (a) => (acct = a) });
  renderSelfSettlement(el.querySelector("#self"));
  const box = el.querySelector("#st");
  const data = await view(box, async () => {
    const [st, od] = await Promise.all([api.settlements(), api.orders({ role: "expert", kind: "crit", limit: 50 }).catch(() => ({ orders: [] }))]);
    return { all: st.settlements ?? [], running: (od.orders ?? []).filter((o) => o.paidAt && ["accepted", "revision_requested", "in_review", "feedback_completed"].includes(o.status)) };
  }, () => "");
  if (!data) return;
  const { all, running } = data;
  const live = all.filter((x) => x.status !== "cancelled");
  // 지급 카드: 아직 안 보낸 확정분을 지급일별로 묶어 가장 가까운 두 번
  const due = [...live.filter((x) => [...OK, "processing"].includes(x.status) && x.payableAt).reduce((m, x) => m.set(kymd(x.payableAt), [...(m.get(kymd(x.payableAt)) ?? []), x]), new Map())].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const card = (lab, g) => html`<span>${lab}${g ? ` · ${md(g[1][0].payableAt)}` : ""}</span><b>${won(g ? sumOf(g[1], "netKrw") : 0)}</b><small>${g ? tr("st.due_sub", { n: g[1].length, gross: won(sumOf(g[1], "grossKrw")), fee: won(sumOf(g[1], "feeKrw")) }) : tr("st.due_none")}</small>`;
  el.querySelector("#pnx").innerHTML = String(card(tr("st.next"), due[0]));
  el.querySelector("#pn2").innerHTML = String(card(tr("st.after"), due[1]));

  const today = kymd(new Date().toISOString());
  const y = Number(today.slice(0, 4));
  const mo = Number(today.slice(5, 7));
  const ymOf = (back) => {
    const d = new Date(Date.UTC(y, mo - 1 - back, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const last = (m) => `${m}-${String(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()).padStart(2, "0")}`;
  const PER = { m0: [tr("st.p_this"), `${ymOf(0)}-01`, last(ymOf(0))], m1: [tr("st.p_last"), `${ymOf(1)}-01`, last(ymOf(1))], q: [tr("st.p_3m"), `${ymOf(2)}-01`, last(ymOf(0))], y: [tr("st.p_year"), `${y}-01-01`, `${y}-12-31`] };
  const f = { per: "m0", from: PER.m0[1], to: PER.m0[2], typ: "", st: "", g: "row", q: "", open: "" };
  const rng = () => (f.per === "c" ? [f.from, f.to] : [PER[f.per][1], PER[f.per][2]]);
  const stKey = (x) => (OK.includes(x.status) ? "ok" : x.status);
  const shown = () => {
    const r = rng();
    const w = f.q.replace(/\s+/g, "").toLowerCase();
    return live.filter((x) => kymd(x.confirmedAt) >= r[0] && kymd(x.confirmedAt) <= r[1] && (!f.typ || x.productType === f.typ) && (!f.st || stKey(x) === f.st) && (!w || (x.orderTitle ?? "").replace(/\s+/g, "").toLowerCase().includes(w)))
      .sort((a, b) => (a.confirmedAt < b.confirmedAt ? 1 : -1));
  };
  const months = [5, 4, 3, 2, 1, 0].map(ymOf);
  const man = (v) => (v ? tr("st.man", { n: (v / 10000).toFixed(v % 10000 ? 1 : 0) }) : "0");
  const chart = () => {
    const V = months.map((m) => sumOf(live.filter((x) => kym(x.confirmedAt) === m), "netKrw"));
    const mx = Math.max(1, ...V);
    const r = rng();
    return html`<div class="pn opch2"><div class="phd"><h3>${tr("st.monthly_amt")} <small>${tr("st.bar_hint")}</small></h3></div><div class="opbars">${months.map((m, i) => html`<button type="button" class="${r[0] === `${m}-01` && r[1] === last(m) ? "on" : ""}" data-os-m="${m}"><em>${man(V[i])}</em><i style="height:${Math.max(4, Math.round((V[i] / mx) * 120))}px"></i><span>${Number(m.slice(5))}${tr("st.month_suffix")}</span></button>`)}</div></div>`;
  };
  const sums = () => {
    const L = shown();
    const r = rng();
    return html`<div class="opsum"><div><span>${tr("st.sum_net", { from: md(`${r[0]}T03:00:00Z`), to: md(`${r[1]}T03:00:00Z`) })}</span><b>${won(sumOf(L, "netKrw"))}</b><small>${tr("st.sum_net_sub")}</small></div>
      <div><span>${tr("st.sum_wait")}</span><b>${won(sumOf(running, "amountKrw"))}</b><small>${tr("st.sum_wait_sub", { n: running.length })}</small></div>
      <div><span>${tr("po.acc_paid")}</span><b>${won(sumOf(L, "grossKrw"))}</b><small>${tr("st.n_items", { n: L.length })}</small></div>
      <div><span>${tr("pro.100")}</span><b>${won(sumOf(L, "feeKrw"))}</b><small>${tr("st.sum_fee_sub")}</small></div></div>`;
  };
  const payDay = (s) => (s.paidAt ? md(s.paidAt) : s.payableAt ? md(s.payableAt) : "—");
  const det = (s) => {
    const st = stOf(s);
    const acc = acct ? ` · ${BANK_NAME[acct.bankCode] ?? acct.bankCode} ${acct.accountMasked}` : "";
    const L = [[tr("po.acc_paid"), won(s.grossKrw)], [tr("pro.100"), `−${won(s.feeKrw)}`], [tr("st.net"), html`<b>${won(s.netKrw)}</b>`], [tr("st.confirmed"), `${md(s.confirmedAt)} · ${tr(s.productType === "note" ? "st.conf_note" : "st.conf_crit")}`]];
    if (s.status === "paid") L.push([tr("pro.025"), `${md(s.paidAt)}${acc}`]);
    else if ([...OK, "processing"].includes(s.status)) L.push([tr("pro.023"), `${payDay(s)}${acc}`]);
    else L.push([tr("pro.043"), `${st[0]}${s.failureReason ? ` · ${s.failureReason}` : ""}`]);
    return html`<tr class="opdet"><td colspan="8"><dl>${L.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl><a class="b sm" href="/orders/${s.orderId}">${tr("st.go_order")}</a></td></tr>`;
  };
  const table = () => {
    const L = shown();
    if (!L.length) return html`<div class="w15em"><b>${live.length ? tr("st.empty") : tr("pro.103")}</b><span>${live.length ? tr("st.empty_sub") : tr("pro.104")}</span></div>`;
    let head;
    let body;
    if (f.g === "row") {
      head = html`<tr><th>${tr("st.date")}</th><th>${tr("po.note_title")}</th><th>${tr("pro.095")}</th><th class="r">${tr("po.acc_paid")}</th><th class="r">${tr("pro.100")}</th><th class="r">${tr("st.net")}</th><th>${tr("pro.043")}</th><th>${tr("pro.102")}</th></tr>`;
      body = L.map((s) => html`<tr class="opr${f.open === s.id ? " on" : ""}" data-os-r="${s.id}"><td>${md(s.confirmedAt)}</td><td><span class="st ${s.productType === "note" ? "g" : "y"}">${s.productType === "note" ? tr("nav.market") : (s.productType === "crit" ? tr("po.crit") : (PRODUCT[s.productType] ?? s.productType))}</span></td><td><b>${s.orderTitle ?? tr("pro.095")}</b>${s.isTest ? html`<small>${tr("pro.096")}</small>` : ""}</td><td class="r">${won(s.grossKrw)}</td><td class="r">−${won(s.feeKrw)}</td><td class="r"><b>${won(s.netKrw)}</b></td><td><span class="st ${stOf(s)[1]}">${stOf(s)[0]}</span></td><td>${payDay(s)}<span class="opcv"></span></td></tr>${f.open === s.id ? det(s) : ""}`);
    } else {
      const G = new Map();
      for (const x of L) {
        const k = f.g === "day" ? kymd(x.confirmedAt) : kym(x.confirmedAt);
        G.set(k, [...(G.get(k) ?? []), x]);
      }
      head = html`<tr><th>${f.g === "day" ? tr("st.date") : tr("st.month")}</th><th class="r">${tr("st.count")}</th><th class="r">${tr("po.acc_paid")}</th><th class="r">${tr("pro.100")}</th><th class="r">${tr("st.net")}</th><th class="r">${tr("st.paid_of")}</th></tr>`;
      body = [...G].map(([k, A]) => html`<tr><td><b>${f.g === "day" ? md(`${k}T03:00:00Z`) : `${Number(k.slice(5))}${tr("st.month_suffix")}`}</b></td><td class="r">${tr("st.n_items", { n: A.length })}</td><td class="r">${won(sumOf(A, "grossKrw"))}</td><td class="r">−${won(sumOf(A, "feeKrw"))}</td><td class="r"><b>${won(sumOf(A, "netKrw"))}</b></td><td class="r">${won(sumOf(A.filter((x) => x.status === "paid"), "netKrw"))}</td></tr>`);
    }
    const row = f.g === "row";
    return html`<div class="tblw"><table class="tbl opst"><thead>${head}</thead><tbody>${body}</tbody><tfoot><tr><td>${tr("st.total")}</td><td${row ? raw(' colspan="2"') : raw(' class="r"')}>${tr("st.n_items", { n: L.length })}</td><td class="r">${won(sumOf(L, "grossKrw"))}</td><td class="r">−${won(sumOf(L, "feeKrw"))}</td><td class="r"><b>${won(sumOf(L, "netKrw"))}</b></td><td colspan="${row ? 2 : 1}"></td></tr></tfoot></table></div>`;
  };
  const sts = [["", tr("st.all_status2")], ["ok", tr("st.confirmed")], ["paid", tr("pro.025")], ...["processing", "held", "failed", "adjusted"].filter((k) => live.some((x) => x.status === k)).map((k) => [k, SETTLE[k][0]])];
  const draw = () => {
    box.innerHTML = String(html`${chart()}<div class="pn opfl"><div class="opper">${Object.entries(PER).map(([k, v]) => html`<button type="button" class="${f.per === k ? "on" : ""}" data-os-per="${k}">${v[0]}</button>`)}<button type="button" class="${f.per === "c" ? "on" : ""}" data-os-per="c">${tr("st.p_custom")}</button>${f.per === "c" ? html`<span class="opdt"><input type="date" id="osf" value="${f.from}" max="${today}"> ~ <input type="date" id="ost" value="${f.to}"></span>` : ""}</div>
      <div class="opsel"><select id="ostyp" aria-label="${tr("po.note_title")}">${[["", tr("po.all_products")], ["crit", tr("po.crit")], ["note", tr("nav.market")]].map(([v, n]) => html`<option value="${v}"${f.typ === v ? raw(" selected") : ""}>${n}</option>`)}</select><select id="osst" aria-label="${tr("pro.043")}">${sts.map(([v, n]) => html`<option value="${v}"${f.st === v ? raw(" selected") : ""}>${n}</option>`)}</select><label class="opq"><span>⌕</span><input id="osq" value="${f.q}" placeholder="${tr("st.q_ph")}"></label></div></div>
      <div id="ossum">${sums()}</div>
      <div class="ophd"><div class="opg">${[["row", tr("st.m_item")], ["day", tr("st.g_day")], ["mon", tr("st.g_month")]].map(([k, n]) => html`<button type="button" class="${f.g === k ? "on" : ""}" data-os-g="${k}">${n}</button>`)}</div><div class="optools"><button type="button" class="b sm" data-csv>${tr("po.excel_dl")}</button><button type="button" class="b sm" data-stmt>${tr("st.statement")}</button></div></div>
      <div id="ostbl">${table()}</div>`);
  };
  const part = () => {
    box.querySelector("#ossum").innerHTML = String(sums());
    box.querySelector("#ostbl").innerHTML = String(table());
  };
  draw();
  box.addEventListener("change", (e) => {
    const id = e.target.id;
    if (id === "ostyp") ((f.typ = e.target.value), part());
    if (id === "osst") ((f.st = e.target.value), part());
    if ((id === "osf" || id === "ost") && e.target.value) {
      f[id === "osf" ? "from" : "to"] = e.target.value;
      if (f.from > f.to) [f.from, f.to] = [f.to, f.from];
      draw();
    }
  });
  box.addEventListener("input", (e) => {
    if (e.target.id !== "osq") return;
    f.q = e.target.value;
    part();
  });
  box.addEventListener("click", (e) => {
    const per = e.target.closest("[data-os-per]");
    if (per) {
      if (per.dataset.osPer === "c") [f.from, f.to] = rng();
      f.per = per.dataset.osPer;
      return draw();
    }
    const bm = e.target.closest("[data-os-m]");
    if (bm) {
      const m = bm.dataset.osM;
      const k = Object.keys(PER).find((p) => PER[p][1] === `${m}-01` && PER[p][2] === last(m));
      f.per = k ?? "c";
      f.from = `${m}-01`;
      f.to = last(m);
      return draw();
    }
    const g = e.target.closest("[data-os-g]");
    if (g) return ((f.g = g.dataset.osG), draw());
    const r = e.target.closest("[data-os-r]");
    if (r && !e.target.closest("a")) {
      f.open = f.open === r.dataset.osR ? "" : r.dataset.osR;
      return part();
    }
    const rows = () => [[tr("st.date"), tr("po.note_title"), tr("pro.095"), tr("po.acc_paid"), tr("pro.100"), tr("st.net"), tr("pro.043"), tr("pro.102")], ...shown().map((s) => [kymd(s.confirmedAt), s.productType === "note" ? tr("nav.market") : (s.productType === "crit" ? tr("po.crit") : (PRODUCT[s.productType] ?? s.productType)), s.orderTitle ?? "", s.grossKrw, s.feeKrw, s.netKrw, stOf(s)[0], s.paidAt ? kymd(s.paidAt) : s.payableAt ? kymd(s.payableAt) : ""])];
    if (e.target.closest("[data-csv]")) {
      const csv = rows().map((r2) => r2.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
      a.download = `lessonlink-settlements-${rng().join("_")}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(tr("st.csv_done", { n: shown().length }));
    }
    // 지급명세서: 고른 조건의 정산 내역을 인쇄용 창으로(PDF로 저장 가능)
    if (e.target.closest("[data-stmt]")) {
      const w = window.open("", "_blank");
      if (!w) return toast(tr("st.popup_blocked"));
      const r2 = rows();
      w.document.write(String(html`<!doctype html><meta charset="utf-8"><title>${tr("st.statement")}</title><style>body{font:13px sans-serif;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;text-align:left}</style>
        <h2>${tr("st.statement")}</h2><p>${session.expert?.displayName ?? ""} · ${rng().join(" ~ ")}</p><p>${tr("st.tax_note")}</p><table><tr>${r2[0].map((x) => html`<th>${x}</th>`)}</tr>${r2.slice(1).map((x) => html`<tr>${x.map((v) => html`<td>${typeof v === "number" ? won(v) : v}</td>`)}</tr>`)}</table>`));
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
export function renderPayoutAccount(box, { card = false, onData } = {}) {
  let provider = "toss";
  let current = null;
  const draw = () =>
    view(box, () => api.payoutAccount(), ({ account: a, available, provider: pv }) => {
      provider = pv ?? "toss";
      current = a ?? null;
      const st = a?.status ? SELLER[a.status] : null;
      onData?.(a ?? null);
      // 정산 화면(시안 v16): 「받는 계좌」 카드 — 은행 · 가린 계좌번호 · 예금주 · 변경
      if (card)
        return html`<span>${tr("st.account")}</span>${a
          ? html`<b class="sm">${BANK_NAME[a.bankCode] ?? a.bankCode} ${a.accountMasked}</b><small>${tr("st.holder", { name: a.holderName })} · ${tr(a.businessType === "INDIVIDUAL" || !a.businessType ? "st.biz_ind" : "st.biz_biz")}${st && st[1] !== "g" ? ` · ${st[0]}` : ""}</small>${st?.[2] ? html`<small>${st[2]}</small>` : ""}`
          : html`<b class="sm">${tr("st.no_account")}</b><small>${available ? tr("pro.141") : tr("pro.142")}</small>`}${available ? html`<button type="button" class="b sm" data-acct>${a ? tr("st.change") : tr("pro.144")}</button>` : ""}`;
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
    if (provider === "bank") return saveBank(current, draw);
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

/**
 * 자체 정산: 먼저 개인 / 개인사업자 / 법인사업자를 고르고, 은행 · 계좌번호 · 예금주(사업자는 사업자등록번호 · 상호 · 대표자도) + 수집 안내 동의.
 * 창 안에서 저장해서 예금주가 달라도 적은 값이 남는다. cur = 지금 등록된 계좌(있으면 구분 · 사업자 정보를 미리 채운다)
 */
/**
 * 정산받을 분 본인인증(12.27 시안 · PASS). 정책(payout_identity_required)이 꺼져 있으면 null(인증 없이 진행),
 * 인증하면 { name }, 그만두면 false. 30분 안에 한 인증이 남아 있으면 그대로 쓴다.
 * 인증 업체가 연결되지 않은 DEV는 연습용(test: 적은 이름이 인증된 이름).
 */
async function identityStep(biz) {
  const st = await api.payoutIdentity().catch(() => null);
  if (!st?.required) return null;
  if (st.identity) return st.identity;
  if (!st.available) return toast(tr("pro.id_soon")), false;
  const body = `${tr("pro.id_body")}${biz ? `<br><br>${tr("pro.id_body_biz")}` : ""}`;
  let identity = null;
  if (st.provider !== "test") {
    const ok = await confirmDialog({
      title: tr("pro.id_title"),
      body: `${body}<br><br>${tr("pro.id_window")}`,
      ok: tr("pro.id_go"),
      validate: async () => {
        const r = await identityWindow();
        if (typeof r === "string") return r;
        identity = r;
        return null;
      },
    });
    return ok ? identity : false;
  }
  if (!(await confirmDialog({ title: tr("pro.id_title"), body, ok: tr("pro.id_go") }))) return false;
  const ok = await confirmDialog({
    title: tr("pro.id_test_title"),
    body: tr("pro.id_test_body"),
    fields: [{ key: "name", label: tr(biz ? "pro.biz_owner" : "pro.self_legal_name"), required: true }],
    ok: tr("pro.id_go"),
    validate: async (x) => {
      identity = (await api.completePayoutIdentity({ name: x.name.trim() })).identity;
      return null;
    },
  });
  return ok ? identity : false;
}

const ID_WINDOW = "ll-identity";

/**
 * 인증 업체 창을 띄우고 끝날 때까지 기다린다. 인증했으면 { name }, 아니면 안내 글자.
 * 결과는 업체 창이 서버로 바로 보내므로 화면은 서버에 물어보기만 한다. 팝업이 막히면 같은 창에서 열고,
 * 돌아와서 계좌 등록을 다시 누르면 방금 한 인증을 쓴다.
 */
async function identityWindow() {
  // 팝업은 누른 그 순간에 열어야 막히지 않는다(주소는 서버 답을 받고 채운다)
  const win = window.open("", ID_WINDOW, "width=400,height=640");
  let start;
  try {
    start = (await api.startPayoutIdentity()).start;
  } catch (err) {
    win?.close();
    return err?.message ?? tr("pro.id_soon");
  }
  const form = document.createElement("form");
  Object.assign(form, { method: "POST", action: start.url, acceptCharset: "UTF-8", target: win ? ID_WINDOW : "_self", hidden: true });
  for (const [name, value] of Object.entries(start.fields)) form.append(Object.assign(document.createElement("input"), { type: "hidden", name, value }));
  document.body.append(form);
  form.submit();
  form.remove();
  // 창이 닫힌 뒤에도 결과가 조금 늦게 올 수 있어 몇 번 더 묻는다
  for (let i = 0, closed = 0; i < 300 && closed < 4; i += 1) {
    await new Promise((r) => setTimeout(r, 2000));
    const st = await api.payoutIdentity().catch(() => null);
    if (st?.identity) return win?.close(), st.identity;
    if (st?.window === "failed") return win?.close(), tr("pro.id_failed");
    if (win?.closed) closed += 1;
  }
  return tr("pro.id_closed");
}

async function saveBank(cur, draw) {
  const k = await confirmDialog({
    title: tr("pro.145"),
    body: tr("pro.acct_kind_body"),
    fields: [{ key: "type", label: tr("pro.acct_kind"), type: "select", options: BIZ, value: cur?.businessType ?? "INDIVIDUAL" }],
    ok: tr("pro.tax_next"),
  });
  if (!k) return;
  const biz = k.type !== "INDIVIDUAL";
  // ① 정산받을 분 확인(정책이 켜져 있을 때): 인증한 이름이 예금주(사업자는 대표자)로 고정된다. 계좌를 바꿀 때마다 다시 인증
  const id = await identityStep(biz);
  if (id === false) return;
  const digits = (x) => String(x ?? "").replace(/\D/g, "");
  const v = await confirmDialog({
    title: tr("pro.145"),
    body: `${id ? `${tr("pro.id_done", { name: esc(id.name) })}<br><br>` : ""}${tr(biz ? "pro.acct_biz_holder" : "pro.self_bank_body")}<br><br>${tr("pro.self_bank_notice")}`,
    fields: [
      ...(biz
        ? [
            { key: "bizNumber", label: tr("pro.biz_no"), required: true, value: cur?.businessNumber ?? "" },
            { key: "bizName", label: tr("pro.tax_biz_name"), required: true, value: cur?.companyName ?? "" },
            { key: "bizOwner", label: tr("pro.biz_owner"), required: true, value: id?.name ?? cur?.representativeName ?? "", readonly: !!id },
          ]
        : []),
      { key: "bankCode", label: tr("pro.148"), type: "select", options: BANKS, value: "004" },
      { key: "accountNumber", label: tr("pro.149"), required: true },
      { key: "holderName", label: tr("pro.150"), required: true, ...(id && !biz ? { value: id.name, readonly: true } : {}) },
      { key: "consent", type: "checkbox", text: tr("pro.self_bank_consent") },
    ],
    ok: tr("pro.156"),
    validate: async (x) => {
      if (biz && digits(x.bizNumber).length !== 10) return tr("pro.biz_no_invalid");
      if (!x.consent) return tr("pro.self_consent_required");
      await api.savePayoutAccount({
        bankCode: x.bankCode,
        accountNumber: digits(x.accountNumber),
        holderName: x.holderName.trim(),
        consent: true,
        taxpayerKind: biz ? "business" : "individual",
        ...(biz ? { business: { type: k.type, number: digits(x.bizNumber), name: x.bizName.trim(), owner: x.bizOwner.trim() } } : {}),
      });
      return null;
    },
  });
  if (!v) return;
  toast(tr("pro.158"));
  // 개인 계좌를 등록했는데 주민등록번호를 받는 중이고 아직 없으면 이어서 세무 정보 창을 연다(12.27 회의: 계좌 등록 때 주민등록번호도 받는다)
  if (!biz) {
    const self = await api.selfSettlement().catch(() => null);
    if (self?.enabled && self.rrnOpen && !self.taxProfile?.rrnMasked) await openTaxDialog({ profile: self.taxProfile, rrnOpen: true, kind: "individual" });
  }
  draw();
  // 구분이 바뀌면 세무 정보 · 서류 칸도 달라진다
  document.dispatchEvent(new CustomEvent("payout-account-saved"));
}

const DOC_ST = { pending: [tr("pro.doc_pending"), "y"], verified: [tr("pro.doc_verified"), "g"], rejected: [tr("pro.doc_rejected"), "r"] };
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

/** 자체 정산(정책이 켜져 있을 때만): 세무 정보(소득 구분 · 실명 · 주민 또는 사업자등록번호 · 원천징수 동의)와 지급 내역(원천세 · 차감 포함) */
function renderSelfSettlement(box) {
  let profile = null;
  let rrnOpen = false;
  let kind = "individual";
  const draw = () =>
    view(box, () => api.selfSettlement(), ({ enabled, registrationOpen, rrnOpen: ro, taxProfile, payouts, adjustments, taxpayerKind, documents = [] }) => {
      profile = taxProfile;
      kind = taxpayerKind ?? taxProfile?.taxpayerKind ?? "individual";
      rrnOpen = ro === true;
      if (!enabled) return raw("");
      const open = adjustments.filter((a) => a.status === "open").reduce((s, a) => s + a.amountKrw, 0);
      return html`<div class="pn" style="margin-bottom:16px"><h3>${tr("pro.self_tax_title")}</h3>
          ${taxProfile
            ? html`<dl class="kv"><dt>${tr("pro.self_income_type")}</dt><dd>${tr(taxProfile.incomeType === "business" ? "pro.self_income_business" : "pro.self_income_other")}</dd>
                <dt>${tr("pro.self_legal_name")}</dt><dd>${taxProfile.legalName}</dd>
                ${taxProfile.taxpayerKind === "business"
                  ? html`<dt>${tr("pro.155")}</dt><dd>${taxProfile.bizNumber} · ${taxProfile.bizName}</dd>`
                  : rrnOpen || taxProfile.rrnMasked
                    ? html`<dt>${tr("pro.tax_rrn")}</dt><dd>${taxProfile.rrnMasked ?? tr("pro.tax_rrn_need")}</dd>`
                    : ""}</dl>`
            : html`<p class="note">${registrationOpen === false ? tr("pro.self_tax_closed") : tr("pro.self_tax_none")}</p>`}
          ${registrationOpen === false ? "" : html`<p style="margin-top:12px"><button type="button" class="b dk" data-tax>${taxProfile ? tr("pro.self_tax_edit") : tr("pro.self_tax_register")}</button></p>`}</div>
        ${documents.length
          ? html`<div class="pn" style="margin-bottom:16px"><h3>${tr("pro.docs_title")}</h3><p class="note" style="margin-bottom:8px">${tr("pro.docs_body")}</p>
              <dl class="kv">${documents.map((d) => {
                const st = d.document ? DOC_ST[d.document.status] : null;
                return html`<dt>${tr(`pro.doc_${d.type}`)} <small>(${tr(d.required ? "pro.doc_required" : "pro.doc_optional")})</small></dt>
                  <dd>${st ? raw(`<span class="st ${st[1]}">${st[0]}</span>`) : tr("pro.doc_none")}${d.document?.status === "rejected" && d.document.reviewNote ? html` <small>${d.document.reviewNote}</small>` : ""}
                    ${registrationOpen === false ? "" : html` <label class="b sm" style="cursor:pointer">${tr(d.document ? "pro.doc_replace" : "pro.doc_upload")}<input type="file" hidden accept="image/*,application/pdf" data-docf="${d.type}"></label>`}</dd>`;
              })}</dl></div>`
          : ""}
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
  // 계좌를 저장하며 구분이 바뀌면 세무 정보 · 서류 칸을 다시 그린다(화면을 떠났으면 듣기를 그만둔다)
  const onAccount = () => (box.isConnected ? draw() : document.removeEventListener("payout-account-saved", onAccount));
  document.addEventListener("payout-account-saved", onAccount);
  box.onchange = (e) => {
    const inp = e.target.closest("[data-docf]");
    const file = inp?.files?.[0];
    if (!file) return;
    busy(null, async () => {
      const fileId = await uploadOne(file, undefined, undefined, "verification");
      await api.addSettlementDocument({ type: inp.dataset.docf, fileId });
      toast(tr("credentials.066"));
      draw();
    });
  };
  box.onclick = (e) => e.target.closest("[data-tax]") && openTaxDialog({ profile, rrnOpen, kind }).then((ok) => ok && draw());
}

/**
 * 세무 정보 창(소득 구분 · 실명 · 주민등록번호 또는 사업자 정보 · 원천징수 동의). 저장했으면 true.
 * 정산 화면의 「세무 정보 등록 · 수정」과, 개인 계좌를 등록한 바로 뒤(주민등록번호를 받는 중이고 아직 없을 때)에 연다.
 */
async function openTaxDialog({ profile, rrnOpen, kind }) {
  // 계좌를 등록하며 고른 구분을 그대로 쓴다. 계좌가 아직 없으면 여기서 사업자 여부를 고른다
  const acct = (await api.payoutAccount().catch(() => null))?.account ?? null;
  const k = acct?.provider === "bank"
    ? { kind }
    : await confirmDialog({
        title: tr("pro.self_tax_title"),
        body: tr("pro.self_tax_body"),
        fields: [{ key: "kind", label: tr("pro.tax_kind"), type: "select", options: [["individual", tr("pro.tax_kind_ind")], ["business", tr("pro.tax_kind_biz")]], value: profile?.taxpayerKind ?? "individual" }],
        ok: tr("pro.tax_next"),
      });
  if (!k) return false;
  const biz = k.kind === "business";
  const v = await confirmDialog({
    title: tr("pro.self_tax_title"),
    body: !biz && rrnOpen ? tr("pro.tax_rrn_notice") : "",
    fields: [
      { key: "incomeType", label: tr("pro.self_income_type"), type: "select", options: [["business", tr("pro.self_income_business")], ["other", tr("pro.self_income_other")]], value: profile?.incomeType ?? "business" },
      { key: "legalName", label: tr(biz ? "pro.154" : "pro.self_legal_name"), required: true, value: profile?.legalName ?? "" },
      ...(biz
        ? [{ key: "bizNumber", label: tr("pro.biz_no"), required: true, value: profile?.bizNumber ?? acct?.businessNumber ?? "" }, { key: "bizName", label: tr("pro.tax_biz_name"), required: true, value: profile?.bizName ?? acct?.companyName ?? "" }]
        : rrnOpen
          ? [{ key: "rrn", label: tr("pro.tax_rrn"), type: "password", required: !profile?.rrnMasked, placeholder: profile?.rrnMasked ? tr("pro.tax_rrn_keep", { no: profile.rrnMasked }) : "" }]
          : []),
      { key: "consent", type: "checkbox", text: tr("pro.self_consent") },
    ],
    ok: tr("pro.156"),
    validate: async (x) => {
      if (!x.consent) return tr("pro.self_consent_required");
      await api.saveTaxProfile({
        incomeType: x.incomeType,
        legalName: x.legalName.trim(),
        consent: true,
        taxpayerKind: k.kind,
        ...(biz ? { bizNumber: x.bizNumber, bizName: x.bizName.trim(), bizOwner: x.legalName.trim(), ...(acct?.businessType && acct.businessType !== "INDIVIDUAL" ? { bizType: acct.businessType } : {}) } : x.rrn ? { rrn: x.rrn } : {}),
      });
      return null;
    },
  });
  if (!v) return false;
  toast(tr("pro.158"));
  return true;
}

