// 선생님 경력 편집(선생님 신청 · 선생님 마이페이지 공용)과 공개 프로필의 경력 · 영상 표시.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, html, raw, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";

export const DOC_KIND = { education: "학력", employment: "재직 · 출강", award: "입상 · 출연", other: "기타" };
export const PROF_TYPE = { professor: "교수", adjunct: "겸임 · 초빙교수", lecturer: "강사" };
const REL = { alumni: "출신", teaching: "출강" };
const SCHOOL_ST = { graduated: "졸업", completed: "수료", enrolled: "재학 중" };
const schoolBody = (s) => ({ schoolId: s.schoolId, relation: s.relation, ...(s.detail ? { detail: s.detail } : {}), ...(s.relation === "alumni" && s.status ? { status: s.status } : {}) });
const DOC_ST = { pending: ["확인 중", "y"], verified: ["확인됨", "g"], rejected: ["반려", "r"] };
const MEDIA_ST = { pending: ["승인 대기", "y"], approved: ["공개 중", "g"], rejected: ["반려", "r"] };
const chip = (m, s) => raw(`<span class="st ${m[s]?.[1] ?? "m"}">${m[s]?.[0] ?? s}</span>`);

/** 유튜브 주소 → 영상 id */
export function youtubeId(url) {
  const m = /(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{6,})/.exec(url ?? "");
  return m ? m[1] : null;
}

