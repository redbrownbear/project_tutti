// 사용자 웹이 부르는 API. 화면은 fetch를 직접 쓰지 않고 여기 함수만 쓴다.
// notReady(...)는 아직 서버에 없는 API — 백엔드가 생기면 실제 호출로 바꾼다(docs/planning/backend-gap.md).
import { getIdToken } from "./shared/api/auth.js";
import { createApiClient, notReady } from "./shared/api/client.js";

export { ApiError } from "./shared/api/client.js";

const client = createApiClient({
  baseUrl: window.APP_CONFIG?.apiBaseUrl ?? "",
  getIdToken,
  onUnauthorized: () => {
    if (!location.hash.startsWith("#/login")) location.hash = "#/login";
  },
});

const pub = { auth: false };

export const api = {
  // 인증 · 내 정보
  me: () => client.get("/auth/me"),
  loginKakao: notReady("POST /auth/kakao"), // TODO
  loginNaver: notReady("POST /auth/naver"), // TODO
  updateMe: notReady("PATCH /me"), // TODO
  withdraw: notReady("회원 탈퇴"), // TODO
  notificationSettings: notReady("알림 설정"), // TODO

  // 분야 · 선생님
  categories: () => client.get("/categories", pub),
  category: (id) => client.get(`/categories/${id}`, pub),
  experts: (query) => client.get("/experts", { ...pub, query }),
  expert: (id) => client.get(`/experts/${id}`, pub),
  expertServices: (id) => client.get(`/experts/${id}/services`, pub),
  schools: notReady("학교 목록"), // TODO
  favorites: notReady("찜 목록"), // TODO
  toggleFavorite: notReady("찜하기"), // TODO
  notifyOpen: notReady("오픈 알림 신청"), // TODO

  // 주문(크리틱)
  createOrder: (serviceId) => client.post("/orders", { serviceId }),
  orders: (query) => client.get("/orders", { query }),
  order: (id) => client.get(`/orders/${id}`),
  cancelOrder: (id, reason) => client.post(`/orders/${id}/cancel`, reason ? { reason } : {}),
  completeOrder: (id) => client.post(`/orders/${id}/complete`, {}),
  askFollowUp: notReady("추가 질문"), // TODO
  review: notReady("리뷰"), // TODO
  reportFeedback: notReady("코멘트 문제 신고"), // TODO

  // 파일 · 제출
  presignUpload: (body) => client.post("/uploads/presign", body),
  completeUpload: (body) => client.post("/uploads/complete", body),
  mediaAccess: (id) => client.get(`/media/${id}/access`),
  submit: (orderId, body) => client.post(`/orders/${orderId}/submissions`, body),
  submissions: (orderId) => client.get(`/orders/${orderId}/submissions`),
  submission: (id) => client.get(`/submissions/${id}`),
  feedback: notReady("필기 코멘트 · 평점 · 한줄평"), // TODO
  myFiles: notReady("내 파일 관리"), // TODO

  // 레슨 · 노트 · 결제
  lessons: notReady("1:1 레슨"), // TODO
  notes: notReady("코멘트 노트"), // TODO
  pay: notReady("결제"), // TODO — 결제는 다른 작업에서

  // 기타
  notifications: notReady("알림함"), // TODO
  schedules: notReady("일정"), // TODO
  coupons: notReady("쿠폰함"), // TODO
  inquiries: notReady("1:1 문의"), // TODO
  report: notReady("신고"), // TODO
};
