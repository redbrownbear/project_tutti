// 마이 — 마이 홈 · 내 정보 · 결제 내역 · 찜 · 내 파일 · 설정 · 고객센터. 모두 서버(/me/*)에서 받은 값만 그린다.
import { api } from "../api.js";
import { markReprompt } from "../login-flow.js";
import { isTeacher, logout, refreshMe, session, whenReady } from "../session.js";
import { busy, bytesText, confirmDialog, dateText, html, raw, state, toast, view, won } from "../shared/ui.js";
import { EXPERT_STATUS, MEDIA_TYPE, statusChip, teacherName } from "../labels.js";
import { inviteLink } from "../referral.js";
import { onboardingDialog, tutorialDialog } from "../onboarding.js";

const MENU = [
  ["home", "/my", "마이 홈"],
  ["profile", "/my/profile", "내 정보"],
  ["payments", "/my/payments", "결제 내역"],
  ["favorites", "/my/favorites", "찜한 선생님"],
  ["notes", "/my/notes", "산 악보"],
  ["files", "/my/files", "내 파일 관리"],
  ["settings", "/my/settings", "설정"],
  ["help", "/help", "고객센터"],
];
const TITLE = { home: ["마이", "My Page"], profile: ["내 정보", "Profile"], payments: ["결제 내역", "Payments"], favorites: ["찜한 선생님", "Favorites"], notes: ["산 악보", "My Scores"], files: ["내 파일 관리", "Files"], settings: ["설정", "Settings"], help: ["고객센터", "Help"] };

// 화면에서 고르는 보기(서버는 글자로 저장한다). 목록은 정해지면 바꾼다
const GOALS = ["입시", "콩쿠르", "오디션", "전공 실기", "연주회 준비", "취미"];
const LEVELS = ["입문", "취미", "입시생", "전공생", "전문 연주자"];
const PAY_STATUS = { done: ["결제 완료", "g"], canceled: ["환불 완료", "m"], partial_canceled: ["부분 환불", "y"] };
const INQ_CAT = [["order", "주문 · 코멘트"], ["payment", "결제 · 환불"], ["account", "계정"], ["teacher", "선생님"], ["etc", "기타"]];
const INQ_STATUS = { open: ["답변 기다리는 중", "y"], answered: ["답변 완료", "g"], closed: ["닫힘", "m"] };

