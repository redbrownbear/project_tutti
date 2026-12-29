/**
 * 알림톡 · 문자로도 보내는 알림 종류. 알림함의 모든 알림을 보내면 비용과 피로가 커서, 놓치면 돈 · 기한에 영향이 있는 것만 둔다.
 * 문구는 카카오 알림톡 템플릿으로 그대로 등록한다(솔라피 콘솔 › 카카오 › 템플릿). 문구를 바꾸면 템플릿도 다시 승인받아야 한다.
 * 광고 문구는 넣지 않는다(정보성 알림만 — 광고는 따로 동의 · 표시가 필요하다).
 */
export const TEXT_EVENTS = {
  order_new: {
    to: 'expert',
    label: '새 코멘트 요청',
    body: '[레슨링크] 새 코멘트 요청이 들어왔어요.\n\n상품: #{상품명}\n수락 기한: #{기한}\n\n기한 안에 수락하지 않으면 자동으로 취소되고 환불돼요.\n\n확인하기: #{주소}',
  },
  order_resubmitted: {
    to: 'expert',
    label: '학생이 자료를 다시 보냄',
    body: '[레슨링크] 학생이 보완한 자료를 다시 보냈어요.\n\n상품: #{상품명}\n코멘트 기한: #{기한}\n\n확인하기: #{주소}',
  },
  fix_requested: {
    to: 'expert',
    label: '학생이 코멘트 보완을 요청함',
    body: '[레슨링크] 학생이 코멘트 보완을 요청했어요.\n\n상품: #{상품명}\n\n내용을 보고 답해 주세요.\n\n확인하기: #{주소}',
  },
  note_sold: {
    to: 'expert',
    label: '악보 판매',
    body: '[레슨링크] 올리신 악보가 판매됐어요.\n\n악보: #{상품명}\n\n확인하기: #{주소}',
  },
  expert_approved: {
    to: 'expert',
    label: '선생님 심사 승인',
    body: '[레슨링크] 선생님 심사가 승인됐어요.\n\n상품과 정산 계좌를 등록하면 학생의 신청을 받을 수 있어요.\n\n시작하기: #{주소}',
  },
  expert_rejected: {
    to: 'expert',
    label: '선생님 심사 반려',
    body: '[레슨링크] 선생님 심사 결과를 알려 드려요.\n\n고칠 내용이 있어요. 사유를 확인하고 다시 신청해 주세요.\n\n확인하기: #{주소}',
  },
  account_changed: {
    to: 'expert',
    label: '정산 계좌 변경',
    body: '[레슨링크] 정산 받을 계좌가 바뀌었어요.\n\n직접 바꾸지 않았다면 바로 고객센터로 알려 주세요.\n\n확인하기: #{주소}',
  },
  comment_arrived: {
    to: 'buyer',
    label: '코멘트 도착',
    body: '[레슨링크] 선생님의 코멘트가 도착했어요.\n\n상품: #{상품명}\n\n확인하기: #{주소}',
  },
  materials_requested: {
    to: 'buyer',
    label: '선생님이 자료를 다시 요청함',
    body: '[레슨링크] 선생님이 자료를 다시 올려 달라고 요청했어요.\n\n상품: #{상품명}\n\n기한 안에 올리지 않으면 코멘트 없이 주문이 마무리돼요.\n\n확인하기: #{주소}',
  },
  fix_answered: {
    to: 'buyer',
    label: '선생님이 보완 요청에 답함',
    body: '[레슨링크] 선생님이 보완 요청에 답했어요.\n\n상품: #{상품명}\n\n확인하기: #{주소}',
  },
  refunded: {
    to: 'buyer',
    label: '환불 완료',
    body: '[레슨링크] 환불이 완료됐어요.\n\n상품: #{상품명}\n\n확인하기: #{주소}',
  },
} as const satisfies Record<string, { to: 'expert' | 'buyer'; label: string; body: string }>;

export type TextEvent = keyof typeof TEXT_EVENTS;
export const isTextEvent = (v: string): v is TextEvent => Object.hasOwn(TEXT_EVENTS, v);

/** 템플릿에 든 변수 이름(#{상품명} → 상품명) */
export const variablesOf = (body: string): string[] => [...new Set([...body.matchAll(/#\{([^}]+)\}/g)].map((m) => m[1]!))];

export const render = (body: string, vars: Record<string, string>): string => body.replace(/#\{([^}]+)\}/g, (_, k: string) => vars[k] ?? '');
