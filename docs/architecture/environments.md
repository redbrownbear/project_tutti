# 개발(DEV) · 운영(LIVE) 환경

결정(2026-12-14): GCP · Firebase 프로젝트를 환경마다 따로 둔다. 같은 코드, 다른 데이터 · 로그인 · 결제 · 배포.
설계서: https://claude.ai/artifact/2d6zbPwqE4GekXWEsgosHN

| | DEV | LIVE |
|---|---|---|
| 브랜치 | `main` (매일 커밋) | `live` (main 병합만, 직접 커밋 금지) |
| GCP · Firebase 프로젝트 | project-masters-dev | project-masters-live |
| 웹 · 관리자 | dev.lesson-link.co, project-masters-dev.web.app | lesson-link.co, project-masters-live.web.app (2026-12-15 도메인 옮김, 공개 전까지 '준비 중') |
| 배포 | main push → `deploy.yml` 자동 | live push → `deploy-live.yml` (사용자 허락 후) |
| 결제 | 토스 테스트 키, payment_test_mode 켜도 됨 | 실제 키(승인 후), test_mode 끔 |
| 접속 | 들어오자마자 로그인, 허가한 계정만(`DEV_ACCESS=1`, 2026-12-14 켬), 검색 차단 | 공개 전: 모든 주소 '준비 중'(약관 · 개인정보 · 환불만 열림), 검색 차단. 공개 후: 누구나 |
| DB | Cloud SQL lessonnote-dev (f1-micro) | Cloud SQL lessonnote-live (g1-small, 자동 백업 · 시점 복구) |
| API | lessonnote-api (asia-northeast3) | lessonnote-api-855772049370.asia-northeast3.run.app |
| 파일 버킷 | project-masters-dev 버킷 | project-masters-live-lessonnote-media |
| 예약 작업 | 켜짐 | 만들어 두고 멈춤(공개할 때 켠다) |
| DNS(Cloudflare) | dev CNAME → project-masters-dev.web.app | A 199.36.158.100 + TXT hosting-site=project-masters-live |

## 환경 값이 정해지는 곳
- 웹 · 관리자: `apps/*/js/config.js`(DEV 값) + `scripts/hosting-env.mjs`(LIVE 값). `scripts/build-hosting.mjs`가
  `APP_ENV` 또는 배포 대상 프로젝트(`GCLOUD_PROJECT`)로 환경을 고르고, LIVE 값을 config.js 끝에 덧붙인다. LIVE 값이 비면 빌드가 멈춘다.
  화면 JS · CSS는 `scripts/bundle-web.mjs`(esbuild)가 묶고 줄여 `assets/`에 넣는다(2026-12-29, 첫 화면 속도). 이름에 내용 해시가 있어 1년 저장하고,
  index.html은 브라우저가 매번 확인한다(`firebase.json`). config.js 내용은 index.html 안에 들어간다. 원본은 그대로 Vanilla JS라 로컬은 묶지 않고 열어도 된다.
  DEV 빌드는 robots.txt `Disallow: /` + `noindex`, `requireLogin`(로그인 · 약관 말고는 로그인부터), `closedHosts`로 들어오면 `/closed.html`.
- 서버(Cloud Run 환경 변수): `FIREBASE_PROJECT_ID`, `DATABASE_URL`(Secret), `GCS_BUCKET`, `CORS_ORIGINS`, `WEB_BASE_URL`,
  토스 · 카카오 · 네이버 · LiveKit 키(Secret Manager). `CORS_ORIGINS` · `WEB_BASE_URL`은 배포 워크플로가 넣는다.
  CORS 기본 허용은 그 프로젝트의 `*.web.app` · `*.firebaseapp.com`과 localhost뿐.
- DEV 거래 열기: `TRADE_OPEN=1`(deploy.yml `trade_open`). 정책 `trade_open`이 꺼져 있어도 DEV에서는 주문 · 악보 구매 · 결제(테스트 PG 키)를 끝까지 해 볼 수 있다. LIVE에는 넣지 않고 관리자 정책으로만 연다. 관리자 오픈 점검에 '환경 변수로 늘 켜짐'으로 보인다.
- DEV 초기값: `POLICY_PRESET`(deploy.yml `policy_preset`, JSON). 적힌 정책값 · 수수료를 서버가 뜰 때 DEV DB에 한 번 넣는다(`backend/api/src/modules/settings/preset.ts`). 같은 내용은 다시 넣지 않아 그 뒤 관리자 웹에서 바꾼 값이 남고, 내용을 바꾸면 그때 한 번 더 넣는다. 2026-12-27 사용자: 관리자 새 시안의 돈 규칙(코멘트 수수료 15%, 주 1회 정산 월~일 → 다음 주 금요일(2026-12-30 사용자, 처음은 수요일), 사업자 선생님 원천징수 안 함)을 DEV에서만 먼저 써 본다. 자동 송금도 켜 둔다(하이픈 값을 넣기 전에는 돈이 나가지 않는 연습용). LIVE에는 넣지 않는다 — 주 정산 · 사업자 원천징수 값은 `/jobs/shared-data`로도 넘어가지 않는다(수수료 정책은 공용 데이터라 넘어가니 옮기기 전에 확인).
- DEV 접속 제한: `DEV_ACCESS=1`, `DEV_ACCESS_DOMAINS`(기본 marketmile.net, 확인된 Google 계정만. `none`이면 Google도 막음 — 2026-12-15부터 DEV는 none: 카카오 · 네이버 · Google 없이 테스트 계정만), `DEV_ACCESS_ACCOUNTS`
  (이메일 또는 Firebase uid, 예 `kakao:123`, 쉼표 구분). 막힌 사람은 403 `auth.dev_only`이고 DEV DB에 계정도 생기지 않는다.
  LIVE에는 넣지 않는다. 허가 계정 목록은 `deploy.yml`의 `dev_access_accounts`에서 고친다(회사 Google 계정은 기본 허용).
