// 문의 · 공지(1:1 문의 · 공지 · 자주 묻는 질문 · 알림 문구) · 리뷰 · 분쟁(리뷰 · 신고된 리뷰 · 학생 신고 · 분쟁) — 어드민 v8.
import { api } from "../api.js";
import { dateText, stampText } from "../dates.js";
import { label, ORDER_STATUS } from "../labels.js";
import { busy, confirmDialog, esc, html, state, toast, view } from "../shared/ui.js";
import { countTabs, fillCounts, link, mask, nameOf, onFilter, onTabs, orderNo, select, tabsHtml } from "./kit.js";
import { noticeList } from "./notices.js";
import { openPanel } from "./panel.js";
import { textsPage } from "./texts.js";

// suggestion = 웹 화면 구석의 「건의하기」로 들어온 것(1:1 문의와 같은 목록, 분류로 걸러 본다)
const INQ_CAT = { order: "주문 · 코멘트", payment: "결제 · 환불", account: "계정", teacher: "선생님", etc: "기타", suggestion: "건의" };
// 자주 묻는 질문의 분류에는 건의가 없다
const FAQ_CAT = Object.entries(INQ_CAT).filter(([k]) => k !== "suggestion");

export async function inquiriesPage(el, { query }) {
  const tab = ["notice", "faq", "texts"].includes(query.tab) ? query.tab : "inq";
  const status = ["open", "answered"].includes(query.status) ? query.status : query.tab === "answered" ? "answered" : "";
  const cat = INQ_CAT[query.cat] ? query.cat : "";
  const find = (query.q ?? "").trim();
  el.innerHTML = String(html`${tabsHtml([["inq", "1:1 문의"], ["notice", "공지"], ["faq", "자주 묻는 질문"], ["texts", "알림 문구"]], tab)}${tab === "inq" ? html`<form class="bar" id="f"><input class="in q" name="q" value="${find}" placeholder="제목 · 보낸 사람 검색" aria-label="제목 · 보낸 사람 검색">${select("status", "상태", [["", "상태 전체"], ["open", "답변 대기"], ["answered", "답변 완료"]], status)}${select("cat", "분류", [["", "분류 전체"], ...Object.entries(INQ_CAT)], cat)}<span class="sp"></span><span class="cnt" id="n"></span></form>` : ""}<div id="list"></div>`);
  // 1:1 문의 개수는 답변을 기다리는 것만
  const recount = () => countTabs(el, { inq: () => api.inquiries("open") }, "inquiries");
  recount();
  if (tab !== "faq") countTabs(el, { faq: () => api.faqs() }, "faqs");
  if (tab !== "notice") countTabs(el, { notice: () => api.notices() }, "notices");
  countTabs(el, { texts: () => api.textAlerts() }, "events");
  onTabs(el, (k) => (location.hash = link("/inquiries", { tab: k === "inq" ? "" : k })));
  const listEl = el.querySelector("#list");
  if (tab === "faq") return faqList(listEl, (n) => fillCounts(el, { faq: n }));
  if (tab === "notice") return noticeList(listEl, (n) => fillCounts(el, { notice: n }));
  if (tab === "texts") return textsPage(listEl);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/inquiries", v)));
  let rows = [];
  const draw = () =>
    view(listEl, () => api.inquiries(status || "all"), ({ inquiries }) => {
      rows = inquiries.filter((q) => (!cat || q.category === cat) && (!find || [q.title, nameOf(q.user)].some((x) => (x ?? "").includes(find))));
      el.querySelector("#n").textContent = `${rows.length}건`;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:108px"><col style="width:120px"><col style="width:120px"><col style="width:18%"><col><col style="width:120px"></colgroup>
            <thead><tr><th>문의 번호</th><th>접수</th><th>분류</th><th>보낸 사람</th><th>제목</th><th>상태</th></tr></thead>
            <tbody>${rows.map((q) => html`<tr data-id="${q.id}"><td class="mono">${orderNo(q.id)}</td><td>${stampText(q.createdAt)}</td><td><span class="chip">${INQ_CAT[q.category] ?? q.category}</span></td><td>${q.user.isExpert ? "선생님" : "학생"} ${q.user.isExpert ? nameOf(q.user) : mask(q.user)}</td><td class="wr">${q.title}</td>
              <td><span class="chip ${q.status === "open" ? "a" : "g"}">${q.status === "open" ? "답변 대기" : "답변 완료"}</span></td></tr>`)}</tbody></table></div>`
        : state.empty("조건에 맞는 문의가 없어요");
    });
  await draw();
  listEl.onclick = (e) => {
    const q = rows.find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (q) openInquiry(q, () => (draw(), recount()));
  };
}

function openInquiry(q, redraw) {
  const p = openPanel();
  p.innerHTML = String(html`<div class="ph"><div><small>1:1 문의 · ${INQ_CAT[q.category] ?? q.category}</small><h2>${q.title}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb"><div class="sec"><h4>문의</h4><dl class="kv"><dt>문의 번호</dt><dd class="mono">${orderNo(q.id)}</dd><dt>보낸 사람</dt><dd>${q.user.id ? html`<a href="#/users?q=${q.user.id}">${nameOf(q.user)}</a>` : nameOf(q.user)} <small>${q.user.isExpert ? "선생님" : "학생"}</small></dd><dt>접수</dt><dd>${dateText(q.createdAt, true)}</dd>
        <dt>상태</dt><dd><span class="chip ${q.status === "open" ? "a" : "g"}">${q.status === "open" ? "답변 대기" : "답변 완료"}</span></dd>${q.orderId ? html`<dt>관련 주문</dt><dd><a href="#/orders?q=${q.orderId}">${orderNo(q.orderId)}</a></dd>` : ""}</dl></div>
      <div class="sec"><h4>내용</h4><div class="quote">${q.body}</div></div><div class="sec"><h4>답변</h4>${q.answer ? html`<div class="quote">${q.answer}</div>` : html`<p class="cnt">아직 답변하지 않았어요</p>`}</div></div>
    <div class="pf"><button type="button" class="btn p" data-ans>${q.answer ? "답변 수정" : "답변 쓰기"}</button></div>`);
  p.querySelector("[data-ans]").addEventListener("click", async (e) => {
    const v = await confirmDialog({
      title: q.title,
      body: esc(q.body).replace(/\n/g, "<br>"),
      fields: [{ key: "answer", label: "답변(보낸 사람에게 그대로 보여요)", type: "textarea", required: true, value: q.answer ?? "" }],
      ok: "답변 보내기",
    });
    if (!v) return;
    await busy(e.target, async () => {
      await api.answerInquiry(q.id, v.answer.trim());
      toast("답변을 보냈어요");
      openInquiry({ ...q, answer: v.answer.trim(), status: "answered" }, redraw);
      redraw();
    });
  });
}

async function faqList(el, onCount) {
  let rows = [];
  const draw = () =>
    view(el, () => api.faqs(), ({ faqs }) => {
      rows = faqs;
      onCount(faqs.length);
      return html`<div class="bar"><span class="cnt">고객센터의 「자주 묻는 질문」에 이 순서대로 보여요 · 노출을 끄면 빠져요</span><span class="sp"></span><button type="button" class="btn p" data-new>+ 질문 추가</button></div>
        ${faqs.length
          ? html`<div class="tw"><table class="t"><colgroup><col style="width:148px"><col style="width:28%"><col><col style="width:80px"><col style="width:150px"></colgroup>
              <thead><tr><th>순서</th><th>질문</th><th>답</th><th class="c">노출</th><th></th></tr></thead>
              <tbody>${faqs.map((f, i) => html`<tr><td><b style="display:inline-block;min-width:20px">${i + 1}</b> <button type="button" class="btn s" data-mv="${i - 1}" data-i="${i}" aria-label="위로"${i ? "" : html` disabled`}>▲</button> <button type="button" class="btn s" data-mv="${i + 1}" data-i="${i}" aria-label="아래로"${i < faqs.length - 1 ? "" : html` disabled`}>▼</button></td>
                <td class="wr"><b>${f.question}</b><br><small>${INQ_CAT[f.category] ?? f.category}</small></td><td class="wr"><small>${f.answer}</small></td>
                <td class="c"><button type="button" class="sw${f.isActive ? " on" : ""}" role="switch" aria-checked="${f.isActive ? "true" : "false"}" data-sw="${f.id}" aria-label="노출"></button></td><td class="num"><button type="button" class="btn s" data-edit="${f.id}">수정</button> <button type="button" class="btn s d" data-del="${f.id}">삭제</button></td></tr>`)}</tbody></table></div>`
          : state.empty("등록한 질문이 없어요")}`;
    });
  await draw();
  const whole = (f) => ({ category: f.category, question: f.question, answer: f.answer, sortOrder: f.sortOrder, isActive: f.isActive });
  el.onclick = async (e) => {
    const mv = e.target.closest("[data-mv]");
    if (mv)
      return busy(mv, async () => {
        // 보이는 순서대로 1부터 다시 매기고, 달라진 것만 저장한다
        const next = [...rows];
        next.splice(Number(mv.dataset.mv), 0, ...next.splice(Number(mv.dataset.i), 1));
        for (const [i, f] of next.entries()) if (f.sortOrder !== i + 1) await api.updateFaq(f.id, { ...whole(f), sortOrder: i + 1 });
        draw();
      });
    const sw = e.target.closest("[data-sw]");
    if (sw)
      return busy(sw, async () => {
        const f = rows.find((r) => r.id === sw.dataset.sw);
        await api.updateFaq(f.id, { ...whole(f), isActive: !f.isActive });
        toast(f.isActive ? "숨겼어요 · 고객센터에서 빠져요" : "다시 보여요");
        draw();
      });
    const del = e.target.closest("[data-del]");
    if (del) {
      // QA L-3: 지우기
      if (!(await confirmDialog({ title: "질문을 지울까요?", body: "고객센터에서 바로 사라지고 되돌릴 수 없어요. 잠시 내리려면 '숨김'으로 바꿔 주세요.", ok: "삭제", danger: true }))) return;
      return busy(del, async () => (await api.deleteFaq(del.dataset.del), toast("지웠어요"), draw()));
    }
    const b = e.target.closest("[data-new],[data-edit]");
    if (!b) return;
    const f = rows.find((r) => r.id === b.dataset.edit);
    const v = await confirmDialog({
      title: f ? "자주 묻는 질문 수정" : "자주 묻는 질문 추가",
      fields: [
        { key: "category", label: "분류", type: "select", options: [...FAQ_CAT, ...(f && !INQ_CAT[f.category] ? [[f.category, f.category]] : [])], value: f?.category ?? "order" },
        { key: "question", label: "질문", required: true, value: f?.question ?? "" },
        { key: "answer", label: "답({{ACCEPT_DAYS}} · {{DELIVER_DAYS}}는 정책의 수락 · 도착 기한 숫자로 바뀌어요)", type: "textarea", required: true, value: f?.answer ?? "" },
        { key: "sortOrder", label: "순서(숫자)", type: "number", value: f?.sortOrder ?? rows.length + 1 },
        { key: "isActive", label: "노출", type: "select", options: [["1", "보임"], ["0", "숨김"]], value: f && !f.isActive ? "0" : "1" },
      ],
      ok: "저장",
    });
    if (!v) return;
    const body = { category: v.category.trim(), question: v.question.trim(), answer: v.answer.trim(), sortOrder: Number(v.sortOrder ?? 0) || 0, isActive: v.isActive === "1" };
    await busy(b, async () => {
      if (f) await api.updateFaq(f.id, body);
      else await api.createFaq(body);
      toast("저장했어요");
      draw();
    });
  };
}

const REP_TABS = [["reviews", "리뷰"], ["reported", "신고된 리뷰"], ["student", "학생 신고"], ["disputes", "분쟁"]];
const TARGET = { expert: "선생님", review: "리뷰", intro_video: "소개 영상", note: "악보", order: "주문", comment: "코멘트", user: "회원", submission: "제출물" };
const REP_STATUS = { open: ["접수", "r"], reviewing: ["확인 중", "a"], resolved: ["조치함", "g"], dismissed: ["기각", ""] };
const OLD = { open: "student", reviewing: "student", resolved: "student", dismissed: "student", reviews: "reviews", hidden: "reviews" };

export async function reportsPage(el, { query }) {
  const tab = REP_TABS.some(([k]) => k === query.tab) ? query.tab : OLD[query.status] ?? "reviews";
  el.innerHTML = String(html`${tabsHtml(REP_TABS, tab)}<div id="body"></div>`);
  onTabs(el, (k) => (location.hash = `#/reports?tab=${k}`));
  countTabs(el, { reviews: () => api.reviews({ hidden: "all" }), reported: () => api.reviews({ hidden: "all", reported: "1" }) }, "reviews");
  const recount = () => countTabs(el, { student: () => api.reports({ group: "active", scope: "student" }), disputes: () => api.reports({ group: "active", scope: "dispute" }) }, "reports");
  recount();
  const body = el.querySelector("#body");
  if (tab === "reviews" || tab === "reported") return reviewList(body, tab, query);
  return reportList(body, tab, query, recount);
}

async function reportList(el, tab, query, recount) {
  const dispute = tab === "disputes";
  const group = ["done", "all"].includes(query.group) ? query.group : "active";
  const target = query.target ?? "";
  const q = (query.q ?? "").trim();
  const hint = dispute ? "주문번호 · 선생님 · 내용 검색" : "선생님 · 내용 검색";
  el.innerHTML = String(html`<form class="bar" id="f"><input type="hidden" name="tab" value="${tab}"><input class="in q" name="q" value="${q}" placeholder="${hint}" aria-label="${hint}">${select("group", "처리", [["active", dispute ? "대기" : "처리 전"], ["done", "처리 완료"], ["all", "전체"]], group)}${dispute ? "" : select("target", "대상", [["", "대상 전체"], ...Object.entries(TARGET).filter(([k]) => k !== "order")], target)}<span class="sp"></span><span class="cnt" id="n"></span></form><div id="list"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/reports", v)));
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.reports({ group, scope: dispute ? "dispute" : "student" }), ({ reports }) => {
      rows = reports.filter((r) => (!target || r.targetType === target) && (!q || [r.reason, r.detail, r.targetName, r.order?.expertName, orderNo(r.targetId)].some((x) => (x ?? "").toLowerCase().includes(q.toLowerCase()))));
      el.querySelector("#n").textContent = `${rows.length}건 · ${dispute ? "분쟁 중에는 정산 보류" : "학생 앱 · 웹에서 접수"}`;
      if (!rows.length) return state.empty(dispute ? "분쟁이 없어요" : "신고가 없어요");
      return dispute
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:108px"><col style="width:120px"><col style="width:108px"><col style="width:90px"><col style="width:120px"><col style="width:16%"><col><col style="width:90px"></colgroup>
            <thead><tr><th>분쟁 번호</th><th>신고일</th><th>주문번호</th><th>학생</th><th>선생님</th><th>사유</th><th>학생 주장</th><th>결정</th></tr></thead>
            <tbody>${rows.map((r) => html`<tr data-id="${r.id}"><td class="mono">${orderNo(r.id)}</td><td>${stampText(r.createdAt)}</td><td class="mono">${orderNo(r.targetId)}</td><td>${mask(r.reporter)}</td><td>${r.order?.expertName ?? "-"}</td><td class="wr"><b>${r.reason}</b></td><td class="wr">${r.detail ?? "—"}</td><td>${repChip(r)}</td></tr>`)}</tbody></table></div>`
        : html`<div class="tw"><table class="t"><colgroup><col style="width:108px"><col style="width:120px"><col style="width:100px"><col style="width:15%"><col style="width:16%"><col><col style="width:96px"><col style="width:90px"></colgroup>
            <thead><tr><th>신고 번호</th><th>접수</th><th>대상</th><th>신고 대상</th><th>사유</th><th>내용</th><th>신고한 학생</th><th>처리</th></tr></thead>
            <tbody>${rows.map((r) => html`<tr data-id="${r.id}"><td class="mono">${orderNo(r.id)}</td><td>${stampText(r.createdAt)}</td><td><span class="chip">${TARGET[r.targetType] ?? r.targetType}</span></td><td class="wr"><b>${r.targetName ?? "—"}</b></td><td class="wr">${r.reason}</td><td class="wr">${r.detail ?? "—"}</td><td>${mask(r.reporter)}</td><td>${repChip(r)}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = (e) => {
    const r = rows.find((x) => x.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (r) openReport(r, dispute, () => (draw(), recount()));
  };
}
const repChip = (r) => html`<span class="chip ${REP_STATUS[r.status]?.[1] ?? ""}">${REP_STATUS[r.status]?.[0] ?? r.status}</span>`;
const targetLink = (r) => (r.targetType === "expert" ? `#/users?tab=experts&q=${r.targetId}` : r.targetType === "user" ? `#/users?q=${r.targetId}` : r.targetType === "order" ? `#/orders?q=${r.targetId}` : r.targetType === "review" ? "#/reports?tab=reported" : null);

/** 신고 · 분쟁 상세: 단계 · 내용 · 처리 */
function openReport(r, dispute, redraw) {
  const p = openPanel();
  const at = { open: 0, reviewing: 1 }[r.status] ?? 2;
  const to = targetLink(r);
  p.innerHTML = String(html`<div class="ph"><div><small>${dispute ? "분쟁" : `학생 신고 · ${TARGET[r.targetType] ?? r.targetType}`}</small><h2><span class="mono">${orderNo(r.id)}</span>${repChip(r)}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb"><div class="steps">${["접수", "확인", "조치"].map((n, i) => html`<span class="${i < at ? "done" : i === at ? "now" : ""}">${i + 1}. ${n}</span>`)}</div>
      <div class="sec"><h4>${dispute ? "분쟁 건" : "신고 건"}</h4><dl class="kv">${dispute
        ? html`<dt>주문</dt><dd><a class="mono" href="${to}">${orderNo(r.targetId)}</a>${r.order ? html` <span class="chip ${label(ORDER_STATUS, r.order.status)[1]}">${label(ORDER_STATUS, r.order.status)[0]}</span>` : ""}</dd><dt>선생님</dt><dd>${r.order?.expertName ?? "-"}</dd><dt>학생</dt><dd>${mask(r.reporter)}</dd>`
        : html`<dt>대상 종류</dt><dd>${TARGET[r.targetType] ?? r.targetType}</dd><dt>신고 대상</dt><dd>${to ? html`<a href="${to}">${r.targetName ?? "열기"}</a>` : r.targetName ?? "—"}</dd><dt>신고한 학생</dt><dd>${mask(r.reporter)} <small>누가 신고했는지는 상대에게 알리지 않음</small></dd>`}
        <dt>${dispute ? "신고일" : "접수"}</dt><dd>${dateText(r.createdAt, true)}</dd><dt>사유</dt><dd>${r.reason}</dd><dt>${dispute ? "결정" : "처리"}</dt><dd>${repChip(r)}</dd></dl></div>
      <div class="sec"><h4>${dispute ? "학생 주장" : "신고 내용"}</h4>${r.detail ? html`<div class="quote pre">${r.detail}</div>` : html`<p class="note keep">적은 내용이 없어요.</p>`}</div>
      ${r.resolutionNote ? html`<div class="sec"><h4>운영자 확인 메모</h4><div class="quote">${r.resolutionNote}</div></div>` : ""}
      <p class="note keep">${dispute ? html`처리하기 전까지 <b>자동 확정과 정산이 멈춰요</b>. 환불이 필요하면 주문을 열어 「강제 취소 · 환불」을 해 주세요.` : html`실제 조치(선생님 자격 해제 · 리뷰 숨김 · 영상 반려)는 <b>신고 대상 화면</b>에서 해요. 이 화면은 처리 단계를 기록해요.`}</p></div>
    <div class="pf">${r.status === "open" ? html`<button type="button" class="btn" data-act="reviewing">확인 시작</button>` : ""}${at < 2 ? html`<button type="button" class="btn p" data-act="resolved">조치 완료</button><button type="button" class="btn d" data-act="dismissed">기각</button>` : ""}${to ? html`<a class="btn" href="${to}">${dispute ? "주문 열기" : "신고 대상 열기"}</a>` : ""}</div>`);
  p.querySelector(".pf").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const name = { reviewing: "확인 시작", resolved: "조치 완료", dismissed: "기각" }[b.dataset.act];
    const v = await confirmDialog({ title: `${dispute ? "분쟁" : "신고"} ${name}`, fields: [{ key: "note", label: "처리 메모(선택, 운영 기록)", type: "textarea" }], ok: name, danger: b.dataset.act === "dismissed" });
    if (!v) return;
    await busy(b, async () => {
      await api.resolveReport(r.id, b.dataset.act, v.note?.trim() || undefined);
      toast("처리했어요");
      openReport({ ...r, status: b.dataset.act, resolutionNote: v.note?.trim() || r.resolutionNote }, dispute, redraw);
      redraw();
    });
  });
}

/** 리뷰 관리(QA L-2): 숨기면 선생님 프로필 · 평균 별점에서 빠진다. 지우지 않고 숨김으로 둔다 */
async function reviewList(el, tab, query) {
  const stars = /^[1-5]$/.test(query.stars ?? "") ? query.stars : "";
  const hidden = ["0", "1"].includes(query.hidden) ? query.hidden : query.status === "hidden" ? "1" : "all";
  const q = (query.q ?? "").trim();
  el.innerHTML = String(html`<form class="bar" id="f"><input type="hidden" name="tab" value="${tab}"><input class="in q" name="q" value="${q}" placeholder="내용 · 선생님 · 학생 검색" aria-label="내용 · 선생님 · 학생 검색">${select("stars", "별점", [["", "별점 전체"], ...["5", "4", "3", "2", "1"].map((n) => [n, `★ ${n}`])], stars)}${select("hidden", "노출", [["all", "노출 전체"], ["0", "공개"], ["1", "숨김"]], hidden)}<span class="sp"></span><span class="cnt" id="n"></span></form><div id="list"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/reports", v)));
  const listEl = el.querySelector("#list");
  let rows = [];
  const draw = () =>
    view(listEl, () => api.reviews({ hidden, ...(stars ? { stars } : {}), ...(tab === "reported" ? { reported: "1" } : {}) }), ({ reviews }) => {
      rows = reviews.filter((r) => !q || [r.body, r.expertName, r.buyerName].some((x) => (x ?? "").includes(q)));
      el.querySelector("#n").textContent = `${rows.length}건 · 확정된 주문만 리뷰 작성 가능 · 리뷰 별점은 학생이 선생님에게 남기는 것`;
      return rows.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:120px"><col style="width:76px"><col style="width:90px"><col style="width:120px"><col><col style="width:90px"><col style="width:80px"></colgroup>
            <thead><tr><th>작성일</th><th>별점</th><th>학생</th><th>선생님</th><th>내용</th><th>신고</th><th>노출</th></tr></thead>
            <tbody>${rows.map((r) => html`<tr data-id="${r.id}"><td>${dateText(r.createdAt)}</td><td>★ ${r.stars}</td><td>${mask({ displayName: r.buyerName, id: "" })}</td><td>${r.expertName ?? "-"}</td><td class="wr">${r.body || r.tags?.join(", ") || "—"}</td><td>${r.reported ? html`<span class="chip r">신고됨</span>` : "—"}</td><td>${hideChip(r)}</td></tr>`)}</tbody></table></div>`
        : state.empty("조건에 맞는 리뷰가 없어요");
    });
  await draw();
  listEl.onclick = (e) => {
    const r = rows.find((x) => x.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (r) openReview(r, draw);
  };
}
const hideChip = (r) => html`<span class="chip ${r.isHidden ? "" : "g"}">${r.isHidden ? "숨김" : "공개"}</span>`;

function openReview(r, redraw) {
  const p = openPanel();
  p.innerHTML = String(html`<div class="ph"><div><small>리뷰</small><h2>★ ${r.stars} · ${r.expertName ?? "-"} 선생님</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb"><div class="sec"><h4>리뷰</h4><dl class="kv"><dt>별점</dt><dd>★ ${r.stars} <small>학생이 선생님에게 남긴 리뷰 별점</small></dd><dt>학생</dt><dd>${mask({ displayName: r.buyerName, id: "" })}</dd><dt>선생님</dt><dd><a href="#/users?tab=experts&q=${r.expertId}">${r.expertName ?? "-"}</a></dd>
        ${r.orderId ? html`<dt>주문</dt><dd><a class="mono" href="#/orders?q=${r.orderId}">${orderNo(r.orderId)}</a></dd>` : ""}<dt>작성일</dt><dd>${dateText(r.createdAt)}</dd><dt>노출</dt><dd>${hideChip(r)}</dd>${r.reported ? html`<dt>신고</dt><dd><span class="chip r">신고됨</span> <a href="#/reports?tab=student&target=review">신고 내용 보기</a></dd>` : ""}</dl></div>
      <div class="sec"><h4>내용</h4>${r.tags?.length ? html`<p class="cnt" style="margin-bottom:6px">${r.tags.join(" · ")}</p>` : ""}<div class="quote">${r.body || "적은 글이 없어요"}</div></div></div>
    <div class="pf"><button type="button" class="btn ${r.isHidden ? "p" : "d"}" data-hide>${r.isHidden ? "다시 노출" : "숨김"}</button></div>`);
  p.querySelector("[data-hide]").addEventListener("click", async (e) => {
    const b = e.currentTarget;
    if (!r.isHidden && !(await confirmDialog({ title: "리뷰를 숨길까요?", body: "선생님 프로필과 평균 별점에서 빠져요. 언제든 다시 보이게 할 수 있어요.", ok: "숨기기", danger: true }))) return;
    await busy(b, async () => {
      await api.setReviewHidden(r.id, !r.isHidden);
      toast(r.isHidden ? "다시 보이게 했어요" : "숨겼어요");
      openReview({ ...r, isHidden: !r.isHidden }, redraw);
      redraw();
    });
  });
}
