/// 서버 상태 값 → 화면 글자. 상태 이름은 backend orders/orderStates.ts · 웹 labels.js와 맞춘다.
library;

import '../i18n/i18n.dart';

enum Tone { mute, ink, orange, red, green }

class StatusLabel {
  const StatusLabel(this.buyer, this.expert, this.tone);
  final String buyer;
  final String expert;
  final Tone tone;
  String of(String role) => role == 'expert' ? expert : buyer;
}

/// 문구는 i18n/strings.csv(status.*). 언어가 바뀌면 새로 만들어지게 getter로 둔다
Map<String, StatusLabel> get orderStatus => {
  'pending_payment': StatusLabel(tr('status.pending_payment.buyer'), tr('status.pending_payment.expert'), Tone.mute),
  'paid': StatusLabel(tr('status.paid.buyer'), tr('status.paid.expert'), Tone.ink),
  'waiting_submission': StatusLabel(tr('status.waiting_submission.buyer'), tr('status.waiting_submission.expert'), Tone.orange),
  'submitted': StatusLabel(tr('status.submitted.buyer'), tr('status.submitted.expert'), Tone.ink),
  'in_review': StatusLabel(tr('status.in_review.buyer'), tr('status.in_review.expert'), Tone.orange),
  'revision_requested': StatusLabel(tr('status.revision_requested.buyer'), tr('status.revision_requested.expert'), Tone.red),
  'awaiting_confirmation': StatusLabel(tr('status.awaiting_confirmation.buyer'), tr('status.awaiting_confirmation.expert'), Tone.orange),
  'scheduled': StatusLabel(tr('status.scheduled.buyer'), tr('status.scheduled.expert'), Tone.ink),
  // 선결제 레슨(앱 v14): 결제는 끝났고 선생님 확정 전(status scheduled + confirmedAt 없음)
  'lesson_accept': StatusLabel(tr('status.lesson_accept.buyer'), tr('status.lesson_accept.expert'), Tone.mute),
  'feedback_completed': StatusLabel(tr('status.feedback_completed.buyer'), tr('status.feedback_completed.expert'), Tone.green),
  'completed': StatusLabel(tr('status.completed.buyer'), tr('status.completed.expert'), Tone.green),
  'cancelled': StatusLabel(tr('status.cancelled.buyer'), tr('status.cancelled.expert'), Tone.mute),
  'refund_requested': StatusLabel(tr('status.refund_requested.buyer'), tr('status.refund_requested.expert'), Tone.red),
  'refunded': StatusLabel(tr('status.refunded.buyer'), tr('status.refunded.expert'), Tone.mute),
};

StatusLabel statusOf(String? s) => orderStatus[s] ?? StatusLabel(s ?? '-', s ?? '-', Tone.mute);

/// 진행 막대 — [이름, 이 단계에 와 있는 상태들]
List<(String, List<String>)> get critSteps => [
  (tr('step.paid'), ['paid', 'waiting_submission', 'submitted', 'in_review', 'revision_requested', 'feedback_completed', 'completed']),
  (tr('step.uploaded'), ['submitted', 'in_review', 'revision_requested', 'feedback_completed', 'completed']),
  (tr('step.writing'), ['in_review', 'feedback_completed', 'completed']),
  (tr('step.arrived'), ['feedback_completed', 'completed']),
  (tr('step.confirmed'), ['completed']),
];
// 앱 v14 선결제: 예약 요청 → 결제 → 선생님 확정 → 레슨 완료. 확정 전은 [displayStatus]가 lesson_accept로 바꾼다
List<(String, List<String>)> get lessonSteps => [
  (tr('step.requested'), ['awaiting_confirmation', 'pending_payment', 'lesson_accept', 'paid', 'scheduled', 'completed']),
  (tr('step.paid'), ['lesson_accept', 'paid', 'scheduled', 'completed']),
  (tr('step.teacher_confirmed'), ['scheduled', 'completed']),
  (tr('status.lesson_done'), ['completed']),
];

/// 결제한 레슨인데 선생님이 아직 확정하지 않았는지
bool awaitingAccept(Map o) {
  final l = o['lesson'] as Map?;
  return o['status'] == 'scheduled' && l != null && l['confirmedAt'] == null;
}

/// 화면에 보일 상태(선결제 레슨의 확정 대기를 따로 보여 준다)
String? displayStatus(Map o) => awaitingAccept(o) ? 'lesson_accept' : o['status'] as String?;
List<(String, List<String>)> get noteSteps => [
  (tr('step.paid'), ['paid', 'completed']),
  (tr('step.note_open'), ['paid', 'completed']),
];

