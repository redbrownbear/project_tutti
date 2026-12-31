// 추천인 순위 · 추천 보상(어드민 v8 12.27).
// 순위: 선생님을 추천한 회원마다 추천한 선생님 수 · 그 선생님들의 매출(정산 확정분) · 추천 보상.
// 보상 지급: 선생님을 직접 추천한 분에게 주는 보상(추천한 선생님 결제 금액의 %, 플랫폼 수수료에서).
// 정산이 지급 대상이 되면 보상도 지급 대상이 된다. 추천한 분마다 한 달 치를 모아 운영팀이 직접 이체하고,
// 한 번에 '지급 완료'로 기록한다
// (보상 받을 계좌 등록 방식은 아직 정하지 않음). 지급 전에 환불되면 자동으로 취소된다.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { busy, confirmDialog, esc, html, state, toast, view, won } from "../shared/ui.js";
import { downloadCsv, instrumentOptions, krw, kstToday, link, MONTH_OPTIONS, onFilter, onTabs, select, tabsHtml, yearOptions } from "./kit.js";

const TABS = [
  ["payable", "지급 가능"],
  ["pending", "정산 지급일 전"],
  ["paid", "지급 완료"],
  ["cancelled", "취소(환불)"],
];
const CHIP = { payable: "a", pending: "", paid: "g", cancelled: "" };
const NAME = Object.fromEntries(TABS);

const SORTS = [
  ["referred", "추천한 선생님 많은 순", (r) => r.referred],
  ["sales", "추천받은 선생님 매출 높은 순", (r) => r.salesKrw],
  ["reward", "추천 보상 많은 순", (r) => r.rewardKrw],
  ["fresh", "새로 등록 많은 순", (r) => r.fresh],
];

export async function referralsPage(el, { query }) {
  const tab = query.tab === "pay" || NAME[query.status] ? "pay" : "rank";
  el.innerHTML = String(html`${tabsHtml([["rank", "추천인 순위"], ["pay", "보상 지급"]], tab)}<div id="body"></div>`);
  onTabs(el, (k) => (location.hash = link("/referrals", { tab: k === "rank" ? "" : k })));
  const body = el.querySelector("#body");
  return tab === "pay" ? payList(body, query) : rankList(body, query);
}

