// 선생님 모드 — 주문 관리(대시보드 · 받은 요청) · 상품 관리 · 정산 · 마이페이지. 승인된 선생님만 들어온다.
import { api } from "../api.js";
import { MEDIA_TYPE, teacherName } from "../labels.js";
import { kstText } from "../lesson-ui.js";
import { logout, refreshMe, session } from "../session.js";
import { busy, confirmDialog, dateText, esc, html, raw, state, toast, view, won } from "../shared/ui.js";
import { renderCredentialEditor } from "./credentials.js";
import { renderMyNotes } from "./notes.js";
import { renderOrderList } from "./orders.js";
import { renderProfileFields } from "./profile-fields.js";
import { renderAnonymity, renderV14Editor } from "./profile-v14.js";
import { tutorialDialog } from "../onboarding.js";

export async function proHomePage(el) {
  const name = session.expert?.displayName || session.me?.displayName || "";
  el.innerHTML = String(html`<section class="tdash"><div class="wrap"><div><div class="eyebrow">Teacher</div><h1>${teacherName(name)},<br>받은 요청을 확인해 보세요</h1></div>
    <div class="kpi" id="kpi"></div></div></section>
    <div class="wrap"><div class="cols" style="padding-top:34px"><div class="pn"><h3>지금 할 일</h3><div id="todo"></div><p style="margin-top:14px"><a class="lnk" href="/pro/requests">받은 요청 전체 보기</a></p></div>
    <div><div class="pn"><h3>레슨 예약 요청</h3><div id="lq"></div><p style="margin-top:14px"><a class="lnk" href="/pro/lessons">레슨 달력 · 가능 시간</a></p></div><div class="pn"><h3>정산</h3><div id="st"></div></div></div></div></div>`);
  // 승인 뒤 처음 온 선생님: 이용 안내(앱 v14 선생님 5장)를 한 번 보여 준다
  api.myProfile().then(({ profile }) => profile && !profile.tutorial?.teacher && tutorialDialog("teacher")).catch(() => {});
  const kpi = el.querySelector("#kpi");
  await view(el.querySelector("#todo"), () => api.orders({ role: "expert", kind: "crit", limit: 50 }), ({ orders }) => {
    const n = (s) => orders.filter((o) => o.status === s).length;
    kpi.innerHTML = String(html`<div>수락 대기<b>${n("submitted")}</b></div><div>작성 중<b>${n("in_review")}</b></div><div>전달 완료<b>${n("feedback_completed") + n("completed")}</b></div>`);
    // 새 요청 · 작성 중 · 학생 보완 요청(답 기한이 있다) · 자료 보완 도착
    const todo = orders.filter((o) => o.status === "submitted" || o.status === "in_review" || o.fixRequestOpen);
    const tag = (o) => (o.fixRequestOpen ? ["r", "보완 요청"] : o.status === "submitted" ? ["k", o.resubmittedAfterRevision ? "보완 도착" : "수락 대기"] : ["y", "작성 중"]);
    return todo.length
      ? html`<div class="lst">${todo.map((o) => html`<a href="/orders/${o.id}"><span class="st ${tag(o)[0]}">${tag(o)[1]}</span><div class="gr"><b>${o.service?.title ?? "코멘트"}</b><small>${o.service?.category?.name ?? ""} · ${MEDIA_TYPE[o.service?.mediaType] ?? ""}</small></div><span class="chev"></span></a>`)}</div>`
      : state.empty("지금 처리할 요청이 없어요");
  });
  view(el.querySelector("#lq"), () => api.lessons("expert"), ({ orders }) => {
    const ls = orders.filter((o) => o.status === "awaiting_confirmation" || o.status === "scheduled");
    return ls.length
      ? html`<div class="lst">${ls.map((o) => html`<a href="/orders/${o.id}"><span class="st ${o.status === "scheduled" ? "k" : "y"}">${o.status === "scheduled" ? "레슨 예정" : "예약 요청"}</span><div class="gr"><b>${o.service?.title ?? "레슨"}</b><small>${o.lessonSummary ? `${o.lessonSummary.buyerName ? `${o.lessonSummary.buyerName} 님` : "수강생"} · ${kstText(o.lessonSummary.startsAt)} ${o.lessonSummary.mode === "offline" ? "대면" : "온라인"}` : `${won(o.amountKrw)} · ${dateText(o.createdAt)} 요청`}</small></div><span class="chev"></span></a>`)}</div>`
      : state.empty("새 레슨 요청이 없어요");
  });
  view(el.querySelector("#st"), () => api.settlements(), ({ totals }) =>
    html`<dl class="kv"><dt>지급 예정</dt><dd>${won(totals.pendingKrw)}</dd><dt>지급 대상</dt><dd>${won(totals.payableKrw)}</dd><dt>지급 완료</dt><dd>${won(totals.paidKrw)}</dd></dl><p style="margin-top:12px"><a class="lnk" href="/pro/settle">정산 내역 보기</a></p>`,
  );
}

