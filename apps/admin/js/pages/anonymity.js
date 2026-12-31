// 이름 가리기 신청(앱 v14) — 선생님이 사유 · 설명 · 증빙을 내면 운영팀이 승인하거나 반려(사유 필수)한다.
// 승인되면 공개 화면에 "김OO"로 보이고 실명 검색에 안 나온다.
import { api } from "../api.js";
import { stampText } from "../dates.js";
import { busy, confirmDialog, esc, html, state, toast, view } from "../shared/ui.js";
import { fillCounts, link, onFilter, onTabs, orderNo, tabsHtml } from "./kit.js";

const TABS = [["pending", "심사 대기"], ["approved", "승인"], ["rejected", "반려"], ["revoked", "되돌림"], ["all", "전체"]];
const STATES = TABS.slice(0, -1).map(([k]) => k);
const CHIP = { pending: "a", approved: "g", rejected: "r", revoked: "" };
const REASON = { dual_job: "재직 학교 겸직 규정", org_rule: "소속 단체(오케스트라 · 합창단 등) 규정", safety: "신변 보호", other: "기타" };
const NO = ["사유가 익명 보장이 꼭 필요한 경우로 보기 어려움", "규정 · 소속을 확인할 문서가 필요함", "사유가 사실과 다름"];

export async function anonymityPage(el, { query }) {
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : "pending";
  const q = query.q ?? "";
  el.innerHTML = String(html`${tabsHtml(TABS, tab)}<form class="bar" id="f"><input type="hidden" name="tab" value="${tab}"><input class="in q" name="q" value="${q}" placeholder="선생님 · 사유 검색" aria-label="선생님 · 사유 검색"><span class="sp"></span><span class="cnt" id="n"></span></form><div id="list"></div>`);
  onTabs(el, (k) => (location.hash = link("/anonymity", { tab: k, q })));
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/anonymity", v)));
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => Promise.all(STATES.map((s) => api.anonymityRequests(s))), (res) => {
      const lists = Object.fromEntries(STATES.map((s, i) => [s, res[i].requests.map((r) => ({ ...r, state: s }))]));
      lists.all = STATES.flatMap((s) => lists[s]).sort((a, b) => String(b.requestedAt ?? "").localeCompare(String(a.requestedAt ?? "")));
      fillCounts(el, Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, l.length])));
      rows = lists[tab].filter((r) => !q || [r.displayName, r.email, REASON[r.reason], r.detail].some((t) => (t ?? "").includes(q)));
      el.querySelector("#n").textContent = `${rows.length}건`;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:104px"><col style="width:20%"><col><col style="width:110px"><col style="width:116px"><col style="width:100px"><col style="width:176px"></colgroup>
            <thead><tr><th>번호</th><th>선생님</th><th>사유</th><th>증빙</th><th>신청</th><th>상태</th><th></th></tr></thead>
            <tbody>${rows.map((r) => html`<tr><td class="mono">${orderNo(r.expertId)}</td><td class="wr"><b>${r.displayName ?? "-"}</b><br><small>학생 화면 「${r.maskedName ?? "-"}」</small></td>
              <td class="wr"><b>${REASON[r.reason] ?? r.reason ?? "—"}</b>${r.detail ? html`<br><small>${r.detail}</small>` : ""}${r.reviewNote ? html`<br><small>처리: ${r.reviewNote}</small>` : ""}</td>
              <td>${r.fileId ? html`<button type="button" class="btn s" data-file="${r.expertId}">증빙 보기</button>` : html`<span class="cnt">없음 (선택)</span>`}</td><td>${stampText(r.requestedAt)}</td><td><span class="chip ${CHIP[r.state]}">${TABS.find(([k]) => k === r.state)[1]}</span></td>
              <td class="num">${r.state === "pending" ? html`<button type="button" class="btn s p" data-ok="${r.expertId}">승인</button> <button type="button" class="btn s d" data-no="${r.expertId}">반려</button>` : ""}${r.state === "approved" ? html`<button type="button" class="btn s" data-back="${r.expertId}">실명으로 되돌리기</button>` : ""}</td></tr>`)}</tbody></table></div>`
        : state.empty("이 상태의 신청이 없어요");
    });
  await draw();
  listEl.onclick = async (e) => {
    const f = e.target.closest("[data-file]");
    if (f) return busy(f, async () => window.open((await api.anonymityFile(f.dataset.file)).url, "_blank", "noopener"));
    const back = e.target.closest("[data-back]");
    if (back) {
      const r = rows.find((x) => x.expertId === back.dataset.back);
      if (!r) return;
      const v = await confirmDialog({
        title: `실명으로 되돌리기 · ${r.displayName ?? ""} 선생님`,
        body: "이름 가리기를 끄고 공개 화면에 실명 · 사진을 다시 보여요.",
        fields: [{ key: "note", label: "이유 (선생님께 보냄)", type: "textarea", required: true, value: "제출한 사유가 확인되지 않아 실명으로 되돌렸어요." }],
        ok: "되돌리기",
        danger: true,
      });
      if (!v) return;
      return busy(back, async () => {
        await api.revokeAnonymity(r.expertId, v.note.trim());
        toast("실명으로 되돌렸어요");
        draw();
      });
    }
    const b = e.target.closest("[data-ok],[data-no]");
    if (!b) return;
    const approve = !!b.dataset.ok;
    const r = rows.find((x) => x.expertId === (b.dataset.ok ?? b.dataset.no));
    if (!r) return;
    const v = await confirmDialog({
      title: `${approve ? "이름 가리기 승인" : "이름 가리기 반려"} · ${r.displayName ?? ""} 선생님`,
      body: approve ? `승인하면 학생 앱 · 웹의 카드 · 프로필 · 악보마켓에서 「${esc(r.maskedName ?? "")}」으로 보이고 사진이 가려져요. 학교 · 경력 · 수상은 그대로 보여요.` : "",
      fields: approve
        ? [{ key: "note", label: "선생님께 보낼 말 (선택)", type: "textarea", value: "이름 가리기를 적용했어요. 사정이 바뀌면 내 정보 → 공개 설정에서 실명으로 되돌릴 수 있어요." }]
        : [{ key: "why", label: "반려 이유", type: "select", options: NO.map((t) => [t, t]), value: NO[0] }, { key: "note", label: "선생님께 보낼 말", type: "textarea", required: true, value: "제출한 사유로는 익명 보장이 꼭 필요하다고 보기 어려워요. 겸직 · 소속 규정 문서를 올려 다시 신청해 주세요." }],
      ok: approve ? "승인" : "반려",
      danger: !approve,
    });
    if (!v) return;
    await busy(b, async () => {
      const note = v.note?.trim() || "";
      await api.reviewAnonymity(r.expertId, approve, (approve ? note : `${v.why}. ${note}`) || undefined);
      toast(approve ? "승인했어요" : "반려했어요");
      draw();
    });
  };
}
