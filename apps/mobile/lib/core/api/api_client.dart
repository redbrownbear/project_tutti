import 'dart:async';
import 'dart:convert';
import 'dart:io';

typedef Json = Map<String, dynamic>;

/// 서버 오류 응답 `{ error: { code, message } }`. 네트워크 오류 · 시간 초과는 status 0.
class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);

  final int status;
  final String code;
  final String message;

  /// 서버에 아직 없는 기능(다른 작업에서 만들고 있는 API 포함). 화면은 '준비 중이에요'로 보여 준다.
  bool get notReady => code == 'not_ready';

  @override
  String toString() => message;
}

/// 아직 서버에 없는 API. 화면은 '준비 중'으로 보여 준다.
Future<T> notReady<T>(String what) => Future.error(ApiException(0, 'not_ready', '$what 기능은 준비 중이에요.'));

/// 로그인 뒤 Firebase ID 토큰을 꺼내는 함수 — 서버는 이 토큰만 믿는다.
typedef IdTokenProvider = Future<String?> Function({bool forceRefresh});

/// JSON API 클라이언트. 화면은 이 클래스를 직접 쓰지 않고 `Api`(api.dart)만 쓴다.
class ApiClient {
  ApiClient({required this.baseUrl, required this.idToken, this.onUnauthorized, HttpClient? http})
      : _http = http ?? HttpClient();

  final String baseUrl;
  final IdTokenProvider idToken;
  final void Function()? onUnauthorized;
  final HttpClient _http;
  static const timeout = Duration(seconds: 20);

  Future<Json> get(String path, {Map<String, Object?>? query, bool auth = true}) =>
      send('GET', path, query: query, auth: auth);
  Future<Json> post(String path, [Object? body, bool auth = true]) => send('POST', path, body: body ?? const {}, auth: auth);
  Future<Json> put(String path, [Object? body]) => send('PUT', path, body: body ?? const {});
  Future<Json> patch(String path, Object body) => send('PATCH', path, body: body);
  Future<Json> delete(String path, [Object? body]) => send('DELETE', path, body: body);

  /// 쿼리에서 null · 빈 값은 뺀다. 목록 값은 쉼표로 잇는다.
  Uri uri(String path, [Map<String, Object?>? query]) {
    final q = <String, String>{};
    for (final e in (query ?? const {}).entries) {
      final v = e.value;
      if (v == null) continue;
      final s = v is Iterable ? v.join(',') : '$v';
      if (s.isNotEmpty) q[e.key] = s;
    }
    final base = Uri.parse(baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl);
    return base.replace(path: '${base.path}$path', queryParameters: q.isEmpty ? null : q);
  }

  Future<Json> send(String method, String path,
      {Map<String, Object?>? query, Object? body, bool auth = true, bool retried = false}) async {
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
      final decoded = text.isEmpty ? null : jsonDecode(text);
      final json = decoded is Map<String, dynamic> ? decoded : <String, dynamic>{'data': ?decoded};
      if (res.statusCode == 401 && auth && !retried) {
        // 토큰이 막 만료된 경우: 새 토큰으로 한 번만 다시 보낸다
        return await send(method, path, query: query, body: body, auth: auth, retried: true);
      }
      if (res.statusCode >= 400) {
        if (res.statusCode == 401) onUnauthorized?.call();
        final err = (json['error'] as Map?) ?? const {};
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

/// 새 기능(v12) API: 서버에 아직 없으면(404 · 405 · 모르는 검색 조건 400) '준비 중'으로 바꾼다.
Future<Json> whenReady(Future<Json> call, String what) async {
  try {
    return await call;
  } on ApiException catch (e) {
    final missing = e.status == 404 && e.code == 'not_found' || e.status == 405 || e.status == 501 ||
        (e.status == 400 && (e.code == 'validation' || e.code == 'bad_request'));
    if (missing) throw ApiException(e.status, 'not_ready', '$what 기능은 준비 중이에요.');
    rethrow;
  }
}
