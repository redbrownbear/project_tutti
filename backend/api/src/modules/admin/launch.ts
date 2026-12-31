// 오픈 점검(2026-12-22 사용자: "PG 연결하면 바로 오픈 스펙"). 이 환경의 설정 · 정책값 · 데이터를 보고
// 결제사 키만 넣으면 열 수 있는지 항목별로 알려 준다. 값을 바꾸지는 않는다(읽기 전용).
import type { AppDeps } from '../../lib/context.js';
import { tradeForcedOpen } from '../../lib/trade.js';
import { getSettings } from '../../lib/settings.js';

export type LaunchStatus = 'ok' | 'warn' | 'todo';
export type LaunchCheck = { group: string; key: string; label: string; status: LaunchStatus; detail: string; fix: string | null };

/** 오픈 전에 값이 있어야 하는 정책(비어 있으면 화면 · 작업이 기본값 없이 돈다) */
export const REQUIRED_POLICIES = [
  'order_accept_hours',
  'order_feedback_deadline_hours',
  'order_auto_confirm_days',
  'material_fix_reply_days',
  'comment_fix_request_days',
  'comment_fix_reply_days',
  'comment_fix_request_max',
  'crit_price_unit_krw',
  'note_price_unit_krw',
  'settlement_payout_day',
  'file_retention_days',
] as const;

const SWITCHES = ['text_alerts_enabled', 'trade_open', 'bank_auto_transfer_enabled', 'tax_rrn_open', 'business_teacher_withholding', 'tax_business_code', 'payment_test_mode', 'lesson_room_test_mode', 'teacher_preregistration_open', 'self_settlement_enabled', 'payout_account_open', 'payout_identity_required', 'teacher_business_required'] as const;

