// 서버 상태 값 → 화면 글자(문구는 i18n/strings.csv). 상태 이름은 backend/api/src/modules/orders/orderStates.ts와 맞춘다.

import { t } from "./shared/i18n.js";

/** [수강생에게 보이는 이름, 선생님에게 보이는 이름, 색] */
export const ORDER_STATUS = {
  pending_payment: [t("status.pending_payment.buyer"), t("status.pending_payment.expert"), "m"],
  paid: [t("status.paid.buyer"), t("status.paid.expert"), "k"],
  waiting_submission: [t("status.waiting_submission.buyer"), t("status.waiting_submission.expert"), "y"],
  submitted: [t("status.submitted.buyer"), t("status.submitted.expert"), "k"],
  in_review: [t("status.in_review.buyer"), t("status.in_review.expert"), "y"],
  revision_requested: [t("status.revision_requested.buyer"), t("status.revision_requested.expert"), "r"],
  awaiting_confirmation: [t("status.awaiting_confirmation.buyer"), t("status.awaiting_confirmation.expert"), "y"],
  scheduled: [t("status.scheduled.buyer"), t("status.scheduled.expert"), "k"],
  feedback_completed: [t("status.feedback_completed.buyer"), t("status.feedback_completed.expert"), "g"],
  completed: [t("status.completed.buyer"), t("status.completed.expert"), "g"],
  cancelled: [t("status.cancelled.buyer"), t("status.cancelled.expert"), "m"],
  refund_requested: [t("status.refund_requested.buyer"), t("status.refund_requested.expert"), "r"],
  refunded: [t("status.refunded.buyer"), t("status.refunded.expert"), "m"],
};

/** 재직 · 출강 직위가 교수(정교수 · 부교수 · 조교수)인지 — 서버 값 full · assoc. 그 밖(겸임 · 강사 · 예중 예고)은 「출강」(12.27 시안) */
export const isProfRole = (role) => role === "full" || role === "assoc";
/** 재직 · 출강 학교 뒤에 붙는 말: 교수 / 출강 */
export const teachRole = (role) => t(isProfRole(role) ? "o16.prof" : "v17d.lecture");

/** 결제 전 코멘트 — 아직 주문이 아니다(서버 critDraftSql과 같은 기준, 2026-12-15) */
export const isCritDraft = (o) => o?.status === "pending_payment" && (o.service?.kind ?? "crit") === "crit";

/** 먼저 결제한 레슨이 선생님 수락을 기다리는지(결제 완료 + 확정 전) */
export const awaitingAccept = (o) => o?.status === "scheduled" && (o.lesson ? !o.lesson.confirmedAt : o.lessonSummary ? !o.lessonSummary.confirmedAt : false);

export function statusChip(status, role = "buyer", kind = "crit", pendingAccept = false) {
  const s = ORDER_STATUS[status] ?? [status, status, "m"];
  if (kind === "lesson" && pendingAccept) return `<span class="st y">${role === "expert" ? t("status.lesson_accept.expert") : t("status.lesson_accept.buyer")}</span>`;
  // 레슨은 '확정'이 아니라 '레슨 완료'로 끝난다
  if (kind === "lesson" && status === "completed") return `<span class="st ${s[2]}">${t("status.lesson_done")}</span>`;
  return `<span class="st ${s[2]}">${role === "expert" ? s[1] : s[0]}</span>`;
}

/** 진행 막대 — 자료 · 결제 · 수락/작성 · 도착 · 확정(코멘트는 자료를 먼저 올리고 결제) */
// 웹 v15 ⑧: 학생 = 접수 → 선생님 수락 → 작성 중 → 도착 → 확인 / 선생님 = 결제 완료 → 수락 → 코멘트 쓰기 → 학생 확인 → 정산 확정
export const ORDER_STEPS = [
  [t("step.v_received"), ["paid", "waiting_submission", "submitted", "in_review", "revision_requested", "feedback_completed", "completed"]],
  [t("step.v_accepted"), ["in_review", "revision_requested", "feedback_completed", "completed"]],
  [t("step.writing"), ["in_review", "feedback_completed", "completed"]],
  [t("step.arrived"), ["feedback_completed", "completed"]],
  [t("step.v_checked"), ["completed"]],
];
export const ORDER_STEPS_EXPERT = [
  [t("po.st_paid"), ["paid", "waiting_submission", "submitted", "in_review", "revision_requested", "feedback_completed", "completed"]],
  [t("po.st_accept"), ["in_review", "revision_requested", "feedback_completed", "completed"]],
  [t("po.st_write"), ["in_review", "feedback_completed", "completed"]],
  [t("po.st_check"), ["feedback_completed", "completed"]],
  [t("po.st_done"), ["completed"]],
];

/** 레슨 · 노트 진행 막대 */
export const LESSON_STEPS = [
  [t("step.requested"), ["awaiting_confirmation", "pending_payment", "paid", "scheduled", "completed"]],
  [t("step.paid"), ["paid", "scheduled", "completed"]],
  [t("step.teacher_confirmed"), ["completed"]],
  [t("status.lesson_done"), ["completed"]],
];
export const NOTE_STEPS = [
  [t("step.paid"), ["paid", "completed"]],
  [t("step.note_open"), ["paid", "completed"]],
];

export const ACTIVE = ["awaiting_confirmation", "pending_payment", "paid", "waiting_submission", "submitted", "in_review", "revision_requested", "scheduled", "refund_requested"];
export const DONE = ["feedback_completed", "completed"];

export const MEDIA_TYPE = { audio: t("media.audio"), video: t("media.video"), image: t("media.image"), document: t("media.document"), other: t("media.other") };
export const EXPERT_STATUS = {
  draft: [t("expert_status.draft"), "m"],
  pending: [t("expert_status.pending"), "y"],
  approved: [t("expert_status.approved"), "g"],
  rejected: [t("expert_status.rejected"), "r"],
  suspended: [t("expert_status.suspended"), "r"],
};

/** 'OO 선생님' — 이름에 이미 '선생님'이 있으면 붙이지 않는다(QA L-8: '테스트 선생님 선생님') */
export function teacherName(name, fallback = "") {
  const n = String(name ?? "").trim() || fallback;
  if (!n) return t("common.teacher");
  return /선생님$/.test(n) ? n : t("common.teacher_name", { name: n });
}