- 앱: `--dart-define=APP_ENV=dev|live` (`apps/mobile/lib/core/config/app_config.dart`).

## 공용 데이터 옮기기 (DEV → LIVE)
LIVE는 빈 DB로 시작하고(2026-12-14 사용자), 관리자가 DEV에 넣은 공용 값만 옮긴다:
분야 · FAQ · 정책값(app_settings) · 수수료 정책 · 학교 · 일정 · 콩쿠르 출처. 사용자 · 주문 · 결제 · 파일은 옮기지 않는다.
- 서버 작업 `GET /jobs/shared-data`(내보내기) · `POST /jobs/shared-data`(가져오기), 헤더 `X-Jobs-Token`(각 환경의 Secret `jobs-token`).
  코드: `backend/api/src/modules/jobs/sharedData.ts`. 덮어쓰기만 하고 지우지 않는다. 분야 · 학교 · 콩쿠르 출처는 slug · 이름 · url로 맞추고
  분야 id가 다르면 상위 분야 · 일정 · 출처의 category_id를 LIVE id로 바꾼다. 만든 사람 열은 비운다. 다시 돌려도 같은 결과.
- 사용자 PC에서(Cloud Run 주소에 접속 가능한 곳):
  `curl -H "X-Jobs-Token: <DEV 토큰>" <DEV API>/jobs/shared-data > shared.json` →
  `curl -X POST -H "X-Jobs-Token: <LIVE 토큰>" -H "Content-Type: application/json" --data-binary @shared.json <LIVE API>/jobs/shared-data`
- 주의: 정책값에는 `payment_test_mode` · `lesson_room_test_mode`가 들어 있다. 공개 전에 LIVE 관리자에서 꺼야 한다.

## 배포 · 되돌리기
- DEV: main에 push하면 바뀐 쪽만 배포. 손으로: Actions > deploy > Run workflow.
- LIVE: `git checkout live && git merge --no-edit main && git push origin live` (허락 받은 뒤). 워크플로가 live에만 있는
  일반 커밋이 있으면 멈추고, API를 올리기 전에 Cloud SQL 백업을 만든다.
- LIVE 연결 값(WIF · 배포 계정 · SQL 인스턴스)은 `deploy-live.yml` 기본값에 있다(저장소 변수가 있으면 그게 우선).
- LIVE 프로젝트를 처음부터 다시 만들 때: `scripts\setup-live.cmd` (사용자 PC, gcloud · firebase 로그인 필요).
- LIVE 프로젝트는 marketmile 조직 아래라 Cloud Run을 allUsers로 못 연다 → `--no-invoker-iam-check`(인증은 서버가 Firebase 토큰으로).
- 되돌리기: Cloud Run 콘솔 > lessonnote-api > 리비전 > 이전 리비전에 트래픽 100%
  (`gcloud run services update-traffic lessonnote-api --to-revisions <리비전>=100 --region asia-northeast3 --project <프로젝트>`),
  Hosting 콘솔 > 출시 기록 > 이전 버전 롤백. DB 마이그레이션은 되돌리지 않으므로 필요하면 배포 직전 백업으로 복원.

## 진행 상황
- 2026-12-14 코드 정리 · DEV 잠금 · lesson-link.co 닫기
- 2026-12-15 LIVE 프로젝트 생성, 첫 배포(live 브랜치), 공개 전 닫기, lesson-link.co → LIVE 도메인 전환, 공용 데이터 이전 작업 추가
- 남은 것: LIVE Firebase Authentication 켜기 · 허용 도메인, 웹 푸시 키, 공용 데이터 실제 이전, 카카오 · 네이버 LIVE 앱,
  결제 실 키(별도 승인), 공개(닫기 해제 + 예약 작업 켜기 + 테스트 모드 끄기)
