// 관리자 웹 화면 목록. 메뉴 묶음 · 이름 · 순서는 시안 어드민 v8을 따른다.
// 시안에 없지만 실제 운영에 쓰는 메뉴(경력 서류 · 추천 보상 · 오픈 점검)는 가장 가까운 묶음에 둔다.
// badge는 대시보드 API가 주는 처리 대기 수의 이름, later는 「출시 뒤 메뉴 보기」를 눌러야 보이는 메뉴.
import { anonymityPage } from "./pages/anonymity.js";
import { careerLinesPage } from "./pages/careerLines.js";
import { categoriesPage, schoolsPage } from "./pages/catalog.js";
import { curationPage } from "./pages/curation.js";
import { dashboardPage } from "./pages/dashboard.js";
import { expertsPage } from "./pages/experts.js";
import { fieldsPage } from "./pages/fields.js";
import { fixRequestsPage } from "./pages/fixRequests.js";
import { onboardingItemsPage, signupPage } from "./pages/guides.js";
import { launchPage } from "./pages/launch.js";
import { lessonsPage } from "./pages/lessons.js";
import { loginPage } from "./pages/login.js";
import { arrangementsPage, notesPage } from "./pages/notes.js";
import { credentialsPage, filesPage, statsPage, videosPage } from "./pages/ops.js";
import { operatorsPage } from "./pages/operators.js";
import { ordersPage } from "./pages/orders.js";
import { paymentsPage } from "./pages/payments.js";
import { policiesPage } from "./pages/policies.js";
import { preregisterPage, profileItemsPage } from "./pages/later.js";
import { referralsPage } from "./pages/referrals.js";
import { schedulesPage } from "./pages/schedules.js";
import { settlementsPage } from "./pages/settlements.js";
import { inquiriesPage, reportsPage } from "./pages/support.js";
import { usersPage } from "./pages/users.js";

