// 사용자 웹이 부르는 API. 화면은 fetch를 직접 쓰지 않고 여기 함수만 쓴다.
import { getIdToken } from "./shared/api/auth.js";
import { createApiClient } from "./shared/api/client.js";
import { go } from "./router.js";

export { ApiError } from "./shared/api/client.js";

const client = createApiClient({
  baseUrl: window.APP_CONFIG?.apiBaseUrl ?? "",
  getIdToken,
  onUnauthorized: ({ hadToken }) => {
    // 로그인이 풀린 줄 모르고 먼저 그린 화면(session.js)에서 온 물음이면, 로그인 없이 보는 화면은 그대로 둔다
    if (!hadToken && /^\/($|find|about|market|teachers\/|help|schedules|terms|privacy|refund)/.test(location.pathname)) return;
    if (!location.pathname.startsWith("/login")) go("/login");
  },
});

const pub = { auth: false };

export const api = {
  // 인증 · 내 정보
  me: () => client.get("/auth/me"),
  // 카카오 · 네이버 로그인: 공개 client id → 회사 로그인 화면 → 돌아온 code를 서버에 보내 Firebase 커스텀 토큰을 받는다(js/login-flow.js)
  authProviders: () => client.get("/auth/providers", pub),
  socialLogin: (provider, body) => client.post(`/auth/${provider}`, body, pub),
  myProfile: () => client.get("/me"),
  updateMe: (body) => client.patch("/me", body),
  // 가입 정보: 태어난 해 · 법정대리인 동의
  confirmAge: (birthYear, guardianConsent) => client.put("/me/age", { birthYear, ...(guardianConsent ? { guardianConsent: true } : {}) }),
  withdraw: (reason) => client.delete("/me", { body: reason ? { reason } : {} }),
  // 친구 초대 · 추천 보상: 내 코드 · 추천한 선생님 수 · 보상 합계 · 이벤트 기간 / 추천 코드 주인 확인
  myReferral: () => client.get("/me/referral"),
  referralCode: (code) => client.get(`/referral-codes/${encodeURIComponent(code)}`),
  notificationSettings: () => client.get("/me/notification-settings"),
  updateNotificationSettings: (body) => client.put("/me/notification-settings", body),
  registerPushToken: (token) => client.post("/me/push-tokens", { token, platform: "web" }),
  removePushToken: (token) => client.delete("/me/push-tokens", { body: { token } }),

  // 분야 · 선생님
  categories: () => client.get("/categories", pub),
  category: (id) => client.get(`/categories/${id}`, pub),
  // 찜한 선생님만(favorites=1)은 로그인 토큰을 같이 보낸다
  experts: (query) => client.get("/experts", query?.favorites ? { query } : { ...pub, query }),
  expert: (id) => client.get(`/experts/${id}`, pub),
  expertRegions: () => client.get("/experts/regions", pub),
  expertCategoryCounts: () => client.get("/experts/category-counts", pub),
  expertServices: (id) => client.get(`/experts/${id}/services`, pub),
  expertCredentials: (id) => client.get(`/experts/${id}/credentials`, pub),
  expertReviews: (id) => client.get(`/experts/${id}/reviews`, pub),
  schools: (q) => client.get("/schools", { ...pub, query: q ? { q } : undefined }),
  favorites: () => client.get("/me/favorites"),
  favoriteIds: () => client.get("/me/favorites/ids"),
  setFavorite: (expertId, on) => (on ? client.put(`/me/favorites/${expertId}`) : client.delete(`/me/favorites/${expertId}`)),

  // 주문(크리틱)
  createOrder: (serviceId) => client.post("/orders", { serviceId }),
  // 학생 → 선생님 코멘트 보완 요청 · 선생님 다시 보내기 · 답장 · 운영팀에 넘기기
  fixRequest: (id, body) => client.post(`/orders/${id}/fix-request`, body),
  fixResend: (id) => client.post(`/orders/${id}/fix-request/resend`, {}),
  fixReply: (id, body) => client.post(`/orders/${id}/fix-request/reply`, { body }),
  fixEscalate: (id, note) => client.post(`/orders/${id}/fix-request/escalate`, note ? { note } : {}),
  // 선생님 마감 미루기
  extendDeadline: (id) => client.post(`/orders/${id}/extend-deadline`, {}),
  orders: (query) => client.get("/orders", { query }),
  order: (id) => client.get(`/orders/${id}`),
  cancelOrder: (id, reason, reasonCode) => client.post(`/orders/${id}/cancel`, { ...(reason ? { reason } : {}), ...(reasonCode ? { reasonCode } : {}) }),
  completeOrder: (id) => client.post(`/orders/${id}/complete`, {}),
  startReview: (id) => client.post(`/orders/${id}/review/start`, {}),
  finishReview: (id) => client.post(`/orders/${id}/review/finish`, {}),
  requestFix: (id, reason) => client.post(`/orders/${id}/revision-request`, { reason }),
  askFollowUp: (id, question) => client.post(`/orders/${id}/question`, { question }),
  answerFollowUp: (id, answer, fileId) => client.post(`/orders/${id}/question/answer`, fileId ? { answer, fileId } : { answer }),
  review: (id, body) => client.post(`/orders/${id}/review`, body),
  reportFeedback: (id, reason) => client.post(`/orders/${id}/report-issue`, { reason }),

  // 파일 · 제출 · 피드백
  presignUpload: (body) => client.post("/uploads/presign", body),
  completeUpload: (body) => client.post("/uploads/complete", body),
  mediaAccess: (id, download = false) => client.get(`/media/${id}/access${download ? "?download=1" : ""}`),
  uploadStatus: (id) => client.get(`/uploads/${id}`),
  uploadPolicy: () => client.get("/policies/upload", pub),
  /** 코멘트 노트 PDF(파일 내용) */
  commentNotePdf: (submissionId) => client.get(`/submissions/${submissionId}/note.pdf`, { blob: true }),
  pendingUploads: () => client.get("/uploads/pending"),
  submit: (orderId, body) => client.post(`/orders/${orderId}/submissions`, body),
  // 악보 칸: IMSLP에서 곡 찾기 · 그 곡의 악보(판본)
  imslpWorks: (q) => client.get("/imslp/works", { query: { q } }),
  imslpScores: (page) => client.get("/imslp/scores", { query: { page } }),
  submissions: (orderId) => client.get(`/orders/${orderId}/submissions`),
  submission: (id) => client.get(`/submissions/${id}`),
  comments: (submissionId) => client.get(`/submissions/${submissionId}/comments`),
  addComment: (submissionId, body) => client.post(`/submissions/${submissionId}/comments`, body),
  updateComment: (id, body) => client.patch(`/comments/${id}`, body),
  deleteComment: (id) => client.delete(`/comments/${id}`),
  saveFeedback: (orderId, body) => client.put(`/orders/${orderId}/feedback`, body),
  myFiles: () => client.get("/me/files"),
  deleteMyFile: (id) => client.delete(`/me/files/${id}`),

  // 선생님 모드
  myExpertProfile: () => client.get("/experts/profile"),
  createExpertProfile: (body) => client.post("/experts/profile", body),
  updateExpertProfile: (body) => client.patch("/experts/profile", body),
  submitExpertProfile: () => client.post("/experts/profile/submit", {}),
  // 웹 v15 선생님 가입: 연락처 · 사진 · 임시저장
  expertOnboarding: () => client.get("/experts/profile/onboarding"),
  setExpertContact: (body) => client.put("/experts/profile/contact", body),
  setExpertPhoto: (fileId) => client.put("/experts/profile/photo", { fileId }),
  saveOnboardingDraft: (step, data) => client.put("/experts/profile/onboarding/draft", { step, data }),
  myServices: () => client.get("/experts/profile/services"),
  createService: (body) => client.post("/expert-services", body),
  updateService: (id, body) => client.patch(`/expert-services/${id}`, body),
  expertDocuments: () => client.get("/experts/profile/credentials"),
  updateExpertDetails: (body) => client.patch("/experts/profile/details", body),
  setExpertSchools: (schools) => client.put("/experts/profile/schools", { schools }),
  addExpertDocument: (body) => client.post("/experts/profile/documents", body),
  deleteExpertDocument: (id) => client.delete(`/experts/profile/documents/${id}`),
  addExpertMedia: (body) => client.post("/experts/profile/media", body),
  deleteExpertMedia: (id) => client.delete(`/experts/profile/media/${id}`),
  settlements: () => client.get("/settlements"),
  selfSettlement: () => client.get("/settlements/self"),
  saveTaxProfile: (body) => client.put("/settlements/tax-profile", body),
  addSettlementDocument: (body) => client.post("/settlements/documents", body),
  // 정산 계좌 본인인증(PASS): 방금 한 인증 보기 · 시작 · 결과 확인
  payoutIdentity: () => client.get("/settlements/identity"),
  startPayoutIdentity: () => client.post("/settlements/identity/start", {}),
  completePayoutIdentity: (body) => client.post("/settlements/identity/complete", body),
  payoutAccount: () => client.get("/payout-account"),
  savePayoutAccount: (body) => client.put("/payout-account", body),
  acceptQuota: () => client.get("/experts/profile/intake"),
  setAcceptQuota: (body) => client.put("/experts/profile/intake", body),
  expertIntake: (id) => client.get(`/experts/${id}/intake`, pub),

  // 레슨 · 노트 · 결제
  lessons: (role = "buyer") => client.get("/orders", { query: { role, kind: "lesson", limit: 50 } }),
  createLessonOrder: (serviceId, lesson) => client.post("/orders", { serviceId, lesson }),
  confirmLesson: (id) => client.post(`/orders/${id}/lesson/confirm`, {}),
  rejectLesson: (id, reason) => client.post(`/orders/${id}/lesson/reject`, { reason }),
  completeLesson: (id) => client.post(`/orders/${id}/lesson/complete`, {}),
  // 화상 레슨 입장 토큰(LiveKit) — 서버가 본인 · 결제 완료 · 입장 시간을 확인한다
  lessonRoom: (id) => client.post(`/orders/${id}/lesson/room`, {}),
  // 레슨 일정(KST): 빈 시간 · 시간 변경 부탁/제안/답 · 선생님 사정 취소 · 미리 볼 자료 · 지난 코멘트
  refundPolicy: () => client.get("/policies/refund", pub),
  notePolicy: () => client.get("/policies/notes", pub),
  lessonSlots: (expertId, query) => client.get(`/experts/${expertId}/lesson-slots`, { ...pub, query }),
  lessonChangeRequest: (id, body) => client.post(`/orders/${id}/lesson/change-request`, body),
  respondLessonChange: (id, body) => client.post(`/orders/${id}/lesson/change-request/respond`, body),
  expertCancelLesson: (id, reason) => client.post(`/orders/${id}/lesson/expert-cancel`, { reason }),
  lessonMaterials: (id) => client.get(`/orders/${id}/lesson/materials`),
  addLessonMaterial: (id, body) => client.post(`/orders/${id}/lesson/materials`, body),
  deleteLessonMaterial: (id, mid) => client.delete(`/orders/${id}/lesson/materials/${mid}`),
  lessonPastFeedback: (id) => client.get(`/orders/${id}/lesson/past-feedback`),
  // 선생님: 가능 시간 · 레슨 달력 · 내 레슨 · 하루 옮기기/취소
  availability: () => client.get("/experts/profile/availability"),
  saveAvailability: (body) => client.put("/experts/profile/availability", body),
  lessonCalendar: (from, to) => client.get("/experts/profile/lesson-calendar", { query: { from, to } }),
  addBusyBlock: (body) => client.post("/experts/profile/busy-blocks", body),
  deleteBusyBlock: (id) => client.delete(`/experts/profile/busy-blocks/${id}`),
  moveLessonDay: (date, toDate, message) => client.post(`/experts/profile/lesson-days/${date}/move`, message ? { toDate, message } : { toDate }),
  cancelLessonDay: (date, reason) => client.post(`/experts/profile/lesson-days/${date}/cancel`, { reason }),
  notes: (query) => client.get("/notes", { ...pub, query }),
  note: (id) => client.get(`/notes/${id}`, pub),
  myNotes: () => client.get("/notes/mine"),
  purchasedNotes: () => client.get("/notes/purchased"),
  createNote: (body) => client.post("/notes", body),
  updateNote: (id, body) => client.patch(`/notes/${id}`, body),
  notePages: (id) => client.get(`/notes/${id}/pages`),
  setNotePage: (id, pageNo, fileId) => client.put(`/notes/${id}/pages/${pageNo}`, { fileId }),
  deleteNotePage: (id, pageNo) => client.delete(`/notes/${id}/pages/${pageNo}`),
  noteStep: (id, step) => client.post(`/notes/${id}/${step}`, {}),
  purchaseNote: (id, body) => client.post(`/notes/${id}/purchase`, body),
  notePdf: (id) => client.post(`/notes/${id}/pdf`),
  tradeStatus: () => client.get("/trade/status", pub),
  preparePayment: (orderId) => client.post("/payments/prepare", { orderId }),
  confirmPayment: (body) => client.post("/payments/confirm", body),
  paymentTestStatus: () => client.get("/payments/test/status"),
  testPay: (orderId) => client.post("/payments/test/pay", { orderId }),
  payments: (query) => client.get("/me/payments", { query }),

  // 앱 v14: 가입 질문 · 이용 안내 · 이름 가리기 · 채팅 · 악보마켓
  anonymity: () => client.get("/experts/profile/anonymity"),
  requestAnonymity: (body) => client.post("/experts/profile/anonymity", body),
  cancelAnonymity: () => client.delete("/experts/profile/anonymity"),
  chatThreads: () => client.get("/chat/threads"),
  openChat: (userId) => client.post("/chat/threads", { userId }),
  chatMessages: (id, after) => client.get(`/chat/threads/${id}/messages`, after ? { query: { after } } : undefined),
  sendChat: (id, body) => client.post(`/chat/threads/${id}/messages`, { body }),
  readChat: (id) => client.post(`/chat/threads/${id}/read`, {}),
  sendBill: (id, body) => client.post(`/chat/threads/${id}/bills`, body),
  cancelBill: (billId) => client.post(`/chat/bills/${billId}/cancel`, {}),
  orderFromBill: (billId) => client.post(`/chat/bills/${billId}/order`, {}),
  market: (query) => client.get("/market/notes", { ...pub, query }),
  marketNote: (id) => client.get(`/market/notes/${id}`, pub),
  setMarketCopy: (id, body) => client.put(`/notes/${id}/market`, body),

  // 기타
  notifications: (query) => client.get("/me/notifications", { query }),
  readNotifications: (ids) => client.post("/me/notifications/read", ids ? { ids } : {}),
  schedules: (categoryId) => client.get("/schedules", { ...pub, query: categoryId ? { categoryId } : undefined }),
  mySchedules: () => client.get("/me/schedules"),
  followSchedule: (id, on) => (on ? client.put(`/me/schedules/${id}`) : client.delete(`/me/schedules/${id}`)),
  faqs: () => client.get("/faqs", pub),
  inquiries: () => client.get("/me/inquiries"),
  createInquiry: (body) => client.post("/me/inquiries", body),
  report: (body) => client.post("/reports", body),
};
