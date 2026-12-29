// 문의 · 공지(1:1 문의 · 자주 묻는 질문) · 리뷰 · 분쟁(리뷰 · 신고된 리뷰 · 학생 신고 · 분쟁) — 어드민 v8.
import { api } from "../api.js";
import { label, ORDER_STATUS } from "../labels.js";
import { busy, confirmDialog, dateText, esc, html, raw, state, toast, view } from "../shared/ui.js";
import { link, mask, nameOf, onFilter, onTabs, orderNo, select, tabsHtml } from "./kit.js";
import { openPanel } from "./panel.js";

// suggestion = 웹 화면 구석의 「건의하기」로 들어온 것(1:1 문의와 같은 목록, 분류로 걸러 본다)
const INQ_CAT = { order: "주문 · 코멘트", payment: "결제 · 환불", account: "계정", teacher: "선생님", etc: "기타", suggestion: "건의" };
// 자주 묻는 질문의 분류에는 건의가 없다
const FAQ_CAT = Object.entries(INQ_CAT).filter(([k]) => k !== "suggestion");

export async function inquiriesPage(el, { query }) {
  const tab = query.tab === "faq" ? "faq" : "inq";
  const status = ["open", "answered"].includes(query.status) ? query.status : query.tab === "answered" ? "answered" : "";
  const cat = INQ_CAT[query.cat] ? query.cat : "";
  el.innerHTML = String(html`${tabsHtml([["inq", "1:1 문의"], ["faq", "자주 묻는 질문"]], tab)}${tab === "inq" ? html`<form class="bar" id="f">${select("status", "상태", [["", "상태 전체"], ["open", "답변 대기"], ["answered", "답변 완료"]], status)}${select("cat", "분류", [["", "분류 전체"], ...Object.entries(INQ_CAT)], cat)}</form>` : ""}<div id="list"></div>`);
  onTabs(el, (k) => (location.hash = k === "faq" ? "#/inquiries?tab=faq" : "#/inquiries"));
  const listEl = el.querySelector("#list");
  if (tab === "faq") return faqList(listEl);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/inquiries", v)));
  let rows = [];
  const draw = () =>
    view(listEl, () => api.inquiries(status || "all"), ({ inquiries }) => {
      rows = inquiries.filter((q) => !cat || q.category === cat);
      return rows.length
        ? html`<div class="bar"><span class="cnt">${rows.length}건</span></div><div class="tw"><table class="t"><colgroup><col style="width:140px"><col style="width:120px"><col style="width:20%"><col><col style="width:100px"></colgroup>
            <thead><tr><th>접수</th><th>분류</th><th>보낸 사람</th><th>제목</th><th>상태</th></tr></thead>
            <tbody>${rows.map((q) => html`<tr data-id="${q.id}"><td>${dateText(q.createdAt, true)}</td><td><span class="chip">${INQ_CAT[q.category] ?? q.category}</span></td><td>${q.user.isExpert ? "선생님" : "학생"} ${q.user.isExpert ? nameOf(q.user) : mask(q.user)}</td><td class="wr"><b>${q.title}</b></td>
              <td><span class="chip ${q.status === "open" ? "a" : "g"}">${q.status === "open" ? "답변 대기" : "답변 완료"}</span></td></tr>`)}</tbody></table></div>`
        : state.empty("조건에 맞는 문의가 없어요");
    });
  await draw();
  listEl.onclick = (e) => {
    const q = rows.find((r) => r.id === e.target.closest("tr[data-id]")?.dataset.id);
    if (q) openInquiry(q, draw);
  };
}

