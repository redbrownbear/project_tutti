import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/api.dart';
import '../auth/auth_state.dart';

/// 맞춤 추천 3문항(로컬 저장 `ll-fit`). 모두 선택 사항.
/// level: major(전공생 · 현역) | prep(전공 준비 중) | hobby(취미) · piece: 지금 치는 곡(30자) · modes: comment | online | offline
class FitPrefs {
  const FitPrefs({this.level, this.piece = '', this.modes = const {}});

  final String? level;
  final String piece;
  final Set<String> modes;

  static const key = 'll-fit';
  static const levels = [('major', '전공생 · 현역'), ('prep', '전공 준비 중'), ('hobby', '취미로 배워요')];
  static const modeOptions = [('comment', '악보 코멘트만'), ('online', '온라인 레슨도'), ('offline', '대면 레슨도')];

  bool get isEmpty => level == null && piece.isEmpty && modes.isEmpty;

  Map<String, Object?> toJson() => {'level': level, 'piece': piece, 'modes': modes.toList()};

  factory FitPrefs.fromJson(Map<String, dynamic> j) => FitPrefs(
        level: j['level'] as String?,
        piece: '${j['piece'] ?? ''}',
        modes: {for (final m in (j['modes'] as List? ?? const [])) '$m'},
      );

  /// 서버 쿼리(level · piece · modes — GET /experts 맞춤 추천)
  Map<String, Object?> toQuery() => {'level': level, 'piece': piece.isEmpty ? null : piece, 'modes': modes.isEmpty ? null : (modes.toList()..sort())};

  /// 배너 한 줄
  String summary() => [
        for (final l in levels)
          if (l.$1 == level) l.$2,
        if (piece.isNotEmpty) piece,
        for (final m in modeOptions)
          if (modes.contains(m.$1)) m.$2,
      ].join(' · ');

  static Future<FitPrefs?> load() async {
    final s = (await SharedPreferences.getInstance()).getString(key);
    if (s == null) return null;
    try {
      final f = FitPrefs.fromJson(jsonDecode(s) as Map<String, dynamic>);
      return f.isEmpty ? null : f;
    } catch (_) {
      return null;
    }
  }

  static Future<void> save(FitPrefs? f) async {
    final p = await SharedPreferences.getInstance();
    if (f == null || f.isEmpty) {
      await p.remove(key);
    } else {
      await p.setString(key, jsonEncode(f.toJson()));
    }
  }
}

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
