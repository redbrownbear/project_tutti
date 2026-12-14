# 레슨링크 앱 (apps/mobile)

레슨링크(LessonLink) Flutter 앱 — Android · iOS. 웹(apps/web)과 같은 서버 API를 쓰고, 수강생 · 선생님 화면을 모두 담는다.

- Dart 패키지 이름: `lessonnote` · Android applicationId / iOS 번들 ID: `kr.lessonnote.app`
- Flutter 3.50 / Dart 3.14 (`package:material_ui`)
- 클라이언트는 DB에 직접 접근하지 않는다. 모든 요청은 Firebase ID 토큰을 붙여 서버(`lib/core/api/api.dart`)로만 보낸다.

## 실행

```sh
flutter pub get
flutter analyze
flutter test
flutter run                                         # DEV(기본값, project-masters-dev)
flutter run --dart-define=APP_ENV=live              # LIVE(project-masters-live) — 출시용 빌드는 이것으로
flutter run --dart-define=API_BASE_URL=https://<다른 API 주소>
flutter run --dart-define=WEB_ORIGIN=https://<웹 주소>   # 로그인 · 결제창이 돌아오는 주소(기본 https://project-masters-dev.web.app)
```

서버 주소 · 웹 주소 기본값(DEV · LIVE)은 `lib/core/config/app_config.dart` 한 곳에만 있다.
Firebase 앱 설정도 DEV와 LIVE를 따로 등록한다(LIVE 프로젝트를 만든 뒤).

Firebase 설정 파일이 없어도 앱은 켜진다. 그때는 둘러보기(홈 · 선생님 · 일정)만 되고, 로그인 · 알림은
"로그인 설정이 아직 끝나지 않았어요" 안내가 나온다.

## 처음 설정 (사람이 해야 하는 일)

### 1. Firebase 앱 등록 — 프로젝트 `project-masters-dev`

```sh
dart pub global activate flutterfire_cli
firebase login
cd apps/mobile
flutterfire configure --project=project-masters-dev --platforms=android,ios \
  --android-package-name=kr.lessonnote.app --ios-bundle-id=kr.lessonnote.app
```

이 명령이 하는 일:
- Firebase 콘솔에 Android · iOS 앱을 등록한다(이미 있으면 고른다).
- `lib/firebase_options.dart`를 덮어쓴다(지금은 `null`을 돌려주는 빈 파일).
- `android/app/google-services.json`, `ios/Runner/GoogleService-Info.plist`를 내려받고 Gradle에 google-services 플러그인을 넣는다.

콘솔에서 직접 할 때는 Android 앱(패키지 `kr.lessonnote.app`, 디버그 · 출시 키의 SHA-1/SHA-256 등록)과
iOS 앱(번들 `kr.lessonnote.app`)을 만들고 위 두 파일을 같은 자리에 둔 뒤 `flutterfire configure`로 `firebase_options.dart`를 만든다.

### 2. 알림(FCM)

- Android: 추가 설정 없음(Android 13+ 알림 권한은 설정 화면의 '알림 받기'에서 묻는다).
- iOS: Apple Developer에서 APNs 인증 키(.p8)를 만들어 Firebase 콘솔 → 프로젝트 설정 → 클라우드 메시징 → Apple 앱 구성에 올린다.
  Xcode → Runner → Signing & Capabilities에서 **Push Notifications**와 **Background Modes → Remote notifications**를 켠다
  (Info.plist의 `UIBackgroundModes`에는 이미 들어 있다).
- 토큰은 웹과 같은 `POST /me/push-tokens {token, platform: android|ios}`로 서버에 등록한다.

### 3. 카카오 · 네이버 로그인

앱은 웹과 같은 서버 OAuth 코드 흐름을 쓴다: 앱 안 웹뷰로 회사 로그인 → `<WEB_ORIGIN>/oauth/<kakao|naver>`로 돌아오는 주소를
앱이 가로채 → 서버 `POST /auth/<회사>` → Firebase 커스텀 토큰. 클라이언트 ID는 서버 `GET /auth/providers`에서 받고,
시크릿은 서버에만 있다. 그래서 **웹에 등록된 돌아올 주소만 있으면 앱용 추가 등록 없이 동작한다.**

