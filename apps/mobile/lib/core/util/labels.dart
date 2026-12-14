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

const settleStatus = {
  'pending': ('지급 예정', Tone.orange),
  'payable': ('지급 대상', Tone.ink),
  'processing': ('지급 중', Tone.orange),
  'paid': ('지급 완료', Tone.green),
  'failed': ('지급 실패', Tone.red),
  'held': ('보류', Tone.red),
  'cancelled': ('취소', Tone.mute),
};
const productType = {'crit': '코멘트', 'lesson': '1:1 레슨', 'note': '코멘트 노트'};

const payStatus = {
  'done': ('결제 완료', Tone.green),
  'canceled': ('환불 완료', Tone.mute),
  'partial_canceled': ('부분 환불', Tone.orange),
};

const inquiryStatus = {
  'open': ('답변 기다리는 중', Tone.orange),
  'answered': ('답변 완료', Tone.green),
  'closed': ('닫힘', Tone.mute),
};
const inquiryCategories = [
  ('order', '주문 · 코멘트'), ('payment', '결제 · 환불'), ('account', '계정'), ('teacher', '선생님'), ('etc', '기타'),
];

const scheduleKind = {
  'competition': ('콩쿠르', Tone.ink),
  'admission': ('입시', Tone.orange),
  'audition': ('오디션', Tone.green),
  'other': ('기타', Tone.mute),
};

const noteStatus = {
  'draft': ('작성 중', Tone.mute),
  'pending': ('검수 중', Tone.orange),
  'on_sale': ('판매 중', Tone.green),
  'paused': ('판매 멈춤', Tone.mute),
  'rejected': ('반려', Tone.red),
  'suspended': ('판매 중지', Tone.red),
};

const docKind = {'education': '학력', 'employment': '재직 · 출강', 'award': '입상 · 출연', 'other': '기타'};
const professorType = {'professor': '교수', 'adjunct': '겸임 · 초빙교수', 'lecturer': '강사'};
const schoolRelation = {'alumni': '출신', 'teaching': '출강'};
const reviewState = {
  'pending': ('확인 중', Tone.orange),
  'verified': ('확인됨', Tone.green),
  'approved': ('공개 중', Tone.green),
  'rejected': ('반려', Tone.red),
};

/// 수업하는 나이(v12) — 서버 teach_ages 값
const teachAges = [('kid', '유아'), ('ele', '초등'), ('teen', '중 · 고등'), ('univ', '대학생'), ('adult', '성인'), ('senior', '시니어')];

/// 코멘트 보완 요청 사유(v12) — 서버 reasonCode
const fixReasons = [
  ('position', '코멘트 위치가 안 맞아요'),
  ('answer', '질문 답이 빠졌어요'),
  ('marking', '악보 표시가 잘 안 보여요'),
  ('other', '기타 (직접 쓰기)'),
];

/// 자료 보완 요청(선생님 → 수강생) 빠른 사유
// 앱 v14 사유 칩: 끊김 / 소리 안 남 / 파일 안 열림 / 악보 빠짐 / 다른 곡 섞임 (웹 orders.js와 같은 문구)
const revisionPresets = [
  '영상 · 소리가 중간중간 끊겨서 연주를 이어서 듣기 어려워요. 다시 녹화해 올려 주세요.',
  '올린 파일에서 소리가 들리지 않아요. 소리가 녹음됐는지 확인하고 다시 올려 주세요.',
  '올린 파일이 열리지 않아요. 다른 형식(mp4 · mp3 등)으로 다시 올려 주세요.',
  '악보가 없어 필기를 해 드리기 어려워요. 악보 PDF나 사진을 함께 올려 주세요.',
  '한 영상에 다른 곡이 함께 들어 있어요. 이번 곡만 담아 다시 올려 주세요.',
  '악보가 흐리거나 일부가 잘려 있어요. 전체가 잘 보이게 다시 올려 주세요.',
];

/// 정산 계좌 은행(금융결제원 코드) — 웹 pro.js와 같은 목록
const banks = [
  ('004', 'KB국민'), ('088', '신한'), ('020', '우리'), ('081', '하나'), ('011', 'NH농협'), ('003', 'IBK기업'),
  ('090', '카카오뱅크'), ('092', '토스뱅크'), ('089', '케이뱅크'), ('023', 'SC제일'), ('027', '씨티'), ('002', '산업'),
  ('007', '수협'), ('071', '우체국'), ('045', '새마을금고'), ('048', '신협'), ('012', '지역농축협'), ('031', 'iM뱅크(대구)'),
  ('032', '부산'), ('039', '경남'), ('034', '광주'), ('037', '전북'), ('035', '제주'), ('050', '저축은행'), ('064', '산림조합'),
];
const businessTypes = [('INDIVIDUAL', '개인(사업자 없음)'), ('INDIVIDUAL_BUSINESS', '개인사업자'), ('CORPORATE', '법인사업자')];
const sellerStatus = {
  'APPROVAL_REQUIRED': ('본인인증 필요', Tone.red, '등록한 휴대폰으로 토스페이먼츠 본인인증 문자가 갔어요. 인증을 마쳐야 지급받을 수 있어요.'),
  'PARTIALLY_APPROVED': ('지급 가능', Tone.green, '일주일에 1천만 원까지 지급받을 수 있어요.'),
  'KYC_REQUIRED': ('추가 심사 필요', Tone.orange, '지급액이 커서 토스페이먼츠 추가 심사가 필요해요. 등록한 이메일의 안내를 확인해 주세요.'),
  'APPROVED': ('지급 가능', Tone.green, ''),
};

/// 코멘트 항목별 점수(앱 v14, 서버 SCORE_ITEMS와 같은 순서)
const scoreItems = [('accuracy', '정확성 · 음정'), ('rhythm', '리듬 · 템포'), ('tone', '음색 · 터치'), ('pedal', '페달 · 소리 조절'), ('interpretation', '해석 · 프레이징')];

/// 코멘트 신청 목적(서버 SUBMISSION_PURPOSES)
const purposeLabel = {'univ_exam': '음대 입시', 'arts_school_exam': '예중 · 예고 입시', 'competition': '콩쿠르', 'recital': '연주회 · 오디션', 'hobby': '취미', 'other': '기타'};
