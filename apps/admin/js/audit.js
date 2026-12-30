// 작업 기록을 읽기 쉬운 말로. 모르는 작업은 원래 이름 그대로 보인다.
import { ORDER_STATUS } from "./labels.js";
import { policyName, policyValue } from "./pages/policies.js";

const ACTION = {
  "user.suspend": "이용 정지", "user.activate": "정지 해제", "user.withdraw": "회원 탈퇴", "user.memo": "메모 저장",
  "admin.grant": "관리자 지정", "admin.revoke": "관리자 해제", "admin.invite": "관리자 초대", "admin.invite_cancel": "관리자 초대 취소",
  "admin.invite_accept": "초대한 관리자 첫 로그인", "admin.bootstrap_grant": "첫 관리자 지정",
  "expert.approve": "선생님 승인", "expert.reject": "선생님 반려", "expert.revoke": "선생님 자격 해제", "expert.hide": "노출 중지", "expert.show": "노출 다시 켜기",
  "expert_document.verify": "경력 서류 확인", "expert_document.reject": "경력 서류 반려", "expert_document.open": "인증 서류 열람",
  "settlement_document.open": "정산 서류 열람", "anonymity.open_file": "이름 가리기 증빙 열람", "business.open_file": "사업자등록증 열람",
  "expert_media.approve": "소개 영상 승인", "expert_media.reject": "소개 영상 반려", "expert_media.hide": "소개 영상 노출 중지", "expert_media.show": "소개 영상 다시 공개",
  "expert_order.update": "선생님 기본 순서 변경",
  "note.approve": "악보 승인", "note.reject": "악보 반려", "note.suspend": "악보 판매 중지", "note.resume": "악보 판매 다시 시작",
  "order.refund": "관리자 환불", "order.extend": "마감 연장", "order.retry_refund": "환불 다시 시도",
  "notice.create": "공지 작성", "notice.update": "공지 수정", "notice.delete": "공지 지움", "notice.send": "공지 발송", "school.link": "학교 이름 연결", "school.reject": "없는 학교 반려",
  "inquiry.answer": "문의 답변", "report.reviewing": "신고 확인 시작", "report.resolved": "신고 조치", "report.dismissed": "신고 기각",
  "review.hide": "리뷰 숨김", "review.show": "리뷰 다시 보임", "setting.update": "정책 변경", "text_alert.update": "알림톡 설정",
  "career_line.verify": "악보마켓 이름 옆 경력 확인", "career_line.fix_request": "악보마켓 이름 옆 경력 수정 요청",
  "career_edit.approve": "고친 학력 · 경력 확인", "career_edit.return": "고친 학력 · 경력 되돌려 보냄",
  "anonymity.approve": "이름 가리기 승인", "anonymity.reject": "이름 가리기 반려", "anonymity.revoke": "실명으로 되돌림",
  "fee_policy.create": "수수료 추가", "settlement.mark_paid": "수동 지급 완료", "payout.create": "지급 요청", "media.retry_delete": "파일 다시 지우기",
  "schedule_candidate.approve": "일정 후보 올림", "competition_source.create": "공식 페이지 추가",
  "fix_request.close": "보완 요청 처리 마침",
  "category.create": "분야 추가", "category.update": "분야 변경",
};
const TARGET = { user: "회원", order: "주문", expert: "선생님", expert_profile: "선생님", expert_document: "서류", settlement_document: "정산 서류", expert_media: "영상", comment_note: "악보", inquiry: "문의", notice: "공지", school: "학교", comment_fix_request: "보완 요청", report: "신고", review: "리뷰", app_setting: "정책", category: "분야", settlement: "정산", payout: "지급", media_file: "파일", fee_policy: "수수료" };

const KEY = { from: "이전", to: "이후", careerLine: "대표 경력", email: "이메일", status: "상태", hidden: "숨김", title: "제목", amount: "금액", count: "건수", month: "정산 달", categoryId: "분야", expertIds: "선생님", experts: "선생님", startsOn: "적용 시작일", fixedKrw: "1건 고정(원)", isOpen: "오픈", isActive: "노출", sortOrder: "순서", name: "이름", genre: "장르", hidePhoto: "사진 가리기" };
const STATUS = { draft: "작성 중", pending: "심사 대기", approved: "승인", rejected: "반려", revoked: "자격 해제", active: "정상", suspended: "이용 정지", true: "예", false: "아니요" };

export const actionName = (a) => ACTION[a] ?? a;
export function targetName(l) {
  if (!l.targetType) return "";
  const id = String(l.targetId ?? "");
  if (l.targetType === "app_setting") return policyName(id);
  return `${TARGET[l.targetType] ?? l.targetType} ${/^[0-9a-f-]{36}$/i.test(id) ? id.slice(0, 8).toUpperCase() : id}`.trim();
}
/** 기록 내용: 바뀐 값은 「이전 → 이후」, 나머지는 사유 · 메모만 */
export function detailText(d) {
  if (!d || typeof d !== "object") return "";
  const v = (x) => (x == null ? "없음" : typeof x === "object" && !Array.isArray(x) ? JSON.stringify(x) : Array.isArray(x) ? `${x.length}개` : STATUS[x] ?? ORDER_STATUS[x]?.[0] ?? String(x));
  if ("before" in d || "after" in d) return `${v(d.before)} → ${v(d.after)}`;
  if ("from" in d && "to" in d) {
    const { from, to, ...rest } = d;
    return [`${v(from)} → ${v(to)}`, detailText(rest)].filter(Boolean).join(" · ");
  }
  return Object.entries(d).filter(([, x]) => x != null && x !== "").map(([k, x]) => (["reason", "note"].includes(k) ? v(x) : `${KEY[k] ?? k}: ${v(x)}`)).join(" · ");
}
/** 기록 한 줄의 내용. 정책은 화면에 보이는 말로 */
export const logDetail = (l) => {
  const d = l.detail;
  if (l.targetType === "app_setting" && d && "after" in d) return `${policyValue(l.targetId, d.before)} → ${policyValue(l.targetId, d.after)}${d.reason ? ` · ${d.reason}` : ""}`;
  if (l.action === "order.extend" && d?.days) return `+${d.days}일 · ${d.reason}`;
  return detailText(d);
};
/** 작업 이름과 그 뒤에 붙는 대상 · 사유(대시보드는 이름만 굵게) */
export const auditParts = (l) => {
  const rest = [targetName(l), l.detail?.reason ?? l.detail?.note].filter(Boolean).join(" · ");
  return [actionName(l.action), rest ? ` · ${rest}` : ""];
};
