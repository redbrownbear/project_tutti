import 'package:lessonnote/core/api/api_client.dart';

/// 테스트용 API: 경로(쿼리 포함 아님)별로 정해 둔 응답을 돌려준다. 없는 경로는 서버처럼 404 not_found.
class FakeApiClient extends ApiClient {
  FakeApiClient(this.routes) : super(baseUrl: 'https://api.test', idToken: ({bool forceRefresh = false}) async => null);

  /// 'GET /experts' → 응답 또는 (메서드, 경로, 쿼리) → 응답 함수
  final Map<String, Object> routes;
  final List<String> calls = [];

  @override
  Future<Json> send(String method, String path,
      {Map<String, Object?>? query, Object? body, bool auth = true, bool retried = false}) async {
    final key = '$method $path';
    calls.add('$key ${uri(path, query).query}'.trim());
    final r = routes[key];
    if (r == null) throw ApiException(404, 'not_found', '찾을 수 없어요.');
    if (r is ApiException) throw r;
    if (r is Json Function(Map<String, Object?>?, Object?)) return r(query, body);
    return r as Json;
  }
}
