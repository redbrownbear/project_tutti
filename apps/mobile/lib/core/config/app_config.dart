/// 앱 설정 값은 이 파일 한곳에만 둔다.
///
/// 환경은 `--dart-define=APP_ENV=dev|live`로 고른다(기본 dev). 브랜치 규칙과 같다: main = DEV, live = LIVE.
/// API 주소는 `--dart-define=API_BASE_URL=https://...`로 덮어쓸 수 있다. 비우면 그 환경의 기본값을 쓴다.
/// 웹 주소(카카오 · 네이버 로그인이 돌아오는 주소, 결제창이 돌아오는 주소)는 `--dart-define=WEB_ORIGIN=...`.
abstract final class AppConfig {
  static const appEnv = String.fromEnvironment('APP_ENV', defaultValue: 'dev');
  static bool get isLive => appEnv == 'live';

  // DEV(project-masters-dev). 도메인 전환 뒤 웹 주소는 https://dev.lesson-link.co
  static const devApiBaseUrl = 'https://lessonnote-api-280254626815.asia-northeast3.run.app';
  static const devWebOrigin = 'https://project-masters-dev.web.app';
  // LIVE(project-masters-live, 2026-12-15 생성) Cloud Run 주소
  static const liveApiBaseUrl = 'https://lessonnote-api-855772049370.asia-northeast3.run.app';
  static const liveWebOrigin = 'https://lesson-link.co';

  static const defaultApiBaseUrl = appEnv == 'live' ? liveApiBaseUrl : devApiBaseUrl;
  static const defaultWebOrigin = appEnv == 'live' ? liveWebOrigin : devWebOrigin;

  static const _apiFromEnv = String.fromEnvironment('API_BASE_URL');
  static const _webFromEnv = String.fromEnvironment('WEB_ORIGIN');

  /// 서버 API 주소(끝 / 없이).
  static String get apiBaseUrl {
    final url = _trim(_apiFromEnv.isEmpty ? defaultApiBaseUrl : _apiFromEnv);
    if (url.isEmpty) {
      throw StateError('APP_ENV=$appEnv의 API 주소가 비어 있어요(app_config.dart의 liveApiBaseUrl).');
    }
    return url;
  }

  /// 카카오 · 네이버 개발자 콘솔에 등록된 돌아올 주소의 origin. 웹과 같은 주소를 쓴다(`<origin>/oauth/kakao`).
  static String get webOrigin => _trim(_webFromEnv.isEmpty ? defaultWebOrigin : _webFromEnv);

  static String _trim(String s) => s.endsWith('/') ? s.substring(0, s.length - 1) : s;
}
