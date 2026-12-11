// 운영 메뉴 — 대시보드 · 경력 서류/소개 영상 확인 · 통계 · 분야 · 학교 · 일정 · 운영 기록 · 파일 삭제 실패.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, html, state, toast, view } from "../shared/ui.js";

const won = (n) => `${Number(n ?? 0).toLocaleString("ko-KR")}원`;
const tabsHtml = (tabs, cur) => html`<div class="tabs">${tabs.map(([k, n]) => html`<button type="button" class="${k === cur ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div>`;
const onTab = (el, base) =>
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#${base}?tab=${b.dataset.tab}`;
  });

// ── 대시보드
/** 기록 내용: { key: 값 } → "key: 값 · …", before/after 가 있으면 "이전 → 이후" */
function detailText(d) {
  if (!d || typeof d !== "object" || !Object.keys(d).length) return "";
  const v = (x) => (x == null ? "없음" : typeof x === "object" ? JSON.stringify(x) : String(x));
  if ("before" in d || "after" in d) return `${v(d.before)} → ${v(d.after)}${d.key ? ` (${d.key})` : ""}`;
  return Object.entries(d).map(([k, x]) => `${k}: ${v(x)}`).join(" · ");
}

export async function dashboardPage(el) {
  await view(el, () => api.dashboard(), (d) => {
    const k = (label, value, href, hint) => html`<a class="kpi" href="${href}"><span>${label}</span><b>${value}</b><i>${hint}</i></a>`;
    return html`<div class="kpis">
        ${k("오늘 주문", d.ordersToday, "#/orders", "주문으로 가기")}
        ${k("오늘 결제(승인 기준 · 테스트 제외)", won(d.paidTodayKrw), "#/payments", "결제 · 환불로 가기")}
        ${k("마감 지난 코멘트", d.overdue, "#/orders?overdue=1", "자동 환불 대상")}
        ${k("지급 대상 정산", won(d.payableKrw), "#/settlements", "정산으로 가기")}
      </div>
      <div class="card"><h3>처리 대기</h3><div><table class="t compact"><tbody>
        ${[
          ["선생님 심사", d.pendingExperts, "#/experts"],
          ["경력 서류 확인", d.pendingDocuments, "#/videos?tab=docs"],
          ["소개 영상 확인", d.pendingMedia, "#/videos?tab=media"],
          ["코멘트 노트 검수", d.pendingNotes, "#/notes"],
          ["환불 요청", d.refundRequested, "#/orders?status=refund_requested"],
          ["신고", d.openReports, "#/reports"],
          ["1:1 문의", d.openInquiries, "#/inquiries"],
          ["파일 삭제 실패", d.deleteFailed, "#/files"],
        ].map(([label, n, href]) => html`<tr data-href="${href}"><td>${label}</td><td style="text-align:right"><b>${n}</b>건</td></tr>`)}
      </tbody></table></div></div>`;
  });
  el.onclick = (e) => {
    const tr = e.target.closest("[data-href]");
    if (tr) location.hash = tr.dataset.href;
  };
}

// ── 경력 서류 · 소개 영상 확인
const DOC_KIND = { education: "학력", employment: "재직 · 출강", award: "입상 · 출연", other: "기타" };
const youtubeId = (url) => /(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{6,})/.exec(url ?? "")?.[1];

