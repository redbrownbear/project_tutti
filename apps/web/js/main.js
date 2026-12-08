import { finishSocialLogin } from "./login-flow.js";
import { finishPayment } from "./pay-flow.js";
import { createRouter } from "./router.js";
import { routes } from "./routes.js";
import { isTeacher, onSession, session, whenReady } from "./session.js";
import { html, toast } from "./shared/ui.js";

if (!window.APP_CONFIG?.firebase?.apiKey) {
  console.info("Firebase 웹 설정이 비어 있어 로그인 없이 시작합니다 (js/config.js).");
}

const STUDENT_MENU = [
  ["#/", "선생님 찾기", ["/", "/teachers", "/request", "/notes"]],
  ["#/orders", "내 코멘트", ["/orders", "/submissions"]],
  ["#/lessons", "레슨", ["/lessons"]],
  ["#/schedules", "일정", ["/schedules"]],
  ["#/my", "마이", ["/my", "/help", "/join"]],
];
const TEACHER_MENU = [
  ["#/pro", "주문 관리", ["=/pro", "/pro/requests", "/orders", "/submissions"]],
  ["#/pro/services", "상품 관리", ["/pro/services", "/pro/notes"]],
  ["#/pro/settle", "정산", ["/pro/settle"]],
  ["#/pro/profile", "마이페이지", ["/pro/profile"]],
];

let current = "/";
// 로그인 확인이 늦어도(네트워크 · Firebase 불러오기 실패) 3초 뒤에는 오른쪽 버튼을 보여 준다
let headerTimedOut = false;
setTimeout(() => {
  headerTimedOut = true;
  drawHeader();
}, 3000);
function drawHeader() {
  const teacherMode = current.startsWith("/pro");
  const menu = teacherMode ? TEACHER_MENU : STUDENT_MENU;
  const on = (prefixes) => prefixes.some((p) => (p === "/" ? current === "/" : p.startsWith("=") ? current === p.slice(1) : current === p || current.startsWith(`${p}/`)));
  const name = session.me?.displayName || session.me?.email || "";
  const right = [];
  if (teacherMode) right.push(html`<a class="mswitch" href="#/">수강생으로 전환</a>`);
  else if (isTeacher()) right.push(html`<a class="mswitch" href="#/pro">선생님 모드</a>`);
  else if (session.expert) right.push(html`<a class="tjoin" href="#/join">선생님 심사 현황</a>`);
  else right.push(html`<a class="tjoin" href="#/join">선생님으로 시작하기</a>`);
  right.push(session.user
    ? html`<a class="hme" href="${teacherMode ? "#/pro/profile" : "#/my"}"><i>${(name || "나")[0]}</i><span>${name ? `${name} 님` : "내 정보"}</span></a>`
    : html`<a class="hlogin" href="#/login">로그인</a>`);
  document.getElementById("hd").innerHTML = String(html`<div class="hd-in">
    <a class="logo" href="${teacherMode ? "#/pro" : "#/"}">Lesson Link${teacherMode ? html`<small>선생님</small>` : ""}</a>
    <nav class="mn" aria-label="주 메뉴">${menu.map((m) => html`<a href="${m[0]}" class="${on(m[2]) ? "on" : ""}">${m[1]}</a>`)}</nav>
    <div class="hr${session.ready || headerTimedOut ? "" : " wait"}">${right}</div></div>`);
}

const router = createRouter(routes, document.getElementById("app"), {
  notFound: (el) => {
    el.innerHTML = '<div class="wrap pgh"><h1>찾을 수 없는 화면이에요</h1><p><a class="lnk" href="#/">홈으로</a></p></div>';
  },
  before: async (route, ctx) => {
    if (!route.auth && !route.teacher) return null;
    await whenReady();
    if (!session.user) return `#/login?next=${encodeURIComponent(location.hash.slice(1) || "/")}`;
    if (route.teacher && !isTeacher()) return "#/join";
    return null;
  },
  after: (_route, ctx) => {
    current = ctx.path;
    drawHeader();
  },
});

onSession(drawHeader);
whenReady().then(drawHeader);
drawHeader();
// 카카오 · 네이버 로그인에서 돌아왔으면 먼저 마무리한다(로그인이 필요한 화면 확인이 그 뒤에 돌게)
const loginError = await finishSocialLogin();
// 토스 결제창에서 돌아왔으면 로그인 상태를 확인한 뒤 승인한다
const payMessage = location.search.includes("paid=") || location.search.includes("payfail=") ? (await whenReady(), await finishPayment()) : null;
router.start();
if (loginError) toast(loginError);
if (payMessage) toast(payMessage);
