# 오픈 순서 (PG 연결 → LIVE 공개)

2026-12-22 기준. 결제는 페이플(카드 · 카카오페이 · 네이버페이), 선생님 지급은 자체 정산이다(2026-12-22 결정: 페이플이 회사에 정산 → 수수료 · 원천징수를 떼고 회사 계좌에서 선생님에게 이체, `docs/architecture/self-settlement.md`).
코드는 결제사 키만 넣으면 그대로 돈다 — 환경 값으로만 켜고, 코드를 바꾸지 않는다.
관리자 **설정 › 오픈 점검**(`GET /admin/launch-check`)이 아래 항목을 환경마다 보여 준다(할 일 · 확인 · 준비됨).

## 0. 오픈 범위

- 학생 웹: 악보 코멘트 + 악보마켓. 1:1 · 대면 레슨은 닫혀 있다(웹 v15, 코드는 남겨 둠).
- 선생님: 가입 7단계 → 심사 → 시작 준비(코멘트 상품 · 정산 계좌, 악보마켓은 선택) → 선생님 메뉴.
- 정산: 학생이 코멘트를 확인하거나 도착 뒤 `order_auto_confirm_days`가 지나면 정산 확정 → 지급일에 지급.
  악보마켓은 결제 즉시 확정, 환불 없음.

## 1. 페이플 계약 · 키를 받으면 (DEV에서 먼저)

1. Secret Manager에 결제 키: `PAYPLE_CST_ID` · `PAYPLE_CUST_KEY` · `PAYPLE_CLIENT_KEY` · `PAYPLE_REFUND_KEY`.
2. Cloud Run 환경 변수: `PAYPLE_ENV=test`, `PAYPLE_REFERER=https://dev.lesson-link.co`,
   `PAYPLE_RESULT_URL=https://<DEV API>/payments/payple/result`, `PAYMENT_PROVIDER=payple`.
   Windows PowerShell에서는 `--update-env-vars`를 변수마다 따로 준다(쉼표로 이으면 값이 붙는다).
3. 페이플 관리자: 결제창 도메인 등록, 기본정보 › 웹훅 URL `https://<API>/payments/payple/webhook`.
4. 자체 정산: Secret `settlement-account-key`(32바이트, 선생님 계좌번호 암호화) → env `SETTLEMENT_ACCOUNT_KEY`,
   관리자 정책 `self_settlement_enabled` 켜기. 정산지급대행(`PAYPLE_HUB_*`, 고정 IP 스크립트)은 쓰지 않는다.
5. 관리자 정책 `payment_test_mode` 끄기 → 오픈 점검이 결제 · 정산 줄에서 '할 일'이 없어야 한다.
6. DEV에서 확인(DEV는 Cloud Run `TRADE_OPEN=1`로 거래가 늘 열려 있다 — deploy.yml `trade_open`, 2026-12-22): 코멘트 결제(카드 · 카카오 · 네이버) → 선생님 수락 → 코멘트 → 학생 확인 → 정산 확정,
   환불(수락 전 취소), 악보마켓 구매, 정산 계좌 등록, 관리자 지급 요청(테스트 서버는 1,000원 고정).

## 2. LIVE 준비 (사용자 허락 뒤에만)

1. main → `live` 병합(직접 커밋 금지). Actions가 LIVE에 배포한다.
2. LIVE Cloud Run에 운영 키: 위 값과 같은 이름으로 `PAYPLE_ENV=live`,
   `PAYPLE_REFERER=https://lesson-link.co`, LIVE API 주소의 `PAYPLE_RESULT_URL`.
   자체 정산 키 `SETTLEMENT_ACCOUNT_KEY`(DEV와 다른 값).
3. 공용 데이터 복사: `GET /jobs/shared-data`(DEV) → `POST /jobs/shared-data`(LIVE). 분야 · FAQ · 정책값 · 수수료 정책 · 학교 · 일정.
   사용자 · 주문 · 결제는 옮기지 않는다. 거래 · 테스트 · 송금 · 계좌와 주민등록번호 받기 스위치도 옮기지 않는다(`ENV_SWITCHES`) — LIVE 관리자에서 따로 켠다.
4. LIVE 정책: PG를 연결하면 `trade_open` 켬(정책값은 DEV · LIVE 모두 꺼 둠, 0082 — 주문 · 악보 구매 · 결제를 서버가 막는다. DEV만 환경 변수 `TRADE_OPEN=1`로 열어 둠. LIVE에는 이 변수를 넣지 않는다), `payment_test_mode` 끔, `lesson_room_test_mode` 끔, `teacher_preregistration_open` 끔(오픈 때),
   `payout_account_open`(정산 계좌 등록 받기) 켬 — 새 처리방침 시행일(2026-12-30) 뒤에,
   `self_settlement_enabled`는 켜져 있음(0081) — 실제 이체는 세무사(소득 구분) · 변호사(PG 등록 의무) 확인을 마친 뒤 시작, 필수 정책값(오픈 점검 '정책' 줄) 모두 채움.
