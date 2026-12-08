// 관리자 웹이 부르는 API. 관리자 권한은 서버가 user_roles로 확인한다(admin 역할이 없으면 403).
// notReady(...)는 아직 서버에 없는 API — 화면은 '준비 중'으로 보여 주고, 서버가 생기면 실제 호출로 바꾼다
// (docs/planning/backend-gap.md).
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

export const api = {
  // 관리자로 들어올 수 있는지는 서버가 정한다(역할 + 회사 Google 계정). 아니면 403
  me: () => client.get("/admin/me"),

  // 선생님 심사
  experts: (status = "pending") => client.get("/admin/experts", { query: { status } }),
  approveExpert: (id, note) => client.post(`/admin/experts/${id}/approve`, note ? { note } : {}),
  rejectExpert: (id, reason) => client.post(`/admin/experts/${id}/reject`, { reason }),
  expertDocuments: notReady("GET /admin/experts/:id/documents — 학력 · 재직 · 입상 서류"), // TODO
  introVideos: notReady("GET /admin/intro-videos — 소개 영상 검수"), // TODO

  // 회원
  users: (query = {}) => client.get("/admin/users", { query }),
  user: (id) => client.get(`/admin/users/${id}`),
  suspendUser: (id, reason) => client.post(`/admin/users/${id}/suspend`, { reason }),
  activateUser: (id, reason) => client.post(`/admin/users/${id}/activate`, reason ? { reason } : {}),

  // 거래
  dashboard: notReady("GET /admin/dashboard — 오늘 주문 · 매출 · 지연 건"), // TODO
  orders: (query = {}) => client.get("/admin/orders", { query }),
  order: (id) => client.get(`/admin/orders/${id}`),
  refundOrder: (id, reason) => client.post(`/admin/orders/${id}/refund`, { reason }),
  retryRefund: (id) => client.post(`/admin/orders/${id}/retry-refund`, {}),
  notes: (status = "pending") => client.get("/admin/notes", { query: { status } }),
  notePages: (id) => client.get(`/admin/notes/${id}/pages`),
  approveNote: (id, note) => client.post(`/admin/notes/${id}/approve`, note ? { note } : {}),
  reviewNote: (id, action, reason) => client.post(`/admin/notes/${id}/${action}`, { reason }),
  payments: (query = {}) => client.get("/admin/payments", { query }),
  settlements: (status) => client.get("/admin/settlements", { query: status ? { status } : {} }),
  markSettlementPaid: (id, note) => client.post(`/admin/settlements/${id}/mark-paid`, note ? { note } : {}),

  // 운영
  reports: (status = "open") => client.get("/admin/reports", { query: { status } }),
  resolveReport: (id, status, note) => client.post(`/admin/reports/${id}/resolve`, note ? { status, note } : { status }),
  inquiries: (status = "open") => client.get("/admin/inquiries", { query: { status } }),
  answerInquiry: (id, answer) => client.post(`/admin/inquiries/${id}/answer`, { answer }),
  faqs: () => client.get("/admin/faqs"),
  createFaq: (body) => client.post("/admin/faqs", body),
  updateFaq: (id, body) => client.patch(`/admin/faqs/${id}`, body),
  mediaFailures: notReady("GET /admin/media/deletion-failures — 보관 기간 지난 파일 삭제 실패"), // TODO
  stats: notReady("GET /admin/stats — 기간별 통계"), // TODO

  // 설정
  policies: () => client.get("/admin/settings"),
  updatePolicy: (key, value) => client.put(`/admin/settings/${key}`, { value }),
  feePolicies: () => client.get("/admin/fee-policies"),
  createFeePolicy: (input) => client.post("/admin/fee-policies", input),
  categories: notReady("POST/PATCH /admin/categories — 분야 추가 · 노출 순서"), // TODO
  schools: notReady("GET/POST /admin/schools — 출강 학교 목록"), // TODO
  auditLogs: notReady("GET /admin/audit-logs — 관리자 작업 기록"), // TODO
};