export async function proRequestsPage(el, { query }) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Requests</div><h1>받은 요청</h1><p>수강생이 올린 자료를 보고 코멘트를 남겨 보내 주세요.</p></div><div id="list"></div></div>`);
  await renderOrderList(el.querySelector("#list"), { role: "expert", tab: query.tab, base: "/pro/requests" });
}

const STATUS = { active: ["판매 중", "g"], paused: ["판매 멈춤", "m"], deleted: ["삭제됨", "m"] };

export async function proServicesPage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Products</div><h1>상품 관리</h1><p>수강생이 신청하는 코멘트 상품이에요. 가격 정책이 정해지면 정책 범위 안에서만 정할 수 있게 바뀌어요.</p></div>
    <div style="padding-bottom:80px"><p style="text-align:right;margin-bottom:12px"><button type="button" class="b" id="addLesson">+ 1:1 레슨 상품</button> <button type="button" class="b dk" id="add">+ 코멘트 상품</button></p><div id="list"></div>
    <div class="pn" style="margin-top:16px"><h3>내 악보 판매 <small class="note">코멘트 악보 · 편곡 · 작곡 · 1천 원 단위 · 운영팀 확인 뒤 판매</small></h3><div id="more"></div></div></div></div>`);
  const listEl = el.querySelector("#list");
  let categories = session.expert?.categories ?? [];
  let mine = [];
  const draw = () =>
    view(listEl, () => api.myServices(), ({ services }) => {
      mine = services;
      const shown = services.filter((s) => s.status !== "deleted");
      return shown.length
        ? html`<div class="tblw"><table class="tbl stk"><thead><tr><th>상품</th><th>분야</th><th>종류</th><th>상태</th><th class="r">가격</th><th></th></tr></thead><tbody>${shown.map(
            (s) => html`<tr><td class="ttl"><b>${s.title}</b></td><td data-l="분야">${s.category?.name ?? ""}</td><td data-l="종류">${s.kind === "lesson" ? lessonText(s.lessonOptions) : `코멘트 · ${MEDIA_TYPE[s.mediaType] ?? s.mediaType}`}</td><td data-l="상태">${raw(`<span class="st ${STATUS[s.status][1]}">${STATUS[s.status][0]}</span>`)}</td><td class="r" data-l="가격">${won(s.priceKrw)}${s.perMinuteKrw ? html`<br><small class="note">넘으면 1분당 ${won(s.perMinuteKrw)}</small>` : ""}</td>
              <td class="r acts" style="white-space:nowrap"><button type="button" class="b sm" data-edit="${s.id}" data-title="${s.title}" data-price="${s.priceKrw}" data-per-min="${s.perMinuteKrw ?? ""}" data-media="${s.mediaType}" data-desc="${s.description ?? ""}" data-kind="${s.kind}">수정</button> <button type="button" class="b sm" data-toggle="${s.id}" data-to="${s.status === "active" ? "paused" : "active"}">${s.status === "active" ? "판매 멈춤" : "판매 시작"}</button> <button type="button" class="b sm rd" data-del="${s.id}" data-title="${s.title}">삭제</button></td></tr>`,
          )}</tbody></table></div>`
        : state.empty("아직 만든 상품이 없어요", "상품을 추가하면 프로필에 보여요.");
    });
  draw();
  renderMyNotes(el.querySelector("#more"));
  el.querySelector("#addLesson").addEventListener("click", async () => {
    if (!categories.length) {
      await refreshMe();
      categories = session.expert?.categories ?? [];
    }
    if (!categories.length) return toast("프로필에 가르치는 분야가 없어요. 마이페이지에서 먼저 분야를 정해 주세요.");
    const asked = confirmDialog({
      title: "1:1 레슨 상품 추가",
      body: "대면 · 온라인 중 여는 방식의 가격을 넣어 주세요(안 여는 방식은 비워 두세요).",
      fields: [
        { key: "categoryId", label: "분야", type: "select", options: categories.map((c) => [c.id, c.name]), value: categories[0].id },
        { key: "title", label: "상품 이름", required: true, placeholder: "예: 1:1 레슨 60분" },
        { key: "durationMin", label: "레슨 길이(분)", type: "number", required: true, value: 60 },
        { key: "offline", label: "대면 가격(원, 1천 원 단위)", type: "number" },
        { key: "location", label: "대면 장소", placeholder: "예: 서초동 연습실" },
        { key: "online", label: "온라인 60분 가격(원, 1천 원 단위) · 앱 · 웹 안에서 화상", type: "number" },
        { key: "weekdays", label: "가능 요일 안내(예: 월,수,금) — 예약 칸은 레슨 일정에서 정해요" },
        { key: "timeNote", label: "가능 시간 안내", placeholder: "예: 평일 저녁 7시 이후" },
        { key: "description", label: "설명", type: "textarea" },
      ],
      ok: "추가",
    });
    // 온라인 기본 가격(시안): 대면 − 2만 원, 최소 5만 원. 화면 기본값일 뿐이고 고칠 수 있다
    const ov = [...document.querySelectorAll(".dialog-ov")].pop();
    const offIn = ov?.querySelector('[data-k="offline"]');
    const onIn = ov?.querySelector('[data-k="online"]');
    let onTouched = false;
    onIn?.addEventListener("input", () => (onTouched = true));
    offIn?.addEventListener("input", () => {
      const off = Number(offIn.value);
      if (!onTouched && off > 0) onIn.value = String(Math.max(Math.round((off - 20000) / 1000) * 1000, 50000));
    });
    const v = await asked;
    if (!v) return;
    if (v.offline == null && v.online == null) return toast("대면이나 온라인 중 하나는 가격을 넣어 주세요.");
    if ([v.offline, v.online].some((p) => p != null && p % 1000 !== 0)) return toast("레슨 가격은 1천 원 단위로 적어 주세요.");
    if (v.offline != null && !v.location) return toast("대면 레슨은 장소가 필요해요.");
    const DAYS = "일월화수목금토";
    const lessonOptions = {
      durationMin: v.durationMin,
      weekdays: [...new Set((v.weekdays ?? "").split(/[,\s]+/).map((d) => DAYS.indexOf(d.trim()[0])).filter((i) => i >= 0))].sort(),
      ...(v.offline != null ? { offline: { priceKrw: v.offline, location: v.location } } : {}),
      ...(v.online != null ? { online: { priceKrw: v.online } } : {}),
      ...(v.timeNote ? { timeNote: v.timeNote } : {}),
    };
    await busy(null, async () => {
      const prices = [v.offline, v.online].filter((x) => x != null);
      const body = { kind: "lesson", categoryId: v.categoryId, title: v.title, mediaType: "other", priceKrw: Math.min(...prices), lessonOptions };
      if (v.description) body.description = v.description;
      await api.createService(body);
      toast("레슨 상품을 추가했어요");
      draw();
    });
  });

  el.querySelector("#add").addEventListener("click", async () => {
    if (!categories.length) {
      await refreshMe();
      categories = session.expert?.categories ?? [];
    }
    if (!categories.length) return toast("프로필에 가르치는 분야가 없어요. 마이페이지에서 먼저 분야를 정해 주세요.");
    const v = await confirmDialog({
      title: "상품 추가",
      fields: [
        { key: "categoryId", label: "분야", type: "select", options: categories.map((c) => [c.id, c.name]), value: categories[0].id },
        { key: "title", label: "상품 이름", required: true, placeholder: "예: 연주 코멘트" },
        { key: "mediaType", label: "받는 자료", type: "select", options: Object.entries(MEDIA_TYPE), value: "video" },
        { key: "priceKrw", label: "기본 가격(원)", type: "number", required: true },
        { key: "perMinuteKrw", label: "1분당 추가 금액(원, 영상 · 녹음만 · 선택)", type: "number", placeholder: "예: 10000" },
        { key: "description", label: "설명", type: "textarea" },
      ],
      body: "영상 · 녹음 코멘트는 정해진 기본 길이를 넘으면 1분마다 더 받는 금액이에요. 비우면 길이와 상관없이 같은 가격이에요.",
      ok: "추가",
    });
    if (!v) return;
    await busy(null, async () => {
      const body = { categoryId: v.categoryId, title: v.title, mediaType: v.mediaType, priceKrw: v.priceKrw };
      if (v.perMinuteKrw && ["video", "audio"].includes(v.mediaType)) body.perMinuteKrw = v.perMinuteKrw;
      if (v.description) body.description = v.description;
      await api.createService(body);
      toast("상품을 추가했어요");
      draw();
    });
  });
  listEl.addEventListener("click", async (e) => {
    const ed = e.target.closest("[data-edit]");
    const tg = e.target.closest("[data-toggle]");
    const del = e.target.closest("[data-del]");
    if (del) {
      if (!(await confirmDialog({ title: "상품 삭제", body: `‘${esc(del.dataset.title)}’ 상품을 지워요. 프로필에서 바로 사라지고 되살릴 수 없어요. 이미 받은 주문 · 예약은 그대로 진행돼요.`, ok: "삭제", danger: true }))) return;
      await busy(del, async () => {
        await api.updateService(del.dataset.del, { status: "deleted" });
        toast("상품을 지웠어요");
        draw();
      });
      return;
    }
    if (ed) {
      const lessonKind = ed.dataset.kind === "lesson";
      const o = mine.find((x) => x.id === ed.dataset.edit)?.lessonOptions ?? null;
      const v = await confirmDialog({
        title: "상품 수정",
        body: lessonKind ? "가격은 1천 원 단위로 적어 주세요. 바꾼 가격 · 방식은 새 예약부터 적용돼요(안 여는 방식은 비워 두세요)." : "",
        fields: [
          { key: "title", label: "상품 이름", required: true, value: ed.dataset.title },
          ...(lessonKind
            ? [
                { key: "offline", label: "대면 가격(원)", type: "number", value: o?.offline?.priceKrw ?? "" },
                { key: "location", label: "대면 장소", value: o?.offline?.location ?? "" },
                { key: "online", label: "온라인 가격(원)", type: "number", value: o?.online?.priceKrw ?? "" },
                { key: "timeNote", label: "가능 시간 안내", value: o?.timeNote ?? "" },
              ]
            : [
                { key: "priceKrw", label: "기본 가격(원)", type: "number", required: true, value: ed.dataset.price },
                ...(["video", "audio"].includes(ed.dataset.media)
                  ? [{ key: "perMinuteKrw", label: "1분당 추가 금액(원, 비우면 길이와 상관없이 같은 가격)", type: "number", value: ed.dataset.perMin }]
                  : []),
              ]),
          { key: "description", label: "설명", type: "textarea", value: ed.dataset.desc },
        ],
        ok: "저장",
      });
      if (!v) return;
      let lessonOptions;
      if (lessonKind && o) {
        if (v.offline == null && v.online == null) return toast("대면이나 온라인 중 하나는 가격을 넣어 주세요.");
        if (v.offline != null && !v.location) return toast("대면 레슨은 장소가 필요해요.");
        lessonOptions = {
          durationMin: o.durationMin,
          weekdays: o.weekdays ?? [],
          ...(v.offline != null ? { offline: { priceKrw: v.offline, location: v.location } } : {}),
          ...(v.online != null ? { online: { priceKrw: v.online } } : {}),
          ...(v.timeNote ? { timeNote: v.timeNote } : {}),
        };
      }
      await busy(ed, async () => {
        await api.updateService(ed.dataset.edit, { title: v.title, ...(lessonKind ? (lessonOptions ? { lessonOptions } : {}) : { priceKrw: v.priceKrw, ...(["video", "audio"].includes(ed.dataset.media) ? { perMinuteKrw: v.perMinuteKrw || null } : {}) }), description: v.description });
        toast("저장했어요");
        draw();
      });
    }
    if (tg) {
      await busy(tg, async () => {
        await api.updateService(tg.dataset.toggle, { status: tg.dataset.to });
        draw();
      });
    }
  });
}

