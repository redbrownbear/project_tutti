import { finishSocialLogin, showJoinNotice } from "./login-flow.js";
import { api } from "./api.js";
import { finishPayment } from "./pay-flow.js";
import { captureRef } from "./referral.js";
import { createRouter, currentPath } from "./router.js";
import { routes } from "./routes.js";
import { isTeacher, landingAfterLogin, logout, onSession, refreshMe, session, whenReady, whenUserLoaded } from "./session.js";
import { html, toast } from "./shared/ui.js";

// 친구 초대 링크로 들어왔으면 추천 코드를 저장해 둔다(선생님 가입 때 씀)
captureRef();

if (!window.APP_CONFIG?.firebase?.apiKey) {
  console.info("Firebase 웹 설정이 비어 있어 로그인 없이 시작합니다 (js/config.js).");
}

// 앱 v14 하단 탭: 홈 · 내 수업 · 악보마켓 · 채팅 · 마이 (일정 탭은 빠짐 — 대회 일정 수집 중단)
const STUDENT_MENU = [
  ["/", "선생님 찾기", ["/", "/teachers", "/request"]],
  ["/orders", "내 수업", ["/orders", "/submissions", "/lessons"]],
  ["/market", "악보마켓", ["/market", "/notes"]],
  ["/chat", "채팅", ["/chat"]],
  ["/my", "마이", ["/my", "/help", "/join"]],
];
// 정산은 메뉴에서 빠지고 선생님 홈의 "정산" 카드로 들어간다(앱 v14)
const TEACHER_MENU = [
  ["/pro", "주문 관리", ["=/pro", "/pro/requests", "/orders", "/submissions", "/pro/settle"]],
  ["/pro/lessons", "레슨 일정", ["/pro/lessons", "/lessons"]],
  ["/pro/services", "상품 관리", ["/pro/services", "/pro/notes"]],
  ["/chat?as=expert", "채팅", ["/chat"]],
  ["/pro/profile", "마이페이지", ["/pro/profile"]],
];

let current = "/";
// 주문 상세 · 코멘트 보기는 수강생 · 선생님이 같이 쓰는 화면이라, 선생님 모드에서 들어왔으면 선생님 메뉴를 그대로 둔다
let teacherCtx = false;
let lessonPath = null;
const SHARED = /^\/(orders|submissions)\/[^/]+$|^\/chat(\/[^/]+)?$/;
// 로그인 확인이 늦어도(네트워크 · Firebase 불러오기 실패) 3초 뒤에는 오른쪽 버튼을 보여 준다
let headerTimedOut = false;
setTimeout(() => {
  headerTimedOut = true;
  drawHeader();
}, 3000);
function drawHeader() {
  const teacherMode = current.startsWith("/pro") || (teacherCtx && isTeacher() && (SHARED.test(current) || current === "/lessons"));
  const menu = teacherMode ? TEACHER_MENU : STUDENT_MENU;
  const cur = lessonPath && lessonPath === current ? "/lessons" : current;
  const on = (prefixes) => prefixes.some((p) => (p === "/" ? cur === "/" : p.startsWith("=") ? cur === p.slice(1) : cur === p || cur.startsWith(`${p}/`)));
  const name = session.me?.displayName || session.me?.email || "";
  const right = [];
  if (teacherMode) right.push(html`<a class="mswitch" href="/">수강생으로 전환</a>`);
  else if (isTeacher()) right.push(html`<a class="mswitch" href="/pro">선생님 모드</a>`);
  else if (session.expert) right.push(html`<a class="tjoin" href="/join">선생님 심사 현황</a>`);
  else right.push(html`<a class="tjoin" href="/join">선생님으로 시작하기</a>`);
  right.push(session.user
    ? html`<a class="hme" href="${teacherMode ? "/pro/profile" : "/my"}"><i>${(name || "나")[0]}</i><span>${name ? `${name} 님` : "내 정보"}</span></a>`
    : html`<a class="hlogin" href="/login">로그인</a>`);
  document.getElementById("hd").innerHTML = String(html`<div class="hd-in">
    <a class="logo" href="${teacherMode ? "/pro" : "/"}">Lesson Link${teacherMode ? html`<small>선생님</small>` : ""}</a>
    <nav class="mn" aria-label="주 메뉴">${menu.map((m) => html`<a href="${m[0]}" class="${on(m[2]) ? "on" : ""}">${m[1]}</a>`)}</nav>
    <div class="hr${session.ready || headerTimedOut ? "" : " wait"}">${right}</div></div>`);
}