/// 진행 막대에서 지금 단계(없으면 -1)
int stepIndex(List<(String, List<String>)> steps, String? status) {
  var n = -1;
  for (var i = 0; i < steps.length; i++) {
    if (steps[i].$2.contains(status)) n = i;
  }
  return n;
}

const activeStatuses = [
  'awaiting_confirmation', 'pending_payment', 'paid', 'waiting_submission', 'submitted', 'in_review',
  'revision_requested', 'scheduled', 'refund_requested',
];
const doneStatuses = ['feedback_completed', 'completed'];

Map<String, String> get mediaType => {'audio': tr('media.audio'), 'video': tr('media.video'), 'image': tr('media.image'), 'document': tr('media.document'), 'other': tr('media.other')};

Map<String, (String, Tone)> get expertStatus => {
  'draft': (tr('expert_status.draft'), Tone.mute),
  'pending': (tr('expert_status.pending'), Tone.orange),
  'approved': (tr('expert_status.approved'), Tone.green),
  'rejected': (tr('expert_status.rejected'), Tone.red),
  'suspended': (tr('expert_status.suspended'), Tone.red),
};

Map<String, (String, Tone)> get settleStatus => {
  'pending': (tr('pro.023'), Tone.orange),
  'payable': (tr('pro.024'), Tone.ink),
  'processing': (tr('pro.088'), Tone.orange),
  'paid': (tr('my.reward_paid'), Tone.green),
  'failed': (tr('pro.089'), Tone.red),
  'held': (tr('pro.090'), Tone.red),
  'cancelled': (tr('common.cancel'), Tone.mute),
  'adjusted': (tr('pro.settle_adjusted'), Tone.red),
};

/// 자체 정산 지급 상태(선생님에게는 준비 중 · 이체 중 · 완료 · 실패 · 취소로만)
Map<String, (String, Tone)> get selfPayoutStatus => {
  'pending': (tr('pro.self_st_preparing'), Tone.orange),
  'reviewing': (tr('pro.self_st_preparing'), Tone.orange),
  'approved': (tr('pro.self_st_preparing'), Tone.orange),
  'processing': (tr('pro.self_st_transferring'), Tone.orange),
  'unknown': (tr('pro.self_st_transferring'), Tone.orange),
  'completed': (tr('my.reward_paid'), Tone.green),
  'failed': (tr('pro.089'), Tone.red),
  'canceled': (tr('common.cancel'), Tone.mute),
};
Map<String, String> get productType => {'crit': tr('method.comment'), 'lesson': tr('home.hero_title_em'), 'note': tr('orders.046')};

Map<String, (String, Tone)> get payStatus => {
  'done': (tr('status.paid.buyer'), Tone.green),
  'canceled': (tr('status.refunded.buyer'), Tone.mute),
  'partial_canceled': (tr('my.partial_refund'), Tone.orange),
};

Map<String, (String, Tone)> get inquiryStatus => {
  'open': (tr('my.inq_open'), Tone.orange),
  'answered': (tr('my.inq_answered'), Tone.green),
  'closed': (tr('my.inq_closed'), Tone.mute),
};
List<(String, String)> get inquiryCategories => [
  ('order', tr('my.inq_cat.order')), ('payment', tr('my.inq_cat.payment')), ('account', tr('my.inq_cat.account')), ('teacher', tr('common.teacher')), ('etc', tr('media.other')),
];

Map<String, (String, Tone)> get scheduleKind => {
  'competition': (tr('schedule.competition'), Tone.ink),
  'admission': (tr('schedule.admission'), Tone.orange),
  'audition': (tr('schedule.audition'), Tone.green),
  'other': (tr('media.other'), Tone.mute),
};

Map<String, (String, Tone)> get noteStatus => {
  'draft': (tr('status.in_review.expert'), Tone.mute),
  'pending': (tr('note_status.pending'), Tone.orange),
  'on_sale': (tr('note_status.on_sale'), Tone.green),
  'paused': (tr('note_status.paused'), Tone.mute),
  'rejected': (tr('expert_status.rejected'), Tone.red),
  'suspended': (tr('note_status.suspended'), Tone.red),
};

