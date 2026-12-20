# 페이플 결제 연동

2026-12-19 토스 대신 페이플(payple.kr)을 PG로 정했다. 신청 서비스: 국내 앱카드 · 카카오페이 · 네이버페이 · 정산지급대행.
문서: https://docs.payple.kr/v2 (원문 마크다운은 `https://docs.payple.kr/v2/md/<문서>.md`, 예: `card-app.md`).

## 결제 흐름 (앱카드 / 간편페이, `docs.payple.kr/v2/card-app`)

1. 웹 · 앱이 `POST /payments/prepare` → 서버가 주문 금액으로 `payments`(provider `payple`) 행을 만들고
   `clientKey`, 결제창 스크립트 주소, 결과 주소(`PAYPLE_RESULT_URL`), 상품명을 준다.
2. 웹 `pay-flow.js` · 앱 `toss_pay.dart`가 `PaypleCpayAuthCheck({...})`로 결제창을 연다.
   `PCD_RST_URL`은 API 절대 주소 = 화면 전환 방식(모바일 · 인앱 브라우저에서도 팝업 차단 없음).
   `PCD_USER_DEFINE1` = 돌아갈 웹 출처(서버가 CORS 허용 목록으로 다시 확인).
3. 결제창이 인증 결과를 `POST /payments/payple/result`로 보낸다(로그인 없음). 서버는
   주문번호 · 금액을 확인한 뒤 승인 API(`/api/v1/payments/cards/approval/confirm`)를 부르고,
   승인 응답으로만 결제를 반영한 다음 웹 `/?paid=<주문>&done=1`(실패 `?payfail=<주문>&message=`)로 303 돌려보낸다.
   인증 후 10분 안에 승인해야 한다(PCCFD001).
4. 승인됐는데 그사이 주문이 취소됐거나 금액이 다르면 바로 전액 취소한다(토스 때와 같은 규칙).

환불은 결제한 결제사로 한다: 예전 토스 결제는 토스로, 페이플 결제는 페이플 취소 API(파트너 인증 → `cPayCAct.php`, 원거래 결제일 필요).

웹훅(`POST /payments/payple/webhook`, 결제 완료 · 취소 완료)에는 서명이 없다 → 본문은 믿지 않고 주문번호로
다건 결과조회(`PayChkActList.php`, 결제일 하루)를 다시 해서 현재 상태만 반영한다. 같은 알림은 `payment_events`로 한 번만.

## 서버 환경 변수 (Cloud Run, 환경마다 따로)

| 이름 | 값 |
| --- | --- |
| `PAYPLE_ENV` | `test`(democpay / demo-api-v2) 또는 `live` |
| `PAYPLE_CST_ID` | 파트너 ID (Secret 권장) |
| `PAYPLE_CUST_KEY` | 파트너 키 (Secret, 외부 노출 금지) |
| `PAYPLE_CLIENT_KEY` | 결제창용 클라이언트 키(등록 도메인에서만 동작) |
| `PAYPLE_REFUND_KEY` | 취소 키 `PCD_REFUND_KEY` (Secret). 없으면 환불만 '환불 대기'로 남는다 |
| `PAYPLE_REFERER` | 페이플에 등록한 웹 도메인, 예 `https://dev.lesson-link.co` (다르면 AUTH0004) |
| `PAYPLE_RESULT_URL` | 이 API의 결과 주소, 예 `https://<api>/payments/payple/result` |
| `PAYMENT_PROVIDER` | (선택) `payple` / `toss`. 없으면 페이플 키가 있으면 페이플 |

다섯 값(`PAYPLE_CST_ID` · `CUST_KEY` · `CLIENT_KEY` · `REFERER` · `RESULT_URL`)이 다 있어야 페이플이 켜진다.
돌아갈 기본 웹 주소는 `WEB_BASE_URL`(없으면 `PAYPLE_REFERER`).

## 페이플 파트너관리자에서 할 일

- 결제창을 띄울 도메인 등록(DEV: dev.lesson-link.co, LIVE: lesson-link.co).
- 기본정보 › 웹훅 URL: `https://<api>/payments/payple/webhook`.
- 테스트 카드는 실제 결제 후 24시간 안에 자동 취소된다(테스트 환경은 전체취소만).

## 정산지급대행 (선생님 정산 지급, `docs.payple.kr/v2/hub-payout`)

- 정산 계좌: 선생님이 은행 · 계좌번호 · 예금주 · 생년월일(법인은 사업자번호)을 넣으면 `/inquiry/real_name` 실명조회 →
  빌링키(`billing_tran_id`)를 `payout_accounts.payple_billing_tran_id`에 둔다. 라이브는 예금주 이름이 다르면 거절.
  계좌번호 원문은 저장하지 않는다(끝 4자리만).
- 지급(관리자 '지급 요청'): 선생님별로 정산을 모아 `payouts`(provider `payple`) → `/transfer/request`
  (`distinct_key` = 지급 id, 중복 이체 방지) → 그룹키를 `ALL`로 `/transfer/execute`. 실행 응답은 접수일 뿐.
- 결과: 웹훅 `POST /payouts/payple/webhook`(서명 없음 → `/transfer/result`로 다시 조회) · 관리자 '상태 확인' ·
  `/jobs/payouts` 예약 작업(30분). A0000 완료 → 정산 paid, A0002 · A0009 · A0099 실패 → 정산 다시 지급 대상
  (A0009면 빌링키를 지워 계좌를 다시 확인하게 한다), 그 밖(처리 중 등)은 그대로 둔다.
- 매일 23:00~01:00(한국)에는 실행 · 건별 조회가 안 된다 → 지급 만들기를 막고, 예약 작업이 01시 이후 다시 한다.
- 테스트(demohub)는 이체 금액이 1,000원 고정이라 테스트 서버에서는 1,000원으로 보낸다. 예금주 확인도 건너뛴다(고정 응답).
- 예약 지급은 없다(바로 지급만).

| 이름 | 값 |
| --- | --- |
| `PAYPLE_HUB_CST_ID` · `PAYPLE_HUB_CUST_KEY` | 정산지급대행 키(결제 키와 다름, Secret) |
| `PAYPLE_HUB_ENV` | `test` / `live` (없으면 `PAYPLE_ENV`) |
| `PAYPLE_HUB_WEBHOOK_URL` | `https://<api>/payouts/payple/webhook` (테스트 서버는 실행 요청마다 보낸다. 라이브는 파트너관리자에 등록) |

두 키가 있으면 정산 계좌 · 지급이 페이플로 바뀐다(토스 지급대행보다 먼저). 예전 토스 지급이 남아 있으면 예약 작업이 둘 다 확인한다.

### 고정 IP (필수)

페이플 정산지급대행은 등록한 서버 IP에서만 받는다. Cloud Run은 기본으로 나가는 IP가 고정이 아니어서
`scripts\setup-payple-nat.cmd`(DEV) / `scripts\setup-payple-nat.cmd live`(LIVE, 하기 전에 알릴 것)로
Direct VPC egress + Cloud NAT(고정 IP 하나)를 만든다. 끝에 나온 IP를 파트너관리자 › 정산지급대행 이용정보 › White IP에 등록.
새 요금(고정 IP · NAT)이 생긴다.

## 아직 안 한 것

- 실제 테스트 키로 끝까지 결제 · 지급해 보기(응답 필드 · 웹훅 본문 형식(JSON/폼) 확인).
- 고정 IP 스크립트 실행(요금이 생겨서 사용자가 실행).
