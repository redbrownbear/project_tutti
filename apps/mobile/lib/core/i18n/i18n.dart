/// 화면 문구 다국어. 문구 원본은 저장소의 i18n/strings.csv(웹과 같은 테이블) —
/// `node scripts/build-i18n.mjs`가 strings.g.dart를 만든다. 화면은 문구를 직접 쓰지 않고 tr('키', {자리표시})로 꺼낸다.
/// 언어: 이 기기에서 고른 언어 → 기기 언어(지원하지 않으면 영어) 순서.
library;

import 'dart:ui' show PlatformDispatcher;

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'strings.g.dart';

/// 언어 이름은 그 언어로 보여 준다(언어 선택 목록)
const langNames = {'ko': '한국어', 'en': 'English', 'ja': '日本語'};
const _store = 'll.lang';

class I18n extends ChangeNotifier {
  String lang = 'ko';

  Future<void> load() async {
    String? saved;
    try {
      saved = (await SharedPreferences.getInstance()).getString(_store);
    } catch (_) {
      // 저장소를 못 읽으면 기기 언어로
    }
    if (saved != null && kLangs.contains(saved)) {
      lang = saved;
      return;
    }
    final device = PlatformDispatcher.instance.locale.languageCode;
    lang = kLangs.contains(device) ? device : 'en';
  }

  Future<void> set(String next) async {
    if (!kLangs.contains(next) || next == lang) return;
    lang = next;
    try {
      await (await SharedPreferences.getInstance()).setString(_store, next);
    } catch (_) {
      // 저장 못 해도 이번 실행에서는 바뀐다
    }
    notifyListeners();
  }
}

final i18n = I18n();

/// 키 → 지금 언어의 문구. vars로 {이름} 자리를 채운다. 테이블에 없는 키는 키를 그대로 보여 준다(빠짐을 눈에 띄게).
/// 단수 · 복수: vars['n']이 1이고 테이블에 '키_one'이 있으면 그 문구를 쓴다(영어 "1 teacher" / "2 teachers").
String tr(String key, [Map<String, Object?>? vars]) {
  final table = kStrings[i18n.lang] ?? const <String, String>{};
  String? one;
  if (vars != null && '${vars['n']}' == '1') one = table['${key}_one'];
  final s = one ?? table[key] ?? kStrings['ko']?[key];
  if (s == null) {
    debugPrint('[i18n] 테이블에 없는 키: $key');
    return key;
  }
  if (vars == null) return s;
  return s.replaceAllMapped(RegExp(r'\{(\w+)\}'), (m) => vars[m[1]]?.toString() ?? m[0]!);
}

/// 서버에 한국어로 저장된 값(분야 · 악기 이름, 시 · 도, 전문 분야 태그)을 지금 언어로 보여 준다.
/// 저장 · 전송하는 값은 그대로 한국어. 테이블(data.* · region.* 줄)에 없는 값은 받은 그대로(선생님 이름 · 직접 쓴 글 등).
String trData(Object? value) {
  final s = value?.toString() ?? '';
  return kData[i18n.lang]?[s] ?? s;
}
