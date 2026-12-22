# Firebase / GCP 프로젝트 설정 체크리스트

Firebase 프로젝트는 곧 하나의 Google Cloud 프로젝트다. Cloud Run, Cloud SQL, Cloud Storage, Cloud Scheduler를 같은 프로젝트에 둔다. 리전은 서울 `asia-northeast3`로 통일한다.

## 0. 프로젝트
- dev: 프로젝트 이름 · ID `project-masters-dev`, 프로젝트 번호 `280254626815`
- prod: 출시 전 별도 생성

## 1. 요금제
- [x] Blaze(종량제) 요금제 전환
- [ ] GCP 콘솔 > 결제 > 예산 및 알림에서 월 예산 알림 설정

## 2. 앱 등록
- [ ] Android 앱: 패키지명 확정, 디버그/릴리스 SHA-1, SHA-256 등록
- [ ] iOS 앱: 번들 ID 확정 (Android와 동일하게 권장)
- [ ] 웹 앱 (사용자 웹·관리자 웹 공용)
- Flutter는 `flutterfire configure`로 `firebase_options.dart` 생성

## 3. Authentication
- [ ] 이메일/비밀번호, Google 활성화
- [ ] Apple: iOS에서 소셜 로그인 제공 시 사실상 필요
- 카카오·네이버는 백엔드 Custom Token 방식 (MVP 포함 여부 결정 필요)
- [ ] 승인된 도메인에 Hosting/커스텀 도메인 추가
- 역할은 DB `user_roles`에서 관리

## 4. Cloud Messaging
- [ ] APNs 인증 키(.p8) 업로드
- [ ] FCM API (V1) 사용, 서버 발송은 서비스 계정

## 5. Hosting
- [x] 사이트 1개(`project-masters-dev`, 정식 도메인 lesson-link.co). 관리자는 따로 사이트를 두지 않고 같은 사이트의 `/admin` 경로로 연다(예: https://lesson-link.co/admin)
- 배포 폴더는 `dist/hosting`(저장소에 넣지 않음): `node scripts/build-hosting.mjs`가 apps/web을 그대로, apps/admin을 `/admin` 아래로 복사한다. `firebase deploy`의 predeploy가 자동으로 부른다
- 관리자 로그인은 회사 Google 계정(@marketmile.net)만(2026-12-08 결정). Firebase Authentication에서 **Google 제공업체를 켜야** 한다. 서버는 로그인 방법(google.com) · 이메일 확인 · 도메인(`ADMIN_EMAIL_DOMAINS`, 기본 marketmile.net) · 관리자 역할을 모두 본다. 첫 관리자는 Cloud Run 환경 변수 `ADMIN_BOOTSTRAP_EMAILS`에 메일을 넣으면 처음 들어올 때 역할을 받는다(감사 로그 남김)
- `/admin` 아래에는 X-Frame-Options DENY · noindex 헤더가 붙는다. 같은 도메인이라 Firebase 로그인 상태를 웹과 함께 쓴다(관리자 권한은 서버 user_roles가 정함)
- 로컬 확인: `node scripts/build-hosting.mjs` 후 `firebase emulators:start --only hosting` / 배포: `firebase deploy --only hosting:web --project project-masters-dev`

## 6. 사용하지 않는 것
- Firestore, Realtime Database 미사용 (만들었다면 규칙 전부 거부)
- 클라이언트 직접 Storage 접근 금지, Signed URL만 사용

## 7. Google Cloud
- [ ] API 사용 설정: Cloud Run, Cloud SQL Admin, Cloud Storage, Cloud Scheduler, Cloud Tasks(필요 시), Secret Manager, Artifact Registry, Cloud Build, IAM Service Account Credentials
- [ ] 제출물용 GCS 버킷: asia-northeast3, 균일한 버킷 수준 액세스, 공개 액세스 방지
  - [ ] Soft Delete 보존 기간 확인 (기본 7일, 0으로 끌지 결정)
  - [x] 업로드용 CORS 설정 (infra/gcs/cors.dev.json, 2026-12-11)
- [ ] Cloud SQL PostgreSQL (개발용 최소 사양)
- [ ] Cloud Run 서비스 계정: Cloud SQL 클라이언트, 버킷 Storage 객체 관리자, 자기 자신 토큰 생성자(Signed URL), Secret Manager 접근자, FCM 발송 권한
- 서비스 계정 키 파일은 만들지 않음 (로컬은 `gcloud auth application-default login`)

## 8. 환경 분리
- 현재 프로젝트는 dev, 출시 전 prod 프로젝트 별도 생성 권장

## 정해야 할 것
1. ~~Firebase 프로젝트 ID~~ → `project-masters-dev` (dev)
2. Android 패키지명 / iOS 번들 ID
3. MVP 로그인 방식
4. 현재 프로젝트를 dev 전용으로 쓸지
