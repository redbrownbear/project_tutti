import 'dart:math';
import '../i18n/i18n.dart';

/// 카카오 · 네이버 로그인(앱). 웹 apps/web/js/shared/api/oauth.js와 같은 서버 코드 흐름:
/// 회사 로그인 화면(authorize) → `<웹 주소>/oauth/<회사>?code&state`로 돌아옴(앱 웹뷰가 가로챈다)
/// → 서버 `POST /auth/<회사>` → Firebase 커스텀 토큰. 회사 키 · 시크릿은 서버에만 있다.
abstract final class OAuth {
  static const authorize = {
    'kakao': 'https://kauth.kakao.com/oauth/authorize',
    'naver': 'https://nid.naver.com/oauth2.0/authorize',
  };
  static Map<String, String> get names => {'kakao': tr('login.provider_kakao'), 'naver': tr('login.provider_naver')};

  /// 카카오 · 네이버 개발자 콘솔에 등록된 돌아올 주소(웹과 같다).
  static String redirectUri(String provider, String webOrigin) => '$webOrigin/oauth/$provider';

  static String newState([Random? rnd]) {
    final r = rnd ?? Random.secure();
    return List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
  }

  /// reprompt: 탈퇴 직후처럼 회사 쪽 로그인이 남아 있어도 계정 선택(카카오) · 동의(네이버)를 다시 묻는다.
  static Uri authorizeUrl(String provider, {required String clientId, required String webOrigin, required String state, bool reprompt = false}) {
    final base = authorize[provider];
    if (base == null) throw ArgumentError(tr('app.oauth.001', {'provider': provider}));
    return Uri.parse(base).replace(queryParameters: {
      'response_type': 'code',
      'client_id': clientId,
      'redirect_uri': redirectUri(provider, webOrigin),
      'state': state,
      if (reprompt && provider == 'kakao') 'prompt': 'select_account',
      if (reprompt && provider == 'naver') 'auth_type': 'reprompt',
    });
  }

  /// 웹뷰가 이동하려는 주소가 돌아온 주소인지.
  static bool isCallback(Uri uri, String provider, String webOrigin) =>
      uri.toString().startsWith(redirectUri(provider, webOrigin));

  /// 돌아온 주소 → 서버에 보낼 값. state가 다르면(다른 곳에서 만든 요청) 오류.
  static OAuthResult readCallback(Uri uri, {required String provider, required String state, required String webOrigin}) {
    final q = uri.queryParameters;
    if (q['error'] != null) return OAuthResult.error(tr('login.oauth_cancelled'));
    final code = q['code'];
    if (code == null || code.isEmpty || q['state'] != state) {
      return OAuthResult.error(tr('login.oauth_invalid'));
    }
    final body = provider == 'kakao'
        ? {'code': code, 'redirectUri': redirectUri(provider, webOrigin)}
        : {'code': code, 'state': state};
    return OAuthResult.ok(body);
  }
}

class OAuthResult {
  const OAuthResult.ok(this.body) : error = null;
  const OAuthResult.error(this.error) : body = null;

  final Map<String, String>? body;
  final String? error;
}