/** 선생님: 경력 편집 */
export function renderCredentialEditor(box, { editable = true } = {}) {
  let schools = [];
  const draw = () =>
    view(box, () => api.expertDocuments(), (c) => {
      const d = c.details;
      return html`
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end">
          <label class="lab" style="flex:1;min-width:120px">출생연도(나이대만 공개)<input class="inp" id="by" type="number" min="1900" max="2100" value="${d.birthYear ?? ""}" ${editable ? "" : "disabled"}></label>
          <label class="lab" style="flex:1;min-width:120px">성별<select class="inp" id="gd" ${editable ? "" : "disabled"}><option value="">공개 안 함</option><option value="female" ${d.gender === "female" ? raw("selected") : ""}>여성</option><option value="male" ${d.gender === "male" ? raw("selected") : ""}>남성</option></select></label>
          <label class="lab" style="flex:1;min-width:140px">교수 형태<select class="inp" id="pt" ${editable ? "" : "disabled"}><option value="">해당 없음</option>${Object.entries(PROF_TYPE).map(([k, v]) => html`<option value="${k}" ${d.professorType === k ? raw("selected") : ""}>${v}</option>`)}</select></label>
          ${editable ? html`<button type="button" class="b" data-act="details">저장</button>` : ""}
        </div>
        <h4 style="margin:22px 0 8px">학교</h4>
        ${c.schools.length ? html`<div class="lst">${c.schools.map((s, i) => html`<div><span class="st m">${REL[s.relation]}</span><div class="gr"><b>${s.name}</b><small>${[s.status ? SCHOOL_ST[s.status] : "", s.detail ?? ""].filter(Boolean).join(" · ")}</small></div>${editable && s.relation === "alumni" ? html`<select class="inp" data-school-st="${i}" style="width:auto">${[["", "상태"], ...Object.entries(SCHOOL_ST)].map(([k, n]) => html`<option value="${k}"${(s.status ?? "") === k ? raw(" selected") : ""}>${n}</option>`)}</select>` : ""}${editable ? html`<button type="button" class="b sm" data-del-school="${i}">빼기</button>` : ""}</div>`)}</div>` : html`<p class="sub">등록한 학교가 없어요.</p>`}
        ${editable ? html`<p style="margin-top:8px"><button type="button" class="b sm" data-act="school">+ 학교 추가</button></p>` : ""}
        <h4 style="margin:22px 0 8px">경력 서류 <small class="note">운영팀이 확인한 항목만 프로필에 "경력 확인됨"으로 보여요. 서류 원본은 공개되지 않아요.</small></h4>
        ${c.documents.length ? html`<div class="lst">${c.documents.map((x) => html`<div>${chip(DOC_ST, x.status)}<div class="gr"><b>${DOC_KIND[x.kind]} · ${x.title}</b><small>${dateText(x.createdAt)} 올림${x.reviewNote ? ` · ${x.reviewNote}` : ""}</small></div>${editable ? html`<button type="button" class="b sm" data-del-doc="${x.id}">지우기</button>` : ""}</div>`)}</div>` : html`<p class="sub">올린 서류가 없어요.</p>`}
        ${editable ? html`<p style="margin-top:8px"><button type="button" class="b sm" data-act="doc">+ 서류 올리기</button></p>` : ""}
        <h4 style="margin:22px 0 8px">소개 영상 <small class="note">유튜브 링크, 최대 6개. 운영팀 확인 뒤 공개돼요.</small></h4>
        ${c.media.length ? html`<div class="lst">${c.media.map((m) => html`<div>${chip(MEDIA_ST, m.status)}<div class="gr"><b>${m.title ?? "제목 없음"}</b><small><a href="${m.url}" target="_blank" rel="noopener">${m.url}</a>${m.reviewNote ? ` · ${m.reviewNote}` : ""}</small></div>${editable ? html`<button type="button" class="b sm" data-del-media="${m.id}">지우기</button>` : ""}</div>`)}</div>` : html`<p class="sub">올린 영상이 없어요.</p>`}
        ${editable && c.media.filter((m) => m.status !== "rejected").length < 6 ? html`<p style="margin-top:8px"><button type="button" class="b sm" data-act="media">+ 영상 링크 추가</button></p>` : editable ? html`<p class="note" style="margin-top:8px">소개 영상은 6개까지 올릴 수 있어요.</p>` : ""}`;
    });
  let cur = null;
  const load = async () => (cur = await draw());
  load();
  // 학교 상태(졸업 · 수료 · 재학 중) 바꾸기
  box.addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-school-st]");
    if (!sel || !cur) return;
    const next = cur.schools.map((s, i) => schoolBody(String(i) === sel.dataset.schoolSt ? { ...s, status: sel.value || null } : s));
    await busy(null, async () => (await api.setExpertSchools(next), toast("저장했어요"), load()));
  });
  box.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-act],[data-del-school],[data-del-doc],[data-del-media]");
    if (!t || !cur) return;
    const done = (msg) => (toast(msg), load());
    if (t.dataset.act === "details")
      return busy(t, async () => {
        const by = box.querySelector("#by").value.trim();
        await api.updateExpertDetails({ birthYear: by ? Number(by) : null, gender: box.querySelector("#gd").value || null, professorType: box.querySelector("#pt").value || null });
        done("저장했어요");
      });
    if (t.dataset.act === "school") {
      if (!schools.length) schools = (await api.schools().catch(() => ({ schools: [] }))).schools;
      if (!schools.length) return toast("등록된 학교가 아직 없어요. 고객센터로 학교 추가를 요청해 주세요.");
      const v = await confirmDialog({
        title: "학교 추가",
        fields: [
          { key: "schoolId", label: "학교", type: "select", options: schools.map((s) => [s.id, s.name]), value: schools[0].id },
          { key: "relation", label: "관계", type: "select", options: Object.entries(REL), value: "alumni" },
          { key: "status", label: "상태(출신 학교만)", type: "select", options: [["", "고르지 않음"], ...Object.entries(SCHOOL_ST)], value: "graduated" },
          { key: "detail", label: "학위 · 직위(선택)", placeholder: "예: 석사, 강사" },
        ],
        ok: "추가",
      });
      if (!v) return;
      const next = [...cur.schools.map(schoolBody), schoolBody(v)];
      return busy(t, async () => (await api.setExpertSchools(next), done("학교를 추가했어요")));
    }
    // 지우기 · 빼기는 한 번 더 묻는다(QA L-16)
    const sure = (what) => confirmDialog({ title: `${what}`, body: "되돌릴 수 없어요.", ok: "지우기", danger: true });
    if (t.dataset.delSchool !== undefined) {
      if (!(await sure("학교를 뺄까요?"))) return;
      const next = cur.schools.filter((_, i) => String(i) !== t.dataset.delSchool).map(schoolBody);
      return busy(t, async () => (await api.setExpertSchools(next), done("뺐어요")));
    }
    if (t.dataset.act === "doc") {
      const v = await confirmDialog({
        title: "경력 서류 올리기",
        body: "졸업 · 재직 증명서, 입상 증빙 등을 이미지나 PDF로 올려 주세요.",
        fields: [
          { key: "kind", label: "종류", type: "select", options: Object.entries(DOC_KIND), value: "education" },
          { key: "title", label: "프로필에 보일 내용", required: true, placeholder: "예: 서울대 음대 피아노과 졸업" },
          { key: "file", label: "파일", type: "file", accept: "image/*,application/pdf" },
        ],
        ok: "올리기",
        // 올리다 실패해도 창을 닫지 않는다 — 적은 내용이 남고 이유가 창 안에 보인다(QA L-17)
        validate: async (v) => {
          if (!v.file?.[0]) return "파일을 골라 주세요.";
          const fileId = await uploadOne(v.file[0], undefined, undefined, "verification");
          await api.addExpertDocument({ kind: v.kind, title: v.title, fileId });
          return null;
        },
      });
      if (!v) return;
      return done("서류를 올렸어요. 운영팀이 확인하면 알려 드려요");
    }
    if (t.dataset.delDoc && !(await sure("서류를 지울까요?"))) return;
    if (t.dataset.delDoc) return busy(t, async () => (await api.deleteExpertDocument(t.dataset.delDoc), done("지웠어요")));
    if (t.dataset.act === "media") {
      const v = await confirmDialog({
        title: "소개 영상 추가",
        fields: [
          { key: "url", label: "유튜브 주소", required: true, placeholder: "https://youtu.be/…" },
          { key: "title", label: "제목(선택)" },
        ],
        ok: "추가",
      });
      if (!v) return;
      if (!youtubeId(v.url)) return toast("유튜브 주소만 넣을 수 있어요.");
      return busy(t, async () => (await api.addExpertMedia({ url: v.url, ...(v.title ? { title: v.title } : {}) }), done("영상을 올렸어요. 운영팀이 확인하면 공개돼요")));
    }
    if (t.dataset.delMedia && !(await sure("영상을 지울까요?"))) return;
    if (t.dataset.delMedia) return busy(t, async () => (await api.deleteExpertMedia(t.dataset.delMedia), done("지웠어요")));
  });
}

