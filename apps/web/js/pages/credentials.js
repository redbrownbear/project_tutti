// 선생님 경력 편집(선생님 신청 · 선생님 마이페이지 공용)과 공개 프로필의 경력 · 영상 표시.
import { api } from "../api.js";
import { t as tr } from "../shared/i18n.js";
import { busy, confirmDialog, dateText, html, raw, toast, view } from "../shared/ui.js";
import { uploadOne } from "../upload.js";

export const DOC_KIND = { education: tr("credentials.001"), employment: tr("credentials.002"), award: tr("credentials.003"), other: tr("credentials.004") };
export const PROF_TYPE = { professor: tr("credentials.005"), adjunct: tr("credentials.006"), lecturer: tr("credentials.007") };
const REL = { alumni: tr("credentials.008"), teaching: tr("credentials.009") };
const SCHOOL_ST = { graduated: tr("credentials.010"), completed: tr("credentials.011"), enrolled: tr("credentials.012") };
const schoolBody = (s) => ({ schoolId: s.schoolId, relation: s.relation, ...(s.detail ? { detail: s.detail } : {}), ...(s.relation === "alumni" && s.status ? { status: s.status } : {}) });
const DOC_ST = { pending: [tr("credentials.013"), "y"], verified: [tr("credentials.014"), "g"], rejected: [tr("credentials.015"), "r"] };
const MEDIA_ST = { pending: [tr("credentials.016"), "y"], approved: [tr("credentials.017"), "g"], rejected: [tr("credentials.015"), "r"] };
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
          <label class="lab" style="flex:1;min-width:120px">${tr("credentials.031")}<input class="inp" id="by" type="number" min="1900" max="2100" value="${d.birthYear ?? ""}" ${editable ? "" : "disabled"}></label>
          <label class="lab" style="flex:1;min-width:120px">${tr("credentials.032")}<select class="inp" id="gd" ${editable ? "" : "disabled"}><option value="">${tr("credentials.033")}</option><option value="female" ${d.gender === "female" ? raw("selected") : ""}>${tr("credentials.034")}</option><option value="male" ${d.gender === "male" ? raw("selected") : ""}>${tr("credentials.035")}</option></select></label>
          <label class="lab" style="flex:1;min-width:140px">${tr("credentials.036")}<select class="inp" id="pt" ${editable ? "" : "disabled"}><option value="">${tr("credentials.037")}</option>${Object.entries(PROF_TYPE).map(([k, v]) => html`<option value="${k}" ${d.professorType === k ? raw("selected") : ""}>${v}</option>`)}</select></label>
          ${editable ? html`<button type="button" class="b" data-act="details">${tr("credentials.018")}</button>` : ""}
        </div>
        <h4 style="margin:22px 0 8px">${tr("credentials.038")}</h4>
        ${c.schools.length ? html`<div class="lst">${c.schools.map((s, i) => html`<div><span class="st m">${REL[s.relation]}</span><div class="gr"><b>${s.name}</b><small>${[s.status ? SCHOOL_ST[s.status] : "", s.detail ?? ""].filter(Boolean).join(" · ")}</small></div>${editable && s.relation === "alumni" ? html`<select class="inp" data-school-st="${i}" style="width:auto">${[["", tr("credentials.019")], ...Object.entries(SCHOOL_ST)].map(([k, n]) => html`<option value="${k}"${(s.status ?? "") === k ? raw(" selected") : ""}>${n}</option>`)}</select>` : ""}${editable ? html`<button type="button" class="b sm" data-del-school="${i}">${tr("credentials.020")}</button>` : ""}</div>`)}</div>` : html`<p class="sub">${tr("credentials.021")}</p>`}
        ${editable ? html`<p style="margin-top:8px"><button type="button" class="b sm" data-act="school">${tr("credentials.022")}</button></p>` : ""}
        <h4 style="margin:22px 0 8px">${tr("credentials.039")} <small class="note">${tr("credentials.040")} "${tr("credentials.041")}"${tr("credentials.042")}</small></h4>
        ${c.documents.length ? html`<div class="lst">${c.documents.map((x) => html`<div>${chip(DOC_ST, x.status)}<div class="gr"><b>${DOC_KIND[x.kind]} · ${x.title}</b><small>${tr("credentials.024", { created: dateText(x.createdAt) })}${x.reviewNote ? ` · ${x.reviewNote}` : ""}</small></div>${editable ? html`<button type="button" class="b sm" data-del-doc="${x.id}">${tr("credentials.023")}</button>` : ""}</div>`)}</div>` : html`<p class="sub">${tr("credentials.025")}</p>`}
        ${editable ? html`<p style="margin-top:8px"><button type="button" class="b sm" data-act="doc">${tr("credentials.026")}</button></p>` : ""}
        <h4 style="margin:22px 0 8px">${tr("credentials.043")} <small class="note">${tr("credentials.044")}</small></h4>
        ${c.media.length ? html`<div class="lst">${c.media.map((m) => html`<div>${chip(MEDIA_ST, m.status)}<div class="gr"><b>${m.title ?? tr("credentials.027")}</b><small><a href="${m.url}" target="_blank" rel="noopener">${m.url}</a>${m.reviewNote ? ` · ${m.reviewNote}` : ""}</small></div>${editable ? html`<button type="button" class="b sm" data-del-media="${m.id}">${tr("credentials.023")}</button>` : ""}</div>`)}</div>` : html`<p class="sub">${tr("credentials.028")}</p>`}
        ${editable && c.media.filter((m) => m.status !== "rejected").length < 6 ? html`<p style="margin-top:8px"><button type="button" class="b sm" data-act="media">${tr("credentials.029")}</button></p>` : editable ? html`<p class="note" style="margin-top:8px">${tr("credentials.030")}</p>` : ""}`;
    });
  let cur = null;
  const load = async () => (cur = await draw());
  load();
  // 학교 상태(졸업 · 수료 · 재학 중) 바꾸기
  box.addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-school-st]");
    if (!sel || !cur) return;
    const next = cur.schools.map((s, i) => schoolBody(String(i) === sel.dataset.schoolSt ? { ...s, status: sel.value || null } : s));
    await busy(null, async () => (await api.setExpertSchools(next), toast(tr("credentials.045")), load()));
  });
  box.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-act],[data-del-school],[data-del-doc],[data-del-media]");
    if (!t || !cur) return;
    const done = (msg) => (toast(msg), load());
    if (t.dataset.act === "details")
      return busy(t, async () => {
        const by = box.querySelector("#by").value.trim();
        await api.updateExpertDetails({ birthYear: by ? Number(by) : null, gender: box.querySelector("#gd").value || null, professorType: box.querySelector("#pt").value || null });
        done(tr("credentials.045"));
      });
    if (t.dataset.act === "school") {
      if (!schools.length) schools = (await api.schools().catch(() => ({ schools: [] }))).schools;
      if (!schools.length) return toast(tr("credentials.046"));
      const v = await confirmDialog({
        title: tr("credentials.047"),
        fields: [
          { key: "schoolId", label: tr("credentials.038"), type: "select", options: schools.map((s) => [s.id, s.name]), value: schools[0].id },
          { key: "relation", label: tr("credentials.048"), type: "select", options: Object.entries(REL), value: "alumni" },
          { key: "status", label: tr("credentials.049"), type: "select", options: [["", tr("credentials.050")], ...Object.entries(SCHOOL_ST)], value: "graduated" },
          { key: "detail", label: tr("credentials.051"), placeholder: tr("credentials.052") },
        ],
        ok: tr("credentials.053"),
      });
      if (!v) return;
      const next = [...cur.schools.map(schoolBody), schoolBody(v)];
      return busy(t, async () => (await api.setExpertSchools(next), done(tr("credentials.054"))));
    }
    // 지우기 · 빼기는 한 번 더 묻는다(QA L-16)
    const sure = (what) => confirmDialog({ title: `${what}`, body: tr("credentials.055"), ok: tr("credentials.023"), danger: true });
    if (t.dataset.delSchool !== undefined) {
      if (!(await sure(tr("credentials.056")))) return;
      const next = cur.schools.filter((_, i) => String(i) !== t.dataset.delSchool).map(schoolBody);
      return busy(t, async () => (await api.setExpertSchools(next), done(tr("credentials.057"))));
    }
    if (t.dataset.act === "doc") {
      const v = await confirmDialog({
        title: tr("credentials.058"),
        body: tr("credentials.059"),
        fields: [
          { key: "kind", label: tr("credentials.060"), type: "select", options: Object.entries(DOC_KIND), value: "education" },
          { key: "title", label: tr("credentials.061"), required: true, placeholder: tr("credentials.062") },
          { key: "file", label: tr("credentials.063"), type: "file", accept: "image/*,application/pdf" },
        ],
        ok: tr("credentials.064"),
        // 올리다 실패해도 창을 닫지 않는다 — 적은 내용이 남고 이유가 창 안에 보인다(QA L-17)
        validate: async (v) => {
          if (!v.file?.[0]) return tr("credentials.065");
          const fileId = await uploadOne(v.file[0], undefined, undefined, "verification");
          await api.addExpertDocument({ kind: v.kind, title: v.title, fileId });
          return null;
        },
      });
      if (!v) return;
      return done(tr("credentials.066"));
    }
    if (t.dataset.delDoc && !(await sure(tr("credentials.067")))) return;
    if (t.dataset.delDoc) return busy(t, async () => (await api.deleteExpertDocument(t.dataset.delDoc), done(tr("credentials.068"))));
    if (t.dataset.act === "media") {
      const v = await confirmDialog({
        title: tr("credentials.069"),
        fields: [
          { key: "url", label: tr("credentials.070"), required: true, placeholder: "https://youtu.be/…" },
          { key: "title", label: tr("credentials.071") },
        ],
        ok: tr("credentials.053"),
      });
      if (!v) return;
      if (!youtubeId(v.url)) return toast(tr("credentials.072"));
      return busy(t, async () => (await api.addExpertMedia({ url: v.url, ...(v.title ? { title: v.title } : {}) }), done(tr("credentials.073"))));
    }
    if (t.dataset.delMedia && !(await sure(tr("credentials.074")))) return;
    if (t.dataset.delMedia) return busy(t, async () => (await api.deleteExpertMedia(t.dataset.delMedia), done(tr("credentials.068"))));
  });
}

/** 공개 프로필: 영상 */
export function mediaView(media) {
  return media.length
    ? html`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">${media.map((m) => {
        const id = youtubeId(m.url);
        return html`<figure style="margin:0"><div style="position:relative;aspect-ratio:16/9;background:#000">${
          id ? html`<iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${m.title ?? tr("credentials.043")}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe>` : ""
        }</div>${m.title ? html`<figcaption class="note" style="margin-top:6px">${m.title}</figcaption>` : ""}</figure>`;
      })}</div>`
    : html`<p class="sub">${tr("credentials.075")}</p>`;
}

/** 공개 프로필: 경력 · 학교 */
export function credentialsView(c) {
  const by = (rel) => c.schools.filter((s) => s.relation === rel);
  const facts = [c.ageBand, c.professorType ? PROF_TYPE[c.professorType] : null].filter(Boolean);
  return html`${c.verified ? html`<p style="margin-bottom:12px"><span class="st g">${tr("credentials.041")}</span> <small class="note">${tr("credentials.076")}</small></p>` : ""}
    ${facts.length ? html`<p class="sub" style="margin-bottom:10px">${facts.join(" · ")}</p>` : ""}
    <dl class="kv" style="grid-template-columns:auto 1fr">${by("alumni").length ? html`<dt>${tr("credentials.077")}</dt><dd style="text-align:left">${by("alumni").map((s) => `${s.name}${[s.status ? SCHOOL_ST[s.status] : "", s.detail ?? ""].filter(Boolean).length ? `(${[s.status ? SCHOOL_ST[s.status] : "", s.detail ?? ""].filter(Boolean).join(" · ")})` : ""}`).join(", ")}</dd>` : ""}
    ${by("teaching").length ? html`<dt>${tr("credentials.078")}</dt><dd style="text-align:left">${by("teaching").map((s) => `${s.name}${s.detail ? `(${s.detail})` : ""}`).join(", ")}</dd>` : ""}</dl>
    ${c.credentials.length ? html`<ul style="margin:12px 0 0 18px">${c.credentials.map((x) => html`<li>${DOC_KIND[x.kind]} · ${x.title} <span class="note">${tr("credentials.079")}</span></li>`)}</ul>` : ""}
    ${!c.verified && !c.schools.length && !facts.length ? html`<p class="sub">${tr("credentials.080")}</p>` : ""}`;
}

