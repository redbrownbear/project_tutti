// 이름 가리기 신청(앱 v14) — 선생님이 사유 · 설명 · 증빙을 내면 운영팀이 승인하거나 반려(사유 필수)한다.
// 승인되면 공개 화면에 "김OO"로 보이고 실명 검색에 안 나온다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, esc, html, state, toast, view } from "../shared/ui.js";

const TABS = [["pending", "심사 대기"], ["approved", "승인"], ["rejected", "반려"], ["revoked", "되돌림"]];
const REASON = { dual_job: "겸직 규정", org_rule: "소속 단체 규정", safety: "신변 보호", other: "기타" };

export async function anonymityPage(el, { query }) {
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : "pending";
  el.innerHTML = String(html`<div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/anonymity?tab=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.anonymityRequests(tab), ({ requests }) => {
      rows = requests;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:18%"><col><col style="width:14%"><col style="width:20%"></colgroup>
            <thead><tr><th>선생님</th><th>사유 · 설명</th><th>신청한 날</th><th></th></tr></thead>
            <tbody>${rows.map((r) => html`<tr><td><b>${r.displayName ?? "-"}</b><br><span class="cnt">${r.email ?? ""}</span><br><span class="cnt">보일 이름: ${r.maskedName ?? "-"}</span></td>
              <td><span class="chip">${REASON[r.reason] ?? r.reason ?? "-"}</span><br>${r.detail ?? ""}${r.reviewNote ? html`<br><span class="cnt">처리: ${r.reviewNote}</span>` : ""}</td>
              <td>${dateText(r.requestedAt, true)}</td>
              <td>${r.fileId ? html`<button type="button" class="btn" data-file="${r.expertId}">증빙 보기</button> ` : ""}${tab === "pending" ? html`<button type="button" class="btn p" data-ok="${r.expertId}">승인</button> <button type="button" class="btn" data-no="${r.expertId}">반려</button>` : ""}${tab === "approved" ? html`<button type="button" class="btn" data-back="${r.expertId}">실명으로 되돌리기</button>` : ""}</td></tr>`)}</tbody></table></div>`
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
        title: "실명으로 되돌리기",
        body: `${esc(r.displayName ?? "")} 선생님의 이름 가리기를 끄고 공개 화면에 실명 · 사진을 다시 보여요. 이유는 선생님에게 알림으로 가요.`,
        fields: [{ key: "note", label: "이유", type: "textarea", required: true, value: "제출한 사유가 확인되지 않아 실명으로 되돌렸어요." }],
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
      title: approve ? "이름 가리기 승인" : "이름 가리기 반려",
      body: `${esc(r.displayName ?? "")} · ${esc(REASON[r.reason] ?? "")}<br>${approve ? `승인하면 공개 화면에 ‘${esc(r.maskedName ?? "")}’으로 보이고 사진이 가려져요.` : "반려 사유는 선생님에게 알림으로 가요."}`,
      fields: [{ key: "note", label: approve ? "메모(선택)" : "반려 사유", type: "textarea", required: !approve }],
      ok: approve ? "승인" : "반려",
      danger: !approve,
    });
    if (!v) return;
    await busy(b, async () => {
      await api.reviewAnonymity(r.expertId, approve, v.note?.trim() || undefined);
      toast(approve ? "승인했어요" : "반려했어요");
      draw();
    });
  };
}
