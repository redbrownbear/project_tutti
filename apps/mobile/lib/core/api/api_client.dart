import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// API 서버 주소. `--dart-define=API_BASE_URL=https://...`로 넣는다. 비어 있으면 서버 호출을 하지 않는다.
const apiBaseUrl = String.fromEnvironment('API_BASE_URL');

/// 서버 오류 응답 `{ error: { code, message } }`. 네트워크 오류 · 시간 초과는 status 0.
class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);

  final int status;
  final String code;
  final String message;

  /// 서버에 아직 없는 API(docs/planning/backend-gap.md).
  bool get notReady => code == 'not_ready';

  @override
  String toString() => message;
}

/// 로그인 뒤 Firebase ID 토큰을 꺼내는 함수. Firebase를 연결하면 채운다 — 서버는 이 토큰만 믿는다.
typedef IdTokenProvider = Future<String?> Function({bool forceRefresh});

typedef Json = Map<String, dynamic>;

/// 아직 서버에 없는 API. 화면은 '준비 중'으로 보여 준다.
Future<T> notReady<T>(String what) => Future.error(ApiException(0, 'not_ready', '$what 기능은 준비 중이에요.'));

class ApiClient {
  ApiClient({required this.baseUrl, required this.idToken, this.onUnauthorized, HttpClient? http})
      : _http = http ?? HttpClient();

  final String baseUrl;
  final IdTokenProvider idToken;
  final void Function()? onUnauthorized;
  final HttpClient _http;
  static const timeout = Duration(seconds: 15);

  Future<Json> get(String path, {Map<String, String?>? query, bool auth = true}) =>
      _send('GET', path, query: query, auth: auth);
  Future<Json> post(String path, [Object? body]) => _send('POST', path, body: body ?? const {});
  Future<Json> patch(String path, Object body) => _send('PATCH', path, body: body);
  Future<Json> delete(String path) => _send('DELETE', path);

  Uri uri(String path, [Map<String, String?>? query]) {
    final q = {for (final e in (query ?? const {}).entries) if (e.value != null && e.value!.isNotEmpty) e.key: e.value!};
    final base = Uri.parse(baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl);
    return base.replace(path: '${base.path}$path', queryParameters: q.isEmpty ? null : q);
  }

  Future<Json> _send(String method, String path,
      {Map<String, String?>? query, Object? body, bool auth = true, bool retried = false}) async {
    if (baseUrl.isEmpty) throw ApiException(0, 'no_server', '서버 주소가 아직 설정되지 않았어요.');
    try {
      final req = await _http.openUrl(method, uri(path, query)).timeout(timeout);
      req.headers.set(HttpHeaders.acceptHeader, 'application/json');
      if (auth) {
        final token = await idToken(forceRefresh: retried);
        if (token != null) req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
      }
      if (body != null) {
        req.headers.contentType = ContentType.json;
        req.add(utf8.encode(jsonEncode(body)));
      }
      final res = await req.close().timeout(timeout);
      final text = await res.transform(utf8.decoder).join().timeout(timeout);
      final json = text.isEmpty ? <String, dynamic>{} : (jsonDecode(text) as Json);
      if (res.statusCode == 401 && auth && !retried) {
        return await _send(method, path, query: query, body: body, auth: auth, retried: true);
      }
      if (res.statusCode >= 400) {
        if (res.statusCode == 401) onUnauthorized?.call();
        final err = (json['error'] as Json?) ?? const {};
        throw ApiException(res.statusCode, '${err['code'] ?? 'error'}', '${err['message'] ?? '요청을 처리하지 못했어요.'}');
      }
      return json;
    } on ApiException {
      rethrow;
    } on TimeoutException {
      throw ApiException(0, 'timeout', '응답이 늦어요. 잠시 뒤 다시 시도해 주세요.');
    } on IOException {
      throw ApiException(0, 'network', '네트워크 연결을 확인해 주세요.');
    } on FormatException {
      throw ApiException(0, 'bad_response', '서버 응답을 읽지 못했어요.');
    }
  }
}
