/// 앱 설정 값은 이 파일 한곳에만 둔다.
///
/// API 주소는 `--dart-define=API_BASE_URL=https://...`로 바꿀 수 있다. 비우면 운영 API를 쓴다.
/// 웹 주소(카카오 · 네이버 로그인이 돌아오는 주소, 결제창이 돌아오는 주소)는 `--dart-define=WEB_ORIGIN=...`.
abstract final class AppConfig {
  static const defaultApiBaseUrl = 'https://lessonnote-api-280254626815.asia-northeast3.run.app';
  static const defaultWebOrigin = 'https://project-masters-dev.web.app';

  static const _apiFromEnv = String.fromEnvironment('API_BASE_URL');
  static const _webFromEnv = String.fromEnvironment('WEB_ORIGIN');

  /// 서버 API 주소(끝 / 없이).
  static String get apiBaseUrl => _trim(_apiFromEnv.isEmpty ? defaultApiBaseUrl : _apiFromEnv);

  /// 카카오 · 네이버 개발자 콘솔에 등록된 돌아올 주소의 origin. 웹과 같은 주소를 쓴다(`<origin>/oauth/kakao`).
  static String get webOrigin => _trim(_webFromEnv.isEmpty ? defaultWebOrigin : _webFromEnv);

  static String _trim(String s) => s.endsWith('/') ? s.substring(0, s.length - 1) : s;
}
