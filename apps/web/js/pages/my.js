// 마이 — 마이 홈 · 내 정보 · 결제 내역 · 찜 · 알림 · 내 파일 · 설정 · 고객센터.
// 서버에 없는 항목은 '준비 중'으로 보여 준다(가짜 목록을 만들지 않는다).
import { api } from "../api.js";
import { isTeacher, logout, session, whenReady } from "../session.js";
import { busy, html, state, view } from "../shared/ui.js";
import { EXPERT_STATUS } from "../labels.js";

const MENU = [
  ["home", "#/my", "마이 홈"],
  ["profile", "#/my/profile", "내 정보"],
  ["payments", "#/my/payments", "결제 내역"],
  ["favorites", "#/my/favorites", "찜한 선생님"],
  ["notifications", "#/my/notifications", "알림"],
  ["files", "#/my/files", "내 파일 관리"],
  ["settings", "#/my/settings", "설정"],
  ["help", "#/help", "고객센터"],
];
const TITLE = { home: ["마이", "My Page"], profile: ["내 정보", "Profile"], payments: ["결제 내역", "Payments"], favorites: ["찜한 선생님", "Favorites"], notifications: ["알림", "Notifications"], files: ["내 파일 관리", "Files"], settings: ["설정", "Settings"], help: ["고객센터", "Help"] };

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
    await BODY[key](el.querySelector("#body"));
  };
}

const notReadyBox = (fn) => async (el) => {
  el.innerHTML = '<div class="pn"></div>';
  await view(el.firstElementChild, fn, () => null);
};

const BODY = {
  async home(el) {
    el.innerHTML = String(html`<div class="pn"><h3>최근 신청</h3><div id="recent"></div><p style="margin-top:12px"><a class="lnk" href="#/orders">전체 보기</a></p></div><div id="tban"></div>`);
    view(el.querySelector("#recent"), () => api.orders({ role: "buyer", limit: 3 }), ({ orders }) =>
      orders.length
        ? html`<div class="lst">${orders.map((o) => html`<a href="#/orders/${o.id}"><div class="gr"><b>${o.service?.title ?? "코멘트"}</b><small>${o.service?.expertDisplayName ?? ""} 선생님</small></div><span class="chev"></span></a>`)}</div>`
        : state.empty("아직 신청이 없어요", "", html`<a class="b" href="#/">선생님 찾기</a>`),
    );
    const ex = session.expert;
    el.querySelector("#tban").innerHTML = String(
      isTeacher()
        ? html`<div class="tban"><div><h3>선생님 심사가 승인됐어요</h3><p>‘선생님 모드’에서 받은 요청과 상품을 관리할 수 있어요.</p></div><a class="b" href="#/pro">선생님 모드로</a></div>`
        : ex
          ? html`<div class="tban"><div><h3>선생님 신청 상태: ${EXPERT_STATUS[ex.status]?.[0] ?? ex.status}</h3><p>${ex.reviewNote ?? "운영팀이 확인하고 있어요."}</p></div><a class="b" href="#/join">신청 내용 보기</a></div>`
          : html`<div class="tban"><div><h3>가르치는 분이신가요?</h3><p>선생님으로 가입하고 코멘트로 수익을 만들 수 있어요.</p></div><a class="b" href="#/join">선생님 가입하기</a></div>`,
    );
  },
  async profile(el) {
    const m = session.me ?? {};
    el.innerHTML = String(html`<div class="pn"><p class="note">선생님이 코멘트할 때 참고해요. 이름은 선생님에게만 보여요.</p>
      <label class="lab">이름</label><input class="inp" id="nm" value="${m.displayName ?? ""}">
      <label class="lab">이메일</label><input class="inp" value="${m.email ?? ""}" disabled>
      <label class="lab">악기 · 분야, 목표, 수준</label><p class="note">서버에 저장할 곳이 아직 없어요.</p>
      <p style="margin-top:20px;text-align:right"><button type="button" class="b dk" id="save">저장하기</button></p></div>`);
    el.querySelector("#save").addEventListener("click", (e) => busy(e.currentTarget, () => api.updateMe({ displayName: el.querySelector("#nm").value.trim() })));
  },
  payments: notReadyBox(() => api.payments()),
  favorites: notReadyBox(() => api.favorites()),
  notifications: notReadyBox(() => api.notifications()),
  files: notReadyBox(() => api.myFiles()),
  async settings(el) {
    el.innerHTML = String(html`<div class="pn"><h3>알림</h3><div id="noti"></div></div>
      <div class="pn"><h3>약관 · 정보</h3><div class="lst"><a href="#/terms"><div class="gr">서비스 이용약관</div><span class="chev"></span></a><a href="#/privacy"><div class="gr">개인정보 처리방침</div><span class="chev"></span></a><a href="#/refund"><div class="gr">환불 정책</div><span class="chev"></span></a></div></div>
      <div class="pn"><h3>계정</h3><div class="lst"><button type="button" id="out"><div class="gr">로그아웃</div><span class="chev"></span></button><button type="button" id="leave"><div class="gr" style="color:var(--red)">회원 탈퇴</div><span class="chev"></span></button></div></div>`);
    view(el.querySelector("#noti"), () => api.notificationSettings(), () => null);
    el.querySelector("#out").addEventListener("click", (e) => busy(e.currentTarget, logout));
    el.querySelector("#leave").addEventListener("click", (e) => busy(e.currentTarget, () => api.withdraw()));
  },
  async help(el) {
    el.innerHTML = String(html`<div class="pn"><h3>자주 묻는 질문</h3><div id="faq"></div></div>
      <div class="pn"><h3>1:1 문의</h3><div id="inq"></div></div>
      <div class="pn"><h3>신고</h3><button type="button" class="b" id="rep">선생님 · 리뷰 · 영상 신고하기</button></div>`);
    view(el.querySelector("#faq"), () => api.faqs(), () => null);
    view(el.querySelector("#inq"), () => api.inquiries(), () => null);
    el.querySelector("#rep").addEventListener("click", (e) => busy(e.currentTarget, () => api.report()));
  },
};
