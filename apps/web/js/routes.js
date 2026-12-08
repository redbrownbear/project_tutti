// 사용자 웹 화면 목록 — docs/architecture/mvp-structure.md 6장과 맞춘다.
import { placeholder } from "./pages/placeholder.js";

export const routes = [
  { path: "/", page: placeholder("홈 · 카테고리", ["GET /categories"]) },
  { path: "/login", page: placeholder("로그인", ["Firebase Auth", "GET /auth/me"]) },
  { path: "/experts", page: placeholder("전문가 찾기", ["GET /experts"]) },
  { path: "/experts/:id", page: placeholder("전문가 상세 · 서비스", ["GET /experts/:id", "GET /experts/:id/services"]) },
  { path: "/orders/new", page: placeholder("주문 · 결제", ["POST /orders", "POST /payments/*"]) },
  { path: "/orders", page: placeholder("내 주문", ["GET /orders"]) },
  { path: "/orders/:id", page: placeholder("주문 상세", ["GET /orders/:id"]) },
  { path: "/orders/:id/submit", page: placeholder("결과물 제출", ["POST /uploads/presign", "POST /uploads/complete", "POST /orders/:id/submissions"]) },
  { path: "/submissions/:id", page: placeholder("피드백 보기", ["GET /submissions/:id", "GET /submissions/:id/comments", "GET /media/:id/access"]) },
  { path: "/terms", page: placeholder("이용약관") },
  { path: "/privacy", page: placeholder("개인정보 처리방침") },
  { path: "/refund", page: placeholder("환불 정책") },
];
