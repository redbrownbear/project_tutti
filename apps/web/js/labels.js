// 서버 상태 값 → 화면 글자. 상태 이름은 backend/api/src/modules/orders/orderStates.ts와 맞춘다.

/** [수강생에게 보이는 이름, 선생님에게 보이는 이름, 색] */
export const ORDER_STATUS = {
  pending_payment: ["결제 대기", "결제 대기", "m"],
  paid: ["결제 완료", "결제 완료", "k"],
  waiting_submission: ["자료 올리기 전", "자료 기다리는 중", "y"],
  submitted: ["선생님 수락 기다리는 중", "수락 대기", "k"],
  in_review: ["선생님 수락 · 작성 중", "작성 중", "y"],
  revision_requested: ["자료 보완 요청", "보완 기다리는 중", "r"],
  awaiting_confirmation: ["레슨 확정 대기", "예약 요청", "y"],
  scheduled: ["레슨 예정", "레슨 예정", "k"],
  feedback_completed: ["코멘트 도착", "전달 완료", "g"],
  completed: ["확정 완료", "확정 완료", "g"],
  cancelled: ["취소", "취소", "m"],
  refund_requested: ["환불 요청", "환불 요청", "r"],
  refunded: ["환불 완료", "환불 완료", "m"],
};

/** 먼저 결제한 레슨이 선생님 수락을 기다리는지(결제 완료 + 확정 전) */
export const awaitingAccept = (o) => o?.status === "scheduled" && (o.lesson ? !o.lesson.confirmedAt : o.lessonSummary ? !o.lessonSummary.confirmedAt : false);

export function statusChip(status, role = "buyer", kind = "crit", pendingAccept = false) {
  const s = ORDER_STATUS[status] ?? [status, status, "m"];
  if (kind === "lesson" && pendingAccept) return `<span class="st y">${role === "expert" ? "확정 대기 · 결제 완료" : "선생님 수락 대기"}</span>`;
  // 레슨은 '확정'이 아니라 '레슨 완료'로 끝난다
  if (kind === "lesson" && status === "completed") return `<span class="st ${s[2]}">레슨 완료</span>`;
  return `<span class="st ${s[2]}">${role === "expert" ? s[1] : s[0]}</span>`;
}

/** 진행 막대 — 자료 · 결제 · 수락/작성 · 도착 · 확정(코멘트는 자료를 먼저 올리고 결제) */
export const ORDER_STEPS = [
  ["자료 올림", ["submitted", "in_review", "revision_requested", "feedback_completed", "completed"]],
  ["결제", ["paid", "waiting_submission", "submitted", "in_review", "revision_requested", "feedback_completed", "completed"]],
  ["수락 · 작성", ["in_review", "feedback_completed", "completed"]],
  ["도착", ["feedback_completed", "completed"]],
  ["확정", ["completed"]],
];

/** 레슨 · 노트 진행 막대 */
export const LESSON_STEPS = [
  ["예약 요청", ["awaiting_confirmation", "pending_payment", "paid", "scheduled", "completed"]],
  ["결제", ["paid", "scheduled", "completed"]],
  ["선생님 확정", ["completed"]],
  ["레슨 완료", ["completed"]],
];
export const NOTE_STEPS = [
  ["결제", ["paid", "completed"]],
  ["노트 열림", ["paid", "completed"]],
];

export const ACTIVE = ["awaiting_confirmation", "pending_payment", "paid", "waiting_submission", "submitted", "in_review", "revision_requested", "scheduled", "refund_requested"];
export const DONE = ["feedback_completed", "completed"];

export const MEDIA_TYPE = { audio: "녹음", video: "영상", image: "이미지", document: "문서 · 악보", other: "기타" };
export const EXPERT_STATUS = {
  draft: ["작성 중", "m"],
  pending: ["심사 중", "y"],
  approved: ["승인", "g"],
  rejected: ["반려", "r"],
  suspended: ["자격 정지", "r"],
};

/** 'OO 선생님' — 이름에 이미 '선생님'이 있으면 붙이지 않는다(QA L-8: '테스트 선생님 선생님') */
export function teacherName(name, fallback = "") {
  const n = String(name ?? "").trim() || fallback;
  if (!n) return "선생님";
  return /선생님$/.test(n) ? n : `${n} 선생님`;
}
