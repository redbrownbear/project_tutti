// 사용자 웹 화면 목록 — 시안 web_v6 기준("/"는 로그인 전 소개 · 로그인 뒤 선생님 찾기). auth: 로그인 필요, teacher: 승인된 선생님만.
// 화면 코드는 그 화면을 열 때 받는다(첫 화면이 다른 화면 코드까지 기다리지 않게). 링크에 마우스를 올리면 미리 받는다(router.js).
import { lazy } from "./lazy.js";
import { session, whenReady } from "./session.js";

/** "/": 로그인 전이면 소개, 로그인 뒤면 선생님 찾기 */
const landing = lazy(() => import("./pages/landing.js"), (m) => m.landingPage);
const find = lazy(() => import("./pages/home.js"), (m) => m.findPage);
async function home(el, ctx) {
  await whenReady();
  return (session.user ? find : landing)(el, ctx);
}
home.load = () => whenReady().then(() => (session.user ? find : landing).load());

const my = (key) => lazy(() => import("./pages/my.js"), (m) => m.myPage(key));
const doc = (title) => lazy(() => import("./pages/docs.js"), (m) => m.docPage(title));

// pop: 마이페이지 안에서 눌렀을 때 팝업으로 여는 화면과 그 너비(router.js)
export const routes = [
  { path: "/", page: home },
  { path: "/find", page: find },
  { path: "/about", page: landing },
  { path: "/login", page: lazy(() => import("./pages/login.js"), (m) => m.loginPage) },
  { path: "/login/test", page: lazy(() => import("./pages/login.js"), (m) => m.testLoginPage) },
  // 짧은 주소(2026-12-16 사용자: PG 심사용 임시 테스트 주소 lesson-link.co/test)
  { path: "/test", page: lazy(() => import("./pages/login.js"), (m) => m.testLoginPage) },
  { path: "/teachers/:id", page: lazy(() => import("./pages/teacher.js"), (m) => m.teacherPage) },
  { path: "/request/:serviceId", page: lazy(() => import("./pages/request.js"), (m) => m.requestPage), auth: true },
  { path: "/orders", page: lazy(() => import("./pages/order-list.js"), (m) => m.ordersPage), auth: true, pop: 1060 },
  { path: "/orders/:id", page: lazy(() => import("./pages/orders.js"), (m) => m.orderPage), auth: true, pop: 1060 },
  { path: "/orders/:id/submit", page: lazy(() => import("./pages/submit.js"), (m) => m.submitPage), auth: true },
  { path: "/orders/:id/room", page: lazy(() => import("./pages/room.js"), (m) => m.roomPage), auth: true },
  { path: "/submissions/:id", page: lazy(() => import("./pages/viewer.js"), (m) => m.viewerPage), auth: true, pop: 1160 },
  // 웹 v15(2026-12-19): 첫 출시는 악보 코멘트 + 악보마켓만 — 레슨 화면 주소로 오면 내 코멘트 · 주문 관리로 보낸다
  { path: "/lessons", redirect: (ctx) => (ctx.query.as === "expert" ? "/pro" : "/orders") },
  { path: "/lesson", redirect: () => "/orders" },
  { path: "/notes/:id", page: lazy(() => import("./pages/notes.js"), (m) => m.notePage), pop: 1060 },
  { path: "/market", page: lazy(() => import("./pages/market.js"), (m) => m.marketPage) },
  { path: "/market/:id", page: lazy(() => import("./pages/market.js"), (m) => m.marketDetailPage) },
  { path: "/chat", page: lazy(() => import("./pages/chat.js"), (m) => m.chatListPage), auth: true },
  { path: "/chat/:id", page: lazy(() => import("./pages/chat.js"), (m) => m.chatPage), auth: true },
  { path: "/schedules", page: my("schedules"), pop: 900 },
  { path: "/my", page: my("home"), auth: true },
  { path: "/my/profile", page: my("profile"), auth: true, pop: 720 },
  { path: "/my/payments", page: my("payments"), auth: true, pop: 760 },
  { path: "/my/favorites", page: my("favorites"), auth: true, pop: 760 },
  { path: "/my/notes", page: my("notes"), auth: true },
  { path: "/my/notifications", page: my("notifications"), auth: true, pop: 680 },
  { path: "/my/files", page: my("files"), auth: true },
  { path: "/my/settings", page: my("settings"), auth: true },
  { path: "/help", page: my("help") },
  { path: "/join", page: lazy(() => import("./pages/join.js"), (m) => m.joinPage), auth: true },
  { path: "/pro", page: lazy(() => import("./pages/pro-orders.js"), (m) => m.proOrdersPage), teacher: true },
  // 받은 요청은 주문 관리로 합쳤다(웹 v15 ⑧)
  { path: "/pro/requests", redirect: () => "/pro" },
  { path: "/pro/lessons", redirect: () => "/pro" },
  { path: "/pro/services", page: lazy(() => import("./pages/pro-services.js"), (m) => m.proServicesPage), teacher: true },
  { path: "/pro/settle", page: lazy(() => import("./pages/pro-settle.js"), (m) => m.proSettlePage), teacher: true },
  { path: "/pro/notes/:id", page: lazy(() => import("./pages/pro-note.js"), (m) => m.proNotePage), teacher: true },
  { path: "/pro/profile", page: lazy(() => import("./pages/pro.js"), (m) => m.proProfilePage), teacher: true },
  { path: "/terms", page: doc("서비스 이용약관") },
  { path: "/privacy", page: doc("개인정보 처리방침") },
  { path: "/refund", page: doc("환불 정책") },
];
