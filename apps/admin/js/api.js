// 관리자 웹이 부르는 API. 관리자 권한은 서버가 user_roles로 확인한다.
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

export const api = {
  me: () => client.get("/auth/me"),

  // 선생님 심사
  experts: (status = "pending") => client.get("/admin/experts", { query: { status } }),
  approveExpert: (id, note) => client.post(`/admin/experts/${id}/approve`, note ? { note } : {}),
  rejectExpert: (id, reason) => client.post(`/admin/experts/${id}/reject`, { reason }),
  expertDocuments: notReady("인증 서류 확인"), // TODO

  // 그 밖의 운영 — 모두 서버에 아직 없음
  dashboard: notReady("대시보드"), // TODO
  users: notReady("GET /admin/users"), // TODO
  orders: notReady("GET /admin/orders"), // TODO
  payments: notReady("GET /admin/payments"), // TODO
  settlements: notReady("GET /admin/settlements"), // TODO
  noteReviews: notReady("노트 검수"), // TODO
  categories: notReady("카테고리 · 분야"), // TODO
  preRegistrations: notReady("오픈예정 사전 등록"), // TODO
  schedules: notReady("일정"), // TODO
  lessonChanges: notReady("레슨 변경 요청"), // TODO
  policies: notReady("정책값"), // TODO
  reports: notReady("GET /admin/reports"), // TODO
  mediaFailures: notReady("GET /admin/media/deletion-failures"), // TODO
  auditLogs: notReady("GET /admin/audit-logs"), // TODO
};
