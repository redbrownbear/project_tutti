# lessonnote (모바일 앱)

tutti(레슨노트로 이름 바꿀 예정)의 Flutter 앱. Android · iOS만 대상으로 한다.

## 앱 ID — 가안

- Dart 패키지 이름: `lessonnote`
- Android applicationId · namespace: `kr.lessonnote.app`
- iOS 번들 ID: `kr.lessonnote.app` (테스트 타깃 `kr.lessonnote.app.RunnerTests`)

서비스 이름이 아직 확정되지 않아 위 값은 **가안**이다. Firebase에 앱을 등록하거나 스토어에 올리기 전에 확정한다
(스토어에 올린 뒤에는 바꿀 수 없다). 바꿀 때는 `android/app/build.gradle.kts`, `MainActivity.kt` 패키지 경로,
`ios/Runner.xcodeproj/project.pbxproj`의 `PRODUCT_BUNDLE_IDENTIFIER`를 함께 고친다.

Firebase 연결(`flutterfire configure`, `firebase_options.dart`)은 아직 하지 않았다.

## 실행

```powershell
flutter pub get
flutter analyze
flutter test
flutter run
```
