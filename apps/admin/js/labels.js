// 관리자 화면의 상태 이름 · 색. 상태 값은 서버(backend/api/src/modules/orders/orderStates.ts 등)와 맞추고, 이름은 시안 어드민 v8을 따른다.
export const ORDER_STATUS = {
  awaiting_confirmation: ["레슨 확정 대기", "a"],
  pending_payment: ["결제 대기", ""],
  paid: ["결제 완료", "k"],
  waiting_submission: ["자료 올리기 전", "a"],
  submitted: ["수락 대기", "a"],
  in_review: ["작성 중", "k"],
  revision_requested: ["자료 요청함", "ls"],
  feedback_completed: ["학생 확인 중", "g"],
  scheduled: ["레슨 예정", "k"],
  completed: ["정산 확정", "g"],
  cancelled: ["취소", ""],
  refund_requested: ["환불 대기", "r"],
  refunded: ["환불 완료", ""],
};

/** 주문 줄의 상태 칩: 상태 값 하나로 안 드러나는 것(기한 초과 · 운영팀 확인 · 정산 완료 · 분쟁)까지 */
export function orderState(o) {
  if (o.status === "refunded" && o.expired) return ["기한 초과", "r"];
  if (o.opsReview) return ["운영팀 확인 중", "ls"];
  if (o.status === "completed" && o.settlement?.status === "paid") return ["정산 완료", ""];
  if (o.status === "completed" && o.kind !== "note" && o.noComment) return ["코멘트 없이 종료", ""];
  return label(ORDER_STATUS, o.status);
}

export const OPS_REVIEW = { late: "보완 요청 답 기한이 지남", dispute: "학생이 선생님 답에 동의하지 않음", issue: "학생이 문제를 신고함" };
export const END_REASON = { accept_timeout: "수락 기한이 지나 자동 취소", deliver_timeout: "도착 마감이 지나 자동 취소", buyer: "학생이 취소", other: "선생님 · 운영팀 · 시스템이 취소" };

export const PAYMENT_STATUS = {
  ready: ["결제 전", ""],
  done: ["승인", "g"],
  canceled: ["전체 취소", ""],
  partial_canceled: ["부분 취소", "a"],
  failed: ["실패", "r"],
};

export const SETTLEMENT_STATUS = { payable: "지급 가능", processing: "지급 중", pending: "지급일 전", paid: "지급 완료", adjusted: "지급 뒤 환불(차감)", held: "보류", failed: "실패", cancelled: "취소(환불)" };
export const EXPERT_STATUS = { draft: "작성 중", pending: "심사 대기", approved: "활동", rejected: "반려", suspended: "자격 해제" };

export const USER_STATUS = { active: ["정상", "g"], suspended: ["이용 정지", "r"], deleted: ["탈퇴", ""] };
export const KIND = { crit: "코멘트", lesson: "1:1 레슨", note: "악보마켓" };
export const ROLE = { user: "학생", expert: "선생님", admin: "관리자" };
// firebase = 카카오 · 네이버가 아닌 가입(Google 로그인, 개발 환경의 테스트 계정)
export const PROVIDER = { kakao: "카카오톡", naver: "네이버", firebase: "Google · 이메일" };
export const GENRE = { classical: "클래식", popular: "실용음악", gugak: "국악" };
export const GOAL = { major: "전공 레슨", hobby: "취미 초보", hadv: "취미 심화" };
export const PURPOSE = { univ_exam: "음대 입시", arts_school_exam: "예중 · 예고 입시", competition: "콩쿠르 · 유학", recital: "연주회 · 졸업 연주", hobby: "취미", other: "기타" };

/** 상태 칩 HTML 조각에 넣을 [이름, 색]. 모르는 상태가 와도 그대로 보인다 */
export function label(map, key) {
  return map[key] ?? [key ?? "-", ""];
}

export const AGE = { kid: "유치원 · 미취학", ele: "초등학생", teen: "중 · 고등학생", univ: "대학생", adult: "성인", senior: "시니어" };
export const GENDER = { male: "남성", female: "여성", none: "밝히지 않음" };
export const DEGREE = { hs: "고등학교", un: "학사", ms: "석사", dr: "박사" };
export const TEACHING_ROLE = { full: "정교수", assoc: "부교수 · 조교수", adjunct: "겸임교수", lecturer: "시간강사", arts_school: "예중 · 예고 출강" };
export const SCHOOL_STATUS = { graduated: "졸업", completed: "수료", enrolled: "재학 중" };
export const BIZ = { INDIVIDUAL: "개인", INDIVIDUAL_BUSINESS: "개인사업자", CORPORATE: "법인" };
const BANK = { "002": "산업", "003": "기업", "004": "국민", "007": "수협", "011": "농협", "012": "단위농협", "020": "우리", "023": "SC제일", "027": "씨티", "031": "iM뱅크", "032": "부산", "034": "광주", "035": "제주", "037": "전북", "039": "경남", "045": "새마을금고", "048": "신협", "050": "저축은행", "064": "산림조합", "071": "우체국", "081": "하나", "088": "신한", "089": "케이뱅크", "090": "카카오뱅크", "092": "토스뱅크" };
export const bankName = (code) => BANK[code] ?? `은행 ${code}`;
/** 결제사 이름(결제 줄의 provider) */
export const PG = { payple: "페이플", toss: "토스페이먼츠", test: "테스트" };
