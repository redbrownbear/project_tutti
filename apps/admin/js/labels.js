// 관리자 화면의 상태 이름 · 색. 상태 값은 서버(backend/api/src/modules/orders/orderStates.ts 등)와 맞춘다.
export const ORDER_STATUS = {
  awaiting_confirmation: ["레슨 확정 대기", "a"],
  pending_payment: ["결제 대기", ""],
  paid: ["결제 완료", "k"],
  waiting_submission: ["자료 제출 대기", "a"],
  submitted: ["접수", "k"],
  in_review: ["작성 중", "a"],
  revision_requested: ["보완 요청", "a"],
  feedback_completed: ["코멘트 도착", "g"],
  scheduled: ["레슨 예정", "k"],
  completed: ["확정", "g"],
  cancelled: ["취소", ""],
  refund_requested: ["환불 대기", "r"],
  refunded: ["환불 완료", ""],
};

export const PAYMENT_STATUS = {
  ready: ["결제 전", ""],
  done: ["결제 완료", "g"],
  canceled: ["전액 취소", ""],
  partial_canceled: ["부분 취소", "a"],
  failed: ["실패", "r"],
};

export const USER_STATUS = { active: ["이용 중", "g"], suspended: ["정지", "r"], deleted: ["탈퇴", ""] };
export const KIND = { crit: "크리틱", lesson: "1:1 레슨", note: "코멘트 노트" };
export const ROLE = { user: "수강생", expert: "선생님", admin: "관리자" };
export const PROVIDER = { kakao: "카카오", naver: "네이버", firebase: "기타" };

/** 상태 칩 HTML 조각에 넣을 [이름, 색] */
export function label(map, key) {
  return map[key] ?? [key, ""];
}