Map<String, String> get docKind => {'education': tr('teacher.education'), 'employment': tr('profile_v14.060'), 'award': tr('credentials.003'), 'other': tr('media.other')};
Map<String, String> get professorType => {'professor': tr('filter.career_professor'), 'adjunct': tr('credentials.006'), 'lecturer': tr('credentials.007')};
Map<String, String> get schoolRelation => {'alumni': tr('credentials.008'), 'teaching': tr('home.row_teaching')};
Map<String, (String, Tone)> get reviewState => {
  'pending': (tr('pro.139'), Tone.orange),
  'verified': (tr('credentials.014'), Tone.green),
  'approved': (tr('credentials.017'), Tone.green),
  'rejected': (tr('expert_status.rejected'), Tone.red),
};

/// 수업하는 나이(v12) — 서버 teach_ages 값
List<(String, String)> get teachAges => [('kid', tr('profile_v14.004')), ('ele', tr('profile_v14.005')), ('teen', tr('profile_v14.006')), ('univ', tr('profile_v14.007')), ('adult', tr('teacher.age_adult')), ('senior', tr('profile_v14.009'))];

/// 코멘트 보완 요청 사유(v12) — 서버 reasonCode
List<(String, String)> get fixReasons => [
  ('position', tr('orders.234')),
  ('answer', tr('orders.235')),
  ('marking', tr('orders.236')),
  ('other', tr('lesson.r_other')),
];

/// 자료 보완 요청(선생님 → 수강생) 빠른 사유
// 앱 v14 사유 칩: 끊김 / 소리 안 남 / 파일 안 열림 / 악보 빠짐 / 다른 곡 섞임 (웹 orders.js와 같은 문구)
List<String> get revisionPresets => [
  tr('orders.223'),
  tr('orders.225'),
  tr('orders.227'),
  tr('orders.229'),
  tr('orders.231'),
  tr('orders.233'),
];

/// 정산 계좌 은행(금융결제원 코드) — 웹 pro.js와 같은 목록
List<(String, String)> get banks => [
  ('004', tr('pro.105')), ('088', tr('pro.106')), ('020', tr('pro.107')), ('081', tr('pro.108')), ('011', tr('pro.109')), ('003', tr('pro.110')),
  ('090', tr('pro.111')), ('092', tr('pro.112')), ('089', tr('pro.113')), ('023', tr('pro.114')), ('027', tr('pro.115')), ('002', tr('pro.116')),
  ('007', tr('pro.117')), ('071', tr('pro.118')), ('045', tr('pro.119')), ('048', tr('pro.120')), ('012', tr('pro.121')), ('031', tr('pro.122')),
  ('032', tr('region.busan')), ('039', tr('region.gyeongnam')), ('034', tr('region.gwangju')), ('037', tr('region.jeonbuk')), ('035', tr('region.jeju')), ('050', tr('pro.128')), ('064', tr('pro.129')),
];
List<(String, String)> get businessTypes => [('INDIVIDUAL', tr('pro.130')), ('INDIVIDUAL_BUSINESS', tr('pro.131')), ('CORPORATE', tr('pro.132'))];
Map<String, (String, Tone, String)> get sellerStatus => {
  'APPROVAL_REQUIRED': (tr('pro.133'), Tone.red, tr('app.labels.001')),
  'PARTIALLY_APPROVED': (tr('pro.135'), Tone.green, tr('pro.136')),
  'KYC_REQUIRED': (tr('pro.137'), Tone.orange, tr('pro.138')),
  'APPROVED': (tr('pro.135'), Tone.green, ''),
  // 페이플: 실명조회로 확인됨 / 이체가 거절돼 다시 확인해야 함
  'VERIFIED': (tr('pro.135'), Tone.green, ''),
  'REVERIFY_REQUIRED': (tr('pro.payple_reverify'), Tone.red, tr('pro.payple_reverify_note')),
  // 자체 정산: 회사가 직접 이체할 계좌가 등록됨
  'REGISTERED': (tr('pro.self_registered'), Tone.green, ''),
};

/// 코멘트 항목별 점수(앱 v14, 서버 SCORE_ITEMS와 같은 순서)
List<(String, String)> get scoreItems => [('accuracy', tr('score.accuracy')), ('rhythm', tr('score.rhythm')), ('tone', tr('score.tone')), ('pedal', tr('score.pedal')), ('interpretation', tr('score.interpretation'))];

/// 코멘트 신청 목적(서버 SUBMISSION_PURPOSES)
Map<String, String> get purposeLabel => {'univ_exam': tr('level.major_3'), 'arts_school_exam': tr('purpose.arts_school_exam'), 'competition': tr('schedule.competition'), 'recital': tr('purpose.recital'), 'hobby': tr('purpose.hobby'), 'other': tr('media.other')};
