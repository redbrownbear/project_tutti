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

## 아직 안 한 것

- 정산지급대행(`docs.payple.kr/v2/hub-payout`): 서버 IP 화이트리스트가 필요하다 → Cloud Run은 고정 출구 IP가 없어
  Serverless VPC 커넥터 + Cloud NAT(고정 IP)가 필요하다. 지급 모델(페이플 보관 vs 우리 잔액 이체)이 정해지면 붙인다.
  흐름: `/oauth/token`(60초 토큰) → 계좌조회 `/inquiry/real_name`(billing_tran_id) → 이체 대기 `/transfer/request` → 실행 `/transfer/execute`
  (23:00~01:00 불가) → 결과 웹훅(`distinct_key`로 중복 제거).
- 실제 테스트 키로 끝까지 결제해 보기(응답 필드 · 웹훅 본문 형식(JSON/폼) 확인).
