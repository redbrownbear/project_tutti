// 운영 메뉴(어드민 v8) — 경력 서류 · 소개 영상 확인 · 통계 · 파일.
import { api } from "../api.js";
import { dateText } from "../dates.js";
import { PROVIDER } from "../labels.js";
import { busy, bytesText, confirmDialog, esc, html, msText, raw, state, toast, view } from "../shared/ui.js";
import { careerEdits } from "./careerEdits.js";
import { openDocument } from "./experts.js";
import { fillCounts, krw, link, mask, maxText, mini, onFilter, onTabs, orderNo, reasonFields, reasonText, select, tabsHtml } from "./kit.js";
import { openOrder } from "./orders.js";
import { closePanel, openPanel } from "./panel.js";

const won = (n) => `${Number(n ?? 0).toLocaleString("ko-KR")}원`;
/** 파일 용도(지우지 못한 파일) */
const PURPOSE = { submission: "학생이 올린 자료", voice_feedback: "선생님 한마디", feedback_page: "코멘트 노트", note_page: "악보마켓 원본", note_preview: "악보마켓 맛보기", note_pdf: "악보마켓 PDF", verification: "증빙 서류", lesson_material: "레슨 자료", profile: "프로필 사진" };

// ── 경력 서류 · 소개 영상 확인
const DOC_KIND = { education: "학력", employment: "재직 · 출강", award: "입상 · 출연", other: "기타" };
const youtubeId = (url) => /(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{6,})/.exec(url ?? "")?.[1];

export const credentialsPage = (el, ctx) => reviewList(el, ctx, "docs");
export const videosPage = (el, ctx) => (ctx.query.tab === "docs" ? location.replace("#/documents") : reviewList(el, ctx, "media"));
const REVIEW_TABS = { docs: [["pending", "확인 대기"], ["verified", "확인함"], ["rejected", "반려"]], media: [["pending", "검수 대기"], ["approved", "공개 중"], ["hidden", "숨김"], ["rejected", "반려"]] };
const REVIEW_CHIP = { pending: "a", verified: "g", approved: "g", hidden: "k", rejected: "r" };
const VIDEO_REJECT = ["본인 영상이 아님", "분야와 맞지 않음", "서비스 밖 연락처 · 다른 사이트 홍보", "제3자(제자 · 미성년자) 동의 확인 필요", "저작권 문제(방송 · 음반 영상)", "화질 · 음질 불량"];
const VIDEO_HIDE = ["신고 확인", "서비스 밖 연락처 · 다른 사이트 홍보", "제3자 동의 확인 필요", "저작권 문제", "기타"];