const SETTLE = {
  pending: ["지급 예정", "y"],
  payable: ["지급 대상", "k"],
  processing: ["지급 중", "y"],
  paid: ["지급 완료", "g"],
  failed: ["지급 실패", "r"],
  held: ["보류", "r"],
  cancelled: ["취소", "m"],
};
const PRODUCT = { crit: "코멘트", lesson: "1:1 레슨", note: "코멘트 노트" };

export async function proSettlePage(el) {
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Settlement</div><h1>정산</h1><p>코멘트를 보내거나 레슨을 마치면 수수료를 뺀 금액이 정산돼요. 지급일이 지나면 토스페이먼츠를 통해 등록한 계좌로 보내 드려요.</p></div><div class="pn" id="pa" style="margin-bottom:16px"></div><div style="padding-bottom:80px" id="st"></div></div>`);
  renderPayoutAccount(el.querySelector("#pa"));
  await view(el.querySelector("#st"), () => api.settlements(), ({ settlements, totals }) =>
    html`<div class="sums">${[
      ["지급 예정", totals.pendingKrw],
      ["지급 대상", totals.payableKrw + (totals.processingKrw ?? 0)],
      ["지급 완료", totals.paidKrw],
    ].map(([k, v]) => html`<div class="pn sum"><small class="note">${k}</small><b>${won(v)}</b></div>`)}</div>
    ${settlements.length
      ? html`<div class="tblw"><table class="tbl stk"><thead><tr><th>확정일</th><th>주문</th><th>종류</th><th class="r">금액</th><th class="r">수수료</th><th class="r">정산액</th><th>상태</th><th>지급일</th></tr></thead><tbody>${settlements.map(
          (s) => html`<tr><td data-l="확정일">${dateText(s.confirmedAt)}</td><td class="ttl"><a href="/orders/${s.orderId}">${s.orderTitle ?? "주문"}</a>${s.isTest ? html` <span class="pill">테스트</span>` : ""}</td><td data-l="종류">${PRODUCT[s.productType] ?? s.productType}</td><td class="r" data-l="금액">${won(s.grossKrw)}</td><td class="r" data-l="수수료">${won(s.feeKrw)}</td><td class="r" data-l="정산액"><b>${won(s.netKrw)}</b></td>
            <td data-l="상태">${raw(`<span class="st ${SETTLE[s.status]?.[1] ?? "m"}">${SETTLE[s.status]?.[0] ?? s.status}</span>`)}</td><td data-l="지급일">${s.paidAt ? dateText(s.paidAt) : s.payableAt ? `${dateText(s.payableAt)} 예정` : ""}</td></tr>`,
        )}</tbody></table></div>`
      : state.empty("아직 정산 내역이 없어요", "코멘트를 보내면 여기에 쌓여요.")}
`,
  );
}

// 토스페이먼츠 지급대행에 쓰는 금융결제원 은행 코드(세 자리)
const BANKS = [
  ["004", "KB국민"], ["088", "신한"], ["020", "우리"], ["081", "하나"], ["011", "NH농협"], ["003", "IBK기업"],
  ["090", "카카오뱅크"], ["092", "토스뱅크"], ["089", "케이뱅크"], ["023", "SC제일"], ["027", "씨티"], ["002", "산업"],
  ["007", "수협"], ["071", "우체국"], ["045", "새마을금고"], ["048", "신협"], ["012", "지역농축협"], ["031", "iM뱅크(대구)"],
  ["032", "부산"], ["039", "경남"], ["034", "광주"], ["037", "전북"], ["035", "제주"], ["050", "저축은행"], ["064", "산림조합"],
];
const BANK_NAME = Object.fromEntries(BANKS);
const BIZ = [["INDIVIDUAL", "개인(사업자 없음)"], ["INDIVIDUAL_BUSINESS", "개인사업자"], ["CORPORATE", "법인사업자"]];
const SELLER = {
  APPROVAL_REQUIRED: ["본인인증 필요", "r", "등록한 휴대폰으로 토스페이먼츠 본인인증 알림톡(또는 이메일)이 갔어요. 인증을 마쳐야 지급받을 수 있어요. 인증번호 문자는 02-1544-7772에서 와요."],
  PARTIALLY_APPROVED: ["지급 가능", "g", "일주일에 1천만 원까지 지급받을 수 있어요."],
  KYC_REQUIRED: ["추가 심사 필요", "y", "지급액이 커서 토스페이먼츠 추가 심사가 필요해요. 등록한 이메일의 안내를 확인해 주세요."],
  APPROVED: ["지급 가능", "g", ""],
};

/** 정산 계좌 — 토스페이먼츠 셀러로 등록. 계좌번호는 토스에만 보내고 화면에는 끝 4자리만 */
function renderPayoutAccount(box) {
  const draw = () =>
    view(box, () => api.payoutAccount(), ({ account: a, available }) => {
      const st = a?.status ? SELLER[a.status] : null;
      return html`<h3>정산 계좌</h3>
        ${a
          ? html`<dl class="kv"><dt>계좌</dt><dd>${BANK_NAME[a.bankCode] ?? a.bankCode} ${a.accountMasked} · ${a.holderName}</dd>
              <dt>상태</dt><dd>${raw(`<span class="st ${st?.[1] ?? "m"}">${st?.[0] ?? "확인 중"}</span>`)}</dd></dl>
              ${st?.[2] ? html`<p class="note" style="margin-top:8px">${st[2]}</p>` : ""}`
          : html`<p class="note">${available ? "정산금을 받을 계좌를 등록해 주세요. 본인 명의 계좌만 받을 수 있어요." : "정산 계좌 등록은 곧 열려요."}</p>`}
        ${available ? html`<p style="margin-top:12px"><button type="button" class="b dk" data-acct>${a ? "계좌 바꾸기" : "계좌 등록"}</button></p>` : ""}`;
    });
  draw();
  box.onclick = async (e) => {
    const b = e.target.closest("[data-acct]");
    if (!b) return;
    const v = await confirmDialog({
      title: "정산 계좌",
      body: "토스페이먼츠 지급대행으로 보내 드려요. 개인 · 개인사업자는 입력한 휴대폰으로 본인인증 알림톡이 가요. 휴대폰은 개인이면 예금주, 개인사업자면 대표자 본인 명의여야 해요(투넘버 · 가상번호는 인증이 안 돼요).",
      fields: [
        { key: "businessType", label: "구분", type: "select", options: BIZ, value: "INDIVIDUAL" },
        { key: "bankCode", label: "은행", type: "select", options: BANKS, value: "004" },
        { key: "accountNumber", label: "계좌번호(숫자만)", required: true },
        { key: "holderName", label: "예금주", required: true },
        { key: "phone", label: "휴대폰(예금주 · 대표자 본인 명의, 숫자만)", required: true, placeholder: "01012345678" },
        { key: "email", label: "이메일", type: "email", required: true },
        { key: "companyName", label: "상호(사업자만)" },
        { key: "representativeName", label: "대표자(사업자만)" },
        { key: "businessNumber", label: "사업자등록번호(사업자만, 숫자 10자리)" },
      ],
      ok: "등록",
    });
    if (!v) return;
    const digits = (x) => String(x ?? "").replace(/\D/g, "");
    const body = {
      businessType: v.businessType,
      bankCode: v.bankCode,
      accountNumber: digits(v.accountNumber),
      holderName: v.holderName,
      phone: digits(v.phone),
      email: v.email,
    };
    if (v.businessType !== "INDIVIDUAL") {
      if (!v.companyName || !v.representativeName || digits(v.businessNumber).length !== 10) {
        toast("사업자는 상호 · 대표자 · 사업자등록번호를 모두 입력해 주세요.");
        return;
      }
      body.company = { name: v.companyName, representativeName: v.representativeName, businessRegistrationNumber: digits(v.businessNumber) };
    }
    await busy(b, async () => {
      await api.savePayoutAccount(body);
      toast("정산 계좌를 등록했어요");
      draw();
    });
  };
}

function lessonText(o) {
  if (!o) return "1:1 레슨";
  const m = [o.offline ? `대면 ${won(o.offline.priceKrw)}` : "", o.online ? `온라인 ${won(o.online.priceKrw)}` : ""].filter(Boolean).join(" · ");
  return `레슨 ${o.durationMin}분 · ${m}`;
}

/** 같은 곡 재신청 할인 켬 · 끔(비율은 운영 정책, 웹 v4 #21) */
function renderRepeatDiscount(box) {
  const draw = () =>
    view(box, () => api.repeatDiscount(), ({ repeatDiscount: r }) => {
      if (!r.pct) return html`<p class="note">지금은 운영 정책이 없어 쓸 수 없어요.</p>`;
      return html`<p style="margin-bottom:10px">${raw(`<span class="st ${r.enabled ? "g" : "m"}">${r.enabled ? "켜짐" : "꺼짐"}</span>`)} <small class="note">${r.pct}% 할인</small></p>
        <p class="note" style="margin-bottom:12px">같은 학생이 같은 곡을 다시 신청할 때 ${r.pct}% 할인돼요 · 할인분은 선생님 정산에서 빠져요.</p>
        <button type="button" class="b w ${r.enabled ? "" : "dk"}" id="rpToggle" data-to="${r.enabled ? "0" : "1"}">${r.enabled ? "할인 끄기" : "할인 켜기"}</button>`;
    });
  draw();
  box.addEventListener("click", (e) => {
    const b = e.target.closest("#rpToggle");
    if (!b) return;
    busy(b, async () => {
      await api.setRepeatDiscount(b.dataset.to === "1");
      toast(b.dataset.to === "1" ? "같은 곡 할인을 켰어요" : "같은 곡 할인을 껐어요");
      draw();
    });
  });
}

/** 접수 설정 — 주간 한도 · 잠시 멈춤 */
function renderIntake(box) {
  const draw = () =>
    view(box, () => api.acceptQuota(), ({ intake: i }) => {
      const tag = i.paused ? ["잠시 멈춤", "r"] : i.accepting ? ["받는 중", "g"] : ["이번 주 마감", "y"];
      return html`<p style="margin-bottom:12px">${raw(`<span class="st ${tag[1]}">${tag[0]}</span>`)} <small class="note">이번 주 ${i.thisWeekCount}건${i.weeklyLimit ? ` / ${i.weeklyLimit}건` : ""}</small></p>
        <label class="lab">주간 접수 한도(비우면 한도 없음)</label><input class="inp" id="wl" type="number" min="1" max="1000" value="${i.weeklyLimit ?? ""}">
        <p class="note" style="margin:6px 0 12px">한도를 채우면 그 주(월요일 0시 기준)는 새 코멘트 신청을 자동으로 마감해요.</p>
        <div style="display:grid;gap:8px"><button type="button" class="b w" id="wlSave">한도 저장</button>
        <button type="button" class="b w ${i.paused ? "dk" : ""}" id="pause" data-to="${i.paused ? "0" : "1"}">${i.paused ? "접수 다시 받기" : "접수 잠시 멈추기"}</button></div>`;
    });
  draw();
  box.addEventListener("click", (e) => {
    const save = e.target.closest("#wlSave");
    const pause = e.target.closest("#pause");
    if (save)
      busy(save, async () => {
        const raw = box.querySelector("#wl").value.trim();
        await api.setAcceptQuota({ weeklyLimit: raw === "" ? null : Number(raw) });
        toast("저장했어요");
        draw();
      });
    if (pause)
      busy(pause, async () => {
        await api.setAcceptQuota({ paused: pause.dataset.to === "1" });
        toast(pause.dataset.to === "1" ? "새 신청을 잠시 받지 않아요" : "다시 신청을 받아요");
        draw();
      });
  });
}

export async function proProfilePage(el) {
  const p = session.expert ?? {};
  el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">Teacher Profile</div><h1>${p.displayName ?? "선생님"}</h1><p>${(p.categories ?? []).map((c) => c.name).join(" · ")}</p></div>
    <div class="cols"><div>
      <div class="pn"><h3>프로필</h3>
        <label class="lab">활동 이름</label><input class="inp" id="dn" maxlength="30" value="${p.displayName ?? ""}">
        <label class="lab">한 줄 소개 <small class="note">40자</small></label><input class="inp" id="hl" maxlength="40" value="${p.headline ?? ""}">
        <label class="lab">자기소개 <small class="note">800자</small></label><textarea class="inp" id="bio" maxlength="800">${p.bio ?? ""}</textarea>
        <p class="row" style="margin-top:16px;justify-content:flex-end"><a class="b" href="/teachers/${p.id}">수강생에게 보이는 프로필</a><button type="button" class="b dk" id="save">저장</button></p></div>
      <div class="pn"><h3>선생님 정보 <small>레슨 대상 · 학력 · 경력 · 소개</small></h3><div id="v14"></div></div>
      <div class="pn"><h3>대면 지역 · 커리큘럼 · 취미 카드</h3><div id="fields"></div></div>
      <div class="pn"><h3>이름 가리기</h3><div id="anon"></div></div>
      <div class="pn"><h3>경력 · 인증 서류 · 소개 영상</h3><div id="docs"></div></div>
    </div><aside><div class="pn"><h3>접수 설정</h3><div id="quota"></div></div>
      <div class="pn"><h3>같은 곡 재신청 할인</h3><div id="repeat"></div></div>
      <a class="b w" href="/">수강생으로 전환</a><button type="button" class="b w" id="logout" style="margin-top:8px">로그아웃</button></aside></div></div>`);
  el.querySelector("#logout").addEventListener("click", (e) => busy(e.currentTarget, logout));
  renderCredentialEditor(el.querySelector("#docs"));
  renderProfileFields(el.querySelector("#fields"));
  renderV14Editor(el.querySelector("#v14"));
  renderAnonymity(el.querySelector("#anon"));
  renderIntake(el.querySelector("#quota"));
  renderRepeatDiscount(el.querySelector("#repeat"));
  el.querySelector("#save").addEventListener("click", (e) =>
    busy(e.currentTarget, async () => {
      const v = (id) => el.querySelector(id).value.trim();
      // 이름을 비우면 저장되지 않으니 성공처럼 보이지 않게 막는다(QA M-3)
      if (!v("#dn")) return toast("활동 이름을 입력해 주세요.");
      await api.updateExpertProfile({ displayName: v("#dn"), headline: v("#hl"), bio: v("#bio") });
      await refreshMe();
      toast("저장했어요");
    }),
  );
}