async function rankList(el, query) {
  const today = kstToday();
  const year = query.year === "all" ? "" : /^\d{4}$/.test(query.year ?? "") ? query.year : String(today.year);
  const month = year && /^([1-9]|1[0-2])$/.test(query.month ?? "") ? query.month : "";
  const categoryId = query.categoryId ?? "";
  const q = (query.q ?? "").trim();
  const sort = SORTS.find(([k]) => k === query.sort) ?? SORTS[0];
  const go = (n) => (location.hash = link("/referrals", { year: year || "all", month, categoryId, q, sort: sort === SORTS[0] ? "" : sort[0], ...n }));
  el.innerHTML = String(html`<form class="bar" id="f"></form><div id="list"></div>`);
  const form = el.querySelector("#f");
  const drawFilter = (years, categories) =>
    (form.innerHTML = String(html`<input class="in q" name="q" value="${q}" placeholder="선생님 이름 · 코드 검색" aria-label="선생님 이름 · 코드 검색">${select("year", "해", yearOptions(years), year)}${year ? select("month", "달", MONTH_OPTIONS, month) : ""}
      ${select("categoryId", "추천한 선생님의 과목", [["", "과목 전체"], ...instrumentOptions(categories, { keep: categoryId })], categoryId)}${select("sort", "순서", SORTS.map(([k, n]) => [k, n]), sort[0])}
      <span class="sp"></span><button type="button" class="btn p" data-csv>엑셀 내려받기</button>`));
  drawFilter([today.year], []);
  onFilter(form, (v) => go({ ...v, year: v.year || "all", month: v.year ? v.month ?? "" : "", sort: v.sort === SORTS[0][0] ? "" : v.sort }));
  const listEl = el.querySelector("#list");
  let shown = [];
  await view(
    listEl,
    () => Promise.all([api.referralRanking({ year, month, categoryId }), api.categories()]),
    ([r, { categories }]) => {
      drawFilter(r.years, categories);
      shown = r.rows.filter((x) => !q || (x.name ?? "").includes(q) || (x.code ?? "").toLowerCase().includes(q.toLowerCase())).sort((a, b) => sort[2](b) - sort[2](a));
      const period = year ? `${year}년${month ? ` ${month}월` : ""}` : "전체 연도";
      const n = (v) => html`${v.toLocaleString("ko-KR")}<small>명</small>`;
      const kpis = html`<div class="kpis">
        <div class="kpi"><span>추천받아 가입한 선생님</span><b>${n(r.total.referred)}</b><i>심사 중 ${r.total.pending}명</i></div>
        <div class="kpi"><span>새로 등록</span><b>${n(r.total.fresh)}</b><i>${period}</i></div>
        <div class="kpi"><span>이 선생님들 매출</span><b>${krw(r.total.salesKrw)}</b><i>${period}</i></div>
        <div class="kpi"><span>추천 보상${r.rewardPct ? ` ${r.rewardPct}%` : ""}</span><b>${krw(r.total.rewardKrw)}</b><i>추천한 분에게 지급</i></div>
      </div>`;
      if (!shown.length) return html`${kpis}${state.empty(q ? "찾는 분이 없어요" : "추천받아 가입한 선생님이 아직 없어요")}`;
      return html`${kpis}<div class="tw"><table class="t"><colgroup><col style="width:70px"><col><col style="width:16%"><col style="width:13%"><col style="width:11%"><col style="width:9%"><col style="width:9%"><col style="width:15%"><col style="width:12%"></colgroup>
        <thead><tr><th>순위</th><th>추천한 분</th><th>과목</th><th>추천인 코드</th><th class="num">추천해서 가입</th><th class="num">심사 중</th><th class="num">새로 등록</th><th class="num">추천받은 선생님 매출</th><th class="num">추천 보상${r.rewardPct ? ` ${r.rewardPct}%` : ""}</th></tr></thead>
        <tbody>${shown.map((x, i) => html`<tr data-href="${link("/users", { q: x.id })}"><td>${i < 3 ? html`<b class="rk">${i + 1}</b>` : html`<span class="rk n">${i + 1}</span>`}</td><td><b>${x.name || "(이름 없음)"}</b></td><td>${x.subject ?? "—"}</td><td class="mono">${x.code ?? "—"}</td>
          <td class="num"><b>${x.referred}명</b></td><td class="num">${x.pending ? `${x.pending}명` : "—"}</td><td class="num">${x.fresh ? `${x.fresh}명` : "—"}</td><td class="num">${won(x.salesKrw)}</td><td class="num">${x.rewardKrw ? won(x.rewardKrw) : "—"}</td></tr>`)}</tbody></table></div>`;
    },
  );
  el.onclick = (e) => {
    if (e.target.closest("[data-csv]")) {
      downloadCsv(
        `lessonlink-referrals-${year || "all"}${month ? `-${month.padStart(2, "0")}` : ""}`,
        ["순위", "추천한 분", "과목", "추천인 코드", "추천해서 가입", "심사 중", "새로 등록", "추천받은 선생님 매출", "추천 보상"],
        shown.map((x, i) => [i + 1, x.name ?? "", x.subject ?? "", x.code ?? "", x.referred, x.pending, x.fresh, x.salesKrw, x.rewardKrw]),
      );
      return;
    }
    const tr = e.target.closest("tr[data-href]");
    if (tr && !e.target.closest("a")) location.hash = tr.dataset.href;
  };
}

/** 이번 달부터 12달. 기본은 지난달(한 달이 끝난 뒤 그 달 치를 보낸다) */
function payMonths() {
  const { year, month } = kstToday();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    return [d.toISOString().slice(0, 7), `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월까지`];
  });
}

async function payList(el, query) {
  const tab = NAME[query.status] ? query.status : "payable";
  const months = payMonths();
  const month = months.some(([k]) => k === query.month) ? query.month : months[1][0];
  const paying = tab === "payable";
  el.innerHTML = String(html`<form class="bar">${select("status", "상태", TABS, tab)}${paying ? select("month", "쌓인 달", months, month) : ""}</form>
    <div id="list"></div><p style="margin-top:12px;font-size:13px;color:var(--dim)">${paying ? "추천한 분마다 고른 달까지 쌓인 보상을 모아 한 번에 보내요. 앞 달에 보내지 않은 보상도 함께 들어가요. " : ""}보상 비율과 이벤트 기간은 <a class="lk" href="#/policies">정책</a>에서 바꿔요. 이벤트 기간 안에 결제된 주문만 보상해요.</p>`);
  onFilter(el.querySelector("form"), (v) => (location.hash = link("/referrals", { tab: "pay", status: v.status, month: v.month })));
  const listEl = el.querySelector("#list");
  return paying ? payoutList(listEl, month, months.find(([k]) => k === month)[1]) : rewardList(listEl, tab);
}

