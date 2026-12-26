// 사용자 웹 화면 목록 — 시안 web_v6 기준("/"는 로그인 전 소개 · 로그인 뒤 선생님 찾기). auth: 로그인 필요, teacher: 승인된 선생님만.
import { chatListPage, chatPage } from "./pages/chat.js";
import { docPage } from "./pages/docs.js";
import { marketDetailPage, marketPage } from "./pages/market.js";
import { findPage, homePage } from "./pages/home.js";
import { landingPage } from "./pages/landing.js";
import { joinPage } from "./pages/join.js";
import { loginPage, testLoginPage } from "./pages/login.js";
import { myPage } from "./pages/my.js";
import { notePage } from "./pages/notes.js";
import { proNotePage } from "./pages/pro-note.js";
import { orderPage } from "./pages/orders.js";
import { ordersPage } from "./pages/order-list.js";
import { proProfilePage } from "./pages/pro.js";
import { proOrdersPage } from "./pages/pro-orders.js";
import { proServicesPage } from "./pages/pro-services.js";
import { proSettlePage } from "./pages/pro-settle.js";
import { requestPage } from "./pages/request.js";
import { roomPage } from "./pages/room.js";
import { submitPage } from "./pages/submit.js";
import { teacherPage } from "./pages/teacher.js";
import { viewerPage } from "./pages/viewer.js";

// pop: 마이페이지 안에서 눌렀을 때 팝업으로 여는 화면과 그 너비(router.js)
export const routes = [
  { path: "/", page: homePage },
  { path: "/find", page: findPage },
  { path: "/about", page: landingPage },
  { path: "/login", page: loginPage },
  { path: "/login/test", page: testLoginPage },
  // 짧은 주소(2026-12-16 사용자: PG 심사용 임시 테스트 주소 lesson-link.co/test)
  { path: "/test", page: testLoginPage },
  { path: "/teachers/:id", page: teacherPage },
  { path: "/request/:serviceId", page: requestPage, auth: true },
  { path: "/orders", page: ordersPage, auth: true, pop: 1060 },
  { path: "/orders/:id", page: orderPage, auth: true, pop: 1060 },
  { path: "/orders/:id/submit", page: submitPage, auth: true },
  { path: "/orders/:id/room", page: roomPage, auth: true },
  { path: "/submissions/:id", page: viewerPage, auth: true, pop: 1160 },
  // 웹 v15(2026-12-19): 첫 출시는 악보 코멘트 + 악보마켓만 — 레슨 화면 주소로 오면 내 코멘트 · 주문 관리로 보낸다
  { path: "/lessons", redirect: (ctx) => (ctx.query.as === "expert" ? "/pro" : "/orders") },
  { path: "/lesson", redirect: () => "/orders" },
  { path: "/notes/:id", page: notePage, pop: 1060 },
  { path: "/market", page: marketPage },
  { path: "/market/:id", page: marketDetailPage },
  { path: "/chat", page: chatListPage, auth: true },
  { path: "/chat/:id", page: chatPage, auth: true },
  { path: "/schedules", page: myPage("schedules"), pop: 900 },
  { path: "/my", page: myPage("home"), auth: true },
  { path: "/my/profile", page: myPage("profile"), auth: true, pop: 720 },
  { path: "/my/payments", page: myPage("payments"), auth: true, pop: 760 },
  { path: "/my/favorites", page: myPage("favorites"), auth: true, pop: 760 },
  { path: "/my/notes", page: myPage("notes"), auth: true },
  { path: "/my/notifications", page: myPage("notifications"), auth: true, pop: 680 },
  { path: "/my/files", page: myPage("files"), auth: true },
  { path: "/my/settings", page: myPage("settings"), auth: true },
  { path: "/help", page: myPage("help") },
  { path: "/join", page: joinPage, auth: true },
  { path: "/pro", page: proOrdersPage, teacher: true },
  // 받은 요청은 주문 관리로 합쳤다(웹 v15 ⑧)
  { path: "/pro/requests", redirect: () => "/pro" },
  { path: "/pro/lessons", redirect: () => "/pro" },
  { path: "/pro/services", page: proServicesPage, teacher: true },
  { path: "/pro/settle", page: proSettlePage, teacher: true },
  { path: "/pro/notes/:id", page: proNotePage, teacher: true },
  { path: "/pro/profile", page: proProfilePage, teacher: true },
  { path: "/terms", page: docPage("서비스 이용약관") },
  { path: "/privacy", page: docPage("개인정보 처리방침") },
  { path: "/refund", page: docPage("환불 정책") },
];