5. 테스트 계정 닫기: PG 심사가 끝나면 `TEST_LOGIN_EMAILS`를 빈 값으로, `TEST_AUTO_APPROVE_EMAILS` 지우기. `DEV_ACCESS`는 LIVE에 넣지 않는다.
6. 예약 작업(Cloud Scheduler, asia-northeast3 · Asia/Seoul, 헤더 `X-Jobs-Token`): DEV와 같게 `/jobs/orders` 5분, `/jobs/push` 1분, `/jobs/files` 1시간,
   그리고 `/jobs/payouts` 30분(지급 결과 동기화). `/jobs/competitions`는 콩쿠르 출처를 쓸 때만.
7. 웹 사업자 정보: `apps/web/js/config.js` `business.mailOrderNo`에 통신판매업 신고번호(지금 '신고 진행 중').
8. 출시 전 비밀 바꾸기: LiveKit 키(대화에 한 번 붙여 넣은 적 있음), 쓰지 않는 토스 키 · 웹훅 지우기.
9. 약관 · 처리방침 · 환불 정책을 한 번에 맞춘다(2026-12-29 사용자 결정, `apps/web/js/pages/docs.js`): 시행일(`UPDATED`)과 변경 안내(`CHANGE`)의 알린 날 · 시행일을
   LIVE에 올리는 날 기준으로 다시 적는다(환불 정책은 아직 2026-12-12, 약관 · 처리방침은 2026-12-31에 알린 것으로, 고객정보 · 만 14세 미만은 2027-01-07(정책 `customer_info_from`), 회사 지위 · 원천징수는 2027-01-30 시행으로 적혀 있음. LIVE에 올리는 날이 밀리면 같이 미룬다).
   1:1 레슨은 첫 출시 범위가 아니므로 환불 정책 「3. 1:1 레슨」과 약관 · 처리방침의 레슨 · 화상 레슨(LiveKit) 문구를 같은 날 함께 정리한다 — 한 문서만 먼저 고치지 않는다.
10. 본인인증(PASS): KG이니시스 통합인증을 붙여 뒀다(`payouts/inicis.ts`). 계약 뒤 `scripts\set-inicis-keys.cmd live`로 키를 넣고 `payout_identity_required`를 켠다.
    키가 없으면 DEV만 연습용(`IDENTITY_PROVIDER=test`)이고, LIVE에서 정책만 켜면 계좌를 등록할 수 없다. 주민등록번호 받기(`tax_rrn_open`)는 세무사 확인 · 처리방침 반영 뒤에 켠다.
11. 결제 전 확인 화면(동의 2개)은 만들지 않았다 — 「결제 단계로」에서 바로 PG 결제창으로 간다. PG 심사에서 요구하면 그때 넣는다(2026-12-29 사용자 결정).
12. 알림톡 · 문자(솔라피): `scripts\set-solapi-keys.cmd live` → 관리자 「알림톡 · 문자」에서 문구를 솔라피에 템플릿으로 등록하고 승인된 id 넣기 → 정책 `text_alerts_enabled` 켬. 발송은 `/jobs/push`(1분)가 한다. 자세한 것은 `docs/architecture/vendors.md`.
13. 개인정보 처리방침 수탁자에 실제로 쓰는 업체를 넣고 시행한 뒤에 켠다: 솔라피(휴대폰 번호 · 알림 내용), KG이니시스(본인인증), 하이픈(송금 — 계좌번호 · 금액).

## 3. 공개

1. 오픈 점검(LIVE)에서 '할 일' 0개, '확인'은 하나씩 콘솔에서 확인.
2. `scripts/hosting-env.mjs` LIVE: 페이플 심사 동안 `closedHosts`가 비어 있다(12-19 임시 공개). 심사 뒤 공개 전까지는 다시 닫고,
   공개할 때 `closedHosts` · `closedOpenPaths`를 비우고 `index: true`로 → main 커밋 → `live` 병합 · 배포.
3. 실제 카드로 소액 결제 → 관리자 환불까지 한 번.

## 아직 정하지 않은 것

- 원천징수 소득 구분(사업소득 3.3% · 기타소득 8.8%) — 세무사. 자체 정산은 그 전까지 끔.
- 승인된 선생님이 고친 학력 · 경력을 확인한 뒤 공개할지(`career_edit_review`) — 12.29 웹 시안대로 켜 둠. 끄면 저장하는 즉시 공개.
- 선생님 사업자등록증 필수 여부(`teacher_business_required`, 지금 끔) — 페이플 하위 판매자 조건 확인 뒤.