async function payoutList(listEl, month, monthName) {
  let rows = [];
  const draw = () =>
    view(listEl, () => api.referralPayouts(month), ({ payouts }) => {
      rows = payouts;
      if (!payouts.length) return state.empty(`${monthName} 쌓인 지급할 보상이 없어요`);
      const sum = payouts.reduce((a, r) => a + r.amountKrw, 0);
      return html`<div class="bar"><span class="cnt">${payouts.length}명 · 보상 ${won(sum)}</span></div>
        <div class="tw"><table class="t" style="min-width:640px"><colgroup><col><col style="width:16%"><col style="width:12%"><col style="width:18%"><col style="width:150px"></colgroup>
        <thead><tr><th>추천한 분</th><th class="num">추천받은 선생님</th><th class="num">주문</th><th class="num">보낼 보상</th><th></th></tr></thead>
        <tbody>${payouts.map((r) => html`<tr><td><b>${r.referrer.displayName || "(이름 없음)"}</b><br><span class="cnt">${r.referrer.email ?? ""}</span></td><td class="num">${r.teachers}명</td><td class="num">${r.count}건</td>
          <td class="num"><b>${won(r.amountKrw)}</b></td><td><button type="button" class="btn" data-paid="${r.referrer.id}">지급 완료</button></td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-paid]");
    const r = b && rows.find((x) => x.referrer.id === b.dataset.paid);
    if (!r) return;
    const v = await confirmDialog({
      title: "추천 보상 지급 완료로 기록",
      body: `${esc(r.referrer.displayName || r.referrer.email || "추천한 분")} · ${monthName} ${r.count}건 · ${won(r.amountKrw)}<br>직접 이체를 마친 뒤에 눌러 주세요.`,
      fields: [{ key: "note", label: "메모(이체 번호 등, 선택)", type: "textarea" }],
      ok: "지급 완료",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.markReferralPayoutPaid({ referrerId: r.referrer.id, month, amountKrw: r.amountKrw, note: v.note?.trim() || undefined });
      toast("지급 완료로 기록했어요");
      draw();
    });
  };
}

function rewardList(listEl, tab) {
  return view(listEl, () => api.referralRewards(tab), ({ rewards }) => {
    if (!rewards.length) return state.empty(`${NAME[tab]} 보상이 없어요`);
    const sum = rewards.reduce((a, r) => a + r.amountKrw, 0);
    return html`<div class="bar"><span class="cnt">${rewards.length}건 · 보상 ${won(sum)}</span></div>
      <div class="tw"><table class="t"><colgroup><col style="width:22%"><col style="width:16%"><col><col style="width:11%"><col style="width:11%"><col style="width:11%"><col style="width:11%"></colgroup>
      <thead><tr><th>추천한 분</th><th>선생님</th><th>주문</th><th>결제</th><th>수수료</th><th>보상</th><th>상태</th></tr></thead>
      <tbody>${rewards.map((r) => html`<tr><td><b>${r.referrer.displayName || "(이름 없음)"}</b><br><span class="cnt">${r.referrer.email ?? ""}</span></td><td>${r.expert.displayName || "-"}</td>
        <td>${r.orderTitle ?? "-"}<br><span class="cnt">${dateText(r.createdAt)}${r.paidAt ? ` · 지급 ${dateText(r.paidAt)}` : ""}${r.cancelledAt ? ` · 취소 ${dateText(r.cancelledAt)}` : ""}${r.paidNote ? ` · ${r.paidNote}` : ""}</span></td>
        <td>${won(r.grossKrw)}</td><td>${won(r.feeKrw)}</td><td><b>${won(r.amountKrw)}</b><br><span class="cnt">${r.rewardPct}%</span></td>
        <td><span class="chip ${CHIP[r.status] ?? ""}">${NAME[r.status] ?? r.status}</span></td></tr>`)}</tbody></table></div>`;
  });
}
