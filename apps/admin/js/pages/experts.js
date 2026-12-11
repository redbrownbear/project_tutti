// 선생님 심사 — 상태별 목록, 줄을 누르면 오른쪽 패널에서 프로필을 보고 승인 · 반려한다.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";

const TABS = [
  ["pending", "심사 대기"],
  ["approved", "승인"],
  ["rejected", "반려"],
  ["suspended", "정지"],
  ["draft", "작성 중"],
];
const CHIP = { pending: "a", approved: "g", rejected: "r", suspended: "k", draft: "" };
const NAME = Object.fromEntries(TABS);

export async function expertsPage(el, { query }) {
  const tab = NAME[query.status] ? query.status : "pending";
  // 사전 등록 선생님만 보기(출시 전 사전 등록 · 혜택 없음)
  const pre = query.pre === "1";
  el.innerHTML = String(html`<div class="tabs">${TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div>
    <label style="display:inline-flex;gap:6px;align-items:center;margin:10px 0;font-size:13px"><input type="checkbox" id="pre"${pre ? raw(" checked") : ""}> 사전 등록 선생님만</label>
    <div id="list"></div><p style="margin-top:12px;font-size:12.5px;color:var(--dim)">경력 서류 확인 · 소개 영상 승인은 <a href="#/videos">경력 서류 · 소개 영상</a> 메뉴에서 해요.</p>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/experts?status=${b.dataset.tab}${pre ? "&pre=1" : ""}`;
  });
  el.querySelector("#pre").addEventListener("change", (e) => {
    location.hash = `#/experts?status=${tab}${e.target.checked ? "&pre=1" : ""}`;
  });

  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.experts(tab, pre), ({ experts }) => {
      rows = experts;
      return experts.length
        ? html`<div class="bar"><span class="cnt">${experts.length}명</span></div><div class="tw"><table class="t"><colgroup><col style="width:18%"><col style="width:22%"><col><col style="width:12%"><col style="width:13%"></colgroup>
            <thead><tr><th>활동 이름</th><th>이메일</th><th>직함 · 분야</th><th>상태</th><th>바뀐 날</th></tr></thead>
            <tbody>${experts.map((x) => html`<tr data-id="${x.id}"><td><b>${x.displayName || "(이름 없음)"}</b>${x.preregistered ? html` <span class="chip k">사전 등록</span>` : ""}</td><td>${x.email ?? ""}</td><td>${x.headline ?? ""}${x.categories?.length ? ` · ${x.categories.map((c) => c.name).join(", ")}` : ""}</td><td><span class="chip ${CHIP[x.status] ?? ""}">${NAME[x.status] ?? x.status}</span>${x.noResponseCount ? html` <span class="chip r" title="수락 · 완료 기한을 넘겨 자동 환불된 주문 수">무응답 ${x.noResponseCount}</span>` : ""}</td><td>${dateText(x.updatedAt)}</td></tr>`)}</tbody></table></div>`
        : state.empty(`${NAME[tab]}${pre ? " · 사전 등록" : ""} 선생님이 없어요`);
    });
  await draw();

  listEl.onclick = (e) => {
    const tr = e.target.closest("tr[data-id]");
    const x = tr && rows.find((r) => r.id === tr.dataset.id);
    if (x) openPanel(x, draw);
  };
}

function panelEl() {
  let p = document.getElementById("panel");
  if (!p) {
    p = document.createElement("aside");
    p.id = "panel";
    document.body.append(p);
    window.addEventListener("hashchange", () => p.classList.remove("on"));
  }
  return p;
}

