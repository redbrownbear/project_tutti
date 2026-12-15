# 토스 지급대행 켜기(계약 뒤 순서)

코드는 다 붙어 있다. 키만 넣으면 켜진다. 키가 없으면 화면은 "준비 중"으로 보이고 API는 503 `payout.unavailable`.

| 곳 | 기능 |
| --- | --- |
| 서버 | `backend/api/src/modules/payouts` — 셀러 등록 · 수정(JWE), 지급 요청, 웹훅 `POST /payouts/webhook`, 상태 동기화 `POST /jobs/payouts` |
| 웹(선생님) | `/pro/settle` 정산 계좌 등록(개인 · 개인사업자 · 법인), 셀러 상태 표시 |
| 앱(선생님) | 정산 화면의 정산 계좌 등록 |
| 관리자 | 정산 > "토스로 지급 요청"(바로 · 예약), 지급 요청 내역(상태 확인 · 다시 보내기), "수동 지급 완료" |
| DB | 0020(payouts, payout_accounts 토스 필드), 0066(checked_at) |

## 1. 키 넣기(각 환경 Cloud Run, LIVE는 하기 전에 알린다)

- `TOSS_SECRET_KEY`: 결제와 같은 시크릿 키(지급대행도 이 키로 인증)
- `TOSS_SECURITY_KEY`: 상점관리자 > 개발 정보의 보안 키(64자리 hex). Secret Manager에 둔다.

```
# Windows PowerShell은 gcloud.cmd, 변수는 하나씩
gcloud.cmd secrets create toss-security-key --project <프로젝트> --data-file=-   # 붙여 넣고 Ctrl+Z, Enter
gcloud.cmd secrets add-iam-policy-binding toss-security-key --project <프로젝트> --member serviceAccount:lessonnote-api@<프로젝트>.iam.gserviceaccount.com --role roles/secretmanager.secretAccessor
gcloud.cmd run services update lessonnote-api --region asia-northeast3 --project <프로젝트> --update-secrets TOSS_SECURITY_KEY=toss-security-key:latest
```

GitHub Actions 배포는 `--update-env-vars`라 손으로 넣은 값은 그대로 남는다.

## 2. 웹훅 등록(토스 상점관리자)

- URL: `<API 주소>/payouts/webhook`
- 이벤트: `payout.changed`, `seller.changed`
- 서명 헤더 `tosspayments-webhook-signature`를 보안 키로 검증한다. 받은 이벤트는 다시 조회해서 반영한다.

## 3. 상태 확인 작업(Cloud Scheduler)

승인 반려 · 승인 만료는 웹훅이 없어서 주기적으로 확인한다.

```
gcloud.cmd scheduler jobs create http lessonlink-jobs-payouts --project <프로젝트> --location asia-northeast3 --time-zone Asia/Seoul --schedule "*/30 * * * *" --http-method POST --uri <API 주소>/jobs/payouts --headers X-Jobs-Token=<jobs-token 값>
```

## 4. 안전한 첫 확인(돈이 움직이지 않게)

지급대행은 테스트 환경이 없다(라이브에서 확인, 요청 건마다 수수료가 붙을 수 있음).

1. 상점관리자에서 **권한 분리를 켜 둔다**(지급 요청은 승인해야 나간다).
2. 직원 1명이 선생님 계정으로 정산 계좌 등록 → 알림톡 · 이메일 인증 → 셀러 상태 `APPROVED`(또는 `PARTIALLY_APPROVED`).
3. 관리자에서 그 선생님 정산 1건을 "토스로 지급 요청" → 상태 `approval_pending`.
4. 상점관리자에서 **거절** → 30분 안에 상태 확인 작업이 정산을 다시 '지급 가능'으로 돌린다.

## 비용 · 정책(확인 필요)

- 월 300,000원 고정(1,000건 포함, 넘으면 건당 100원), 첫 지급한 달부터 — 2026-12-10 조사값, 계약 때 다시 확인.
- 개인 셀러는 주 1천만 원 미만, 넘으면 KYC.
- 사업소득 3.3% 원천징수 · 정산 주기는 아직 정하지 않았다.
