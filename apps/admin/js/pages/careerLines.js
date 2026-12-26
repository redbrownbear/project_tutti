// 악보마켓 표시(admin v7): 선생님이 적은 "대표 경력 한 줄"을 서류로 확인한다.
// 확인된 것만 학생 화면(카드 · 프로필 · 악보마켓 이름 옆 괄호)에 보이고, 확인 전에는 이름만 보인다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, esc, html, state, toast, view } from "../shared/ui.js";

const TABS = [["pending", "확인 필요"], ["fix_requested", "수정 요청"], ["verified", "확인됨"]];

export async function careerLinesPage(el, { query }) {
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : "pending";
  el.innerHTML = String(html`<p class="note">서류(학위 · 재직 · 입상 · 크레디트)로 확인되는 경력만 확인해 주세요. 16자 안, 근거 없는 「최고 · 유일 · 최초」는 수정 요청해요. 선생님이 한 줄을 고치면 다시 확인 필요로 돌아와요.</p>
    <div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/career-lines?tab=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.careerLines(tab), ({ careerLines }) => {
      rows = careerLines;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:20%"><col><col style="width:14%"><col style="width:14%"><col style="width:20%"></colgroup>
            <thead><tr><th>선생님</th><th>목록에 보이는 모습</th><th>확인된 서류</th><th>처리한 날</th><th></th></tr></thead>
            <tbody>${rows.map((r) => html`<tr><td><b>${r.displayName ?? "-"}</b><br><span class="cnt">${r.categories.join(" · ") || r.email || ""}</span></td>
              <td><b>${r.displayName ?? "선생님"} 선생님</b> <span class="cnt">(${r.careerLine})</span>${r.note ? html`<br><span class="cnt">보낸 말: ${r.note}</span>` : ""}</td>
              <td>${r.verifiedDocs ? `${r.verifiedDocs}개` : html`<span class="chip">없음</span>`} <a class="cnt" href="#/documents">서류 보기</a></td>
              <td>${r.reviewedAt ? dateText(r.reviewedAt, true) : "-"}</td>
              <td>${tab !== "verified" ? html`<button type="button" class="btn p" data-ok="${r.expertId}">확인</button> ` : ""}${tab !== "fix_requested" ? html`<button type="button" class="btn" data-fix="${r.expertId}">수정 요청</button>` : ""}</td></tr>`)}</tbody></table></div>`
        : state.empty("이 상태의 대표 경력 한 줄이 없어요");
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-ok],[data-fix]");
    if (!b) return;
    const verify = !!b.dataset.ok;
    const r = rows.find((x) => x.expertId === (b.dataset.ok ?? b.dataset.fix));
    if (!r) return;
    const v = await confirmDialog({
      title: verify ? "대표 경력 한 줄 확인" : "대표 경력 한 줄 수정 요청",
      body: `${esc(r.displayName ?? "")} 선생님 · ‘${esc(r.careerLine)}’<br>${verify ? "확인하면 학생 화면의 이름 옆 괄호에 보여요." : "보낸 말은 선생님에게 알림으로 가고, 한 줄은 공개 화면에서 내려가요."}`,
      fields: verify ? [] : [{ key: "note", label: "선생님께 보낼 말", type: "textarea", required: true, value: "적어 주신 경력을 확인할 서류가 필요해요. 크레디트 · 계약서를 올리거나 확인되는 경력으로 바꿔 주세요." }],
      ok: verify ? "확인" : "보내기",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.reviewCareerLine(r.expertId, verify ? "verify" : "fix", r.careerLine, v.note?.trim() || undefined);
      toast(verify ? "확인했어요 · 목록에 괄호로 보여요" : "수정 요청을 보냈어요");
      draw();
    });
  };
}