function openPanel(x, redraw) {
  const p = panelEl();
  const pending = x.status === "pending";
  p.innerHTML = String(html`<div class="ph"><div><small>선생님 심사 · ${NAME[x.status] ?? x.status}${x.preregistered ? " · 사전 등록" : ""}</small><h2>${x.displayName || "(이름 없음)"}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb">
      <div class="sec"><h4>프로필</h4><dl class="kv"><dt>이메일</dt><dd>${x.email ?? "-"}</dd><dt>직함</dt><dd>${x.headline || "-"}</dd>
        <dt>분야</dt><dd>${x.categories?.map((c) => c.name).join(", ") || "-"}</dd><dt>신청 · 수정</dt><dd>${dateText(x.createdAt, true)} · ${dateText(x.updatedAt, true)}</dd><dt>무응답 환불</dt><dd>${x.noResponseCount ? `${x.noResponseCount}건(수락 · 완료 기한 초과)` : "없음"}</dd>
        <dt>사전 등록</dt><dd>${x.preregistered ? `사전 등록 선생님(${dateText(x.preregisteredAt, true)} 신청)` : "-"}</dd>
        <dt>추천한 분</dt><dd>${x.referrer ? `${x.referrer.displayName || "(이름 없음)"}${x.referrer.email ? ` · ${x.referrer.email}` : ""}` : "-"}</dd></dl></div>
      <div class="sec"><h4>소개</h4><dl class="kv"><dt>선생님 한마디</dt><dd>${x.bio || "-"}</dd></dl></div>
      ${profileFields(x.profileFields)}
      ${x.reviewNote ? html`<div class="sec"><h4>심사 메모</h4><div class="note">${x.reviewNote}</div></div>` : ""}
      <div class="sec"><h4>경력 서류 · 소개 영상</h4><div id="pdocs"></div></div>
    </div>
    ${pending ? html`<div class="pf"><span class="sp"></span><button type="button" class="btn d" id="rej">반려</button><button type="button" class="btn p" id="ok">승인</button></div>`
      : x.status === "approved" || x.status === "suspended" ? html`<div class="pf"><span class="sp"></span><button type="button" class="btn d" id="revoke">선생님 자격 해제</button></div>` : raw("")}`);
  p.classList.add("on");
  view(
    p.querySelector("#pdocs"),
    async () => {
      const [docs, vids] = await Promise.all([
        Promise.all(["pending", "verified", "rejected"].map((st) => api.expertDocuments(st, x.id))).then((rs) => rs.flatMap((r) => r.documents)),
        api.expertVideos(x.id).then((r) => r.media ?? []),
      ]);
      return { docs, vids };
    },
    ({ docs, vids }) => {
      const chip = (st) => html`<span class="chip ${["verified", "approved"].includes(st) ? "g" : st === "rejected" ? "r" : "a"}">${{ pending: "확인 대기", verified: "확인함", approved: "승인", rejected: "반려" }[st] ?? st}</span>`;
      return docs.length || vids.length
        ? html`${docs.map((d) => html`<div class="note" style="margin-bottom:4px">${chip(d.status)} ${d.title} <button type="button" class="btn" data-file="${d.id}">보기</button></div>`)}
            ${vids.map((v) => html`<div class="note" style="margin-bottom:4px">${chip(v.status)} 영상 · ${v.title || "제목 없음"} <a class="btn" href="${v.url}" target="_blank" rel="noopener">열기</a></div>`)}
            ${vids.some((v) => v.status === "pending") ? html`<div class="note">영상 승인 · 반려는 '경력 서류 · 소개 영상' 메뉴에서 해요.</div>` : ""}`
        : html`<div class="note">올린 서류 · 영상이 없어요.</div>`;
    },
  );
  p.querySelector("#pdocs").onclick = (e) => {
    const b = e.target.closest("[data-file]");
    if (b) busy(b, async () => window.open((await api.expertDocumentFile(b.dataset.file)).url, "_blank", "noopener"));
  };
  p.querySelector(".x").addEventListener("click", () => p.classList.remove("on"));
  p.querySelector("#ok")?.addEventListener("click", async (e) => {
    const v = await confirmDialog({ title: `${x.displayName || "이 선생님"} 승인`, body: "승인하면 바로 선생님 모드를 쓸 수 있어요.", fields: [{ key: "note", label: "메모(선택)", type: "textarea" }], ok: "승인" });
    if (!v) return;
    await busy(e.target, async () => {
      await api.approveExpert(x.id, v.note?.trim() || undefined);
      toast("승인했어요");
      p.classList.remove("on");
      redraw();
    });
  });
  p.querySelector("#rej")?.addEventListener("click", async (e) => {
    const v = await confirmDialog({ title: `${x.displayName || "이 선생님"} 반려`, body: "반려 사유는 선생님에게 그대로 보여요.", fields: [{ key: "reason", label: "반려 사유", type: "textarea", required: true }], ok: "반려", danger: true });
    if (!v) return;
    await busy(e.target, async () => {
      await api.rejectExpert(x.id, v.reason.trim());
      toast("반려했어요");
      p.classList.remove("on");
      redraw();
    });
  });
  p.querySelector("#revoke")?.addEventListener("click", async (e) => {
    const v = await confirmDialog({
      title: `${x.displayName || "이 선생님"} 자격 해제`,
      body: "학생(일반 회원)으로 돌아가요. 판매 중인 상품 · 코멘트 노트는 일시 중지되고, 본인이 다시 심사를 신청할 수 있어요. 진행 중인 주문이 있으면 해제할 수 없어요. 사유는 본인에게 보여요.",
      fields: [{ key: "reason", label: "해제 사유", type: "textarea", required: true }],
      ok: "해제",
      danger: true,
    });
    if (!v) return;
    await busy(e.target, async () => {
      await api.revokeExpert(x.id, v.reason.trim());
      toast("선생님 자격을 해제했어요");
      p.classList.remove("on");
      redraw();
    });
  });
}

