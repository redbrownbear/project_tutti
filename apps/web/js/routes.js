// 사용자 웹 화면 목록 — 시안 web_v6 기준("/"는 로그인 전 소개 · 로그인 뒤 선생님 찾기). auth: 로그인 필요, teacher: 승인된 선생님만.
import { chatListPage, chatPage } from "./pages/chat.js";
import { docPage } from "./pages/docs.js";
import { marketDetailPage, marketPage } from "./pages/market.js";
import { findPage, homePage } from "./pages/home.js";
import { landingPage } from "./pages/landing.js";
import { joinPage } from "./pages/join.js";
import { lessonsPage } from "./pages/lessons.js";
import { loginPage, testLoginPage } from "./pages/login.js";
import { myPage } from "./pages/my.js";
import { notePage, proNotePage } from "./pages/notes.js";
import { orderPage } from "./pages/orders.js";
import { ordersPage } from "./pages/order-list.js";
import { proLessonsPage } from "./pages/pro-lessons.js";
import { proHomePage, proProfilePage, proRequestsPage } from "./pages/pro.js";
import { proServicesPage } from "./pages/pro-services.js";
import { proSettlePage } from "./pages/pro-settle.js";
import { requestPage } from "./pages/request.js";
import { roomPage } from "./pages/room.js";
import { schedulesPage } from "./pages/schedules.js";
import { submitPage } from "./pages/submit.js";
import { teacherPage } from "./pages/teacher.js";
import { viewerPage } from "./pages/viewer.js";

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
  { path: "/orders", page: ordersPage, auth: true },
  { path: "/orders/:id", page: orderPage, auth: true },
  { path: "/orders/:id/submit", page: submitPage, auth: true },
  { path: "/orders/:id/room", page: roomPage, auth: true },
  { path: "/submissions/:id", page: viewerPage, auth: true },
  { path: "/lessons", page: lessonsPage, auth: true },
  { path: "/notes/:id", page: notePage },
  { path: "/market", page: marketPage },
  { path: "/market/:id", page: marketDetailPage },
  { path: "/chat", page: chatListPage, auth: true },
  { path: "/chat/:id", page: chatPage, auth: true },
  { path: "/schedules", page: schedulesPage },
  { path: "/my", page: myPage("home"), auth: true },
  { path: "/my/profile", page: myPage("profile"), auth: true },
  { path: "/my/payments", page: myPage("payments"), auth: true },
  { path: "/my/favorites", page: myPage("favorites"), auth: true },
  { path: "/my/notes", page: myPage("notes"), auth: true },
  { path: "/my/files", page: myPage("files"), auth: true },
  { path: "/my/settings", page: myPage("settings"), auth: true },
  { path: "/help", page: myPage("help") },
  { path: "/join", page: joinPage, auth: true },
  { path: "/pro", page: proHomePage, teacher: true },
  { path: "/pro/requests", page: proRequestsPage, teacher: true },
  { path: "/pro/lessons", page: proLessonsPage, teacher: true },
  { path: "/pro/services", page: proServicesPage, teacher: true },
  { path: "/pro/settle", page: proSettlePage, teacher: true },
  { path: "/pro/notes/:id", page: proNotePage, teacher: true },
  { path: "/pro/profile", page: proProfilePage, teacher: true },
  { path: "/terms", page: docPage("서비스 이용약관") },
  { path: "/privacy", page: docPage("개인정보 처리방침") },
  { path: "/refund", page: docPage("환불 정책") },
];
