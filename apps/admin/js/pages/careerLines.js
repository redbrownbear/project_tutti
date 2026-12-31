// 악보마켓 표시(어드민 v8): 목록 · 상세의 선생님 이름 옆 괄호.
// 괄호는 이제 선생님이 적은 경력에서 서버가 자동으로 고른다. 여기서는 예전에 따로 적어 둔 한 줄(찾기 검색 · 기본 순서 화면에 쓰임)을 서류로 확인한다.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { busy, confirmDialog, esc, html, state, toast, view } from "../shared/ui.js";
import { link, onFilter, select } from "./kit.js";

const STATES = [["verified", "확인됨"], ["pending", "확인 필요"], ["fix_requested", "수정 요청"]];
const CHIP = { verified: "g", pending: "a", fix_requested: "r" };

export async function careerLinesPage(el, { query }) {
  const status = STATES.some(([k]) => k === (query.status ?? query.tab)) ? query.status ?? query.tab : "";
  const q = query.q ?? "";
  el.innerHTML = String(html`<form class="bar" id="f"><input class="in q" name="q" value="${q}" placeholder="선생님 · 경력 검색" aria-label="선생님 · 경력 검색">${select("status", "상태", [["", "상태 전체"], ...STATES], status)}<span class="sp"></span><span class="cnt" id="n"></span></form>
    <p class="note"><b>확인할 것</b> 이름 옆 괄호는 선생님이 가입 · 프로필에 적은 경력에서 자동으로 골라 보여요. 여기에는 예전에 따로 적은 한 줄만 나와요 — 서류(학위 · 재직 · 입상 · 크레디트)로 확인되는 것만 확인해 주세요.</p><div id="list"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/career-lines", v)));
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => Promise.all((status ? [status] : ["pending", "fix_requested", "verified"]).map((s) => api.careerLines(s))), (res) => {
      rows = res.flatMap((r) => r.careerLines).filter((r) => !q || [r.displayName, r.careerLine].some((t) => (t ?? "").includes(q)));
      el.querySelector("#n").textContent = `${rows.length}명`;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:18%"><col><col style="width:20%"><col style="width:140px"><col style="width:100px"><col style="width:170px"></colgroup>
            <thead><tr><th>선생님</th><th>목록에 보이는 모습</th><th>적은 경력</th><th>근거 서류</th><th>상태</th><th></th></tr></thead>
            <tbody>${rows.map((r) => html`<tr><td><b>${r.displayName ?? "-"}</b><br><small>${r.categories.join(" · ")}</small></td>
              <td class="wr"><b>${r.displayName ?? "선생님"} 선생님</b>${r.status === "verified" ? html` (${r.careerLine})` : ""}${r.note ? html`<br><small>보낸 말: ${r.note}</small>` : ""}</td><td class="wr">${r.careerLine}</td>
              <td>${r.verifiedDocs ? `확인 ${r.verifiedDocs}개` : html`<span class="cnt">없음</span>`} <a class="lk" href="#/documents">보기</a></td>
              <td title="${r.reviewedAt ? `처리 ${dateText(r.reviewedAt, true)}` : ""}"><span class="chip ${CHIP[r.status]}">${STATES.find(([k]) => k === r.status)?.[1] ?? r.status}</span></td>
              <td class="num">${r.status !== "verified" ? html`<button type="button" class="btn s p" data-ok="${r.expertId}">확인</button> ` : ""}${r.status !== "fix_requested" ? html`<button type="button" class="btn s" data-fix="${r.expertId}">수정 요청</button>` : ""}</td></tr>`)}</tbody></table></div>`
        : state.empty("따로 적은 경력이 없어요", "이름 옆 괄호는 적은 경력에서 자동으로 보여요.");
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-ok],[data-fix]");
    if (!b) return;
    const verify = !!b.dataset.ok;
    const r = rows.find((x) => x.expertId === (b.dataset.ok ?? b.dataset.fix));
    if (!r) return;
    const v = await confirmDialog({
      title: verify ? "이름 옆 경력 확인" : "이름 옆 경력 수정 요청",
      body: `${esc(r.displayName ?? "")} 선생님 · ‘${esc(r.careerLine)}’<br>${verify ? "서류로 확인한 경력으로 기록해요." : "보낸 말은 선생님에게 알림으로 가요."}`,
      fields: verify ? [] : [{ key: "note", label: "선생님께 보낼 말", type: "textarea", required: true, value: "적어 주신 경력을 확인할 서류가 필요해요. 크레디트 · 계약서를 올리거나 확인되는 경력으로 바꿔 주세요." }],
      ok: verify ? "확인" : "보내기",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.reviewCareerLine(r.expertId, verify ? "verify" : "fix", r.careerLine, v.note?.trim() || undefined);
      toast(verify ? "확인했어요" : "수정 요청을 보냈어요");
      draw();
    });
  };
}
