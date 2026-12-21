// 관리자 웹 화면 목록. 메뉴 구성은 시안 admin_v5를 따른다. ready가 없는 메뉴는 서버 API가 아직 없다.
import { expertsPage } from "./pages/experts.js";
import { fixRequestsPage } from "./pages/fixRequests.js";
import { anonymityPage } from "./pages/anonymity.js";
import { careerLinesPage } from "./pages/careerLines.js";
import { loginPage } from "./pages/login.js";
import { notesPage } from "./pages/notes.js";
import { auditPage, credentialsPage, dashboardPage, filesPage, statsPage } from "./pages/ops.js";
import { categoriesPage, schoolsPage } from "./pages/catalog.js";
import { schedulesPage } from "./pages/schedules.js";
import { lessonsPage } from "./pages/lessons.js";
import { ordersPage } from "./pages/orders.js";
import { paymentsPage } from "./pages/payments.js";
import { policiesPage } from "./pages/policies.js";
import { launchPage } from "./pages/launch.js";
import { settlementsPage } from "./pages/settlements.js";
import { readyPage } from "./pages/ready.js";
import { referralsPage } from "./pages/referrals.js";
import { inquiriesPage, reportsPage } from "./pages/support.js";
import { usersPage } from "./pages/users.js";

export const MENU = [
  { items: [{ path: "/", label: "대시보드", ready: true, title: "대시보드", desc: "지금 처리할 일", page: dashboardPage }] },
  {
    group: "회원",
    items: [
      { path: "/users", label: "회원", title: "회원", ready: true, desc: "학생 · 선생님 검색, 이용 정지, 관리자 지정", page: usersPage },
      { path: "/experts", label: "선생님 심사", ready: true, title: "선생님 심사", desc: "프로필을 보고 승인하거나 반려해요", page: expertsPage },
      { path: "/anonymity", label: "이름 가리기", title: "이름 가리기 신청", ready: true, desc: "겸직 규정 등으로 실명을 가리려는 선생님의 신청 — 승인하면 공개 화면에 ‘김OO’로 보여요", page: anonymityPage },
      { path: "/videos", label: "경력 서류 · 소개 영상", title: "경력 서류 · 소개 영상", ready: true, desc: "서류를 확인하면 '경력 확인됨', 영상은 승인해야 프로필에 보여요", page: credentialsPage },
    ],
  },
  {
    group: "거래",
    items: [
      { path: "/career-lines", label: "악보마켓 표시", title: "악보마켓 표시 · 대표 경력 한 줄", ready: true, desc: "선생님 이름 옆 괄호에 보일 대표 경력 한 줄 — 서류로 확인한 것만 공개돼요", page: careerLinesPage },
      { path: "/notes", label: "코멘트 노트", title: "코멘트 노트", ready: true, desc: "선생님이 올린 필기 악보 검수 · 판매 중지", page: notesPage },
      { path: "/orders", label: "주문", title: "주문", ready: true, desc: "주문 검색 · 상태 이력 · 관리자 환불", page: ordersPage },
      { path: "/fix-requests", label: "코멘트 보완 요청", title: "코멘트 보완 요청", ready: true, desc: "학생이 요청한 코멘트 보완 — 선생님 답이 없거나 학생이 이견을 내면 운영팀이 확인해요", page: fixRequestsPage },
      { path: "/lessons", label: "레슨 예약", title: "레슨 예약", ready: true, desc: "다가오는 레슨 · 시간 변경 요청 · 취소 사유(KST)", page: lessonsPage },
      { path: "/payments", label: "결제 · 환불", title: "결제 · 환불", ready: true, desc: "결제 내역과 결제 취소가 안 된 환불 다시 시도", page: paymentsPage },
      { path: "/settlements", label: "정산", title: "정산", ready: true, desc: "지급일이 된 정산을 정산지급대행(페이플)으로 선생님 계좌에 보내요", page: settlementsPage },
      { path: "/referrals", label: "추천 보상", title: "추천 보상", ready: true, desc: "선생님을 추천한 분에게 주는 보상 — 직접 보낸 뒤 지급 완료로 기록해요", page: referralsPage },
    ],
  },
  {
    group: "운영",
    items: [
      { path: "/reports", label: "리뷰 · 분쟁", title: "리뷰 · 분쟁", ready: true, desc: "선생님 · 리뷰 · 소개 영상 신고 처리", page: reportsPage },
      { path: "/inquiries", label: "문의 · FAQ", title: "문의 · FAQ", ready: true, desc: "1:1 문의 답변과 자주 묻는 질문 관리", page: inquiriesPage },
      { path: "/schedules", label: "일정", title: "일정", ready: true, desc: "콩쿠르 · 입시 · 오디션 일정 등록", page: schedulesPage },
      { path: "/files", label: "파일", title: "파일", ready: true, desc: "보관 기간이 지나 지우지 못한 파일", page: filesPage },
      { path: "/stats", label: "통계", title: "통계", ready: true, desc: "기간별 주문 · 매출 · 가입", page: statsPage },
    ],
  },
  {
    group: "설정",
    items: [
      { path: "/launch", label: "오픈 점검", title: "오픈 점검", ready: true, desc: "결제사 키만 넣으면 열 수 있는지 — 결제 · 정산 · 테스트 스위치 · 정책값", page: launchPage },
      { path: "/policies", label: "정책", title: "정책", ready: true, desc: "가격 범위 · 마감 · 보관 기간 · 수수료 — 정해지면 여기서 바꿔요", page: policiesPage },
      { path: "/categories", label: "분야 · 노출", title: "분야 · 노출", ready: true, desc: "장르 · 악기 추가와 노출 순서 · 오픈 예정", page: categoriesPage },
      { path: "/schools", label: "학교", title: "학교", ready: true, desc: "선생님 프로필에 고르는 출신 · 출강 학교 목록", page: schoolsPage },
      { path: "/audit-logs", label: "운영 기록", title: "운영 기록", ready: true, desc: "관리자가 한 작업 기록", page: auditPage },
    ],
  },
];

export const routes = [
  { path: "/login", title: "관리자 로그인", desc: "", page: loginPage },
  ...MENU.flatMap((g) => g.items).map((m) => ({ ...m, page: m.page ?? readyPage(m) })),
];