function openInquiry(q, redraw) {
  const p = openPanel();
  p.innerHTML = String(html`<div class="ph"><div><small>1:1 문의 · ${INQ_CAT[q.category] ?? q.category}</small><h2>${q.title}</h2></div><button type="button" class="x" aria-label="닫기">✕</button></div>
    <div class="pb"><div class="sec"><h4>문의</h4><dl class="kv"><dt>보낸 사람</dt><dd>${q.user.id ? html`<a href="#/users?q=${q.user.id}">${nameOf(q.user)}</a>` : nameOf(q.user)} <small>${q.user.isExpert ? "선생님" : "학생"}</small></dd><dt>접수</dt><dd>${dateText(q.createdAt, true)}</dd>
        <dt>상태</dt><dd><span class="chip ${q.status === "open" ? "a" : "g"}">${q.status === "open" ? "답변 대기" : "답변 완료"}</span></dd>${q.orderId ? html`<dt>관련 주문</dt><dd><a href="#/orders?q=${q.orderId}">${orderNo(q.orderId)}</a></dd>` : ""}</dl></div>
      <div class="sec"><h4>내용</h4><div class="quote">${q.body}</div></div><div class="sec"><h4>답변</h4>${q.answer ? html`<div class="quote">${q.answer}</div>` : html`<p class="cnt">아직 답변하지 않았어요</p>`}</div></div>
    <div class="pf"><button type="button" class="btn p" data-ans>${q.answer ? "답변 고치기" : "답변 쓰기"}</button></div>`);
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

async function faqList(el) {
  let rows = [];
  const draw = () =>
    view(el, () => api.faqs(), ({ faqs }) => {
      rows = faqs;
      return html`<div class="bar"><span class="cnt">웹 고객센터에 보이는 순서대로예요(숫자가 작을수록 위). {{ }}로 적힌 자리에는 정책의 기한 숫자가 들어가요.</span><span class="sp"></span><button type="button" class="btn p" data-new>+ 질문 추가</button></div>
        ${faqs.length
          ? html`<div class="tw"><table class="t"><colgroup><col style="width:64px"><col style="width:120px"><col><col style="width:80px"><col style="width:150px"></colgroup>
              <thead><tr><th>순서</th><th>분류</th><th>질문 · 답</th><th>노출</th><th></th></tr></thead>
              <tbody>${faqs.map((f) => html`<tr><td>${f.sortOrder}</td><td><span class="chip">${INQ_CAT[f.category] ?? f.category}</span></td><td class="wr"><b>${f.question}</b><br><small>${f.answer}</small></td>
                <td>${f.isActive ? html`<span class="chip g">보임</span>` : html`<span class="chip">숨김</span>`}</td><td class="num"><button type="button" class="btn s" data-edit="${f.id}">고치기</button> <button type="button" class="btn s d" data-del="${f.id}">지우기</button></td></tr>`)}</tbody></table></div>`
          : state.empty("등록한 질문이 없어요")}`;
    });
  await draw();
  el.onclick = async (e) => {
    const del = e.target.closest("[data-del]");
    if (del) {
      // QA L-3: 지우기
      if (!(await confirmDialog({ title: "질문을 지울까요?", body: "고객센터에서 바로 사라지고 되돌릴 수 없어요. 잠시 내리려면 '숨김'으로 바꿔 주세요.", ok: "지우기", danger: true }))) return;
      return busy(del, async () => (await api.deleteFaq(del.dataset.del), toast("지웠어요"), draw()));
    }
    const b = e.target.closest("[data-new],[data-edit]");
    if (!b) return;
    const f = rows.find((r) => r.id === b.dataset.edit);
    const v = await confirmDialog({
      title: f ? "질문 고치기" : "질문 추가",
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
  const body = el.querySelector("#body");
  if (tab === "reviews" || tab === "reported") return reviewList(body, tab, query);
  return reportList(body, tab, query);
}

async function reportList(el, tab, query) {
  const dispute = tab === "disputes";
  const group = ["done", "all"].includes(query.group) ? query.group : "active";
  const target = query.target ?? "";
  el.innerHTML = String(html`<form class="bar" id="f"><input type="hidden" name="tab" value="${tab}">${select("group", "처리", [["active", "처리 전"], ["done", "처리 완료"], ["all", "처리 전체"]], group)}${dispute ? "" : select("target", "대상", [["", "대상 전체"], ...Object.entries(TARGET).filter(([k]) => k !== "order")], target)}</form>
    <p class="note">${dispute
      ? "도착한 코멘트에 문제가 있다고 신고한 주문이에요. 그동안 자동 확정과 정산이 멈추고, 신고를 처리한 뒤에도 학생이 직접 확인해야 정산돼요. 환불이 필요하면 주문번호를 눌러 「강제 취소 · 환불」을 해 주세요."
      : "처리 순서는 접수 → 확인 → 조치예요. 신고 사유에 해당하지 않으면 기각해요. 누가 신고했는지는 상대에게 알리지 않아요."}</p><div id="list"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/reports", v)));
  const listEl = el.querySelector("#list");
  const linkOf = (r) => (r.targetType === "expert" ? `#/users?tab=experts&q=${r.targetId}` : r.targetType === "user" ? `#/users?q=${r.targetId}` : null);
  const draw = () =>
    view(listEl, () => api.reports({ group, scope: dispute ? "dispute" : "student" }), ({ reports }) => {
      const rows = reports.filter((r) => !target || r.targetType === target);
      if (!rows.length) return state.empty(dispute ? "분쟁이 없어요" : "신고가 없어요");
      const acts = (r) => (["open", "reviewing"].includes(r.status) ? html`${r.status === "open" ? html`<button type="button" class="btn s" data-act="reviewing" data-id="${r.id}">확인 시작</button> ` : ""}<button type="button" class="btn s p" data-act="resolved" data-id="${r.id}">조치</button> <button type="button" class="btn s d" data-act="dismissed" data-id="${r.id}">기각</button>` : raw(""));
      return html`<div class="bar"><span class="cnt">${rows.length}건</span></div><div class="tw"><table class="t"><colgroup><col style="width:132px"><col style="width:${dispute ? "96px" : "96px"}"><col style="width:16%"><col><col style="width:90px"><col style="width:84px"><col style="width:190px"></colgroup>
        <thead><tr><th>신고일</th><th>${dispute ? "주문번호" : "대상"}</th><th>${dispute ? "선생님 · 상태" : "신고 대상"}</th><th>사유 · 내용</th><th>신고한 학생</th><th>처리</th><th></th></tr></thead>
        <tbody>${rows.map((r) => html`<tr><td>${dateText(r.createdAt, true)}</td>
          ${dispute
            ? html`<td class="mono"><a href="#/orders?q=${r.targetId}">${orderNo(r.targetId)}</a></td><td class="wr">${r.order?.expertName ?? "-"}<br><small>${r.order ? label(ORDER_STATUS, r.order.status)[0] : ""}</small></td>`
            : html`<td><span class="chip">${TARGET[r.targetType] ?? r.targetType}</span></td><td class="wr">${linkOf(r) ? html`<a href="${linkOf(r)}">${r.targetName ?? "보기"}</a>` : r.targetName ?? "-"}</td>`}
          <td class="wr"><b>${r.reason}</b>${r.detail ? html`<br><small class="pre">${r.detail}</small>` : ""}${r.resolutionNote ? html`<br><small>메모: ${r.resolutionNote}</small>` : ""}</td><td>${mask(r.reporter)}</td><td><span class="chip ${REP_STATUS[r.status]?.[1] ?? ""}">${REP_STATUS[r.status]?.[0] ?? r.status}</span></td><td class="num">${acts(r)}</td></tr>`)}</tbody></table></div>`;
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const name = { reviewing: "확인 중으로", resolved: "조치함으로", dismissed: "기각으로" }[b.dataset.act];
    const v = await confirmDialog({ title: `신고를 ${name}`, fields: [{ key: "note", label: "처리 메모(선택, 운영 기록)", type: "textarea" }], ok: "저장" });
    if (!v) return;
    await busy(b, async () => {
      await api.resolveReport(b.dataset.id, b.dataset.act, v.note?.trim() || undefined);
      toast("처리했어요");
      draw();
    });
  };
}

/** 리뷰 관리(QA L-2): 숨기면 선생님 프로필 · 평균 별점에서 빠진다. 지우지 않고 숨김으로 둔다 */
async function reviewList(el, tab, query) {
  const stars = /^[1-5]$/.test(query.stars ?? "") ? query.stars : "";
  const hidden = ["0", "1"].includes(query.hidden) ? query.hidden : query.status === "hidden" ? "1" : "all";
  el.innerHTML = String(html`<form class="bar" id="f"><input type="hidden" name="tab" value="${tab}">${select("stars", "별점", [["", "별점 전체"], ...["5", "4", "3", "2", "1"].map((n) => [n, `★ ${n}`])], stars)}${select("hidden", "노출", [["all", "노출 전체"], ["0", "공개"], ["1", "숨김"]], hidden)}<span class="sp"></span><span class="cnt">확정된 주문만 리뷰를 쓸 수 있어요 · 학생이 선생님에게 남기는 별점</span></form><div id="list"></div>`);
  onFilter(el.querySelector("#f"), (v) => (location.hash = link("/reports", v)));
  const listEl = el.querySelector("#list");
  const draw = () =>
    view(listEl, () => api.reviews({ hidden, ...(stars ? { stars } : {}), ...(tab === "reported" ? { reported: "1" } : {}) }), ({ reviews }) =>
      reviews.length
        ? html`<div class="bar"><span class="cnt">${reviews.length}건</span></div><div class="tw"><table class="t"><colgroup><col style="width:104px"><col style="width:64px"><col style="width:84px"><col style="width:110px"><col><col style="width:80px"><col style="width:72px"><col style="width:104px"></colgroup>
            <thead><tr><th>작성일</th><th>별점</th><th>학생</th><th>선생님</th><th>내용</th><th>신고</th><th>노출</th><th></th></tr></thead>
            <tbody>${reviews.map((r) => html`<tr><td>${dateText(r.createdAt)}</td><td>★ ${r.stars}</td><td>${mask({ displayName: r.buyerName, id: "" })}</td><td><a href="#/users?tab=experts&q=${r.expertId}">${r.expertName ?? "-"}</a></td><td class="wr">${r.tags?.length ? html`<small>${r.tags.join(", ")}</small><br>` : ""}${r.body || "—"}</td>
              <td>${r.reported ? html`<span class="chip r">신고됨</span>` : "—"}</td><td><span class="chip ${r.isHidden ? "" : "g"}">${r.isHidden ? "숨김" : "공개"}</span></td><td class="num"><button type="button" class="btn s ${r.isHidden ? "" : "d"}" data-rv="${r.id}" data-h="${r.isHidden ? 1 : 0}">${r.isHidden ? "다시 보이기" : "숨기기"}</button></td></tr>`)}</tbody></table></div>`
        : state.empty("조건에 맞는 리뷰가 없어요"),
    );
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-rv]");
    if (!b) return;
    const isHidden = b.dataset.h === "1";
    if (!isHidden && !(await confirmDialog({ title: "리뷰를 숨길까요?", body: "선생님 프로필과 평균 별점에서 빠져요. 언제든 다시 보이게 할 수 있어요.", ok: "숨기기", danger: true }))) return;
    await busy(b, async () => (await api.setReviewHidden(b.dataset.rv, !isHidden), toast(isHidden ? "다시 보이게 했어요" : "숨겼어요"), draw()));
  };
}
