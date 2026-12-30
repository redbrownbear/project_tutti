// 승인된 선생님이 고친 학력 · 경력(웹 시안 v17 「내 정보 수정」): 확인하기 전까지 학생 화면에는 예전 내용이 보인다.
// 경력 서류 확인 화면 위쪽에 바뀐 줄만 보여 준다. 기다리는 것이 없으면 아무것도 안 보인다.
import { api } from "../api.js";
import { stampText } from "../dates.js";
import { DEGREE, SCHOOL_STATUS, TEACHING_ROLE } from "../labels.js";
import { busy, confirmDialog, esc, html, toast, view } from "../shared/ui.js";
import { openDocument } from "./experts.js";
import { maxText } from "./kit.js";

const DOC_STATUS = { pending: ["a", "확인 대기"], verified: ["g", "확인함"], rejected: ["r", "반려"] };
/** 이번에 낸 증빙. 없으면 없다고 알린다(연주 활동 · 뺀 줄은 증빙을 받지 않는다) */
const proofs = (r) => (r.documents.length
  ? r.documents.map((d) => html`<div><button type="button" class="btn s" data-efile="${d.id}" data-title="${d.title}">${d.title}</button> <span class="chip ${DOC_STATUS[d.status][0]}">${DOC_STATUS[d.status][1]}</span></div>`)
  : html`<span class="chip a">새 증빙 없음</span>`);
const LEVEL = { hs: "고등학교", un: "대학교", ms: "석사", dr: "박사" };
const join = (...xs) => xs.filter(Boolean).join(" · ");
/** 경력을 줄 목록으로 */
const lines = (c) => [
  c?.degree && join("최종 학위", DEGREE[c.degree] ?? c.degree),
  ...(c?.education ?? []).map((e) => join(LEVEL[e.level] ?? e.level, e.school, e.major, SCHOOL_STATUS[e.status])),
  ...(c?.extraEducation ?? []).map((e) => join("추가 학력", e.course, e.school)),
  ...(c?.teaching ?? []).map((e) => join("재직 · 출강", e.school, TEACHING_ROLE[e.role] ?? e.role)),
  ...(c?.awards ?? []).map((e) => join("입상", `${e.title}${e.year ? ` (${e.year})` : ""}`, e.intl && "국제")),
  // 소속사(예전 칸)는 지금 가입 화면이 연주 · 소속에 합쳐 보낸다
  ...[...(c?.performing ?? []), c?.management].filter(Boolean).map((x) => join("연주 · 소속", x)),
  ...(c?.judging ?? []).map((x) => join("심사", x)),
].filter(Boolean);

export async function careerEdits(el) {
  let rows = [];
  const draw = () =>
    view(el, async () => (rows = (await api.careerEdits()).edits), () => {
      if (!rows.length) return "";
      return html`<div class="sec" style="margin-bottom:18px"><h4>고친 학력 · 경력 ${rows.length}건 <small>확인하기 전까지 학생 화면에는 예전 내용이 보여요</small></h4>
        <div class="tw"><table class="t"><colgroup><col style="width:15%"><col><col style="width:26%"><col style="width:110px"><col style="width:200px"></colgroup><thead><tr><th>선생님</th><th>바뀐 내용</th><th>이번에 낸 증빙</th><th>고친 날</th><th></th></tr></thead>
        <tbody>${rows.map((r) => {
          const [a, b] = [lines(r.before), lines(r.after)];
          const [gone, added] = [a.filter((x) => !b.includes(x)), b.filter((x) => !a.includes(x))];
          return html`<tr><td><b>${r.displayName ?? "(이름 없음)"}</b></td><td class="wr">${added.map((x) => html`<div><span class="chip g">추가</span> ${x}</div>`)}${gone.map((x) => html`<div><span class="chip k">뺌</span> <small>${x}</small></div>`)}${added.length || gone.length ? "" : "순서만 바뀌었어요"}</td><td class="wr">${proofs(r)}</td>
            <td>${stampText(r.requestedAt)}</td><td class="num"><button type="button" class="btn s p" data-eok="${r.expertId}">확인</button> <button type="button" class="btn s d" data-eno="${r.expertId}">되돌려 보내기</button></td></tr>`;
        })}</tbody></table></div></div>`;
    });
  await draw();
  el.onclick = async (e) => {
    const f = e.target.closest("[data-efile]");
    if (f) return openDocument(f, f.dataset.efile, f.dataset.title);
    const b = e.target.closest("[data-eok],[data-eno]");
    if (!b) return;
    const ok = b.dataset.eok;
    const r = rows.find((x) => x.expertId === (ok ?? b.dataset.eno));
    const name = esc(r.displayName ?? "이 선생님");
    const v = await confirmDialog(
      ok
        ? { title: "고친 내용 확인", body: `${r.documents.length ? `${name} 선생님이 올린 서류와 같은지 보셨나요?` : `${name} 선생님이 이번에 새로 낸 증빙이 없어요. 그래도 확인할까요?`} 확인하면 학생 화면에 바로 보여요.`, ok: "확인" }
        : { title: "되돌려 보내기", body: "학생 화면에는 예전 내용이 그대로 보이고, 사유는 선생님에게 알림으로 가요.", fields: [{ key: "note", label: "사유", type: "textarea", required: true }], ok: "되돌려 보내기", danger: true, validate: maxText(300, (x) => x.note) },
    );
    if (!v) return;
    await busy(b, async () => {
      await api.reviewCareerEdit(r.expertId, Boolean(ok), r.requestedAt, v.note?.trim());
      toast(ok ? "확인했어요. 학생 화면에 보여요" : "되돌려 보냈어요");
      draw();
    });
  };
}