- 카카오 개발자 콘솔: 플랫폼 → Web에 `https://project-masters-dev.web.app`, Redirect URI에 `https://project-masters-dev.web.app/oauth/kakao`가 있어야 한다.
  나중에 카카오 SDK(카카오톡 앱으로 로그인)를 쓰게 되면 플랫폼 → Android(패키지 `kr.lessonnote.app` + 키 해시) · iOS(번들 ID)를 추가하고
  네이티브 앱 키 `fd618ae2863d1f0f7046b7c5e701f0b1`(공개 값)을 쓴다. 지금 코드에서는 쓰지 않는다.
- 네이버 개발자 센터: 서비스 URL `https://project-masters-dev.web.app`, Callback URL `https://project-masters-dev.web.app/oauth/naver`.
- 심사 · 테스트용 이메일 로그인: 로그인 화면 로고를 7번 누르면 열린다(웹 `#/login/test`와 같음, Firebase 이메일 계정 필요).

### 4. 출시 서명

- Android: 키스토어를 만들고 `android/key.properties`(커밋 금지 — `.gitignore`에 있음)에 적는다.

  ```properties
  storeFile=/절대/경로/lessonlink-release.jks
  storePassword=...
  keyAlias=lessonlink
  keyPassword=...
  ```

  파일이 없으면 출시 빌드도 디버그 키로 서명된다. Play App Signing을 쓰면 Play 콘솔의 앱 서명 키 SHA-1도 Firebase에 등록한다.
- iOS: Xcode에서 Team을 고르고 Automatic signing(또는 배포 프로비저닝 프로파일)을 쓴다. 최소 iOS 15.0.

## 구조

```
lib/
  main.dart                 Firebase(있으면) → 인증 상태 → 알림 → 첫 실행 소개 → 하단 메뉴
  app/                      테마(브랜드 v10) · 하단 메뉴(shell) · 화면 이동 · 알림 링크 열기
  core/api/                 ApiClient(토큰 · 401 재시도) · Api(엔드포인트 전부, 웹 api.js와 같은 목록)
  core/auth/                AuthState · Firebase 초기화 가드 · 카카오/네이버 OAuth
  core/pay/                 토스페이먼츠 결제창(웹뷰) → 서버 승인
  core/push/                FCM 토큰 등록 · 알림 눌러 열기
  core/upload/              파일 고르기 · 촬영 · 서명 URL 업로드
  features/                 home · teacher · request · pay · orders · lesson · notes · board(일정) · my · pro(선생님) · login · intro
```

v12 새 API(큐레이션 줄 · 맞춤 추천 · 레슨 빈 시간 · 시간 변경 · 코멘트 보완 요청 · 마감 미루기 · 같은 곡 재신청 · 커리큘럼 ·
취미 카드 · 같은 곡 할인 설정)는 `whenReady()`로 감싸 서버에 아직 없으면(404 · 400 validation) "준비 중이에요"로 보여 준다.
정책 숫자(무료 취소 시간 · 입장 몇 분 전 · 할인율 · 취미 가격 선택지 등)는 서버가 준 값만 그린다.

## 글꼴 · 아이콘

- Pretendard v1.3.9(SIL OFL 1.1, `assets/fonts/Pretendard-LICENSE.txt`) — 400 · 500 · 600 · 700 정적 굵기 파일.
- 앱 아이콘 · 로고: `assets/brand/logo_mark.png`(레슨링크 주황 마크)에서 만든 Android mipmap · iOS AppIcon.

## 테스트

- `test/unit_test.dart` — API 쿼리 · 준비 중 처리 · 푸시 토큰 모양 · OAuth · 선생님 모드 규칙 · 레슨 빈 시간 파싱 · 결제 돌아온 주소 · 유튜브 · 표시 형식
- `test/widget_test.dart` — 가짜 API(`test/support/fake_api.dart`)로 홈 · 수강생 탭 · 일정 · 선생님 메뉴 · 로그인 · 소개 화면
- `test/lesson_room_test.dart` — 화상 레슨 입장 가능 시간