export function myPage(key) {
  return async (el) => {
    await whenReady();
    const logged = !!session.user;
    const name = session.me?.displayName || session.me?.email || "";
    el.innerHTML = String(html`<div class="wrap"><div class="pgh"><div class="eyebrow">${TITLE[key][1]}</div><h1>${TITLE[key][0]}</h1></div>
      ${logged
        ? html`<div class="cols l"><aside class="side stick"><div class="me"><b>${name ? `${name} 님` : "내 계정"}</b><small>${session.me?.email ?? ""}</small></div>
            <nav>${MENU.map((m) => html`<a href="${m[1]}" class="${m[0] === key ? "on" : ""}">${m[2]}</a>`)}</nav></aside><div id="body"></div></div>`
        : html`<div id="body" style="padding-bottom:80px"></div>`}</div>`);
    // 좁은 화면에서는 메뉴가 가로로 스크롤되니, 고른 메뉴가 보이게 옮겨 둔다
    const nav = el.querySelector(".side nav");
    const on = nav?.querySelector("a.on");
    if (nav && on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    await BODY[key](el.querySelector("#body"));
  };
}

/** 커서로 이어 받는 목록. load(cursor) → { [key]: [], nextCursor } */
async function paged(el, load, key, render, empty) {
  let items = [];
  let cursor;
  const draw = () =>
    items.length
      ? html`${render(items)}${cursor ? html`<p style="text-align:center;margin-top:14px"><button type="button" class="b sm" data-more>더 보기</button></p>` : ""}`
      : empty;
  const more = async () => {
    const r = await load(cursor);
    items = items.concat(r[key]);
    cursor = r.nextCursor ?? undefined;
    return r;
  };
  await view(el, more, draw);
  el.onclick = async (e) => {
    const b = e.target.closest("[data-more]");
    if (b) await busy(b, async () => (await more(), (el.innerHTML = String(draw()))));
  };
  return () => items;
}

/** 친구 초대 · 추천 보상: 내 링크(복사) · 추천한 선생님 수 · 보상 합계. 보상 받는 방법(계좌 등록)은 아직 정하지 않았다 */
function inviteSection(el) {
  const when = (ev) => {
    if (ev.active) return ev.endsAt ? `지금 추천 보상 이벤트 중이에요(${dateText(ev.startsAt)} ~ ${dateText(ev.endsAt)}).` : `지금 추천 보상 이벤트 중이에요(${dateText(ev.startsAt)}부터, 끝나는 날은 미리 알려 드려요).`;
    if (ev.endsAt && Date.parse(ev.endsAt) <= Date.now()) return "추천 보상 이벤트가 끝났어요.";
    if (ev.startsAt) return `추천 보상 이벤트는 ${dateText(ev.startsAt)}에 시작해요.`;
    return "추천 보상 이벤트는 곧 시작해요. 링크로 가입한 선생님은 지금도 기록돼요.";
  };
  view(el, () => api.myReferral(), ({ referral: r }) => {
    const t = r.totals;
    return html`<p class="note">내 링크로 가입한 선생님이 레슨 · 코멘트를 팔면, 결제 금액의 ${r.event.rewardPct ?? "-"}%를 보상으로 드려요.
        보상은 플랫폼 수수료에서 드려서 선생님이 받는 돈은 줄지 않아요. 내가 직접 추천한 선생님만 해당돼요.</p>
      <p class="note" style="margin-top:6px">${when(r.event)} 이벤트는 모두에게 같은 기간에 진행하고, 사정에 따라 일찍 끝날 수 있어요.</p>
      <label class="lab">내 초대 링크</label>
      <div style="display:flex;gap:8px"><input class="inp" id="invLink" readonly value="${inviteLink(r.code)}"><button type="button" class="b sm" id="invCopy">복사</button></div>
      <dl class="kv" style="margin-top:12px"><dt>추천한 선생님</dt><dd>${r.referredTeachers}명${r.referredTeachers ? ` (심사 승인 ${r.approvedTeachers}명)` : ""}</dd>
        <dt>지급 예정 보상</dt><dd>${won(t.pendingKrw + t.payableKrw)}</dd><dt>지급 완료</dt><dd>${won(t.paidKrw)}</dd></dl>
      <p class="note" style="margin-top:6px">결제가 환불되면 그 주문의 보상은 취소돼요. 보상 받는 방법은 곧 알려 드려요.</p>`;
  });
  el.onclick = async (e) => {
    if (!e.target.closest("#invCopy")) return;
    const input = el.querySelector("#invLink");
    try {
      await navigator.clipboard.writeText(input.value);
      toast("링크를 복사했어요");
    } catch {
      input.select();
      toast("링크를 길게 눌러 복사해 주세요");
    }
  };
}

const BODY = {
  async home(el) {
    el.innerHTML = String(html`<div class="pn"><h3>최근 신청</h3><div id="recent"></div><p style="margin-top:12px"><a class="lnk" href="/orders">전체 보기</a></p></div>
      <div id="tban"></div><div class="pn" style="margin-top:18px"><h3>친구 초대 · 추천 보상</h3><div id="invite"></div></div>`);
    inviteSection(el.querySelector("#invite"));
    view(el.querySelector("#recent"), () => api.orders({ role: "buyer", limit: 3 }), ({ orders }) =>
      orders.length
        ? html`<div class="lst">${orders.map((o) => html`<a href="/orders/${o.id}">${raw(statusChip(o.status))}<div class="gr"><b>${o.service?.title ?? "코멘트"}</b><small>${teacherName(o.service?.expertDisplayName)} · ${dateText(o.createdAt)} 신청</small></div><span class="chev"></span></a>`)}</div>`
        : state.empty("아직 신청이 없어요", "", html`<a class="b" href="/">선생님 찾기</a>`),
    );
    const ex = session.expert;
    el.querySelector("#tban").innerHTML = String(
      isTeacher()
        ? html`<div class="tban"><div><h3>선생님 심사가 승인됐어요</h3><p>‘선생님 모드’에서 받은 요청과 상품을 관리할 수 있어요.</p></div><a class="b" href="/pro">선생님 모드로</a></div>`
        : ex
          ? html`<div class="tban"><div><h3>선생님 신청 상태: ${EXPERT_STATUS[ex.status]?.[0] ?? ex.status}</h3><p>${ex.reviewNote ?? "운영팀이 확인하고 있어요."}</p></div><a class="b" href="/join">신청 내용 보기</a></div>`
          : html`<div class="tban"><div><h3>가르치는 분이신가요?</h3><p>선생님으로 가입하고 코멘트로 수익을 만들 수 있어요.</p></div><a class="b" href="/join">선생님 가입하기</a></div>`,
    );
  },

  async profile(el) {
    const data = await view(
      el,
      () => Promise.all([api.myProfile(), api.categories()]),
      ([{ profile: p }, { categories }]) => {
        const cats = new Set(p.student.categoryIds);
        const goals = new Set(p.student.goals);
        const genres = categories.filter((c) => !c.parentId);
        return html`<div class="pn"><p class="note">선생님이 코멘트할 때 참고해요. 이름은 선생님에게만 보여요.</p>
          <label class="lab">이름</label><input class="inp" id="nm" maxlength="50" value="${p.displayName ?? ""}">
          <label class="lab">이메일 <small class="note">문의 답변 등을 받을 주소예요. 카카오 · 네이버에서 받아 오고, 비어 있으면 직접 넣을 수 있어요</small></label><input class="inp" id="em" type="email" maxlength="254" autocomplete="email" placeholder="example@email.com" value="${p.email ?? ""}"></div>
          <div class="pn"><h3>악기 · 분야 <small>10개까지</small></h3>${genres.map((g) => {
            const kids = categories.filter((c) => c.parentId === g.id);
            const list = kids.length ? kids : [g];
            return html`<span class="lab">${g.name}</span><div class="chips" data-group="cat">${list.map((c) => html`<button type="button" class="chip${cats.has(c.id) ? " on" : ""}" data-v="${c.id}">${c.name}</button>`)}</div>`;
          })}</div>
          <div class="pn"><h3>목표</h3><div class="chips" data-group="goal">${[...new Set([...GOALS, ...goals])].map((g) => html`<button type="button" class="chip${goals.has(g) ? " on" : ""}" data-v="${g}">${g}</button>`)}</div>
            <h3 style="margin-top:22px">수준</h3><div class="chips" data-group="level" data-one>${[...new Set([...LEVELS, ...(p.student.level ? [p.student.level] : [])])].map((l) => html`<button type="button" class="chip${l === p.student.level ? " on" : ""}" data-v="${l}">${l}</button>`)}</div>
            <p style="margin-top:20px;text-align:right"><button type="button" class="b dk" id="save">저장하기</button></p></div>`;
      },
    );
    if (!data) return;
    el.addEventListener("click", (e) => {
      const c = e.target.closest(".chips .chip");
      if (!c) return;
      const g = c.closest(".chips");
      if (g.hasAttribute("data-one")) for (const o of g.querySelectorAll(".chip")) if (o !== c) o.classList.remove("on");
      c.classList.toggle("on");
    });
    el.querySelector("#save").addEventListener("click", (e) =>
      busy(e.currentTarget, async () => {
        const on = (grp) => [...el.querySelectorAll(`[data-group="${grp}"] .chip.on`)].map((b) => b.dataset.v);
        const name = el.querySelector("#nm").value.trim();
        const em = el.querySelector("#em");
        const email = em.value.trim();
        if (email && !em.checkValidity()) throw new Error("이메일 주소를 확인해 주세요.");
        await api.updateMe({ ...(name ? { displayName: name } : {}), email: email || null, categoryIds: on("cat"), goals: on("goal"), level: on("level")[0] ?? null });
        await refreshMe();
        toast("저장했어요");
      }),
    );
  },

  async payments(el) {
    el.innerHTML = '<div class="pn"><div id="pl"></div></div>';
    await paged(
      el.querySelector("#pl"),
      (cursor) => api.payments({ cursor }),
      "payments",
      (items) =>
        html`<div class="lst">${items.map((p) => {
          const [n, c] = PAY_STATUS[p.status] ?? [p.status, "m"];
          return html`<a href="/orders/${p.orderId}"><span class="st ${c}">${n}</span><div class="gr"><b>${p.orderTitle || "코멘트"}</b><small>${teacherName(p.expertDisplayName)} · ${dateText(p.approvedAt ?? p.createdAt, true)}</small></div>
            <span style="text-align:right">${won(p.amountKrw)}${p.canceledKrw ? html`<br><small>환불 ${won(p.canceledKrw)}</small>` : ""}</span><span class="chev"></span></a>`;
        })}</div>`,
      state.empty("결제 내역이 없어요"),
    );
  },

  async favorites(el) {
    el.innerHTML = '<div class="pn"><div id="fl"></div></div>';
    const listEl = el.querySelector("#fl");
    const draw = () =>
      view(listEl, () => api.favorites(), ({ experts }) =>
        experts.length
          ? html`<div class="lst">${experts.map((t) => html`<div><a class="gr" href="/teachers/${t.id}" style="text-decoration:none"><b>${t.displayName ?? "선생님"}</b><small>${(t.categories ?? []).map((c) => c.name).join(" · ")}${t.headline ? ` · ${t.headline}` : ""}</small></a><button type="button" class="b sm" data-unfav="${t.id}">찜 해제</button></div>`)}</div>`
          : state.empty("찜한 선생님이 없어요", "선생님 프로필에서 찜하면 여기에 모여요.", html`<a class="b" href="/">선생님 찾기</a>`),
      );
    await draw();
    listEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-unfav]");
      if (b) busy(b, async () => (await api.setFavorite(b.dataset.unfav, false), toast("찜을 해제했어요"), draw()));
    });
  },

  // 산 코멘트 노트(주문 목록에서는 빠져 있어 여기서 모아 본다)
  async notes(el) {
    el.innerHTML = '<div class="pn"><div id="nl"></div></div>';
    await view(el.querySelector("#nl"), () => api.purchasedNotes(), ({ notes }) =>
      notes.length
        ? html`<div class="lst">${notes.map((n) => html`<a href="/notes/${n.id}"><div class="gr"><b>${n.title}</b><small>${[n.composer, n.category?.name, teacherName(n.expertDisplayName), `${n.pageCount}쪽`].filter(Boolean).join(" · ")}</small></div><span class="chev"></span></a>`)}</div>`
        : state.empty("산 악보가 없어요", "선생님이 필기한 악보를 악보마켓에서 살 수 있어요.", html`<a class="b" href="/market">악보마켓</a>`),
    );
  },

  async files(el) {
    el.innerHTML = '<div class="pn"><p class="note" style="margin-bottom:8px">연주 · 악보 파일이에요. 진행 중인 주문에 낸 파일은 주문이 끝난 뒤에 지울 수 있어요.</p><div id="fl"></div></div>';
    const listEl = el.querySelector("#fl");
    const draw = () =>
      view(listEl, () => api.myFiles(), ({ files }) =>
        files.length
          ? html`<div class="lst">${files.map((f) => html`<div><span class="st">${MEDIA_TYPE[f.fileType] ?? f.fileType}</span><div class="gr"><b>${f.order ? f.order.title || "코멘트" : "주문에 내지 않은 파일"}</b><small>${bytesText(f.fileSize)} · ${dateText(f.uploadedAt)} 올림${f.expiresAt ? ` · ${dateText(f.expiresAt)} 만료` : ""}</small></div>
              ${f.deletable ? html`<button type="button" class="b sm rd" data-del="${f.id}">삭제</button>` : html`<small class="note">진행 중</small>`}</div>`)}</div>`
          : state.empty("올린 파일이 없어요"),
      );
    await draw();
    listEl.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-del]");
      if (!b || !(await confirmDialog({ title: "파일 삭제", body: "지운 파일은 되살릴 수 없어요.", ok: "삭제", danger: true }))) return;
      busy(b, async () => {
        const r = await api.deleteMyFile(b.dataset.del);
        toast(r.status === "deleted" ? "삭제했어요" : "삭제를 접수했어요. 곧 지워져요");
        draw();
      });
    });
  },

  async settings(el) {
    // 알림 설정은 잠시 뺐다(사용자 요청 2026-12-08). 서버 API(/me/notification-settings)는 그대로 있다
    el.innerHTML = String(html`<div class="pn"><h3>약관 · 정보</h3><div class="lst"><a href="/terms"><div class="gr">서비스 이용약관</div><span class="chev"></span></a><a href="/privacy"><div class="gr">개인정보 처리방침</div><span class="chev"></span></a><a href="/refund"><div class="gr">환불 정책</div><span class="chev"></span></a></div></div>
      <div class="pn"><h3>계정</h3><div class="lst"><button type="button" id="out"><div class="gr">로그아웃</div><span class="chev"></span></button><button type="button" id="leave"><div class="gr" style="color:var(--red)">회원 탈퇴</div><span class="chev"></span></button></div></div>`);
    el.querySelector("#out").addEventListener("click", (e) => busy(e.currentTarget, logout));
    el.querySelector("#leave").addEventListener("click", async (e) => {
      const v = await confirmDialog({
        title: "회원 탈퇴",
        body: `<b>탈퇴하면 되돌릴 수 없어요.</b> 진행 중인 신청 · 예약이 있으면 끝나거나 취소한 뒤에 탈퇴할 수 있어요. 선생님은 받은 요청 · 확정된 레슨을 마치고, 남은 정산금을 받은 뒤에 탈퇴할 수 있어요.<br><br>
          <b>바로 지워지는 것</b><br>· 이름(별명) · 이메일 · 찜한 선생님 · 알림 받을 기기<br>· 올린 영상 · 악보는 지워져요<br>· 받은 코멘트 · 산 코멘트 노트도 볼 수 없어요<br>· 선생님으로 활동 중이었다면 프로필 · 상품 · 판매 중인 노트는 더 이상 보이지 않아요<br><br>
          <b>법에 따라 보관되는 것</b><br>· 주문 · 결제 · 환불 기록: 전자상거래법에 따라 5년 동안 보관해요. 이 기록은 분쟁 처리와 법에서 정한 경우에만 써요.<br>
          · 남기신 리뷰 · 질문은 이름 없이 ‘탈퇴한 회원’으로 남아요.<br><br>
          <b>다시 가입하면</b><br>· 같은 카카오 · 네이버 · 구글 계정으로 다시 로그인하면 <b>새 회원</b>으로 시작해요. 이전 주문 · 코멘트 · 리뷰는 이어지지 않아요.`,
        fields: [{ key: "reason", label: "떠나시는 이유(선택)", type: "textarea" }],
        ok: "탈퇴",
        danger: true,
      });
      if (!v) return;
      busy(e.currentTarget, async () => {
        try {
          await api.withdraw(v.reason?.trim() || undefined);
        } catch (err) {
          const code = err?.code;
          if (code === "user.has_open_orders" || code === "user.has_unpaid_settlements") {
            await confirmDialog({ title: "지금은 탈퇴할 수 없어요", body: code === "user.has_unpaid_settlements" ? "아직 받지 못한 정산금이 있어요. 남은 정산금을 받은 뒤에 탈퇴할 수 있어요." : "진행 중인 신청 · 예약이 있어요. 끝나거나 취소한 뒤에 탈퇴할 수 있어요. 선생님은 받은 요청 · 확정된 레슨을 먼저 마쳐 주세요.", ok: "확인", cancel: "닫기" });
            return;
          }
          throw err;
        }
        markReprompt();
        toast("탈퇴했어요. 그동안 이용해 주셔서 고마워요");
        await logout();
      });
    });
  },

  async help(el) {
    const logged = !!session.user;
    el.innerHTML = String(html`<div class="pn"><h3>자주 묻는 질문</h3><div id="faq"></div></div>
      <div class="pn"><h3>1:1 문의 ${logged ? html`<button type="button" class="b sm" id="ask" style="margin-left:auto">문의하기</button>` : ""}</h3><div id="inq"></div></div>
      <div class="pn"><h3>신고</h3><p class="note">선생님 · 리뷰 · 소개 영상에 문제가 있으면 그 선생님 프로필의 ‘신고하기’를 눌러 주세요. 운영팀이 확인하고 처리해요.</p></div>
      <div class="pn"><h3>이용 안내</h3><p class="note">처음 볼 때 나왔던 안내를 다시 볼 수 있어요.</p><div class="acts"><button type="button" class="b" id="tour">이용 안내 다시 보기</button>${logged && !isTeacher() ? html`<button type="button" class="b" id="reonb">관심 조건 다시 고르기</button>` : ""}</div></div>`);
    el.querySelector("#tour").onclick = () => tutorialDialog(isTeacher() ? "teacher" : "student");
    const reonb = el.querySelector("#reonb");
    if (reonb) reonb.onclick = async () => {
      const me = (await api.myProfile().catch(() => null))?.profile;
      if (await onboardingDialog(me)) toast("관심 조건을 저장했어요");
    };
    view(el.querySelector("#faq"), () => api.faqs(), ({ faqs }) =>
      faqs.length
        ? html`${faqs.map((f) => html`<details style="border-bottom:1px solid var(--line);padding:12px 0"><summary style="cursor:pointer;font-weight:600">${f.question}</summary><p style="margin-top:8px;white-space:pre-line;color:var(--sub)">${f.answer}</p></details>`)}`
        : state.empty("등록된 질문이 아직 없어요", "궁금한 점은 1:1 문의로 남겨 주세요."),
    );
    const inqEl = el.querySelector("#inq");
    const drawInq = () =>
      logged
        ? view(inqEl, () => api.inquiries(), ({ inquiries }) =>
            inquiries.length
              ? html`${inquiries.map((q) => {
                  const [n, c] = INQ_STATUS[q.status] ?? [q.status, "m"];
                  return html`<details style="border-bottom:1px solid var(--line);padding:12px 0"><summary style="cursor:pointer"><span class="st ${c}">${n}</span> <b>${q.title}</b> <small class="note">${dateText(q.createdAt)}</small></summary>
                    <p style="margin-top:8px;white-space:pre-line">${q.body}</p>${q.answer ? html`<div class="alert gd" style="margin-top:10px"><b>답변</b> <small class="note">${dateText(q.answeredAt, true)}</small><p style="margin-top:6px;white-space:pre-line">${q.answer}</p></div>` : ""}</details>`;
                })}`
              : state.empty("남긴 문의가 없어요"),
          )
        : (inqEl.innerHTML = String(state.empty("로그인하면 1:1 문의를 남길 수 있어요", "", html`<a class="b" href="/login?next=/help">로그인</a>`)));
    drawInq();
    el.querySelector("#ask")?.addEventListener("click", (e) => askInquiry(e.currentTarget, drawInq));
  },
};

/** 1:1 문의 쓰기. orderId를 주면 그 주문에 대한 문의 */
export async function askInquiry(btn, after, { orderId, category = "etc", title = "" } = {}) {
  const v = await confirmDialog({
    title: "1:1 문의",
    body: "운영팀이 확인하고 답변하면 고객센터의 1:1 문의에서 볼 수 있어요.",
    fields: [
      { key: "category", label: "종류", type: "select", options: INQ_CAT, value: category },
      { key: "title", label: "제목", required: true, value: title },
      { key: "body", label: "내용", type: "textarea", required: true },
    ],
    ok: "보내기",
  });
  if (!v) return;
  await busy(btn, async () => {
    await api.createInquiry({ category: v.category, title: v.title.trim(), body: v.body.trim(), ...(orderId ? { orderId } : {}) });
    toast("문의를 남겼어요");
    after?.();
  });
}
