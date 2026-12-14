// 운영 메뉴 — 대시보드 · 경력 서류/소개 영상 확인 · 통계 · 운영 기록 · 파일 삭제 실패. 분야 · 학교는 catalog.js, 일정은 schedules.js.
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