const router = createRouter(routes, document.getElementById("app"), {
  notFound: (el) => {
    el.innerHTML = '<div class="wrap pgh"><h1>찾을 수 없는 화면이에요</h1><p><a class="lnk" href="/">홈으로</a></p></div>';
  },
  before: async (route, ctx) => {
    if (!route.auth && !route.teacher) return null;
    await whenReady();
    if (!session.user) return `/login?next=${encodeURIComponent(currentPath())}`;
    // 심사 중에 승인됐으면 이 탭의 정보는 아직 "심사 중"이다. 막기 전에 한 번 새로 받는다
    if (route.teacher && !isTeacher() && session.expert) await refreshMe();
    if (route.teacher && !isTeacher()) return "/join";
    return null;
  },
  after: (_route, ctx) => {
    current = ctx.path;
    if (current.startsWith("/pro") || ((current === "/lessons" || current === "/chat") && new URLSearchParams(location.search).get("as") === "expert")) teacherCtx = true;
    else if (!SHARED.test(current)) teacherCtx = false;
    drawHeader();
  },
});
// 주문 · 코멘트 화면은 링크(알림 · 공유)로 바로 들어와도 내 역할(선생님 · 수강생)에 맞는 메뉴를 보여 준다
window.addEventListener("lessonlink:role", (e) => {
  // detail: 'expert' | 'buyer' 또는 { role, lesson } — 레슨 주문 화면이면 '레슨' 메뉴에 불을 켠다(QA L-10)
  const d = typeof e.detail === "object" && e.detail ? e.detail : { role: e.detail };
  teacherCtx = d.role === "expert";
  lessonPath = d.lesson ? location.pathname : null;
  drawHeader();
});

// 푸터 사업자 정보 — 값은 js/config.js의 business에서. 빈 칸은 빼고 보여 준다
function drawFooter() {
  const b = window.APP_CONFIG?.business ?? {};
  const items = [
    ["상호", b.name],
    ["대표", b.ceo],
    ["사업자등록번호", b.bizNo],
    ["통신판매업 신고번호", b.mailOrderNo],
    ["주소", b.address],
    ["고객센터", b.phone],
    ["이메일", b.email],
    ["개인정보 보호책임자", b.privacyOfficer],
    ["호스팅 서비스 제공", b.hosting],
  ].filter((x) => x[1]);
  const digits = String(b.bizNo ?? "").replace(/\D/g, "");
  document.getElementById("ftbiz").innerHTML = String(html`<p>${items.map((x) => html`<span><em>${x[0]}</em> ${x[1]}</span>`)}${
    digits.length === 10 ? html`<a href="https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${digits}" target="_blank" rel="noopener">사업자정보 확인</a>` : ""
  }</p><p class="cp">© ${new Date().getFullYear()} ${b.name || "Lesson Link"}. All rights reserved.</p>`);
}
drawFooter();

onSession(drawHeader);
whenReady().then(drawHeader);
drawHeader();
// 카카오 · 네이버 로그인에서 돌아왔으면 먼저 마무리한다(로그인이 필요한 화면 확인이 그 뒤에 돌게)
const { error: loginError, joined, loggedIn } = await finishSocialLogin();
// 첫 화면으로 들어오면(방금 로그인했거나 로그인된 채로 사이트를 열었을 때) 승인된 선생님은 선생님 화면부터
// (2026-12-11 사용자 요청: 선생님이 됐으면 로그인 때 바로 선생님으로. 새로 가입한 사람은 아직 선생님이 아니라 그대로)
if (location.pathname === "/" && !location.search) {
  await (loggedIn ? whenUserLoaded() : whenReady());
  const to = landingAfterLogin("/");
  if (to !== "/") history.replaceState(null, "", to);
}
// 토스 결제창에서 돌아왔으면 로그인 상태를 확인한 뒤 승인한다
const payMessage = location.search.includes("paid=") || location.search.includes("payfail=") ? (await whenReady(), await finishPayment()) : null;
router.start();
if (loginError) toast(loginError);
if (joined) showJoinNotice(joined, { withdraw: () => api.withdraw("가입 직후 취소"), logout, toast }).catch((err) => toast(err?.message ?? "처리하지 못했어요"));
if (payMessage) toast(payMessage);
