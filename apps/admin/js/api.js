// 관리자 웹이 부르는 API. 관리자 권한은 서버가 user_roles로 확인한다(admin 역할이 없으면 403).
import { getIdToken } from "./shared/api/auth.js";
import { createApiClient } from "./shared/api/client.js";

export { ApiError } from "./shared/api/client.js";

const client = createApiClient({
  baseUrl: window.APP_CONFIG?.apiBaseUrl ?? "",
  getIdToken,
  onUnauthorized: () => {
    if (!location.hash.startsWith("#/login")) location.hash = "#/login";
  },
});

export const api = {
  // 관리자로 들어올 수 있는지는 서버가 정한다(역할 + 회사 Google 계정). 아니면 403
  me: () => client.get("/admin/me"),

  // 선생님 심사
  // preregistered: true면 사전 등록 선생님만
  expertSummary: (id) => client.get(`/admin/experts/${id}/summary`),
  // 선생님 기본 순서(찾기에서 정렬을 고르지 않았을 때)
  expertOrder: (category) => client.get("/admin/expert-order", { query: { category } }),
  saveExpertOrder: (category, expertIds) => client.put(`/admin/expert-order?category=${encodeURIComponent(category)}`, { expertIds }),
  // 인기 순서(변수 · 점수). 서버에 아직 없으면 404
  ranking: () => client.get("/admin/ranking"),
  saveRanking: (config, reason) => client.put("/admin/ranking", { config, reason }),
  previewRanking: (config, categoryId) => client.post("/admin/ranking/preview", { config, categoryId }),
  experts: (status = "pending", preregistered = false) => client.get("/admin/experts", { query: preregistered ? { status, preregistered: "1" } : { status } }),
  approveExpert: (id, note) => client.post(`/admin/experts/${id}/approve`, note ? { note } : {}),
  rejectExpert: (id, reason) => client.post(`/admin/experts/${id}/reject`, { reason }),
  revokeExpert: (id, reason) => client.post(`/admin/experts/${id}/revoke`, { reason }),
  expertDocuments: (status = "pending", expertId) => client.get("/admin/expert-documents", { query: expertId ? { status, expertId } : { status } }),
  launchCheck: () => client.get("/admin/launch-check"),
  expertPhoto: (id) => client.get(`/admin/experts/${id}/photo`),
  // 노출 중지 · 다시 켜기: 목록 · 검색 · 새 주문 · 악보마켓에서만 빠지고 진행 중인 주문은 그대로
  hideExpert: (id, reason) => client.post(`/admin/experts/${id}/hide`, { reason }),
  showExpert: (id) => client.post(`/admin/experts/${id}/show`, {}),
  // 누가 왜 열었는지 작업 기록에 남는다
  expertDocumentFile: (id, reason) => client.get(`/admin/expert-documents/${id}/file`, { query: { reason } }),
  verifyDocument: (id) => client.post(`/admin/expert-documents/${id}/verify`, {}),
  rejectDocument: (id, reason) => client.post(`/admin/expert-documents/${id}/reject`, { reason }),
  introVideos: (status = "pending") => client.get("/admin/expert-media", { query: { status } }),
  expertVideos: (expertId) => client.get("/admin/expert-media", { query: { expertId } }),
  approveVideo: (id) => client.post(`/admin/expert-media/${id}/approve`, {}),
  rejectVideo: (id, reason) => client.post(`/admin/expert-media/${id}/reject`, { reason }),
  hideVideo: (id, reason) => client.post(`/admin/expert-media/${id}/hide`, { reason }),
  showVideo: (id) => client.post(`/admin/expert-media/${id}/show`, {}),

  // 회원
  users: (query = {}) => client.get("/admin/users", { query }),
  user: (id) => client.get(`/admin/users/${id}`),
  saveUserMemo: (id, memo) => client.put(`/admin/users/${id}/memo`, { memo }),
  suspendUser: (id, reason) => client.post(`/admin/users/${id}/suspend`, { reason }),
  activateUser: (id, reason) => client.post(`/admin/users/${id}/activate`, reason ? { reason } : {}),
  // 관리자 계정 — 회사 Google 계정만. 이메일로 추가하면 이미 가입한 회원은 바로, 아니면 처음 들어올 때 지정된다
  admins: () => client.get("/admin/admins"),
  addAdmin: (email) => client.post("/admin/admins", { email }),
  cancelAdminInvite: (email) => client.delete(`/admin/admins/invites/${encodeURIComponent(email)}`),
  grantAdmin: (id) => client.post(`/admin/users/${id}/admin`, {}),
  revokeAdmin: (id, reason) => client.post(`/admin/users/${id}/admin/revoke`, reason ? { reason } : {}),

  // 거래
  dashboard: () => client.get("/admin/dashboard"),
  orders: (query = {}) => client.get("/admin/orders", { query }),
  order: (id) => client.get(`/admin/orders/${id}`),
  refundOrder: (id, reason) => client.post(`/admin/orders/${id}/refund`, { reason }),
  extendOrder: (id, days, reason) => client.post(`/admin/orders/${id}/extend`, { days, reason }),
  // 학생 → 선생님 코멘트 보완 요청(웹 v4 #20)
  anonymityRequests: (status = "pending") => client.get("/admin/anonymity-requests", { query: { status } }),
  anonymityFile: (expertId) => client.get(`/admin/experts/${expertId}/anonymity/file`),
  reviewAnonymity: (expertId, approve, note) => client.post(`/admin/experts/${expertId}/anonymity`, { approve, ...(note ? { note } : {}) }),
  revokeAnonymity: (expertId, note) => client.post(`/admin/experts/${expertId}/anonymity/revoke`, { note }),
  careerEdits: (expertId) => client.get("/admin/career-edits", expertId ? { query: { expertId } } : {}),
  reviewCareerEdit: (expertId, approve, requestedAt, note) => client.post(`/admin/experts/${expertId}/career-edit`, { approve, requestedAt, ...(note ? { note } : {}) }),
  careerLines: (status = "pending") => client.get("/admin/career-lines", { query: { status } }),
  reviewCareerLine: (expertId, action, careerLine, note) =>
    client.post(`/admin/experts/${expertId}/career-line`, { action, careerLine, ...(note ? { note } : {}) }),
  fixRequests: (status) => client.get("/admin/fix-requests", status ? { query: { status } } : {}),
  closeFixRequest: (id, note) => client.post(`/admin/fix-requests/${id}/close`, { note }),
  retryRefund: (id) => client.post(`/admin/orders/${id}/retry-refund`, {}),
  lessons: (filter = "all") => client.get("/admin/lessons", { query: { filter } }),
  notes: (status = "pending") => client.get("/admin/notes", { query: { status } }),
  notePages: (id) => client.get(`/admin/notes/${id}/pages`),
  notePurchases: (id) => client.get(`/admin/notes/${id}/purchases`),
  approveNote: (id, note) => client.post(`/admin/notes/${id}/approve`, note ? { note } : {}),
  resumeNote: (id) => client.post(`/admin/notes/${id}/resume`, {}),
  reviewNote: (id, action, reason) => client.post(`/admin/notes/${id}/${action}`, { reason }),
  settlementBatches: () => client.get("/admin/settlement-batches"),
  settlementBatch: (month) => client.get(`/admin/settlement-batches/${month}`),
  payments: (query = {}) => client.get("/admin/payments", { query }),
  settlements: (status) => client.get("/admin/settlements", { query: status ? { status } : {} }),
  markSettlementPaid: (id, note) => client.post(`/admin/settlements/${id}/mark-paid`, note ? { note } : {}),
  referralRewards: (status) => client.get("/admin/referral-rewards", { query: status ? { status } : {} }),
  referralPayouts: (month) => client.get("/admin/referral-payouts", { query: { month } }),
  markReferralPayoutPaid: (body) => client.post("/admin/referral-payouts/mark-paid", body),
  payouts: (status) => client.get("/admin/payouts", { query: status ? { status } : {} }),
  createPayouts: (body) => client.post("/admin/payouts", body),
  syncPayout: (id) => client.post(`/admin/payouts/${id}/sync`, {}),
  bankPayouts: (status) => client.get("/admin/bank-payouts", { query: status ? { status } : {} }),
  createBankPayouts: () => client.post("/admin/bank-payouts", {}),
  bankPayoutAction: (id, action, body = {}) => client.post(`/admin/bank-payouts/${id}/${action}`, body),
  exportBankPayouts: (ids) => client.post("/admin/bank-payouts/export", { ids }),
  bankPayoutEvents: (id) => client.get(`/admin/bank-payouts/${id}/events`),
  settlementAdjustments: (status) => client.get("/admin/settlement-adjustments", { query: status ? { status } : {} }),
  syncBankPayouts: () => client.post("/admin/bank-payouts/sync", {}),
  /** 본인인증 이름 · 예금주 · 세무 실명 · 생년월일 견주기. 서버에 아직 없으면 404 */
  payoutChecks: () => client.get("/admin/payout-checks"),
  settlementDocuments: (status = "pending") => client.get("/admin/settlement-documents", { query: { status } }),
  settlementDocumentFile: (id) => client.get(`/admin/settlement-documents/${id}/file`),
  verifySettlementDocument: (id) => client.post(`/admin/settlement-documents/${id}/verify`, {}),
  rejectSettlementDocument: (id, reason) => client.post(`/admin/settlement-documents/${id}/reject`, { reason }),
  taxReport: (month) => client.get(`/admin/tax-reports/${month}`),
  exportTaxReport: (month, reason) => client.post(`/admin/tax-reports/${month}/export`, { reason }),
  setTaxFiling: (month, kind, body) => client.put(`/admin/tax-reports/${month}/filings/${kind}`, body),
  taxRules: () => client.get("/admin/tax-rules"),
  createTaxRule: (body) => client.post("/admin/tax-rules", body),

  // 운영
  reports: (query = {}) => client.get("/admin/reports", { query }),
  // note는 처리를 마칠 때(resolved · dismissed) 신고한 사람에게 알림으로 간다. action은 운영 기록
  resolveReport: (id, status, { action, note } = {}) => client.post(`/admin/reports/${id}/resolve`, { status, ...(action ? { action } : {}), ...(note ? { note } : {}) }),
  inquiries: (status = "open") => client.get("/admin/inquiries", { query: { status } }),
  answerInquiry: (id, answer) => client.post(`/admin/inquiries/${id}/answer`, { answer }),
  faqs: () => client.get("/admin/faqs"),
  createFaq: (body) => client.post("/admin/faqs", body),
  updateFaq: (id, body) => client.patch(`/admin/faqs/${id}`, body),
  deleteFaq: (id) => client.delete(`/admin/faqs/${id}`),
  notices: () => client.get("/admin/notices"),
  createNotice: (body) => client.post("/admin/notices", body),
  updateNotice: (id, body) => client.patch(`/admin/notices/${id}`, body),
  deleteNotice: (id) => client.delete(`/admin/notices/${id}`),
  sendNotice: (id) => client.post(`/admin/notices/${id}/send`, {}),
  reviews: (query = {}) => client.get("/admin/reviews", { query: { hidden: "all", ...query } }),
  setReviewHidden: (id, isHidden, reason) => client.patch(`/admin/reviews/${id}`, isHidden ? { isHidden, reason } : { isHidden }),
  media: (query = {}) => client.get("/admin/media", { query }),
  mediaFailures: () => client.get("/admin/media/deletion-failures"),
  retryMediaDelete: (id) => client.post(`/admin/media/${id}/retry-delete`, {}),
  statsSummary: (query) => client.get("/admin/stats/summary", { query }),
  stats: (query = {}) => client.get("/admin/stats", { query }),
  // 매출 추이 · 매출 분석 · 추천인 순위 · 세무 자료 달별 합계(조회만)
  salesTrend: (query = {}) => client.get("/admin/stats/trend", { query }),
  sales: (query = {}) => client.get("/admin/sales", { query }),
  referralRanking: (query = {}) => client.get("/admin/referral-ranking", { query }),
  taxMonths: (year) => client.get("/admin/tax-months", { query: { year } }),

  // 설정
  policies: () => client.get("/admin/settings"),
  textAlerts: () => client.get("/admin/text-alerts"),
  saveTextAlert: (event, body) => client.put(`/admin/text-alerts/${event}`, body),
  updatePolicy: (key, value, reason) => client.put(`/admin/settings/${key}`, { value, reason }),
  feePolicies: () => client.get("/admin/fee-policies"),
  createFeePolicy: (input) => client.post("/admin/fee-policies", input),
  categories: () => client.get("/admin/categories"),
  createCategory: (body) => client.post("/admin/categories", body),
  updateCategory: (id, body) => client.patch(`/admin/categories/${id}`, body),
  categoryWaitlist: (id) => client.get(`/admin/categories/${id}/waitlist`),
  schools: () => client.get("/admin/schools"),
  unlistedSchools: () => client.get("/admin/schools/unlisted"),
  linkSchool: (id, name) => client.post(`/admin/schools/${id}/link`, { name }),
  rejectSchool: (body) => client.post("/admin/schools/unlisted/reject", body),
  createSchool: (body) => client.post("/admin/schools", body),
  updateSchool: (id, body) => client.patch(`/admin/schools/${id}`, body),
  schedules: () => client.get("/admin/schedules"),
  createSchedule: (body) => client.post("/admin/schedules", body),
  updateSchedule: (id, body) => client.patch(`/admin/schedules/${id}`, body),
  deleteSchedule: (id) => client.delete(`/admin/schedules/${id}`),
  competitionSources: () => client.get("/admin/competition-sources"),
  createCompetitionSource: (body) => client.post("/admin/competition-sources", body),
  updateCompetitionSource: (id, body) => client.patch(`/admin/competition-sources/${id}`, body),
  scheduleCandidates: (status = "pending") => client.get(`/admin/schedule-candidates?status=${status}`),
  approveCandidate: (id, body) => client.post(`/admin/schedule-candidates/${id}/approve`, body),
  dismissCandidate: (id) => client.post(`/admin/schedule-candidates/${id}/dismiss`, {}),
  auditLogs: (query = {}) => client.get("/admin/audit-logs", { query }),
};