export async function launchChecks(deps: AppDeps): Promise<LaunchCheck[]> {
  const s = await getSettings(deps.db, [...REQUIRED_POLICIES, ...SWITCHES]);
  const out: LaunchCheck[] = [];
  const add = (group: string, key: string, label: string, status: LaunchStatus, detail: string, fix: string | null = null) =>
    out.push({ group, key, label, status, detail, fix });

  // ── 결제(받기)
  const pay = deps.payments;
  const provider = pay?.provider ?? (pay?.payple ? 'payple' : pay?.toss ? 'toss' : null);
  if (provider === 'payple' && pay?.payple) {
    const live = pay.payple.client.env === 'live';
    add('결제', 'pay.provider', '결제사', live ? 'ok' : 'todo', live ? '페이플 운영 키' : '페이플 테스트 키', live ? null : 'Cloud Run에 페이플 운영 키를 넣고 PAYPLE_ENV=live');
    add('결제', 'pay.webhook', '결제 알림 주소', 'warn', '페이플 기본정보의 웹훅 URL은 여기서 확인할 수 없어요', '페이플 관리자 › 기본정보 › 웹훅 URL = https://<api>/payments/payple/webhook');
    add('결제', 'pay.refund', '결제 취소(환불) 키', pay.payple.client.canRefund === false ? 'todo' : 'ok', pay.payple.client.canRefund === false ? '없음 — 환불이 실패해요' : '있음', pay.payple.client.canRefund === false ? 'Secret PAYPLE_REFUND_KEY' : null);
  } else if (provider === 'toss') {
    add('결제', 'pay.provider', '결제사', 'todo', '토스(계약 해지)로 결제해요', 'PAYMENT_PROVIDER=payple + 페이플 키');
  } else {
    add('결제', 'pay.provider', '결제사', 'todo', '결제 키가 없어 결제 API가 준비 중이에요', 'PAYPLE_CST_ID · PAYPLE_CUST_KEY · PAYPLE_CLIENT_KEY · PAYPLE_REFERER · PAYPLE_RESULT_URL');
  }
  if (tradeForcedOpen()) add('결제', 'policy.trade_open', '거래 열기', 'warn', '환경 변수(TRADE_OPEN=1)로 늘 켜짐 — 정책값과 상관없어요(DEV 전용)', 'LIVE에는 TRADE_OPEN을 넣지 않기');
  else add('결제', 'policy.trade_open', '거래 열기', s.trade_open === false ? 'todo' : 'ok', s.trade_open === false ? '꺼짐 — 주문 · 결제를 막아 뒀어요' : '켜짐', s.trade_open === false ? 'PG 연결 뒤 관리자 정책에서 켜기' : null);
  add('결제', 'policy.payment_test_mode', '테스트 결제', s.payment_test_mode === true ? 'todo' : 'ok', s.payment_test_mode === true ? '켜짐 — 결제창 없이 결제 완료돼요' : '꺼짐', s.payment_test_mode === true ? '관리자 정책에서 끄기' : null);
  const fees = (
    await deps.db.query<{ product_type: string | null }>(
      `select product_type from fee_policies where effective_from <= now() and (effective_to is null or effective_to > now())`,
    )
  ).rows.map((r) => r.product_type);
  const feeFor = (k: string) => fees.includes(k) || fees.includes(null);
  const noFee = ['crit', 'note'].filter((k) => !feeFor(k));
  add('결제', 'fee', '수수료 정책', noFee.length ? 'todo' : 'ok', noFee.length ? `없음: ${noFee.join(', ')}` : '코멘트 · 악보마켓 있음', noFee.length ? '관리자 수수료 정책 추가' : null);

  // ── 정산 지급
  add('정산', 'policy.payout_account_open', '정산 계좌 등록', s.payout_account_open === false ? 'todo' : 'ok', s.payout_account_open === false ? '꺼짐 — 선생님이 계좌를 등록할 수 없어요' : '켜짐', s.payout_account_open === false ? '새 개인정보 처리방침 시행 뒤 관리자 정책에서 켜기' : null);
  const hub = deps.paypleHub;
  if (s.self_settlement_enabled === true) {
    add('정산', 'payout.provider', '선생님 지급', deps.bankPayout ? 'warn' : 'todo', deps.bankPayout ? '자체 정산(회사 계좌 이체) — 실제 이체는 세무 · 법률 확인 뒤' : '자체 정산이 켜졌는데 계좌 암호화 키가 없어요', deps.bankPayout ? null : 'Secret SETTLEMENT_ACCOUNT_KEY');
    const linked = !!deps.bankPayout?.transfer && !['test', 'hyphen-test'].includes(deps.bankPayout.transfer.name);
    const on = linked && s.bank_auto_transfer_enabled === true;
    add('정산', 'payout.auto_transfer', '자동 송금', on ? 'ok' : 'warn', on ? '켜짐 — 승인하면 바로 이체' : linked ? '업체는 연결됐지만 꺼져 있어요' : '송금 업체 연결 전 — 대량이체 파일로 보내요', on ? null : linked ? '관리자 정책에서 자동 송금 켜기' : '하이픈 계약 뒤 scripts/set-hyphen-keys.cmd');
    const holder = !!deps.bankPayout?.accountHolder;
    add('정산', 'payout.account_holder', '계좌 예금주 확인', holder ? 'ok' : 'todo', holder ? '있음 — 등록할 때 은행 이름과 비교해요' : '없음 — 실명과 예금주가 같은지만 봐요', holder ? null : '볼타 개발자센터에서 키 발급 → Secret BOLTA_API_KEY(scripts/set-bolta-key.cmd)');
    const idc = deps.bankPayout?.identity;
    const idReal = !!idc && idc.provider !== 'test';
    const idOn = s.payout_identity_required === true;
    add(
      '정산',
      'payout.identity',
      '정산 계좌 본인인증',
      idReal && idOn ? 'ok' : idOn ? 'todo' : 'warn',
      idReal ? (idOn ? 'KG이니시스 통합인증 켜짐' : '업체는 연결됐지만 꺼져 있어요') : idc ? '연습용 — 적은 이름을 인증된 이름으로 봐요' : idOn ? '켜졌는데 인증 업체가 없어 계좌를 등록할 수 없어요' : '꺼짐 — 통장 사본으로 관리자가 확인해요',
      idReal ? (idOn ? null : '관리자 정책에서 켜기') : 'KG이니시스 통합인증 계약 뒤 scripts/set-inicis-keys.cmd',
    );
    add('세금', 'tax.rrn', '주민등록번호 받기', s.tax_rrn_open === true ? 'ok' : 'todo', s.tax_rrn_open === true ? '켜짐' : '꺼짐 — 지급명세서에 넣을 번호를 받지 않아요', s.tax_rrn_open === true ? null : '세무사 확인 + 처리방침에 항목 추가 · 시행 뒤 관리자 정책에서 켜기');
    const biz = s.business_teacher_withholding;
    add('세금', 'tax.business_teacher', '사업자 선생님 세금 처리', typeof biz === 'boolean' ? 'ok' : 'todo', biz === true ? '원천징수함' : biz === false ? '원천징수 안 함' : '정하지 않음 — 사업자 선생님 지급은 만들어지지 않아요', typeof biz === 'boolean' ? null : '세무사 확인 뒤 관리자 정책에서 정하기');
    const code = s.tax_business_code;
    add('세금', 'tax.business_code', '지급명세서 업종코드', code ? 'ok' : 'todo', code ? String(code) : '없음', code ? null : '세무사 확인 뒤 관리자 정책에 넣기');
  } else if (hub) {
    const live = hub.client.env === 'live';
    add('정산', 'payout.provider', '선생님 지급', live ? 'ok' : 'todo', live ? '페이플 정산지급대행 운영' : '페이플 정산지급대행 테스트', live ? null : 'PAYPLE_HUB_ENV=live + 운영 키, 고정 IP를 페이플 White IP에 등록');
    // 테스트 서버는 요청마다 알림 주소를 보내고, 운영은 페이플 파트너관리자에 등록한다(여기서는 확인할 수 없음)
    if (live) add('정산', 'payout.webhook', '지급 결과 알림 주소', 'warn', '파트너관리자 등록은 여기서 확인할 수 없어요', '파트너관리자에 https://<api>/payouts/payple/webhook 등록');
    else add('정산', 'payout.webhook', '지급 결과 알림 주소', hub.webhookUrl ? 'ok' : 'warn', hub.webhookUrl ? '있음' : '없음 — /jobs/payouts 동기화로만 결과를 받아요', hub.webhookUrl ? null : 'PAYPLE_HUB_WEBHOOK_URL');
  } else {
    add('정산', 'payout.provider', '선생님 지급', 'todo', '지급 창구가 없어 정산 계좌 등록이 막혀 있어요', 'PAYPLE_HUB_CST_ID · PAYPLE_HUB_CUST_KEY (scripts/setup-payple-nat.cmd로 고정 IP)');
  }

  // ── 테스트 스위치 · 계정
  if (s.lesson_room_test_mode === true) add('테스트', 'policy.lesson_room_test_mode', '화상 레슨 테스트 모드', 'todo', '켜짐', '관리자 정책에서 끄기');
  const tl = deps.testLoginEmails ?? [];
  add('테스트', 'env.test_login', '테스트 로그인 계정', tl.length ? 'warn' : 'ok', tl.length ? `${tl.length}개 열림(PG 심사용)` : '없음', tl.length ? '심사가 끝나면 TEST_LOGIN_EMAILS를 빈 값으로' : null);
  const ta = deps.testAutoApproveEmails ?? [];
  if (ta.length) add('테스트', 'env.test_auto_approve', '자동 승인 테스트 선생님', 'warn', `${ta.length}개`, '심사가 끝나면 TEST_AUTO_APPROVE_EMAILS 지우기');
  if (s.teacher_preregistration_open === true) add('테스트', 'policy.teacher_preregistration_open', '선생님 사전 등록', 'warn', '받는 중 — 오픈하면 끄기', '관리자 정책에서 끄기');
  if (deps.devAccess) add('테스트', 'env.dev_access', '접속 제한(DEV_ACCESS)', 'warn', '켜짐 — 정해진 계정만 들어와요(DEV 전용)', 'LIVE에는 DEV_ACCESS를 넣지 않기');

  // ── 정책값
  const missing = REQUIRED_POLICIES.filter((k) => s[k] === null || s[k] === undefined);
  add('정책', 'policies', '필수 정책값', missing.length ? 'todo' : 'ok', missing.length ? `비어 있음: ${missing.join(', ')}` : `${REQUIRED_POLICIES.length}개 모두 있음`, missing.length ? '관리자 정책에서 값 넣기(LIVE는 /jobs/shared-data로 DEV 값 복사)' : null);
  if (s.teacher_business_required === true) add('정책', 'policy.teacher_business_required', '선생님 사업자등록증 필수', 'warn', '켜짐 — 사업자 없는 선생님은 신청할 수 없어요', null);

  // ── 운영 기반
  add('운영', 'storage', '파일 저장소', deps.storage ? 'ok' : 'todo', deps.storage ? '있음' : '없음 — 업로드가 막혀요', deps.storage ? null : 'GCS_BUCKET');
  const social = deps.socialLogin;
  const logins = [social?.kakao ? '카카오' : null, social?.naver ? '네이버' : null].filter(Boolean);
  add('운영', 'login', '소셜 로그인', logins.length === 2 ? 'ok' : 'todo', logins.length ? logins.join(' · ') : '없음', logins.length === 2 ? null : 'KAKAO_REST_API_KEY · NAVER_CLIENT_ID/SECRET');
  add('운영', 'push', '앱 알림(FCM)', deps.push ? 'ok' : 'warn', deps.push ? '있음' : '없음', null);
  const text = deps.texts?.client;
  const textReal = !!text && text.name !== 'test';
  add('운영', 'texts', '알림톡 · 문자', textReal && s.text_alerts_enabled === true ? 'ok' : 'warn', !textReal ? '솔라피 키 없음 — 알림함 · 푸시만 가요' : s.text_alerts_enabled === true ? (text.alimtalk ? '켜짐' : '켜짐 — 카카오 채널이 없어 문자만') : '키는 있지만 꺼져 있어요', textReal ? (s.text_alerts_enabled === true ? null : '관리자 정책 › 알림톡 · 문자 자동 발송') : 'scripts/set-solapi-keys.cmd');
  add('운영', 'jobs', '예약 작업 토큰', deps.jobsToken ? 'ok' : 'todo', deps.jobsToken ? '있음 — Cloud Scheduler 등록은 콘솔에서 확인' : '없음 — 자동 확정 · 환불 · 정산이 안 돌아요', deps.jobsToken ? null : 'JOBS_TOKEN + Cloud Scheduler');
  return out;
}