/** 공개 프로필: 영상 */
export function mediaView(media) {
  return media.length
    ? html`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">${media.map((m) => {
        const id = youtubeId(m.url);
        return html`<figure style="margin:0"><div style="position:relative;aspect-ratio:16/9;background:#000">${
          id ? html`<iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${m.title ?? "소개 영상"}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe>` : ""
        }</div>${m.title ? html`<figcaption class="note" style="margin-top:6px">${m.title}</figcaption>` : ""}</figure>`;
      })}</div>`
    : html`<p class="sub">아직 올린 영상이 없어요.</p>`;
}

/** 공개 프로필: 경력 · 학교 */
export function credentialsView(c) {
  const by = (rel) => c.schools.filter((s) => s.relation === rel);
  const facts = [c.ageBand, c.professorType ? PROF_TYPE[c.professorType] : null].filter(Boolean);
  return html`${c.verified ? html`<p style="margin-bottom:12px"><span class="st g">경력 확인됨</span> <small class="note">운영팀이 서류로 확인한 경력이에요.</small></p>` : ""}
    ${facts.length ? html`<p class="sub" style="margin-bottom:10px">${facts.join(" · ")}</p>` : ""}
    <dl class="kv" style="grid-template-columns:auto 1fr">${by("alumni").length ? html`<dt>출신 학교</dt><dd style="text-align:left">${by("alumni").map((s) => `${s.name}${[s.status ? SCHOOL_ST[s.status] : "", s.detail ?? ""].filter(Boolean).length ? `(${[s.status ? SCHOOL_ST[s.status] : "", s.detail ?? ""].filter(Boolean).join(" · ")})` : ""}`).join(", ")}</dd>` : ""}
    ${by("teaching").length ? html`<dt>출강 학교</dt><dd style="text-align:left">${by("teaching").map((s) => `${s.name}${s.detail ? `(${s.detail})` : ""}`).join(", ")}</dd>` : ""}</dl>
    ${c.credentials.length ? html`<ul style="margin:12px 0 0 18px">${c.credentials.map((x) => html`<li>${DOC_KIND[x.kind]} · ${x.title} <span class="note">✓ 확인</span></li>`)}</ul>` : ""}
    ${!c.verified && !c.schools.length && !facts.length ? html`<p class="sub">아직 등록한 경력이 없어요.</p>` : ""}`;
}