export async function credentialsPage(el, { query }) {
  const tab = query.tab === "media" ? "media" : "docs";
  const status = query.status ?? "pending";
  el.innerHTML = String(html`${tabsHtml([["docs", "경력 서류"], ["media", "소개 영상"]], tab)}
    <div class="bar"><select class="inp" id="st" style="width:auto">${(tab === "docs" ? [["pending", "확인 대기"], ["verified", "확인함"], ["rejected", "반려"]] : [["pending", "확인 대기"], ["approved", "공개"], ["rejected", "반려"]]).map(
      ([k, n]) => html`<option value="${k}" ${k === status ? "selected" : ""}>${n}</option>`,
    )}</select></div><div id="list"></div>`);
  onTab(el, "/videos");
  el.querySelector("#st").addEventListener("change", (e) => (location.hash = `#/videos?tab=${tab}&status=${e.target.value}`));
  const listEl = el.querySelector("#list");
  const draw = () =>
    view(listEl, () => (tab === "docs" ? api.expertDocuments(status) : api.introVideos(status)), (r) => {
      const rows = tab === "docs" ? r.documents : r.media;
      if (!rows.length) return state.empty("해당하는 항목이 없어요");
      return tab === "docs"
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:15%"><col style="width:11%"><col><col style="width:11%"><col style="width:230px"></colgroup><thead><tr><th>선생님</th><th>종류</th><th>내용</th><th>올린 날</th><th></th></tr></thead><tbody>${rows.map(
            (d) => html`<tr><td><b>${d.expertName ?? "(이름 없음)"}</b></td><td>${DOC_KIND[d.kind] ?? d.kind}</td><td>${d.title}${d.reviewNote ? ` · ${d.reviewNote}` : ""}</td><td>${dateText(d.createdAt)}</td>
              <td style="text-align:right;overflow:visible"><button type="button" class="btn" data-file="${d.id}">서류 보기</button>${status === "pending" ? html` <button type="button" class="btn p" data-ok="${d.id}">확인</button> <button type="button" class="btn" data-no="${d.id}">반려</button>` : ""}</td></tr>`,
          )}</tbody></table></div>`
        : html`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${rows.map((m) => {
            const id = youtubeId(m.url);
            return html`<div class="card" style="margin:0"><h3>${m.expertName ?? "(이름 없음)"} · ${m.title ?? "제목 없음"}</h3><div>
              ${id ? html`<div style="position:relative;aspect-ratio:16/9;background:#000"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${m.title ?? "소개 영상"}" loading="lazy" allowfullscreen style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div>` : ""}
              <p style="margin:8px 0;font-size:12px"><a href="${m.url}" target="_blank" rel="noopener">${m.url}</a>${m.reviewNote ? ` · ${m.reviewNote}` : ""}</p>
              ${status === "pending" ? html`<div class="bar" style="margin:0"><button type="button" class="btn p" data-ok="${m.id}">공개</button><button type="button" class="btn" data-no="${m.id}">반려</button></div>` : ""}</div></div>`;
          })}</div>`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const f = e.target.closest("[data-file]");
    const ok = e.target.closest("[data-ok]");
    const no = e.target.closest("[data-no]");
    if (f) return busy(f, async () => window.open((await api.expertDocumentFile(f.dataset.file)).url, "_blank", "noopener"));
    if (ok)
      return busy(ok, async () => {
        await (tab === "docs" ? api.verifyDocument(ok.dataset.ok) : api.approveVideo(ok.dataset.ok));
        toast(tab === "docs" ? "확인했어요. 선생님 프로필에 '경력 확인됨'이 붙어요" : "공개했어요");
        draw();
      });
    if (no) {
      const v = await confirmDialog({ title: "반려", body: "사유는 선생님에게 알림으로 가요.", fields: [{ key: "reason", label: "사유", type: "textarea", required: true }], ok: "반려", danger: true });
      if (!v) return;
      await busy(no, async () => {
        await (tab === "docs" ? api.rejectDocument(no.dataset.no, v.reason) : api.rejectVideo(no.dataset.no, v.reason));
        toast("반려했어요");
        draw();
      });
    }
  };
}

// ── 통계
export async function statsPage(el, { query }) {
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const from = query.from ?? new Date(Date.now() + 9 * 3600e3 - 29 * 86400e3).toISOString().slice(0, 10);
  const to = query.to ?? today;
  el.innerHTML = String(html`<div class="bar"><input class="inp" type="date" id="from" value="${from}" style="width:auto"> ~ <input class="inp" type="date" id="to" value="${to}" style="width:auto"><button type="button" class="btn" id="go">보기</button></div><div id="body"></div>`);
  el.querySelector("#go").addEventListener("click", () => {
    const f = el.querySelector("#from").value;
    const t = el.querySelector("#to").value;
    if (f && t && f > t) return toast("시작일이 끝나는 날보다 늦어요."); // QA L-19
    location.hash = `#/stats?from=${f}&to=${t}`;
  });
  await view(el.querySelector("#body"), () => api.stats({ from, to }), ({ days }) => {
    const sum = (k) => days.reduce((a, d) => a + d[k], 0);
    const max = Math.max(1, ...days.map((d) => d.paidKrw));
    return html`<div class="kpis"><div class="kpi"><span>주문</span><b>${sum("orders")}</b><i>기간 합계</i></div><div class="kpi"><span>결제</span><b>${won(sum("paidKrw"))}</b><i>승인 기준</i></div>
      <div class="kpi"><span>환불</span><b>${won(sum("refundedKrw"))}</b><i>환불 완료</i></div><div class="kpi"><span>가입</span><b>${sum("signups")}</b><i>새 회원</i></div></div>
      <div class="tw"><table class="t"><colgroup><col style="width:16%"><col><col><col style="width:300px"><col><col></colgroup><thead><tr><th>날짜</th><th style="text-align:right">주문</th><th style="text-align:right">확정</th><th>결제</th><th style="text-align:right">환불</th><th style="text-align:right">가입</th></tr></thead><tbody>${[...days].reverse().map(
        (d) => html`<tr><td>${d.day}</td><td style="text-align:right">${d.orders}</td><td style="text-align:right">${d.completed}</td>
          <td><span style="display:inline-block;height:8px;background:var(--ink);width:${Math.round((d.paidKrw / max) * 140)}px;vertical-align:middle"></span> ${won(d.paidKrw)}</td>
          <td style="text-align:right">${won(d.refundedKrw)}</td><td style="text-align:right">${d.signups}</td></tr>`,
      )}</tbody></table></div>`;
  });
}

// ── 분야 · 노출
const GENRE = { classical: "클래식", popular: "실용음악", gugak: "국악" };
export async function categoriesPage(el) {
  el.innerHTML = String(html`<div class="bar"><span class="cnt">장르 · 악기를 추가하고 노출 순서 · 오픈 여부를 바꿔요. 오픈 예정 분야는 오픈 알림 신청을 받아요.</span><button type="button" class="btn p" id="add" style="margin-left:auto">+ 분야 추가</button></div><div id="list"></div>`);
  const listEl = el.querySelector("#list");
  let cats = [];
  const draw = () =>
    view(listEl, () => api.categories(), ({ categories }) => {
      cats = categories;
      const roots = categories.filter((c) => !c.parentId);
      const line = (c, depth) => html`<tr data-id="${c.id}"><td style="padding-left:${10 + depth * 18}px"><b>${c.name}</b> <small style="color:var(--dim)">${c.slug}</small></td><td>${c.genre ? GENRE[c.genre] ?? c.genre : ""}</td><td>${c.sortOrder}</td>
        <td><span class="chip ${c.isActive ? (c.isOpen ? "g" : "a") : ""}">${!c.isActive ? "숨김" : c.isOpen ? "오픈" : "오픈 예정"}</span></td><td>${c.expertCount}</td><td>${c.waitlistCount ? html`<button type="button" class="btn" data-wait="${c.id}">${c.waitlistCount}명</button>` : "0"}</td></tr>`;
      return html`<div class="tw"><table class="t"><thead><tr><th>분야</th><th>장르</th><th>순서</th><th>상태</th><th>선생님</th><th>오픈 알림</th></tr></thead><tbody>${roots.map(
        (r) => html`${line(r, 0)}${categories.filter((c) => c.parentId === r.id).map((c) => line(c, 1))}`,
      )}</tbody></table></div>`;
    });
  await draw();
  el.querySelector("#add").addEventListener("click", async () => {
    const v = await confirmDialog({
      title: "분야 추가",
      fields: [
        { key: "parentId", label: "상위 분야", type: "select", options: [["", "(장르로 추가)"], ...cats.filter((c) => !c.parentId).map((c) => [c.id, c.name])], value: "" },
        { key: "name", label: "이름", required: true },
        { key: "slug", label: "주소용 이름(영문 소문자 · 숫자 · -)", required: true },
        { key: "sortOrder", label: "순서", type: "number", value: 0 },
        { key: "isOpen", label: "상태", type: "select", options: [["1", "오픈"], ["0", "오픈 예정"]], value: "1" },
        { key: "genre", label: "장르(음악 악기만)", type: "select", options: [["", "없음"], ...Object.entries(GENRE)], value: "" },
      ],
      ok: "추가",
    });
    if (!v) return;
    await busy(null, async () => {
      await api.createCategory({ ...(v.parentId ? { parentId: v.parentId } : {}), name: v.name, slug: v.slug, sortOrder: v.sortOrder ?? 0, isOpen: v.isOpen === "1", ...(v.genre ? { genre: v.genre } : {}) });
      toast("추가했어요");
      draw();
    });
  });
  listEl.onclick = async (e) => {
    const w = e.target.closest("[data-wait]");
    if (w) {
      e.stopPropagation();
      busy(w, async () => {
        const { waitlist } = await api.categoryWaitlist(w.dataset.wait);
        await confirmDialog({ title: "오픈 알림 신청", body: waitlist.map((x) => `${x.phone} · ${dateText(x.createdAt)}`).join("<br>") || "없어요", ok: "닫기" });
      });
      return;
    }
    const tr = e.target.closest("tr[data-id]");
    const c = tr && cats.find((x) => x.id === tr.dataset.id);
    if (!c) return;
    const v = await confirmDialog({
      title: `${c.name} 바꾸기`,
      fields: [
        { key: "name", label: "이름", required: true, value: c.name },
        { key: "sortOrder", label: "순서", type: "number", value: c.sortOrder },
        { key: "state", label: "상태", type: "select", options: [["open", "오픈"], ["soon", "오픈 예정"], ["hidden", "숨김"]], value: !c.isActive ? "hidden" : c.isOpen ? "open" : "soon" },
        ...(c.parentId ? [{ key: "genre", label: "장르(음악 악기만)", type: "select", options: [["", "없음"], ...Object.entries(GENRE)], value: c.genre ?? "" }] : []),
      ],
      ok: "저장",
    });
    if (!v) return;
    await busy(null, async () => {
      await api.updateCategory(c.id, { name: v.name, sortOrder: v.sortOrder ?? 0, isActive: v.state !== "hidden", isOpen: v.state === "open", ...(c.parentId ? { genre: v.genre || null } : {}) });
      toast("저장했어요");
      draw();
    });
  };
}

// ── 학교
export async function schoolsPage(el) {
  el.innerHTML = String(html`<div class="bar"><span class="cnt">선생님이 출신 · 출강 학교로 고르는 목록이에요. 줄을 누르면 고치거나 숨길 수 있어요(선생님 프로필에 이어져 있어 지우지 않고 숨겨요).</span><button type="button" class="btn p" id="add" style="margin-left:auto">+ 학교 추가</button></div><div id="list"></div>`);
  const listEl = el.querySelector("#list");
  let rows = [];
  const form = (s = {}) =>
    confirmDialog({
      title: s.id ? "학교 바꾸기" : "학교 추가",
      fields: [
        { key: "name", label: "이름", required: true, value: s.name ?? "" },
        { key: "shortName", label: "약칭", value: s.shortName ?? "" },
        { key: "nameEn", label: "영문", value: s.nameEn ?? "" },
        { key: "region", label: "구분", type: "select", options: [["domestic", "국내"], ["overseas", "해외"]], value: s.region ?? "domestic" },
        ...(s.id ? [{ key: "isActive", label: "목록에 보이기", type: "select", options: [["1", "보이기"], ["0", "숨기기"]], value: s.isActive ? "1" : "0" }] : []),
      ],
      ok: "저장",
    });
  const draw = () =>
    view(listEl, () => api.schools(), ({ schools }) => {
      rows = schools;
      return schools.length
        ? html`<div class="tw"><table class="t"><thead><tr><th>이름</th><th>약칭</th><th>영문</th><th>구분</th><th>상태</th></tr></thead><tbody>${schools.map(
            (s) => html`<tr data-id="${s.id}"><td><b>${s.name}</b></td><td>${s.shortName ?? ""}</td><td>${s.nameEn ?? ""}</td><td>${s.region === "overseas" ? "해외" : "국내"}</td><td><span class="chip ${s.isActive ? "g" : ""}">${s.isActive ? "보임" : "숨김"}</span></td></tr>`,
          )}</tbody></table></div>`
        : state.empty("등록된 학교가 없어요", "선생님이 학교를 고를 수 있게 먼저 추가해 주세요.");
    });
  await draw();
  const body = (v) => ({ name: v.name, shortName: v.shortName || null, nameEn: v.nameEn || null, region: v.region, ...(v.isActive !== undefined ? { isActive: v.isActive === "1" } : {}) });
  el.querySelector("#add").addEventListener("click", async () => {
    const v = await form();
    if (v) await busy(null, async () => (await api.createSchool(body(v)), toast("추가했어요"), draw()));
  });
  listEl.onclick = async (e) => {
    const tr = e.target.closest("tr[data-id]");
    const s = tr && rows.find((x) => x.id === tr.dataset.id);
    if (!s) return;
    const v = await form(s);
    if (v) await busy(null, async () => (await api.updateSchool(s.id, body(v)), toast("저장했어요"), draw()));
  };
}

/** 분야 고르기: 숨긴 분야는 빼고(지금 고른 것은 남김) '큰 분류 › 분야'로 보여 같은 이름이 섞이지 않게(QA L-12) */
function catOptions(cats, keep) {
  const by = Object.fromEntries(cats.map((c) => [c.id, c]));
  const path = (c) => (c.parentId && by[c.parentId] ? `${path(by[c.parentId])} › ${c.name}` : c.name);
  return cats
    .filter((c) => c.isActive || c.id === keep)
    .map((c) => [c.id, path(c)])
    .sort((a, b) => a[1].localeCompare(b[1], "ko"));
}

// ── 일정
const SCHEDULE_KIND = { competition: "콩쿠르", admission: "입시", audition: "오디션", other: "기타" };
export async function schedulesPage(el) {
  el.innerHTML = String(html`<div class="bar"><b>콩쿠르 자동 수집 후보</b><span class="cnt">공식 페이지를 하루 한 번 읽어 찾은 날짜예요. 확인하고 올려 주세요.</span><button type="button" class="btn" id="srcs" style="margin-left:auto">공식 페이지 목록</button></div>
    <div id="cands"></div><div id="srcBox" hidden></div>
    <div class="bar" style="margin-top:24px"><span class="cnt">수강생 '일정' 탭에 보이는 콩쿠르 · 입시 · 오디션 일정. 줄을 누르면 고치거나 숨길 수 있어요.</span><button type="button" class="btn p" id="add" style="margin-left:auto">+ 일정 추가</button></div><div id="list"></div>`);
  renderCompetitionReview(el, () => draw());
  const listEl = el.querySelector("#list");
  let rows = [];
  let cats = [];
  // 저장은 창 안에서 한다 — 틀리면 창이 남고 칸 아래에 이유가 보인다(QA M-10)
  const form = async (s = {}, save) => {
    if (!cats.length) cats = (await api.categories().catch(() => ({ categories: [] }))).categories;
    return confirmDialog({
      validate: async (v) => {
        if (v.endsOn && v.endsOn < v.startsOn) return "끝나는 날이 시작일보다 빨라요.";
        if (v.url && !/^https?:\/\//.test(v.url)) return "안내 주소는 https://로 시작해야 해요.";
        await save(body(v));
        return null;
      },
      title: s.id ? "일정 바꾸기" : "일정 추가",
      fields: [
        { key: "kind", label: "종류", type: "select", options: Object.entries(SCHEDULE_KIND), value: s.kind ?? "competition" },
        { key: "title", label: "이름", required: true, value: s.title ?? "" },
        { key: "categoryId", label: "분야", type: "select", options: [["", "전체"], ...catOptions(cats, s.categoryId)], value: s.categoryId ?? "" },
        { key: "startsOn", label: "시작일", type: "date", required: true, value: s.startsOn ?? "" },
        { key: "endsOn", label: "끝나는 날(선택)", type: "date", value: s.endsOn ?? "" },
        { key: "applyEndsOn", label: "접수 마감(선택)", type: "date", value: s.applyEndsOn ?? "" },
        { key: "place", label: "장소", value: s.place ?? "" },
        { key: "url", label: "안내 주소(https://)", value: s.url ?? "" },
        { key: "note", label: "메모", type: "textarea", value: s.note ?? "" },
        ...(s.id ? [{ key: "isActive", label: "공개", type: "select", options: [["1", "보이기"], ["0", "숨기기"]], value: s.isActive ? "1" : "0" }] : []),
      ],
      ok: "저장",
    });
  };
  const body = (v) => ({
    kind: v.kind,
    title: v.title,
    categoryId: v.categoryId || null,
    startsOn: v.startsOn,
    endsOn: v.endsOn || null,
    applyEndsOn: v.applyEndsOn || null,
    place: v.place || null,
    url: v.url || null,
    note: v.note || null,
    ...(v.isActive !== undefined ? { isActive: v.isActive === "1" } : {}),
  });
  const draw = () =>
    view(listEl, () => api.schedules(), ({ schedules }) => {
      rows = schedules;
      return schedules.length
        ? html`<div class="tw"><table class="t"><thead><tr><th>날짜</th><th>종류</th><th>이름</th><th>분야</th><th>장소</th><th>상태</th><th></th></tr></thead><tbody>${schedules.map(
            (s) => html`<tr data-id="${s.id}"><td>${s.startsOn}${s.endsOn && s.endsOn !== s.startsOn ? ` ~ ${s.endsOn}` : ""}${s.applyEndsOn ? html`<br><small class="sub">접수 마감 ${s.applyEndsOn}</small>` : ""}</td><td>${SCHEDULE_KIND[s.kind]}</td><td><b>${s.title}</b></td><td>${s.categoryName ?? "전체"}</td><td>${s.place ?? ""}</td><td><span class="chip ${s.isActive ? "g" : ""}">${s.isActive ? "공개" : "숨김"}</span></td><td><button type="button" class="btn d" data-sdel="${s.id}">지우기</button></td></tr>`,
          )}</tbody></table></div>`
        : state.empty("등록한 일정이 없어요");
    });
  await draw();
  el.querySelector("#add").addEventListener("click", async () => {
    const v = await form({}, (b) => api.createSchedule(b));
    if (v) (toast("추가했어요"), draw());
  });
  listEl.onclick = async (e) => {
    const del = e.target.closest("[data-sdel]");
    if (del) {
      // QA L-3: 일정 지우기
      if (!(await confirmDialog({ title: "일정을 지울까요?", body: "수강생이 담아 둔 것도 함께 빠지고 되돌릴 수 없어요. 잠시 내리려면 줄을 눌러 '숨기기'로 바꿔 주세요.", ok: "지우기", danger: true }))) return;
      return busy(del, async () => (await api.deleteSchedule(del.dataset.sdel), toast("지웠어요"), draw()));
    }
    const tr = e.target.closest("tr[data-id]");
    const s = tr && rows.find((x) => x.id === tr.dataset.id);
    if (!s) return;
    const v = await form(s, (b) => api.updateSchedule(s.id, b));
    if (v) (toast("저장했어요"), draw());
  };
}

// 콩쿠르 자동 수집: 후보 확인(올리기 · 버리기)과 공식 페이지 목록
const SRC_STATUS = { ok: ["읽음", "g"], unchanged: ["바뀐 것 없음", ""], blocked: ["robots.txt로 막힘", "r"], error: ["오류", "r"] };
function renderCompetitionReview(el, onApproved) {
  const candEl = el.querySelector("#cands");
  const srcEl = el.querySelector("#srcBox");
  let cands = [];
  let sources = [];
  const drawCands = () =>
    view(candEl, () => api.scheduleCandidates(), ({ candidates }) => {
      cands = candidates;
      return candidates.length
        ? html`<div class="tw"><table class="t"><thead><tr><th>대회 기간</th><th>접수 마감</th><th>이름</th><th>읽은 글</th><th></th></tr></thead><tbody>${candidates.map(
            (k) => html`<tr data-cand="${k.id}"><td>${k.startsOn}${k.endsOn && k.endsOn !== k.startsOn ? ` ~ ${k.endsOn}` : ""}</td><td>${k.applyEndsOn ?? "-"}</td>
              <td><b>${k.title}</b><br><a href="${k.url}" target="_blank" rel="noopener" class="sub">공식 페이지</a></td><td><small class="sub">${k.snippet ?? ""}</small></td>
              <td style="white-space:nowrap"><button type="button" class="btn p sm" data-approve="${k.id}">확인하고 올리기</button> <button type="button" class="btn sm" data-dismiss="${k.id}">버리기</button></td></tr>`,
          )}</tbody></table></div>`
        : state.empty("확인할 후보가 없어요", "새 날짜를 찾으면 여기에 쌓여요.");
    });
  const drawSources = () =>
    view(srcEl, () => api.competitionSources(), ({ sources: list }) => {
      sources = list;
      return html`<div class="bar"><span class="cnt">모음 사이트는 쓰지 않고 대회 공식 페이지만 읽어요.</span><button type="button" class="btn p sm" id="addSrc" style="margin-left:auto">+ 공식 페이지 추가</button></div>
        <div class="tw"><table class="t"><thead><tr><th>이름</th><th>구분</th><th>주소</th><th>마지막 확인</th><th>상태</th></tr></thead><tbody>${list.map(
          (s) => html`<tr data-src="${s.id}"><td><b>${s.name}</b>${s.instruments.length ? html`<br><small class="sub">${s.instruments.join(", ")}</small>` : ""}</td><td>${s.scope === "domestic" ? "국내" : "국제"}</td>
            <td><a href="${s.url}" target="_blank" rel="noopener" class="sub">${s.url}</a></td><td>${s.lastCheckedAt ? s.lastCheckedAt.slice(0, 16) : "아직"}</td>
            <td>${s.isActive ? html`<span class="chip ${SRC_STATUS[s.lastStatus]?.[1] ?? ""}">${SRC_STATUS[s.lastStatus]?.[0] ?? "대기"}</span>${s.lastError ? html`<br><small class="sub">${s.lastError}</small>` : ""}` : html`<span class="chip">꺼짐</span>`}</td></tr>`,
        )}</tbody></table></div>`;
    });
  const sourceForm = (s = {}) =>
    confirmDialog({
      title: s.id ? "공식 페이지 바꾸기" : "공식 페이지 추가",
      fields: [
        { key: "name", label: "대회 이름", required: true, value: s.name ?? "" },
        { key: "scope", label: "구분", type: "select", options: [["international", "국제"], ["domestic", "국내"]], value: s.scope ?? "international" },
        { key: "url", label: "일정이 적힌 공식 페이지(https://)", required: true, value: s.url ?? "" },
        { key: "instruments", label: "분야(쉼표로: piano, violin)", value: (s.instruments ?? []).join(", ") },
        ...(s.id ? [{ key: "isActive", label: "수집", type: "select", options: [["1", "켜기"], ["0", "끄기"]], value: s.isActive ? "1" : "0" }] : []),
      ],
      ok: "저장",
    });
  const sourceBody = (v) => ({
    name: v.name,
    scope: v.scope,
    url: v.url,
    instruments: v.instruments.split(",").map((x) => x.trim()).filter(Boolean),
    ...(v.isActive !== undefined ? { isActive: v.isActive === "1" } : {}),
  });
  drawCands();
  el.querySelector("#srcs").addEventListener("click", () => {
    srcEl.hidden = !srcEl.hidden;
    if (!srcEl.hidden) drawSources();
  });
  srcEl.onclick = async (e) => {
    if (e.target.closest("#addSrc")) {
      const v = await sourceForm();
      if (v) await busy(null, async () => (await api.createCompetitionSource(sourceBody(v)), toast("추가했어요. 다음 수집 때 읽어요"), drawSources()));
      return;
    }
    if (e.target.closest("a")) return;
    const tr = e.target.closest("tr[data-src]");
    const s = tr && sources.find((x) => x.id === tr.dataset.src);
    if (!s) return;
    const v = await sourceForm(s);
    if (v) await busy(null, async () => (await api.updateCompetitionSource(s.id, sourceBody(v)), toast("저장했어요"), drawSources()));
  };
  candEl.onclick = async (e) => {
    const ap = e.target.closest("[data-approve]");
    const di = e.target.closest("[data-dismiss]");
    if (ap) {
      const k = cands.find((x) => x.id === ap.dataset.approve);
      const v = await confirmDialog({
        title: "일정으로 올리기",
        body: "공식 페이지에서 날짜를 한 번 더 확인해 주세요. 고친 값으로 올라가요.",
        fields: [
          { key: "title", label: "이름", required: true, value: k.title },
          { key: "startsOn", label: "시작일", type: "date", required: true, value: k.startsOn },
          { key: "endsOn", label: "끝나는 날", type: "date", value: k.endsOn ?? "" },
          { key: "applyEndsOn", label: "접수 마감", type: "date", value: k.applyEndsOn ?? "" },
          { key: "place", label: "장소", value: "" },
        ],
        ok: "올리기",
      });
      if (v)
        await busy(ap, async () => {
          await api.approveCandidate(k.id, { title: v.title, startsOn: v.startsOn, endsOn: v.endsOn || null, applyEndsOn: v.applyEndsOn || null, place: v.place || null });
          toast("일정으로 올렸어요");
          drawCands();
          onApproved();
        });
    }
    if (di && (await confirmDialog({ title: "이 후보 버리기", body: "같은 날짜는 다시 후보로 만들지 않아요.", ok: "버리기", danger: true }))) {
      await busy(di, async () => (await api.dismissCandidate(di.dataset.dismiss), drawCands()));
    }
  };
}

// ── 운영 기록
export async function auditPage(el, { query }) {
  el.innerHTML = String(html`<div class="bar"><input class="inp" id="q" placeholder="작업 이름으로 찾기(예: order, expert_document)" value="${query.action ?? ""}" style="width:320px"><button type="button" class="btn" id="go">찾기</button></div><div id="list"></div>`);
  el.querySelector("#go").addEventListener("click", () => (location.hash = `#/audit-logs?action=${encodeURIComponent(el.querySelector("#q").value.trim())}`));
  const listEl = el.querySelector("#list");
  let logs = [];
  let next;
  const more = async () => {
    const r = await api.auditLogs({ ...(query.action ? { action: query.action } : {}), ...(next ? { before: next } : {}) });
    logs = logs.concat(r.logs);
    next = r.nextBefore;
  };
  const body = () =>
    logs.length
      ? html`<div class="tw"><table class="t"><thead><tr><th>시각</th><th>관리자</th><th>작업</th><th>대상</th><th>내용</th></tr></thead><tbody>${logs.map(
          (l) => html`<tr><td>${dateText(l.createdAt, true)}</td><td>${l.actor ?? (l.actorId ? `회원 ${l.actorId.slice(0, 8)}` : "시스템")}</td><td>${l.action}</td><td>${l.targetType ?? ""} ${String(l.targetId ?? "").slice(0, 8)}</td><td style="max-width:360px">${detailText(l.detail)}</td></tr>`,
        )}</tbody></table></div>${next ? html`<div class="bar" style="justify-content:center;margin-top:12px"><button type="button" class="btn" data-more>더 보기</button></div>` : ""}`
      : state.empty("기록이 없어요");
  await view(listEl, more, body);
  listEl.onclick = (e) => {
    const m = e.target.closest("[data-more]");
    if (m) busy(m, async () => (await more(), (listEl.innerHTML = String(body()))));
  };
}

// ── 파일 삭제 실패
export async function filesPage(el) {
  const draw = () =>
    view(el, () => api.mediaFailures(), ({ files }) =>
      files.length
        ? html`<div class="bar"><span class="cnt">보관 기간이 지나 저장소에서 지우지 못한 파일 ${files.length}개. '다시 시도'를 누르면 다음 정리 작업 때 다시 지워요.</span></div>
          <div class="tw"><table class="t"><thead><tr><th>파일</th><th>용도</th><th>주인</th><th>만료</th><th>시도</th><th>마지막 오류</th><th></th></tr></thead><tbody>${files.map(
            (f) => html`<tr><td>${f.storagePath}</td><td>${f.purpose}</td><td>${f.owner ?? ""}</td><td>${dateText(f.expiresAt)}</td><td>${f.attempts}</td><td style="max-width:260px">${f.lastError ?? ""}</td>
              <td><button type="button" class="btn" data-redel="${f.id}">다시 시도</button></td></tr>`,
          )}</tbody></table></div>`
        : state.empty("지우지 못한 파일이 없어요"),
    );
  await draw();
  el.onclick = (e) => {
    const b = e.target.closest("[data-redel]");
    if (b) busy(b, async () => (await api.retryMediaDelete(b.dataset.redel), toast("다음 정리 작업 때 다시 지워요"), draw()));
  };
}