async function reviewList(el, { query }, tab) {
  const docs = tab === "docs";
  const tabs = REVIEW_TABS[tab];
  const status = tabs.some(([k]) => k === query.status) ? query.status : "pending";
  const q = query.q ?? "";
  const path = docs ? "/documents" : "/videos";
  const hint = docs ? "서류 이름 · 선생님 검색" : "제목 · 선생님 검색";
  el.innerHTML = String(html`${tabsHtml(tabs, status)}<form class="bar" id="f"><input type="hidden" name="status" value="${status}"><input class="in q" name="q" value="${q}" placeholder="${hint}" aria-label="${hint}"><span class="sp"></span><span class="cnt" id="n"></span></form>
    <p class="note">${docs
      ? html`<b>확인할 것</b> 이름 · 학교 · 학위 · 발급 번호가 신청서와 같은지. 확인하면 선생님 프로필에 「경력 확인됨」이 붙어요.`
      : html`<b>확인할 것</b> 본인 영상인지 · 분야와 맞는지 · 서비스 밖 연락처나 다른 사이트 홍보가 없는지 · 제3자(제자 · 미성년자)가 나오는지 · 방송 · 음반 영상이 아닌지.`}</p>${docs && status === "pending" ? raw('<div id="edits"></div>') : ""}<div id="list"></div>`);
  if (el.querySelector("#edits")) careerEdits(el.querySelector("#edits"));
  onTabs(el, (k) => (location.hash = link(path, { status: k, q })));
  onFilter(el.querySelector("#f"), (v) => (location.hash = link(path, v)));
  const listEl = el.querySelector("#list");
  let rows = [];
  let all = [];
  const chip = (s) => html`<span class="chip ${REVIEW_CHIP[s] ?? ""}">${tabs.find(([k]) => k === s)?.[1] ?? s}</span>`;
  const draw = () =>
    view(listEl, () => Promise.all(tabs.map(([k]) => (docs ? api.expertDocuments(k) : api.introVideos(k)))), (res) => {
      // 노출을 중지한 영상은 상태를 「숨김」으로 본다
      const lists = res.map((r) => (docs ? r.documents : r.media.map((m) => (m.hiddenAt ? { ...m, status: "hidden", reviewNote: m.hiddenReason } : m))));
      all = lists.flat();
      fillCounts(el, Object.fromEntries(tabs.map(([k], i) => [k, lists[i].length])));
      rows = lists[tabs.findIndex(([k]) => k === status)].filter((x) => !q || [x.title, x.expertName].some((t) => (t ?? "").includes(q)));
      el.querySelector("#n").textContent = `${rows.length}개`;
      if (!rows.length) return state.empty("해당하는 항목이 없어요");
      return docs
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:15%"><col style="width:110px"><col><col style="width:110px"><col style="width:100px"><col style="width:240px"></colgroup><thead><tr><th>선생님</th><th>종류</th><th>서류</th><th>올린 날</th><th>상태</th><th></th></tr></thead><tbody>${rows.map(
            (d) => html`<tr><td><b>${d.expertName ?? "(이름 없음)"}</b></td><td>${DOC_KIND[d.kind] ?? d.kind}</td><td class="wr">${d.title}${d.reviewNote ? html` <small>사유: ${d.reviewNote}</small>` : ""}</td><td>${dateText(d.createdAt)}</td><td>${chip(d.status)}</td>
              <td class="num"><button type="button" class="btn s" data-file="${d.id}" data-title="${d.title}">열어 보기</button>${status === "pending" ? html` <button type="button" class="btn s p" data-ok="${d.id}">확인</button> <button type="button" class="btn s d" data-no="${d.id}">반려</button>` : ""}</td></tr>`,
          )}</tbody></table></div>`
        : html`<div class="tw"><table class="t"><colgroup><col style="width:90px"><col style="width:20%"><col style="width:110px"><col><col style="width:120px"><col style="width:110px"></colgroup><thead><tr><th>미리 보기</th><th>선생님</th><th>방식</th><th>제목</th><th>등록일</th><th>상태</th></tr></thead><tbody>${rows.map(
            (m) => html`<tr data-id="${m.id}"><td><span class="th yt">▶</span></td><td><b>${m.expertName ?? "(이름 없음)"}</b></td><td><span class="chip r">유튜브</span></td><td class="wr">${m.title ?? "제목 없음"}${m.reviewNote ? html`<br><small>사유: ${m.reviewNote}</small>` : ""}</td><td>${dateText(m.createdAt)}</td><td>${chip(m.status)}</td></tr>`,
          )}</tbody></table></div>`;
    });
  await draw();
  const reject = (b, id) => rejectReview(b, id, docs, draw);
  listEl.onclick = async (e) => {
    const f = e.target.closest("[data-file]");
    const ok = e.target.closest("[data-ok]");
    const no = e.target.closest("[data-no]");
    if (f) return openDocument(f, f.dataset.file, f.dataset.title);
    if (ok)
      return busy(ok, async () => {
        await api.verifyDocument(ok.dataset.ok);
        toast("확인했어요. 선생님 프로필에 '경력 확인됨'이 붙어요");
        draw();
      });
    if (no) return reject(no, no.dataset.no);
    const m = rows.find((x) => x.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (m) openVideo(m, all.filter((x) => x.expertId === m.expertId), chip, draw);
  };
}

async function rejectReview(b, id, docs, redraw) {
  const v = await confirmDialog({
    title: docs ? "서류 반려" : "소개 영상 반려",
    body: docs ? "사유는 선생님에게 알림으로 가요." : "사유는 선생님에게 알림으로 가요. 고쳐서 다시 요청할 수 있어요.",
    fields: docs ? [{ key: "reason", label: "사유", type: "textarea", required: true }] : reasonFields(VIDEO_REJECT, { label: "사유 선택", note: "글", required: true, placeholder: "선생님에게 보이는 글입니다" }),
    ok: "반려",
    danger: true,
    validate: docs ? null : maxText(500),
  });
  if (!v) return;
  await busy(b, async () => {
    await (docs ? api.rejectDocument(id, v.reason) : api.rejectVideo(id, reasonText(v)));
    toast("반려했어요");
    closePanel();
    redraw();
  });
}

/** 소개 영상 상세: 재생 · 영상 정보 · 이 선생님의 다른 영상 */
function openVideo(m, mine, chip, redraw) {
  const p = openPanel();
  const id = youtubeId(m.url);
  p.innerHTML = String(html`<div class="ph"><div><small>소개 영상 · 유튜브</small><h2>${m.title ?? "제목 없음"}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb">
      ${id ? html`<div class="sec"><div style="position:relative;aspect-ratio:16/9;background:#000;border-radius:12px;overflow:hidden"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${m.title ?? "소개 영상"}" allowfullscreen style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div></div>` : ""}
      <div class="sec"><h4>영상 정보</h4><dl class="kv"><dt>제목</dt><dd>${m.title ?? "제목 없음"}</dd><dt>선생님</dt><dd><a href="#/users?tab=experts&q=${m.expertId}">${m.expertName ?? "(이름 없음)"}</a></dd><dt>방식</dt><dd>유튜브 링크</dd><dt>유튜브 원본 주소</dt><dd><a href="${m.url}" target="_blank" rel="noopener">${m.url}</a></dd>
        <dt>상태</dt><dd>${chip(m.status)}${m.reviewNote ? html` <small>${m.reviewNote}</small>` : ""}</dd><dt>등록일</dt><dd>${dateText(m.createdAt)}</dd></dl></div>
      <div class="sec"><h4>이 선생님의 영상</h4>${mini(["제목", "등록일", "상태"], mine.map((x) => html`<tr><td>${x.title ?? "제목 없음"}</td><td>${dateText(x.createdAt)}</td><td>${chip(x.status)}</td></tr>`))}</div>
      <div class="sec"><h4>선생님 프로필에서 보이는 모습</h4><p class="note keep">${m.status === "approved" ? "프로필의 소개 영상에 보이고 있어요." : `지금은 학생에게 보이지 않아요(${{ pending: "검수 대기", hidden: "노출 중지" }[m.status] ?? "반려"}).`}</p></div>
    </div>
    <div class="pf">${m.status === "pending" ? html`<button type="button" class="btn p" data-ok>승인</button><button type="button" class="btn d" data-no>반려</button>` : m.status === "approved" ? html`<button type="button" class="btn d" data-hide>노출 중지</button>` : m.status === "hidden" ? html`<button type="button" class="btn p" data-show>다시 공개</button>` : ""}</div>`);
  p.querySelector(".pf").addEventListener("click", async (e) => {
    const hide = e.target.closest("[data-hide]");
    const show = e.target.closest("[data-show]");
    if (show) return busy(show, async () => (await api.showVideo(m.id), toast("다시 공개했어요"), closePanel(), redraw()));
    if (hide) {
      const v = await confirmDialog({ title: "노출 중지", body: `"${esc(m.title ?? "제목 없음")}" 영상이 학생에게 보이지 않게 돼요. 사유는 선생님에게 알림으로 가요.`, fields: reasonFields(VIDEO_HIDE, { note: "" }), ok: "노출 중지", danger: true });
      if (v) await busy(hide, async () => (await api.hideVideo(m.id, v.why), toast("노출을 중지했어요"), closePanel(), redraw()));
      return;
    }
    const ok = e.target.closest("[data-ok]");
    const no = e.target.closest("[data-no]");
    if (ok) busy(ok, async () => (await api.approveVideo(m.id), toast("공개했어요"), closePanel(), redraw()));
    if (no) rejectReview(no, m.id, false, redraw);
  });
}

// ── 통계
const kst = (t = Date.now()) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10);
function ranges() {
  const [y, m] = kst().split("-").map(Number);
  const day = (yy, mm, d) => new Date(Date.UTC(yy, mm - 1, d)).toISOString().slice(0, 10);
  return [["month", "이번 달", day(y, m, 1), kst()], ["last", "지난달", day(y, m - 1, 1), day(y, m, 0)], ["three", "최근 3개월", day(y, m - 2, 1), kst()]];
}
export async function statsPage(el, { query }) {
  const R = ranges();
  const from = query.from ?? R[0][2];
  const to = query.to ?? R[0][3];
  const cur = R.find((r) => r[2] === from && r[3] === to)?.[0] ?? "pick";
  const md = (d) => d.slice(5).replace("-", ".");
  const pick = query.pick === "1" || cur === "pick";
  el.innerHTML = String(html`<div class="bar">${select("range", "기간", [...R.map(([k, n, a, b]) => [k, `${n} (${md(a)}~${md(b)})`]), ["pick", "직접 고르기"]], pick ? "pick" : cur)}
      ${pick ? html`<input class="in" type="date" id="from" aria-label="시작일" value="${from}"> ~ <input class="in" type="date" id="to" aria-label="끝나는 날" value="${to}"><button type="button" class="btn" id="go">보기</button>` : ""}<span class="sp"></span><button type="button" class="btn" id="csv" disabled>내려받기 (CSV)</button></div><div id="body"></div>`);
  const go = (f, t) => (location.hash = `#/stats?from=${f}&to=${t}`);
  el.querySelector("[name=range]").addEventListener("change", (e) => {
    const r = R.find((x) => x[0] === e.target.value);
    if (r) go(r[2], r[3]);
    else location.hash = link("/stats", { from, to, pick: "1" });
  });
  el.querySelector("#go")?.addEventListener("click", () => {
    const f = el.querySelector("#from").value;
    const t = el.querySelector("#to").value;
    if (!f || !t) return toast("시작일과 끝나는 날을 골라 주세요.");
    if (f > t) return toast("시작일이 끝나는 날보다 늦어요."); // QA L-19
    go(f, t);
  });
  const pct = (v) => (v == null ? "—" : html`${Math.round(v * 1000) / 10}<small>%</small>`);
  const data = await view(el.querySelector("#body"), () => Promise.all([api.statsSummary({ from, to }), api.stats({ from, to })]), ([s, { days }]) => {
    const max = Math.max(1, ...days.map((d) => d.paidKrw));
    const kpi = (n, v, hint) => html`<div class="stat"><span>${n}</span><b>${v}</b><i>${hint}</i></div>`;
    const bars = (list, name, unit) => {
      const top = Math.max(1, ...list.map((x) => x.count));
      return list.length ? list.map((x) => html`<div class="hb"><span>${name(x)}</span><u><i style="width:${Math.round((x.count / top) * 100)}%"></i></u><em>${x.count}${unit}</em></div>`) : html`<span class="cnt">이 기간에는 없어요</span>`;
    };
    return html`<div class="g3">${kpi("매출액", krw(s.netSalesKrw), "결제 승인액 − 환불액")}${kpi("수수료", krw(s.feeKrw), "정산 확정된 주문 기준")}${kpi("평균 회신일", s.avgReplyDays == null ? "—" : html`${s.avgReplyDays}<small>일</small>`, "수락 → 도착")}
      ${kpi("기한 초과율", pct(s.expiredRate), `기한 초과 ${s.expired} ÷ 접수 ${s.received}건`)}${kpi("재신청률", pct(s.reorderRate), "확정 뒤 60일 안에 다시 신청")}${kpi("신규 가입", html`${days.reduce((a, d) => a + d.signups, 0)}<small>명</small>`, "새 회원")}</div>
      <div class="g2"><div class="card"><h3>분야별 신청</h3><div>${bars(s.byCategory, (x) => x.name, "건")}</div></div><div class="card"><h3>가입 방법별 새 회원</h3><div>${bars(s.byProvider, (x) => PROVIDER[x.provider] ?? x.provider, "명")}</div></div></div>
      <div class="card"><h3>날짜별</h3><div class="tw" style="border:0"><table class="t"><colgroup><col style="width:120px"><col style="width:80px"><col style="width:80px"><col><col style="width:120px"><col style="width:80px"></colgroup><thead><tr><th>날짜</th><th class="num">주문</th><th class="num">확정</th><th>결제</th><th class="num">환불</th><th class="num">가입</th></tr></thead><tbody>${[...days].reverse().map(
        (d) => html`<tr><td>${d.day}</td><td class="num">${d.orders}</td><td class="num">${d.completed}</td><td><span style="display:inline-block;height:8px;background:var(--au);width:${Math.round((d.paidKrw / max) * 140)}px;vertical-align:middle"></span> ${won(d.paidKrw)}</td><td class="num">${won(d.refundedKrw)}</td><td class="num">${d.signups}</td></tr>`,
      )}</tbody></table></div></div>`;
  });
  const csv = el.querySelector("#csv");
  if (!data || !csv) return;
  csv.disabled = false;
  csv.addEventListener("click", () => {
    const text = `\uFEFF${[["날짜", "주문", "확정", "결제(원)", "환불(원)", "가입"], ...data[1].days.map((d) => [d.day, d.orders, d.completed, d.paidKrw, d.refundedKrw, d.signups])].map((r) => r.join(",")).join("\r\n")}`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.download = `통계_${from}_${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

// ── 파일
const FILE = { video: "영상", audio: "음성", score: "악보", comment: "코멘트 노트", market: "악보마켓", other: "그 밖(사진 · 서류)" };
export async function filesPage(el, { query }) {
  const tab = ["expired", "failed"].includes(query.tab) ? query.tab : "all";
  const kind = FILE[query.kind] && query.kind !== "other" ? query.kind : "";
  const q = (query.q ?? "").trim();
  el.innerHTML = String(html`<div class="g4" id="use"></div>${tabsHtml([["all", "전체 파일"], ["expired", "보관 기한 지남"], ["failed", "지우지 못한 파일"]], tab)}
    ${tab === "failed" ? "" : html`<form class="bar" id="f"><input class="in q" name="q" value="${q}" placeholder="파일 번호 · 주문번호 검색" aria-label="파일 번호 · 주문번호 검색">${select("kind", "종류", [["", "종류 전체"], ...Object.entries(FILE).filter(([k]) => k !== "other")], kind)}<span class="sp"></span><span class="cnt" id="n"></span></form>`}<div id="list"></div>`);
  const go = (n) => (location.hash = link("/files", { tab: tab === "all" ? "" : tab, kind, ...n }));
  onTabs(el, (k) => (location.hash = link("/files", { tab: k === "all" ? "" : k })));
  const listEl = el.querySelector("#list");
  const useEl = el.querySelector("#use");
  // 위 네 칸: 전체 · 영상 · 음성 · 악보(코멘트 노트 · 악보마켓 포함)
  const drawUse = (usage, expired) => {
    const sum = (kinds, k) => usage.filter((u) => !kinds || kinds.includes(u.kind)).reduce((a, u) => a + u[k], 0);
    const size = (b) => html`${raw((b ? bytesText(b) : "0KB").replace(/\s*([A-Za-z]+)$/, "<small>$1</small>"))}`;
    const box = (n, kinds, hint) => html`<div class="stat"><span>${n}</span><b>${size(sum(kinds, "bytes"))}</b><i>${sum(kinds, "count").toLocaleString("ko-KR")}개${hint ? ` · ${hint}` : ""}</i></div>`;
    useEl.innerHTML = String(html`${box("전체 사용량", null, "")}${box("영상", ["video"], "학생 영상")}${box("음성", ["audio"], "학생 녹음 · 한마디")}${box("악보", ["score", "comment", "market"], "학생 원본 · 코멘트 노트 · 악보마켓")}`);
    fillCounts(el, { all: sum(null, "count"), expired });
  };
  api.mediaFailures().then((r) => fillCounts(el, { failed: r.files.length }), () => {});
  if (tab === "failed") {
    api.media().then((r) => drawUse(r.usage, r.expired), () => {});
    const draw = () =>
      view(listEl, () => api.mediaFailures(), ({ files }) =>
        files.length
          ? html`<div class="bar"><span class="cnt">저장소에서 지우지 못한 파일 ${files.length}개. 「다시 시도」를 누르면 다음 정리 작업 때 다시 지워요.</span></div>
            <div class="tw"><table class="t"><thead><tr><th>파일</th><th>용도</th><th>주인</th><th>만료</th><th>시도</th><th>마지막 오류</th><th></th></tr></thead><tbody>${files.map(
              (f) => html`<tr><td class="wr">${f.storagePath}</td><td>${PURPOSE[f.purpose] ?? f.purpose}</td><td>${f.owner ?? ""}</td><td>${dateText(f.expiresAt)}</td><td>${f.attempts}</td><td class="wr">${f.lastError ?? ""}</td><td><button type="button" class="btn s" data-redel="${f.id}">다시 시도</button></td></tr>`,
            )}</tbody></table></div>`
          : state.empty("지우지 못한 파일이 없어요"),
      );
    await draw();
    listEl.onclick = (e) => {
      const b = e.target.closest("[data-redel]");
      if (b) busy(b, async () => (await api.retryMediaDelete(b.dataset.redel), toast("다음 정리 작업 때 다시 지워요"), draw()));
    };
    return;
  }
  onFilter(el.querySelector("#f"), go);
  let files = [];
  let next = 0;
  const more = async () => {
    const r = await api.media({ ...(kind ? { kind } : {}), ...(tab === "expired" ? { expired: "1" } : {}), ...(q ? { q } : {}), ...(next ? { offset: next } : {}) });
    files = files.concat(r.files);
    next = r.nextOffset;
    drawUse(r.usage, r.expired);
    el.querySelector("#n").textContent = `${files.length}개${next ? " 넘게" : ""} · 보관 기한이 지나면 정리 작업이 지워요`;
  };
  const body = () =>
    files.length
      ? html`<div class="tw"><table class="t"><colgroup><col style="width:110px"><col style="width:130px"><col style="width:120px"><col><col style="width:90px"><col style="width:100px"><col style="width:120px"><col style="width:120px"><col style="width:140px"></colgroup><thead><tr><th>파일 번호</th><th>종류</th><th>주문번호</th><th>올린 사람</th><th class="num">길이</th><th class="num">크기</th><th>올린 날</th><th>보관 기한</th><th>상태</th></tr></thead><tbody>${files.map(
          (f) => html`<tr${f.orderId ? html` data-id="${f.orderId}"` : ""}><td class="mono">${orderNo(f.id)}</td><td><span class="chip${f.kind === "video" ? " k" : ""}">${FILE[f.kind] ?? f.kind}</span></td><td class="mono">${f.orderId ? orderNo(f.orderId) : "—"}</td><td>${f.byExpert ? html`선생님 <small>${f.ownerName ?? ""}</small>` : html`학생 <small>${f.ownerName ? mask({ displayName: f.ownerName }) : ""}</small>`}</td><td class="num">${f.durationMs ? msText(f.durationMs) : "—"}</td><td class="num">${bytesText(f.bytes)}</td><td>${dateText(f.createdAt)}</td><td>${f.expiresAt ? dateText(f.expiresAt) : "정하지 않음"}</td><td><span class="chip ${f.past ? "r" : f.status === "uploaded" ? "g" : ""}">${f.past ? "보관 기한 지남" : { uploaded: "보관 중", pending: "올리는 중", delete_failed: "지우지 못함" }[f.status] ?? f.status}</span></td></tr>`,
        )}</tbody></table></div>${next ? html`<div class="bar" style="justify-content:center;margin-top:12px"><button type="button" class="btn" data-more>더 보기</button></div>` : ""}`
      : state.empty(q ? "찾는 번호의 파일이 없어요" : tab === "expired" ? "보관 기한이 지난 파일이 없어요" : "파일이 없어요");
  await view(listEl, more, body);
  listEl.onclick = (e) => {
    const m = e.target.closest("[data-more]");
    if (m) return busy(m, async () => (await more(), (listEl.innerHTML = String(body()))));
    const tr = e.target.closest("tr[data-id]");
    if (tr) openOrder(tr.dataset.id);
  };
}
