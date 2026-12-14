# 개발(DEV) · 운영(LIVE) 환경

결정(2026-12-14): GCP · Firebase 프로젝트를 환경마다 따로 둔다. 같은 코드, 다른 데이터 · 로그인 · 결제 · 배포.
설계서: https://claude.ai/artifact/2d6zbPwqE4GekXWEsgosHN

| | DEV | LIVE |
|---|---|---|
| 브랜치 | `main` (매일 커밋) | `live` (main 병합만, 직접 커밋 금지) |
| GCP · Firebase 프로젝트 | project-masters-dev | project-masters-live |
| 웹 · 관리자 | dev.lesson-link.co (lesson-link.co로 들어오면 '준비 중' 화면, 2026-12-14부터) | lesson-link.co |
| 배포 | main push → `deploy.yml` 자동 | live push → `deploy-live.yml` (사용자 허락 후) |
| 결제 | 토스 테스트 키, payment_test_mode 켜도 됨 | 실제 키(승인 후), test_mode 끔 |
| 접속 | 들어오자마자 로그인, 허가한 계정만(`DEV_ACCESS=1`, 2026-12-14 켬), 검색 차단 | 누구나 |
| DB | Cloud SQL lessonnote-dev (f1-micro) | Cloud SQL 새 인스턴스 (g1-small, 자동 백업 · 시점 복구) |

## 환경 값이 정해지는 곳
- 웹 · 관리자: `apps/*/js/config.js`(DEV 값) + `scripts/hosting-env.mjs`(LIVE 값). `scripts/build-hosting.mjs`가
  `APP_ENV` 또는 배포 대상 프로젝트(`GCLOUD_PROJECT`)로 환경을 고르고, LIVE 값을 config.js 끝에 덧붙인다. LIVE 값이 비면 빌드가 멈춘다.
  DEV 빌드는 robots.txt `Disallow: /` + `noindex`, `requireLogin`(로그인 · 약관 말고는 로그인부터), `closedHosts`로 들어오면 `/closed.html`.
- 서버(Cloud Run 환경 변수): `FIREBASE_PROJECT_ID`, `DATABASE_URL`(Secret), `GCS_BUCKET`, `CORS_ORIGINS`, `WEB_BASE_URL`,
  토스 · 카카오 · 네이버 · LiveKit 키(Secret Manager). `CORS_ORIGINS` · `WEB_BASE_URL`은 배포 워크플로가 넣는다.
  CORS 기본 허용은 그 프로젝트의 `*.web.app` · `*.firebaseapp.com`과 localhost뿐.
- DEV 접속 제한: `DEV_ACCESS=1`, `DEV_ACCESS_DOMAINS`(기본 marketmile.net, 확인된 Google 계정만), `DEV_ACCESS_ACCOUNTS`
  (이메일 또는 Firebase uid, 예 `kakao:123`, 쉼표 구분). 막힌 사람은 403 `auth.dev_only`이고 DEV DB에 계정도 생기지 않는다.
  LIVE에는 넣지 않는다. 허가 계정 목록은 `deploy.yml`의 `dev_access_accounts`에서 고친다(회사 Google 계정은 기본 허용).
- 앱: `--dart-define=APP_ENV=dev|live` (`apps/mobile/lib/core/config/app_config.dart`).

## 배포 · 되돌리기
- DEV: main에 push하면 바뀐 쪽만 배포. 손으로: Actions > deploy > Run workflow.
- LIVE: `git checkout live && git merge --no-edit main && git push origin live` (허락 받은 뒤). 워크플로가 live에만 있는
  일반 커밋이 있으면 멈추고, API를 올리기 전에 Cloud SQL 백업을 만든다.
- 처음 연결: `scripts\setup-github-deploy.cmd live` → 저장소 변수 `LIVE_WIF_PROVIDER`, `LIVE_DEPLOY_SA`, `LIVE_SQL_INSTANCE`.
- 되돌리기: Cloud Run 콘솔 > lessonnote-api > 리비전 > 이전 리비전에 트래픽 100%
  (`gcloud run services update-traffic lessonnote-api --to-revisions <리비전>=100 --region asia-northeast3 --project <프로젝트>`),
  Hosting 콘솔 > 출시 기록 > 이전 버전 롤백. DB 마이그레이션은 되돌리지 않으므로 필요하면 배포 직전 백업으로 복원.

## 남은 단계 (설계서 6장)
1. ~~코드 정리~~ (2026-12-14)
2. LIVE 프로젝트 만들기(비용 발생, 사용자 PC에서) 3. LIVE 첫 배포(공개 전) 4. 분리 검증
5. 도메인 전환(별도 승인) 6. DEV 잠금(`DEV_ACCESS=1`) 7. 이 문서 갱신
