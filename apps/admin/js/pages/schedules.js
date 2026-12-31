// 운영 메뉴 — 일정(콩쿠르 · 입시 · 오디션) 관리와 콩쿠르 일정 읽기 결과 확인.
import { api } from "../api.js";
import { busy, confirmDialog, html, state, toast, view } from "../shared/ui.js";
import { catOptions } from "./catalog.js";

const SCOPE = { international: "국제", domestic: "국내" };
const SCHEDULE_KIND = { competition: "콩쿠르", admission: "입시", audition: "오디션", other: "기타" };
export async function schedulesPage(el) {
  el.innerHTML = String(html`<div class="bar"><b>콩쿠르 자동 수집 후보</b><span class="cnt">공식 페이지를 하루 한 번 읽어 찾은 날짜예요. 확인하고 올려 주세요.</span><button type="button" class="btn" id="srcs" style="margin-left:auto">공식 페이지 목록</button></div>
    <div id="cands"></div><div id="srcBox" hidden></div>
    <div class="bar" style="margin-top:24px"><span class="cnt">학생 '일정' 탭에 보이는 콩쿠르 · 입시 · 오디션 일정. 줄을 누르면 고치거나 숨길 수 있어요.</span><button type="button" class="btn p" id="add" style="margin-left:auto">+ 일정 추가</button></div><div id="list"></div>`);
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
        { key: "scope", label: "국제 · 국내(콩쿠르만 · 학생 「일정」의 묶음)", type: "select", options: [["", "정하지 않음"], ...Object.entries(SCOPE)], value: s.scope ?? "" },
        { key: "title", label: "이름", required: true, value: s.title ?? "" },
        { key: "categoryId", label: "분야", type: "select", options: [["", "전체"], ...catOptions(cats, s.categoryId)], value: s.categoryId ?? "" },
        { key: "startsOn", label: "시작일", type: "date", required: true, value: s.startsOn ?? "" },
        { key: "endsOn", label: "끝나는 날(선택)", type: "date", value: s.endsOn ?? "" },
        { key: "applyEndsOn", label: "접수 마감(선택)", type: "date", value: s.applyEndsOn ?? "" },
        { key: "place", label: "장소", value: s.place ?? "" },
        { key: "url", label: "안내 주소(https://)", value: s.url ?? "" },
        { key: "note", label: "메모", type: "textarea", value: s.note ?? "" },
        { key: "isEstimate", label: "날짜", type: "select", options: [["", "올해 공지에 나온 날짜"], ["1", "작년 기준(아직 공지 전 · 학생에게 「2월 · 작년 기준」으로 보여요)"]], value: s.isEstimate ? "1" : "" },
        { key: "videoScreening", label: "영상 심사", type: "select", options: [["", "아니요"], ["1", "영상으로 심사해요(「영상 심사」 · 전문 녹화 신청 버튼)"]], value: s.videoScreening ? "1" : "" },
        ...(s.id ? [{ key: "isActive", label: "공개", type: "select", options: [["1", "보이기"], ["0", "숨기기"]], value: s.isActive ? "1" : "0" }] : []),
      ],
      ok: "저장",
    });
  };
  const body = (v) => ({
    kind: v.kind,
    scope: v.kind === "competition" ? v.scope || null : null,
    title: v.title,
    categoryId: v.categoryId || null,
    startsOn: v.startsOn,
    endsOn: v.endsOn || null,
    applyEndsOn: v.applyEndsOn || null,
    place: v.place || null,
    url: v.url || null,
    note: v.note || null,
    isEstimate: v.isEstimate === "1",
    videoScreening: v.videoScreening === "1",
    ...(v.isActive !== undefined ? { isActive: v.isActive === "1" } : {}),
  });
  const draw = () =>
    view(listEl, () => api.schedules(), ({ schedules }) => {
      rows = schedules;
      return schedules.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:220px"><col style="width:112px"><col><col style="width:12%"><col style="width:16%"><col style="width:84px"><col style="width:104px"></colgroup><thead><tr><th>날짜</th><th>종류</th><th>이름</th><th>분야</th><th>장소</th><th>상태</th><th></th></tr></thead><tbody>${schedules.map(
            (s) => html`<tr data-id="${s.id}"><td>${s.startsOn}${s.endsOn && s.endsOn !== s.startsOn ? ` ~ ${s.endsOn}` : ""}${s.applyEndsOn ? html`<br><small class="sub">접수 마감 ${s.applyEndsOn}</small>` : ""}${s.isEstimate || s.videoScreening ? html`<br><small class="sub">${[s.isEstimate ? "작년 기준" : "", s.videoScreening ? "영상 심사" : ""].filter(Boolean).join(" · ")}</small>` : ""}</td><td>${s.kind === "competition" && SCOPE[s.scope] ? `${SCOPE[s.scope]} ` : ""}${SCHEDULE_KIND[s.kind]}</td><td><b>${s.title}</b></td><td>${s.categoryName ?? "전체"}</td><td>${s.place ?? ""}</td><td><span class="chip ${s.isActive ? "g" : ""}">${s.isActive ? "공개" : "숨김"}</span></td><td><button type="button" class="btn s d" data-sdel="${s.id}">지우기</button></td></tr>`,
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
      if (!(await confirmDialog({ title: "일정을 지울까요?", body: "학생이 담아 둔 것도 함께 빠지고 되돌릴 수 없어요. 잠시 내리려면 줄을 눌러 '숨기기'로 바꿔 주세요.", ok: "지우기", danger: true }))) return;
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
      return html`<div class="bar"><span class="cnt">모음 사이트는 쓰지 않고 대회 공식 페이지만 읽어요.</span><button type="button" class="btn s p" id="addSrc" style="margin-left:auto">+ 공식 페이지 추가</button></div>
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
      await busy(di, async () => (await api.dismissCandidate(di.dataset.dismiss), toast("버렸어요"), drawCands()));
    }
  };
}

// ── 운영 기록
