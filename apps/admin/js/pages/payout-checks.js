// 본인 · 계좌 확인 — 정산받을 사람이 한 사람인지 이름 셋(본인인증 · 예금주 · 세무 실명)과
// 생년월일 둘(본인인증 · 주민등록번호 앞자리)을 한 줄에 놓고, 다른 칸은 빨갛게 보인다. 보기만 한다.
// 서버에 /admin/payout-checks가 아직 없으면(404) 만들어 둔 지급에서 아는 예금주 · 실명만 먼저 견줘 보인다.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { bankName } from "../labels.js";
import { html, raw, state, view } from "../shared/ui.js";
import { link } from "./kit.js";

const RESULT = { mismatch: ["다름", "r"], missing: ["빠진 것 있음", "a"], ok: ["모두 같음", "g"] };
const ORDER = ["mismatch", "missing", "ok"];

/** 지급 목록에서 선생님마다 가장 최근 지급 하나로 만든 간단한 비교 */
function fromPayouts(payouts) {
  const seen = new Map();
  for (const p of payouts) {
    if (seen.has(p.expertId)) continue;
    const holderMatch = !p.legalName ? "none" : p.holderMatches ? "same" : "diff";
    seen.set(p.expertId, {
      expertId: p.expertId, expertName: p.expertName, taxpayerKind: p.taxpayerKind, identity: null,
      account: { bankCode: p.bankCode, accountMasked: p.accountMasked, holderName: p.holderName, holderVerifiedAt: p.holderVerifiedAt },
      tax: p.legalName ? { legalName: p.legalName } : null,
      identityMatch: "none", holderMatch, birthMatch: "none", result: holderMatch === "diff" ? "mismatch" : "missing",
    });
  }
  return [...seen.values()];
}

async function load() {
  try {
    return await api.payoutChecks();
  } catch (err) {
    if (err?.status !== 404) throw err;
    return { waiting: true, checks: fromPayouts((await api.bankPayouts()).payouts) };
  }
}

const none = (text = "아직") => html`<span class="cnt">${text}</span>`;
const name = (v, bad) => html`<b${bad ? raw(' class="bad"') : ""}>${v}</b>`;

function row(c, { waiting, identityRequired, rrnOpen }) {
  const biz = c.taxpayerKind === "business";
  const idBad = c.identityMatch === "diff";
  const holderBad = c.holderMatch === "diff";
  const birthBad = c.birthMatch === "diff";
  const later = none("준비 중");
  const missing = [
    !waiting && identityRequired && !c.identity && "본인인증",
    !c.account && "계좌",
    !c.tax && "세무 정보",
    !waiting && rrnOpen && !biz && c.tax && !c.tax.rrnFront && "주민등록번호",
  ].filter(Boolean);
  const born = c.identity?.birthDate;
  return html`<tr data-href="${link("/users", { tab: "experts", q: c.expertId })}">
    <td><b>${c.expertName ?? "-"}</b><br><small>${biz ? "사업자" : c.taxpayerKind ? "개인" : "구분 전"}</small></td>
    <td class="wr">${c.result === "mismatch" ? html`${idBad || holderBad ? html`<span class="chip r">이름 다름</span> ` : ""}${birthBad ? html`<span class="chip r">생년월일 다름</span>` : ""}` : waiting && c.holderMatch === "same" ? html`<span class="chip">예금주 · 실명 같음</span>` : html`<span class="chip ${RESULT[c.result][1]}">${RESULT[c.result][0]}</span>`}${c.result === "missing" && missing.length ? html`<br><small>${missing.join(" · ")}</small>` : ""}</td>
    <td>${waiting ? later : c.identity ? html`${name(c.identity.name, idBad)}<br><small>${dateText(c.identity.verifiedAt)}${c.identity.provider === "test" ? " · 연습용" : ""}</small>` : none()}</td>
    <td>${c.account ? html`${name(c.account.holderName, holderBad || (idBad && !biz))}<br><small>${bankName(c.account.bankCode)} ${c.account.accountMasked}${c.account.holderVerifiedAt ? " · 은행 확인됨" : ""}</small>` : none()}</td>
    <td class="wr">${c.tax ? html`${name(c.tax.legalName, holderBad)}${biz ? html`<br><small>${c.tax.bizName ?? "상호 없음"} · 대표 ${idBad ? name(c.tax.bizOwner ?? "없음", true) : c.tax.bizOwner ?? "없음"}</small>` : ""}` : none()}</td>
    <td class="mono">${waiting ? later : born ? name(born.slice(2).replaceAll("-", ""), birthBad) : none(c.identity ? "업체가 안 줌" : "아직")}</td>
    <td class="mono">${waiting ? later : biz ? none("사업자는 안 받음") : c.tax?.rrnFront ? name(c.tax.rrnFront, birthBad) : none()}</td></tr>`;
}

export function payoutChecksList(listEl) {
  let filter = "";
  let data = null;
  const draw = () => {
    const { checks, waiting } = data;
    const n = (k) => checks.filter((c) => c.result === k).length;
    const rows = checks.filter((c) => !filter || c.result === filter).sort((a, b) => ORDER.indexOf(a.result) - ORDER.indexOf(b.result));
    return html`${waiting ? html`<p class="note">지금은 만들어 둔 지급에 있는 <b>예금주와 세무 실명</b>만 견줘요. 본인인증 이름 · 생년월일 비교는 서버에 조회 기능이 들어가면 이 표에 바로 채워져요.</p>` : ""}
      <div class="bar"><select class="sel" data-filter aria-label="결과">${[["", `전체 ${checks.length}`], ...ORDER.map((k) => [k, `${RESULT[k][0]} ${n(k)}`])].map(([k, l]) => html`<option value="${k}"${k === filter ? raw(" selected") : ""}>${l}</option>`)}</select>
        <span class="sp"></span><span class="cnt">돈을 보내기 전에 봐 주세요. 서로 다른 칸은 <b class="bad">빨간 글씨</b>예요. 사업자는 대표자 이름과 견줘요.</span></div>
      ${rows.length
        ? html`<div class="tw"><table class="t pchk"><colgroup><col style="width:13%"><col style="width:14%"><col style="width:15%"><col style="width:17%"><col><col style="width:110px"><col style="width:126px"></colgroup>
            <thead><tr><th>선생님</th><th>결과</th><th>본인인증 이름</th><th>예금주</th><th>세무 실명</th><th>인증 생년월일</th><th>주민번호 앞자리</th></tr></thead><tbody>${rows.map((c) => row(c, data))}</tbody></table></div>`
        : state.empty(checks.length ? "이 결과에 맞는 선생님이 없어요" : waiting ? "아직 만든 지급이 없어요" : "계좌나 세무 정보를 등록한 선생님이 아직 없어요")}`;
  };
  view(listEl, load, (d) => ((data = d), draw()));
  listEl.onchange = (e) => {
    if (!e.target.matches("[data-filter]")) return;
    filter = e.target.value;
    listEl.innerHTML = String(draw());
  };
  listEl.onclick = (e) => {
    const tr = e.target.closest("tr[data-href]");
    if (tr) location.hash = tr.dataset.href;
  };
}
