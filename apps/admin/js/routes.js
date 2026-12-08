// 관리자 웹 화면 목록 — docs/architecture/mvp-structure.md 6장과 맞춘다. 관리자 역할 확인은 서버가 한다.
import { placeholder } from "./pages/placeholder.js";

export const routes = [
  { path: "/", page: placeholder("전문가 검토", ["GET /admin/experts", "POST /admin/experts/:id/approve", "POST /admin/experts/:id/reject"]) },
  { path: "/login", page: placeholder("관리자 로그인", ["Firebase Auth", "GET /auth/me"]) },
  { path: "/experts", page: placeholder("전문가 검토", ["GET /admin/experts", "POST /admin/experts/:id/approve", "POST /admin/experts/:id/reject"]) },
  { path: "/users", page: placeholder("사용자", ["GET /admin/users"]) },
  { path: "/orders", page: placeholder("주문", ["GET /admin/orders"]) },
  { path: "/payments", page: placeholder("결제 · 환불", ["GET /admin/payments"]) },
  { path: "/settlements", page: placeholder("정산", ["GET /admin/settlements"]) },
  { path: "/reports", page: placeholder("신고", ["GET /admin/reports"]) },
  { path: "/media-failures", page: placeholder("파일 삭제 실패", ["GET /admin/media/deletion-failures"]) },
  { path: "/categories", page: placeholder("카테고리", ["GET /admin/categories"]) },
  { path: "/audit-logs", page: placeholder("작업 기록", ["GET /admin/audit-logs"]) },
];
