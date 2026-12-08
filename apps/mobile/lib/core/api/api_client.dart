/// API 서버 주소. `--dart-define=API_BASE_URL=https://...`로 넣는다. 비어 있으면 서버 호출을 하지 않는다.
const apiBaseUrl = String.fromEnvironment('API_BASE_URL');

/// 서버 오류 응답 `{ error: { code, message } }`.
class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);

  final int status;
  final String code;
  final String message;

  @override
  String toString() => 'ApiException($status, $code): $message';
}

/// 로그인 뒤 Firebase ID 토큰을 꺼내는 함수. Firebase를 연결하면 채운다 — 서버는 이 토큰만 믿는다.
typedef IdTokenProvider = Future<String?> Function();