export const MENU = [
  { items: [{ path: "/", label: "대시보드", desc: "오늘 현황 · 숫자를 누르면 해당 목록으로 이동합니다", page: dashboardPage }] },
  {
    group: "회원",
    items: [
      { path: "/users", label: "회원", desc: "학생 · 선생님 목록과 이력 · 이용 정지", page: usersPage },
      { path: "/experts", label: "선생님 심사", badge: "pendingExperts", desc: "가입 심사 · 가입 7단계에서 적은 칸과 서류 확인", page: expertsPage },
      { path: "/expert-items", label: "선생님 가입 항목", desc: "가입 7단계 · 필수 / 선택 · 학생 필터와 검색에 걸리는 곳", page: onboardingItemsPage },
      { path: "/anonymity", label: "이름 가리기 심사", badge: "pendingAnonymity", desc: "선생님 「내 정보 → 공개 설정」에서 들어온 신청 · 사유 확인 · 승인 / 반려", page: anonymityPage },
      { path: "/documents", label: "경력 서류 확인", badge: "pendingDocuments", desc: "학력 · 재직 · 입상 서류를 확인하면 프로필에 '경력 확인됨'이 붙어요", page: credentialsPage },
      { path: "/videos", label: "소개 영상 검수", badge: "pendingMedia", desc: "선생님 프로필에 공개되는 영상의 검수", page: videosPage },
      { path: "/signup", label: "로그인 · 탈퇴", desc: "카카오 · 네이버 · 14세 미만 · 탈퇴한 회원", page: signupPage },
    ],
  },
  {
    group: "콘텐츠",
    items: [
      { path: "/notes", label: "악보마켓", badge: "pendingNotes", desc: "선생님이 올리거나 보관함에서 판매 신청한 악보 검수 · 가격 · 맛보기 · 판매", page: notesPage },
      { path: "/arrangements", label: "선생님 악보 판매", desc: "편곡 · 작곡 악보 · 저작권 확인 · 검수", page: arrangementsPage },
      { path: "/career-lines", label: "악보마켓 표시", badge: "pendingCareerLines", desc: "목록 · 상세의 선생님 이름 옆 괄호(대표 경력 한 줄) 확인", page: careerLinesPage },
    ],
  },
  {
    group: "거래",
    items: [
      { path: "/orders", label: "주문", desc: "악보 코멘트 주문 · 악보마켓 주문", page: ordersPage },
      { path: "/payments", label: "결제 · 환불", badge: "refundRequested", desc: "PG 결제 내역, 환불 대기, 자동 환불", page: paymentsPage },
      { path: "/settlements", label: "정산", desc: "정산 묶음 → 선생님별 명세 → 지급 · 세금 신고", page: settlementsPage },
      { path: "/fix-requests", label: "보완 · 마감", badge: "fixLate", desc: "코멘트 보완 요청 · 마감 하루 미루기 · 자료 수정 요청", page: fixRequestsPage },
      { path: "/referrals", label: "추천 보상", desc: "선생님을 추천한 분에게 주는 보상 — 직접 보낸 뒤 지급 완료로 기록해요", page: referralsPage },
    ],
  },
  {
    group: "운영",
    items: [
      { path: "/policies", label: "정책", desc: "수수료 · 기한 · 점수 · 선생님 찾기 기준. 바꾸면 새 주문부터 적용", page: policiesPage },
      { path: "/fields", label: "큰 분류 · 분야", desc: "음악 · 체육 · 언어튜터 · 연기 · 입시컨설팅의 오픈 여부와 악기 목록", page: fieldsPage },
      { path: "/curation", label: "선생님 찾기 · 큐레이션", desc: "찾기 화면 섹션 · 내 맞춤 필터 · 선생님 기본 순서", page: curationPage },
      { path: "/categories", label: "장르 · 악기", desc: "장르 → 악기 · 노출 순서 · 오픈 여부", page: categoriesPage },
      { path: "/schools", label: "출강 학교", desc: "학교 목록(국내 · 해외 · 약칭)", page: schoolsPage },
      { path: "/schedules", label: "일정", badge: "pendingCandidates", desc: "학생 「일정」에 보이는 콩쿠르 · 입시 · 오디션 목록과 자동 수집 후보", page: schedulesPage },
      { path: "/files", label: "파일", badge: "deleteFailed", desc: "저장소 사용량 · 보관 기한 · 지우지 못한 파일", page: filesPage },
      { path: "/reports", label: "리뷰 · 분쟁", badge: "openReports", desc: "리뷰 · 학생 신고 · 분쟁 처리", page: reportsPage },
      { path: "/inquiries", label: "문의 · 공지", badge: "openInquiries", desc: "1:1 문의 · 자주 묻는 질문", page: inquiriesPage },
      { path: "/stats", label: "통계", desc: "거래액 · 수수료 수익 · 회신일 · 재신청률", page: statsPage },
    ],
  },
  {
    group: "설정",
    items: [
      { path: "/operators", label: "운영 설정", desc: "운영자 계정 · 작업 기록", page: operatorsPage },
      { path: "/launch", label: "오픈 점검", desc: "결제사 키만 넣으면 열 수 있는지 — 결제 · 정산 · 테스트 스위치 · 정책값", page: launchPage },
    ],
  },
  {
    group: "출시 범위",
    later: true,
    items: [
      { path: "/lessons", label: "레슨 예약 · 변경 요청", desc: "다가오는 레슨 · 온라인 레슨 · 시간 변경 요청 · 취소 사유(KST)", page: lessonsPage },
      { path: "/preregister", label: "오픈예정 사전 등록", desc: "오픈예정 분야의 선생님 미리 등록 · 학생 오픈 알림", page: preregisterPage },
      { path: "/profile-items", label: "선생님 프로필 항목", desc: "커리큘럼 · 취미 카드 · 받는 나이 · 학교 상태", page: profileItemsPage },
    ],
  },
];

/** 예전 주소(알림 · 즐겨찾기)는 새 메뉴로 보낸다 */
const MOVED = { "/audit-logs": "/operators?tab=logs" };

export const routes = [
  { path: "/login", title: "관리자 로그인", desc: "", page: loginPage },
  ...MENU.flatMap((g) => g.items.map((m) => ({ title: m.label, later: !!g.later, ...m }))),
  ...Object.entries(MOVED).map(([path, to]) => ({ path, title: "", desc: "", page: () => location.replace(`#${to}`) })),
];
