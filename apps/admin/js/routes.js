// 관리자 웹 화면 목록. 메뉴 구성은 시안 admin_v5를 따른다. ready가 없는 메뉴는 서버 API가 아직 없다.
import { dashboardPage } from "./pages/dashboard.js";
import { expertsPage } from "./pages/experts.js";
import { loginPage } from "./pages/login.js";
import { notesPage } from "./pages/notes.js";
import { ordersPage } from "./pages/orders.js";
import { paymentsPage } from "./pages/payments.js";
import { policiesPage } from "./pages/policies.js";
import { settlementsPage } from "./pages/settlements.js";
import { readyPage } from "./pages/ready.js";
import { inquiriesPage, reportsPage } from "./pages/support.js";
import { usersPage } from "./pages/users.js";
import { api } from "./api.js";

export const MENU = [
  { items: [{ path: "/", label: "대시보드", ready: true, title: "대시보드", desc: "지금 처리할 일", page: dashboardPage }] },
  {
    group: "회원",
    items: [
      { path: "/users", label: "회원", title: "회원", ready: true, desc: "수강생 · 선생님 검색과 이용 정지", page: usersPage },
      { path: "/experts", label: "선생님 심사", ready: true, title: "선생님 심사", desc: "프로필을 보고 승인하거나 반려해요", page: expertsPage },
      { path: "/videos", label: "소개 영상 검수", title: "소개 영상 검수", desc: "선생님 프로필에 올라가는 소개 영상", load: api.introVideos },
    ],
  },
  {
    group: "거래",
    items: [
      { path: "/notes", label: "코멘트 노트", title: "코멘트 노트", ready: true, desc: "선생님이 올린 필기 악보 검수 · 판매 중지", page: notesPage },
      { path: "/orders", label: "주문", title: "주문", ready: true, desc: "주문 검색 · 상태 이력 · 관리자 환불", page: ordersPage },
      { path: "/payments", label: "결제 · 환불", title: "결제 · 환불", ready: true, desc: "결제 내역과 결제 취소가 안 된 환불 다시 시도", page: paymentsPage },
      { path: "/settlements", label: "정산", title: "정산", ready: true, desc: "지급일이 된 정산을 보내고 지급 완료로 기록해요", page: settlementsPage },
    ],
  },
  {
    group: "운영",
    items: [
      { path: "/reports", label: "리뷰 · 분쟁", title: "리뷰 · 분쟁", ready: true, desc: "선생님 · 리뷰 · 소개 영상 신고 처리", page: reportsPage },
      { path: "/inquiries", label: "문의 · FAQ", title: "문의 · FAQ", ready: true, desc: "1:1 문의 답변과 자주 묻는 질문 관리", page: inquiriesPage },
      { path: "/files", label: "파일", title: "파일", desc: "보관 기간이 지나 지우지 못한 파일", load: api.mediaFailures },
      { path: "/stats", label: "통계", title: "통계", desc: "기간별 주문 · 매출 · 가입", load: api.stats },
    ],
  },
  {
    group: "설정",
    items: [
      { path: "/policies", label: "정책", title: "정책", ready: true, desc: "가격 범위 · 마감 · 보관 기간 · 수수료 — 정해지면 여기서 바꿔요", page: policiesPage },
      { path: "/categories", label: "분야 · 노출", title: "분야 · 노출", desc: "장르 · 악기 추가와 노출 순서", load: api.categories },
      { path: "/schools", label: "출강 학교", title: "출강 학교", desc: "선생님 프로필에 고르는 학교 목록", load: api.schools },
      { path: "/audit-logs", label: "운영 기록", title: "운영 기록", desc: "관리자가 한 작업 기록", load: api.auditLogs },
    ],
  },
];

export const routes = [
  { path: "/login", title: "관리자 로그인", desc: "", page: loginPage },
  ...MENU.flatMap((g) => g.items).map((m) => ({ ...m, page: m.page ?? readyPage(m) })),
];