const GOAL = { major: "전공 레슨", hobby: "취미" };
const AGE = { kid: "유치원 · 미취학", ele: "초등", teen: "중 · 고등", adult: "성인" };
const SCHOOL_ST = { graduated: "졸업", completed: "수료", enrolled: "재학 중" };
const HOBBY_ITEM = { years: "취미 레슨 경력", songs: "다뤄 주는 곡", time: "수업 시간", reviewWords: "후기 키워드" };

/** 프로필 항목(수업 목표 · 나이 · 지역 · 학교 상태 · 커리큘럼 · 취미 카드) */
function profileFields(f) {
  if (!f) return "";
  const c = f.curriculum;
  const h = f.hobbyCard;
  return html`<div class="sec"><h4>프로필 항목</h4><dl class="kv">
    <dt>수업 목표</dt><dd>${f.lessonGoals.map((g) => GOAL[g] ?? g).join(" · ") || "-"}</dd>
    <dt>수업하는 나이</dt><dd>${f.teachAges.map((a) => AGE[a] ?? a).join(" · ") || "-"}</dd>
    <dt>대면 지역</dt><dd>${f.offlineRegion ? `${f.offlineRegion.sido} ${f.offlineRegion.sigungu ?? ""}` : "-"}</dd>
    <dt>학교</dt><dd>${f.schools.map((s) => `${s.name}(${s.relation === "alumni" ? "출신" : "출강"}${s.status ? ` · ${SCHOOL_ST[s.status]}` : ""})`).join(", ") || "-"}</dd>
    <dt>커리큘럼</dt><dd>${c ? `${c.title} · 단계 ${c.steps?.length ?? 0}개` : "비움"}</dd>
    <dt>취미 카드</dt><dd>${h ? `${h.message ? `“${h.message}” · ` : ""}${(h.show ?? []).map((k) => HOBBY_ITEM[k] ?? k).join(" · ")}` : "-"}</dd>
    <dt>취미 코멘트 가격</dt><dd>${f.hobbyPriceKrw ? won(f.hobbyPriceKrw) : "정하지 않음(정책값으로 계산)"}</dd></dl></div>`;
}
