import 'package:firebase_core/firebase_core.dart';
import 'package:material_ui/material_ui.dart';

import '../../firebase_options.dart';

/// Firebase 시작. 설정 파일이 아직 없으면(앱을 Firebase에 등록하기 전) 앱이 죽지 않고 둘러보기만 되게 한다.
abstract final class FirebaseBoot {
  static bool ready = false;
  static String message = '로그인 설정이 아직 끝나지 않았어요. 둘러보기는 그대로 할 수 있어요.';

  static Future<void> init() async {
    try {
      final options = DefaultFirebaseOptions.currentPlatform;
      if (Firebase.apps.isEmpty) {
        await (options == null ? Firebase.initializeApp() : Firebase.initializeApp(options: options))
            .timeout(const Duration(seconds: 10));
      }
      ready = true;
    } catch (e) {
      ready = false;
      debugPrint('Firebase를 시작하지 못했어요(설정 파일 없음?): $e');
    }
  }
}
