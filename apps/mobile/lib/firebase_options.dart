// Firebase 설정 자리. `flutterfire configure --project=project-masters-dev`를 실행하면 이 파일을 덮어쓴다
// (README.md 참고). 덮어쓰기 전에는 null을 돌려주고, 앱은 기기에 넣은 설정 파일
// (android/app/google-services.json · ios/Runner/GoogleService-Info.plist)이 있으면 그것을 쓴다.
// 둘 다 없으면 앱은 로그인 없이 둘러보기만 된다.
import 'package:firebase_core/firebase_core.dart';

class DefaultFirebaseOptions {
  static FirebaseOptions? get currentPlatform => null;
}
