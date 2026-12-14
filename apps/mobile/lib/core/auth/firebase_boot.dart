import 'package:firebase_core/firebase_core.dart';
import 'package:material_ui/material_ui.dart';

import '../../firebase_options.dart';
import '../i18n/i18n.dart';

/// Firebase 시작. 설정 파일이 아직 없으면(앱을 Firebase에 등록하기 전) 앱이 죽지 않고 둘러보기만 되게 한다.
abstract final class FirebaseBoot {
  static bool ready = false;
  static String message = tr('app.firebase_boot.001');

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
      debugPrint(tr('app.firebase_boot.002', {'e': e}));
    }
  }
}
