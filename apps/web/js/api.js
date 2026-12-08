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
  // 카카오 · 네이버 로그인: 공개 client id → 회사 로그인 화면 → 돌아온 code를 서버에 보내 Firebase 커스텀 토큰을 받는다(js/login-flow.js)
  authProviders: () => client.get("/auth/providers", pub),
  socialLogin: (provider, body) => client.post(`/auth/${provider}`, body, pub),
  updateMe: notReady("내 정보 저장(이름 · 분야 · 목표 · 수준)"), // TODO PATCH /me
  withdraw: notReady("회원 탈퇴"), // TODO
  notificationSettings: notReady("알림 설정"), // TODO

  // 분야 · 선생님
  categories: () => client.get("/categories", pub),
  category: (id) => client.get(`/categories/${id}`, pub),
  experts: (query) => client.get("/experts", { ...pub, query }),
  expert: (id) => client.get(`/experts/${id}`, pub),
  expertServices: (id) => client.get(`/experts/${id}/services`, pub),
  expertFilters: notReady("상세 필터(출신 학교 · 출강 학교 · 나이 · 입상 · 정렬)"), // TODO
  expertMedia: notReady("선생님 소개 영상"), // TODO
  expertReviews: notReady("선생님 리뷰 · 평점"), // TODO
  schools: notReady("학교 목록"), // TODO
  favorites: notReady("찜한 선생님"), // TODO
  toggleFavorite: notReady("찜하기"), // TODO
  notifyOpen: notReady("오픈 알림 신청"), // TODO

  // 주문(크리틱)
  createOrder: (serviceId) => client.post("/orders", { serviceId }),
  orders: (query) => client.get("/orders", { query }),
  order: (id) => client.get(`/orders/${id}`),
  cancelOrder: (id, reason) => client.post(`/orders/${id}/cancel`, reason ? { reason } : {}),
  completeOrder: (id) => client.post(`/orders/${id}/complete`, {}),
  startReview: (id) => client.post(`/orders/${id}/review/start`, {}),
  finishReview: (id) => client.post(`/orders/${id}/review/finish`, {}),
  requestFix: notReady("선생님의 자료 보완 요청"), // TODO
  askFollowUp: notReady("추가 질문"), // TODO
  review: notReady("리뷰 쓰기"), // TODO
  reportFeedback: notReady("코멘트 문제 신고"), // TODO

  // 파일 · 제출 · 피드백
  presignUpload: (body) => client.post("/uploads/presign", body),
  completeUpload: (body) => client.post("/uploads/complete", body),
  mediaAccess: (id) => client.get(`/media/${id}/access`),
  submit: (orderId, body) => client.post(`/orders/${orderId}/submissions`, body),
  submissions: (orderId) => client.get(`/orders/${orderId}/submissions`),
  submission: (id) => client.get(`/submissions/${id}`),
  comments: (submissionId) => client.get(`/submissions/${submissionId}/comments`),
  addComment: (submissionId, body) => client.post(`/submissions/${submissionId}/comments`, body),
  deleteComment: (id) => client.delete(`/comments/${id}`),
  feedbackPages: notReady("필기한 악보 이미지 · 평점 · 한줄평"), // TODO
  myFiles: notReady("내 파일 관리"), // TODO

  // 선생님 모드
  myExpertProfile: () => client.get("/experts/profile"),
  createExpertProfile: (body) => client.post("/experts/profile", body),
  updateExpertProfile: (body) => client.patch("/experts/profile", body),
  submitExpertProfile: () => client.post("/experts/profile/submit", {}),
  myServices: () => client.get("/experts/profile/services"),
  createService: (body) => client.post("/expert-services", body),
  updateService: (id, body) => client.patch(`/expert-services/${id}`, body),
  expertDocuments: notReady("인증 서류 올리기(학력 · 재직 · 입상)"), // TODO
  settlements: notReady("정산 내역 · 정산 계좌"), // TODO
  acceptQuota: notReady("주간 접수량 · 접수 멈춤"), // TODO

  // 레슨 · 노트 · 결제
  lessons: notReady("1:1 레슨"), // TODO
  notes: notReady("코멘트 노트"), // TODO
  pay: notReady("결제(토스페이먼츠)"), // TODO — 결제는 다른 작업에서
  payments: notReady("결제 내역"), // TODO

  // 기타
  notifications: notReady("알림함"), // TODO
  schedules: notReady("일정"), // TODO
  coupons: notReady("쿠폰함"), // TODO
  faqs: notReady("자주 묻는 질문"), // TODO
  inquiries: notReady("1:1 문의"), // TODO
  report: notReady("신고"), // TODO
};
