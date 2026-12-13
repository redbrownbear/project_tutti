import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/api.dart';
import '../auth/auth_state.dart';

/// 찜한 선생님 id(로그인한 경우 서버 값). 홈 카드 · 프로필 하트가 같이 쓴다.
class Favorites extends ChangeNotifier {
  Set<String> ids = {};
  String? _loadedFor;

  Future<void> ensure() async {
    final u = auth.user?.id;
    if (u == null) {
      if (ids.isNotEmpty) {
        ids = {};
        notifyListeners();
      }
      _loadedFor = null;
      return;
    }
    if (_loadedFor == u) return;
    _loadedFor = u;
    try {
      final r = await Api.favoriteIds();
      ids = {for (final i in (r['ids'] as List? ?? const [])) '$i'};
      notifyListeners();
    } catch (_) {
      _loadedFor = null;
    }
  }

  bool has(String id) => ids.contains(id);

  Future<bool> toggle(String id) async {
    final on = !ids.contains(id);
    await Api.setFavorite(id, on);
    on ? ids.add(id) : ids.remove(id);
    notifyListeners();
    return on;
  }
}

final favorites = Favorites();

/// 첫 실행 인트로를 봤는지 · 숨긴 홈 줄
abstract final class LocalFlags {
  static Future<bool> introSeen() async => (await SharedPreferences.getInstance()).getBool('intro.seen') ?? false;
  static Future<void> setIntroSeen() async => (await SharedPreferences.getInstance()).setBool('intro.seen', true);

  /// 탈퇴 직후 다음 로그인에서 계정 선택 · 동의를 다시 묻는다
  static Future<bool> reprompt() async => (await SharedPreferences.getInstance()).getBool('oauth.reprompt') ?? false;
  static Future<void> setReprompt(bool on) async => (await SharedPreferences.getInstance()).setBool('oauth.reprompt', on);

  static Future<Set<String>> hiddenRows() async => {...?(await SharedPreferences.getInstance()).getStringList('home.hiddenRows')};
  static Future<void> setHiddenRows(Set<String> s) async => (await SharedPreferences.getInstance()).setStringList('home.hiddenRows', s.toList());
}
