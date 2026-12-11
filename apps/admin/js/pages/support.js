// 문의 · 공지 — 1:1 문의 답변(답하면 수강생 알림함에 알림), 자주 묻는 질문 관리. 리뷰 · 분쟁 — 신고 처리.
import { api } from "../api.js";
import { busy, confirmDialog, dateText, esc, html, raw, state, toast, view } from "../shared/ui.js";

const INQ_TABS = [["open", "답변 대기"], ["answered", "답변 완료"], ["faq", "자주 묻는 질문"]];
const INQ_CAT = { order: "주문 · 코멘트", payment: "결제 · 환불", account: "계정", teacher: "선생님", etc: "기타" };

export async function inquiriesPage(el, { query }) {
  const tab = INQ_TABS.some(([k]) => k === query.tab) ? query.tab : "open";
  el.innerHTML = String(html`<div class="tabs">${INQ_TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/inquiries?tab=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  if (tab === "faq") return faqList(listEl);
  let rows = [];
  const draw = () =>
    view(listEl, () => api.inquiries(tab), ({ inquiries }) => {
      rows = inquiries;
      return inquiries.length
        ? html`<div class="tw"><table class="t"><colgroup><col><col style="width:14%"><col style="width:18%"><col style="width:14%"><col style="width:12%"></colgroup>
            <thead><tr><th>제목</th><th>종류</th><th>보낸 사람</th><th>받은 날</th><th></th></tr></thead>
            <tbody>${inquiries.map((q) => html`<tr data-id="${q.id}"><td><b>${q.title}</b><br><span class="cnt">${q.body.slice(0, 80)}</span>${q.answer ? html`<br><span class="cnt">답변: ${q.answer.slice(0, 80)}</span>` : ""}</td>
              <td>${INQ_CAT[q.category] ?? q.category}</td><td>${q.user.displayName ?? q.user.email ?? "-"}</td><td>${dateText(q.createdAt, true)}</td>
              <td><button type="button" class="btn ${q.status === "open" ? "p" : ""}" data-ans="${q.id}">${q.status === "open" ? "답변" : "답변 고치기"}</button></td></tr>`)}</tbody></table></div>`
        : state.empty(tab === "open" ? "답변을 기다리는 문의가 없어요" : "답변한 문의가 없어요");
    });
  await draw();
  listEl.onclick = async (e) => {
    const b = e.target.closest("[data-ans]");
    const q = b && rows.find((r) => r.id === b.dataset.ans);
    if (!q) return;
    const v = await confirmDialog({
      title: q.title,
      body: `${esc(q.body).replace(/\n/g, "<br>")}${q.orderId ? `<br><a href="#/orders?q=${q.orderId}">관련 주문 보기</a>` : ""}`,
      fields: [{ key: "answer", label: "답변(수강생에게 그대로 보여요)", type: "textarea", required: true, value: q.answer ?? "" }],
      ok: "답변 보내기",
    });
    if (!v) return;
    await busy(b, async () => {
      await api.answerInquiry(q.id, v.answer.trim());
      toast("답변을 보냈어요");
      draw();
    });
  };
}

async function faqList(el) {
  let rows = [];
  const draw = () =>
    view(el, () => api.faqs(), ({ faqs }) => {
      rows = faqs;
      return html`<div class="bar"><span class="cnt">웹 고객센터에 보이는 순서대로예요(숫자가 작을수록 위).</span><span class="sp"></span><button type="button" class="btn p" data-new>질문 추가</button></div>
        ${faqs.length
          ? html`<div class="tw"><table class="t"><colgroup><col style="width:8%"><col style="width:12%"><col><col style="width:10%"><col style="width:10%"></colgroup>
              <thead><tr><th>순서</th><th>분류</th><th>질문 · 답</th><th>노출</th><th></th></tr></thead>
              <tbody>${faqs.map((f) => html`<tr><td>${f.sortOrder}</td><td>${f.category}</td><td><b>${f.question}</b><br><span class="cnt">${f.answer.slice(0, 100)}</span></td>
                <td>${f.isActive ? html`<span class="chip g">보임</span>` : html`<span class="chip">숨김</span>`}</td><td style="white-space:nowrap"><button type="button" class="btn" data-edit="${f.id}">고치기</button> <button type="button" class="btn d" data-del="${f.id}">지우기</button></td></tr>`)}</tbody></table></div>`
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
        { key: "category", label: "분류", required: true, value: f?.category ?? "" },
        { key: "question", label: "질문", required: true, value: f?.question ?? "" },
        { key: "answer", label: "답", type: "textarea", required: true, value: f?.answer ?? "" },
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

const REP_TABS = [["open", "새 신고"], ["reviewing", "확인 중"], ["resolved", "조치함"], ["dismissed", "기각"], ["reviews", "리뷰"], ["hidden", "숨긴 리뷰"]];
const TARGET = { expert: "선생님", review: "리뷰", intro_video: "소개 영상", note: "코멘트 노트", order: "주문", comment: "코멘트", user: "회원", submission: "제출물" };

export async function reportsPage(el, { query }) {
  const tab = REP_TABS.some(([k]) => k === query.status) ? query.status : "open";
  el.innerHTML = String(html`<div class="tabs">${REP_TABS.map(([k, n]) => html`<button type="button" class="${k === tab ? "on" : ""}" data-tab="${k}">${n}</button>`)}</div><div id="list"></div>`);
  el.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) location.hash = `#/reports?status=${b.dataset.tab}`;
  });
  const listEl = el.querySelector("#list");
  if (tab === "reviews" || tab === "hidden") return reviewList(listEl, tab === "hidden");
  const link = (r) =>
    r.targetType === "expert" || r.targetType === "user" ? `#/users?q=${r.targetId}` : r.targetType === "order" ? `#/orders?q=${r.targetId}` : null;
  const draw = () =>
    view(listEl, () => api.reports(tab), ({ reports }) =>
      reports.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:11%"><col><col style="width:13%"><col style="width:14%"><col style="width:26%"></colgroup>
            <thead><tr><th>대상</th><th>사유</th><th>신고한 사람</th><th>받은 날</th><th></th></tr></thead>
            <tbody>${reports.map((r) => html`<tr><td>${link(r) ? html`<a href="${link(r)}">${TARGET[r.targetType] ?? r.targetType}</a>` : TARGET[r.targetType] ?? r.targetType}</td>
              <td><b>${r.reason}</b>${r.detail ? html`<br><span class="cnt">${r.detail}</span>` : ""}${r.resolutionNote ? html`<br><span class="cnt">메모: ${r.resolutionNote}</span>` : ""}</td>
              <td>${r.reporter.displayName ?? r.reporter.email ?? "-"}</td><td>${dateText(r.createdAt, true)}</td>
              <td style="white-space:nowrap">${tab === "open" || tab === "reviewing"
                ? html`${tab === "open" ? html`<button type="button" class="btn" data-act="reviewing" data-id="${r.id}">확인 중</button> ` : ""}<button type="button" class="btn p" data-act="resolved" data-id="${r.id}">조치</button> <button type="button" class="btn d" data-act="dismissed" data-id="${r.id}">기각</button>`
                : raw("")}</td></tr>`)}</tbody></table></div>`
        : state.empty("신고가 없어요"),
    );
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
async function reviewList(el, hidden) {
  const draw = () =>
    view(el, () => api.reviews(hidden), ({ reviews }) =>
      reviews.length
        ? html`<div class="tw"><table class="t"><colgroup><col style="width:8%"><col><col style="width:14%"><col style="width:14%"><col style="width:14%"><col style="width:12%"></colgroup>
            <thead><tr><th>별점</th><th>후기</th><th>선생님</th><th>쓴 사람</th><th>쓴 날</th><th></th></tr></thead>
            <tbody>${reviews.map((r) => html`<tr><td>★ ${r.stars}</td><td>${r.tags?.length ? html`<span class="cnt">${r.tags.join(", ")}</span><br>` : ""}${r.body ?? ""}</td>
              <td><a href="#/users?q=${r.expertId}">${r.expertName ?? "-"}</a></td><td>${r.buyerName ?? "-"}</td><td>${dateText(r.createdAt, true)}</td>
              <td><button type="button" class="btn ${hidden ? "" : "d"}" data-rv="${r.id}">${hidden ? "다시 보이기" : "숨기기"}</button></td></tr>`)}</tbody></table></div>`
        : state.empty(hidden ? "숨긴 리뷰가 없어요" : "리뷰가 없어요"),
    );
  await draw();
  el.onclick = async (e) => {
    const b = e.target.closest("[data-rv]");
    if (!b) return;
    if (!hidden && !(await confirmDialog({ title: "리뷰를 숨길까요?", body: "선생님 프로필과 평균 별점에서 빠져요. '숨긴 리뷰'에서 다시 보이게 할 수 있어요.", ok: "숨기기", danger: true }))) return;
    await busy(b, async () => (await api.setReviewHidden(b.dataset.rv, !hidden), toast(hidden ? "다시 보이게 했어요" : "숨겼어요"), draw()));
  };
}
