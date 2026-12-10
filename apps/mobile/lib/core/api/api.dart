import '../auth/auth_state.dart';
import 'api_client.dart';

/// 앱 화면이 부르는 API. 화면은 HTTP를 직접 쓰지 않고 여기 함수만 쓴다.
/// notReady(...)는 아직 서버에 없는 API — docs/planning/backend-gap.md 참고.
final _c = ApiClient(baseUrl: apiBaseUrl, idToken: auth.idToken, onUnauthorized: () => auth.setUser(null));

abstract final class Api {
  // 인증 · 내 정보
  static Future<Json> me() => _c.get('/auth/me');
  static Future<Json> loginKakao() => notReady('카카오 로그인'); // TODO POST /auth/kakao → Firebase 커스텀 토큰
  static Future<Json> loginNaver() => notReady('네이버 로그인'); // TODO POST /auth/naver → Firebase 커스텀 토큰
  static Future<Json> notifications() => notReady('알림함'); // TODO

  // 분야 · 선생님
  static Future<Json> categories() => _c.get('/categories', auth: false);
  static Future<Json> experts({String? categoryId, String? cursor}) =>
      _c.get('/experts', query: {'categoryId': categoryId, 'cursor': cursor}, auth: false);
  static Future<Json> expert(String id) => _c.get('/experts/$id', auth: false);
  static Future<Json> expertServices(String id) => _c.get('/experts/$id/services', auth: false);
  static Future<Json> expertCredentials(String id) => _c.get('/experts/$id/credentials', auth: false);
  static Future<Json> expertReviews(String id) => notReady('선생님 리뷰 · 평점'); // TODO
  static Future<Json> favorites() => notReady('찜한 선생님'); // TODO

  // 연주 코멘트(크리틱) 주문
  static Future<Json> createOrder(String serviceId) => _c.post('/orders', {'serviceId': serviceId});
  static Future<Json> orders({String role = 'buyer', String? status}) =>
      _c.get('/orders', query: {'role': role, 'status': status});
  static Future<Json> order(String id) => _c.get('/orders/$id');
  static Future<Json> cancelOrder(String id) => _c.post('/orders/$id/cancel');
  static Future<Json> completeOrder(String id) => _c.post('/orders/$id/complete');
  static Future<Json> startReview(String id) => _c.post('/orders/$id/review/start');
  static Future<Json> finishReview(String id) => _c.post('/orders/$id/review/finish');
  static Future<Json> askFollowUp(String id) => notReady('추가 질문'); // TODO
  static Future<Json> writeReview(String id) => notReady('리뷰 쓰기'); // TODO

  // 제출 · 피드백
  static Future<Json> submissions(String orderId) => _c.get('/orders/$orderId/submissions');
  static Future<Json> submission(String id) => _c.get('/submissions/$id');
  static Future<Json> submit(String orderId, {required String mediaId, String? scoreMediaId, String? note}) =>
      _c.post('/orders/$orderId/submissions', {
        'mediaId': mediaId,
        'scoreMediaId': ?scoreMediaId,
        if (note != null && note.isNotEmpty) 'note': note,
      });
  /// 파일 대신 유튜브 링크로 낸다(영상 서비스만). 선생님은 앱 · 웹 안에서 재생하며 시간 코멘트를 남긴다.
  static Future<Json> submitYoutube(String orderId, {required String youtubeUrl, String? note}) =>
      _c.post('/orders/$orderId/submissions', {
        'youtubeUrl': youtubeUrl,
        if (note != null && note.isNotEmpty) 'note': note,
      });
  static Future<Json> presignUpload(Json body) => _c.post('/uploads/presign', body);
  static Future<Json> completeUpload(Json body) => _c.post('/uploads/complete', body);
  static Future<Json> mediaAccess(String id) => _c.get('/media/$id/access');
  static Future<Json> pickAndUpload() => notReady('기기에서 파일 고르기 · 녹화'); // TODO file_picker/camera 패키지 승인 후
  static Future<Json> feedbackPages(String submissionId) => notReady('필기한 악보 · 평점 · 한줄평'); // TODO

  // 결제
  static Future<Json> pay(String orderId) => notReady('카드 결제(토스페이먼츠)'); // TODO 결제 작업과 합류

  // 레슨 · 일정
  static Future<Json> lessons() => notReady('1:1 레슨 예약'); // TODO
  // 화상 레슨 입장 토큰(LiveKit) — 서버가 본인 · 결제 완료 · 입장 시간을 확인한다
  static Future<Json> lessonRoom(String orderId) => _c.post('/orders/$orderId/lesson/room');
  static Future<Json> schedule() => notReady('일정'); // TODO

  // 선생님 모드
  static Future<Json> myExpertProfile() => _c.get('/experts/profile');
  static Future<Json> createExpertProfile(Json body) => _c.post('/experts/profile', body);
  static Future<Json> updateExpertProfile(Json body) => _c.patch('/experts/profile', body);
  static Future<Json> submitExpertProfile() => _c.post('/experts/profile/submit');
  static Future<Json> myServices() => _c.get('/experts/profile/services');
  static Future<Json> settlements() => notReady('정산 내역'); // TODO
  static Future<Json> expertLessons() => notReady('레슨 요청 · 일정'); // TODO
}
