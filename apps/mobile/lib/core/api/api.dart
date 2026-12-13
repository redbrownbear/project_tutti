import '../auth/auth_state.dart';
import '../config/app_config.dart';
import 'api_client.dart';

export 'api_client.dart' show ApiException, Json;

/// 앱이 부르는 서버 API 전부. 화면은 HTTP를 직접 쓰지 않고 여기 함수만 쓴다(웹 apps/web/js/api.js와 같은 목록).
/// v12 새 기능(큐레이션 · 맞춤 추천 · 커리큘럼 · 레슨 시간 · 코멘트 보완 · 마감 미루기 · 같은 곡 재신청)은
/// 서버 작업이 진행 중이라 [whenReady]로 감싸 서버에 없으면 '준비 중'으로 보여 준다.
abstract final class Api {
  static ApiClient client = ApiClient(
    baseUrl: AppConfig.apiBaseUrl,
    idToken: ({bool forceRefresh = false}) => auth.idToken(forceRefresh: forceRefresh),
    onUnauthorized: () => auth.onUnauthorized(),
  );
  static ApiClient get _c => client;

  // ── 인증 · 내 정보
  static Future<Json> me() => _c.get('/auth/me');
  static Future<Json> authProviders() => _c.get('/auth/providers', auth: false);

  /// 카카오: { code, redirectUri } · 네이버: { code, state } → { customToken, isNew }
  static Future<Json> socialLogin(String provider, Json body) => _c.post('/auth/$provider', body, false);
  static Future<Json> myProfile() => _c.get('/me');
  static Future<Json> updateMe(Json body) => _c.patch('/me', body);
  static Future<Json> withdraw(String? reason) => _c.delete('/me', reason == null || reason.isEmpty ? const {} : {'reason': reason});
  /// 친구 초대 · 추천 보상: 내 코드 · 추천한 선생님 수 · 보상 합계 · 이벤트 기간
  static Future<Json> myReferral() => _c.get('/me/referral');
  static Future<Json> notificationSettings() => _c.get('/me/notification-settings');
  static Future<Json> updateNotificationSettings(Json body) => _c.put('/me/notification-settings', body);
  static Future<Json> registerPushToken(String token, String platform) =>
      _c.post('/me/push-tokens', {'token': token, 'platform': platform});
  static Future<Json> removePushToken(String token) => _c.delete('/me/push-tokens', {'token': token});

  // ── 분야 · 선생님
  static Future<Json> categories() => _c.get('/categories', auth: false);
  static Future<Json> experts(Map<String, Object?> query) => _c.get('/experts', query: query, auth: false);

  /// 홈 큐레이션 줄(v12): segment = major | new | offline | loved | beginner
  static Future<Json> expertSegment(String segment, Map<String, Object?> query) =>
      whenReady(_c.get('/experts', query: {...query, 'segment': segment}, auth: false), '추천 줄');

  /// 맞춤 추천(v12): fit.level · fit.piece · fit.modes로 서버가 순서를 정한다
  static Future<Json> expertsFit(Map<String, Object?> query, Map<String, Object?> fit) => whenReady(
      _c.get('/experts', query: {...query, ...fit}, auth: false), '맞춤 추천');
  static Future<Json> expert(String id) => _c.get('/experts/$id', auth: false);
  static Future<Json> expertServices(String id) => _c.get('/experts/$id/services', auth: false);
  static Future<Json> expertCredentials(String id) => _c.get('/experts/$id/credentials', auth: false);
  static Future<Json> expertReviews(String id) => _c.get('/experts/$id/reviews', auth: false);
  static Future<Json> expertIntake(String id) => _c.get('/experts/$id/intake', auth: false);

  /// 레슨 빈 시간(v12): `{timezone, slotMin, policy, configured, days:[{date, slots:[{startsAt, time}]}]}` — 한 번에 62일까지
  static Future<Json> lessonSlots(String expertId, {required String from, required String to, String? mode, String? serviceId}) => whenReady(
      _c.get('/experts/$expertId/lesson-slots', query: {'from': from, 'to': to, 'mode': mode, 'serviceId': serviceId}, auth: false),
      '레슨 가능 시간');
  static Future<Json> schools([String? q]) => _c.get('/schools', query: {'q': q}, auth: false);
  static Future<Json> favorites() => _c.get('/me/favorites');
  static Future<Json> favoriteIds() => _c.get('/me/favorites/ids');
  static Future<Json> setFavorite(String expertId, bool on) =>
      on ? _c.put('/me/favorites/$expertId') : _c.delete('/me/favorites/$expertId');
  static Future<Json> notifyOpen(String categoryId, String phone) =>
      _c.post('/categories/$categoryId/notify-open', {'phone': phone});

  // ── 주문
  static Future<Json> createOrder(String serviceId, {String? repeatOfOrderId}) => repeatOfOrderId == null
      ? _c.post('/orders', {'serviceId': serviceId})
      : whenReady(_c.post('/orders', {'serviceId': serviceId, 'repeatOfOrderId': repeatOfOrderId}), '같은 곡 다시 신청');
  static Future<Json> createLessonOrder(String serviceId, {required String mode, required String startsAt, String? note}) =>
      _c.post('/orders', {
        'serviceId': serviceId,
        'lesson': {'mode': mode, 'startsAt': startsAt, if (note != null && note.isNotEmpty) 'note': note},
      });
  static Future<Json> orders({String role = 'buyer', String? kind, String? status, String? cursor, int limit = 50}) =>
      _c.get('/orders', query: {'role': role, 'kind': kind, 'status': status, 'cursor': cursor, 'limit': limit});
  static Future<Json> order(String id) => _c.get('/orders/$id');
  static Future<Json> cancelOrder(String id, [String? reason]) =>
      _c.post('/orders/$id/cancel', reason == null || reason.isEmpty ? const {} : {'reason': reason});
  static Future<Json> completeOrder(String id) => _c.post('/orders/$id/complete');
  static Future<Json> startReview(String id) => _c.post('/orders/$id/review/start');
  static Future<Json> finishReview(String id) => _c.post('/orders/$id/review/finish');
  static Future<Json> requestRevision(String id, String reason) => _c.post('/orders/$id/revision-request', {'reason': reason});
  static Future<Json> askFollowUp(String id, String question) => _c.post('/orders/$id/question', {'question': question});
  static Future<Json> answerFollowUp(String id, String answer, {String? fileId}) =>
      _c.post('/orders/$id/question/answer', {'answer': answer, 'fileId': ?fileId});
  static Future<Json> review(String id, {required int stars, List<String> tags = const [], String? body}) =>
      _c.post('/orders/$id/review', {'stars': stars, 'tags': tags, if (body != null && body.isNotEmpty) 'body': body});
  static Future<Json> reportIssue(String id, String reason) => _c.post('/orders/$id/report-issue', {'reason': reason});

  /// 코멘트 보완 요청(v12, 수강생): 도착 뒤 선생님에게 고칠 기회를 준다
  static Future<Json> fixRequest(String id, {required String reasonCode, String? body}) => whenReady(
      _c.post('/orders/$id/fix-request', {'reasonCode': reasonCode, if (body != null && body.isNotEmpty) 'body': body}), '코멘트 보완 요청');
  static Future<Json> fixRequestReply(String id, String body) =>
      whenReady(_c.post('/orders/$id/fix-request/reply', {'body': body}), '보완 요청 답장');
  static Future<Json> fixRequestResend(String id) => whenReady(_c.post('/orders/$id/fix-request/resend'), '보완 요청 다시 보내기');
  static Future<Json> fixRequestEscalate(String id, String? note) => whenReady(
      _c.post('/orders/$id/fix-request/escalate', {if (note != null && note.isNotEmpty) 'note': note}), '운영팀 확인 요청');

  /// 마감 하루 미루기(v12, 선생님): 주문당 한 번 — 길이 · 횟수는 서버 설정값
  static Future<Json> extendDeadline(String id) => whenReady(_c.post('/orders/$id/extend-deadline'), '마감 미루기');

  // ── 레슨
  static Future<Json> confirmLesson(String id) => _c.post('/orders/$id/lesson/confirm');
  static Future<Json> rejectLesson(String id, String reason) => _c.post('/orders/$id/lesson/reject', {'reason': reason});
  static Future<Json> completeLesson(String id) => _c.post('/orders/$id/lesson/complete');

  /// 시간 변경 부탁(수강생) · 제안(선생님) — {startsAt?, message?} (v12)
  static Future<Json> lessonChange(String id, {String? startsAt, String? message}) => whenReady(
      _c.post('/orders/$id/lesson/change-request', {'startsAt': ?startsAt, if (message != null && message.isNotEmpty) 'message': message}),
      '레슨 시간 변경');

  /// 열린 시간 변경 요청에 답하기 — 받아들이기 · 거절(v12)
  static Future<Json> respondLessonChange(String id, {required bool accept, String? startsAt}) =>
      whenReady(_c.post('/orders/$id/lesson/change-request/respond', {'accept': accept, 'startsAt': ?startsAt}), '레슨 시간 변경');

  /// 선생님 사정으로 레슨 취소(전액 환불, v12)
  static Future<Json> expertCancelLesson(String id, String reason) =>
      whenReady(_c.post('/orders/$id/lesson/expert-cancel', {'reason': reason}), '선생님 사정 취소');

  /// 화상 레슨 입장 토큰(LiveKit) — 서버가 본인 · 결제 완료 · 입장 시간을 확인한다
  static Future<Json> lessonRoom(String id) => _c.post('/orders/$id/lesson/room');

  // ── 파일 · 제출 · 피드백
  static Future<Json> presignUpload(Json body) => _c.post('/uploads/presign', body);
  static Future<Json> completeUpload(Json body) => _c.post('/uploads/complete', body);
  static Future<Json> uploadStatus(String id) => _c.get('/uploads/$id');
  static Future<Json> pendingUploads() => _c.get('/uploads/pending');
  static Future<Json> mediaAccess(String id, {bool download = false}) =>
      _c.get('/media/$id/access', query: {'download': download ? '1' : null});
  static Future<Json> submit(String orderId, Json body) => _c.post('/orders/$orderId/submissions', body);
  /// 파일 대신 유튜브 링크로 낸다(영상 서비스만). 선생님은 앱 · 웹 안에서 재생하며 시간 코멘트를 남긴다.
  static Future<Json> submitYoutube(String orderId, {required String youtubeUrl, String? note}) =>
      _c.post('/orders/$orderId/submissions', {
        'youtubeUrl': youtubeUrl,
        if (note != null && note.isNotEmpty) 'note': note,
      });
  static Future<Json> submissions(String orderId) => _c.get('/orders/$orderId/submissions');
  static Future<Json> submission(String id) => _c.get('/submissions/$id');
  static Future<Json> comments(String submissionId) => _c.get('/submissions/$submissionId/comments');
  static Future<Json> addComment(String submissionId, Json body) => _c.post('/submissions/$submissionId/comments', body);
  static Future<Json> deleteComment(String id) => _c.delete('/comments/$id');
  static Future<Json> saveFeedback(String orderId, Json body) => _c.put('/orders/$orderId/feedback', body);
  static Future<Json> myFiles() => _c.get('/me/files');
  static Future<Json> deleteMyFile(String id) => _c.delete('/me/files/$id');

  // ── 결제
  static Future<Json> paymentTestStatus() => _c.get('/payments/test/status');
  static Future<Json> testPay(String orderId) => _c.post('/payments/test/pay', {'orderId': orderId});
  static Future<Json> preparePayment(String orderId) => _c.post('/payments/prepare', {'orderId': orderId});
  static Future<Json> confirmPayment({required String paymentKey, required String orderId, required int amount}) =>
      _c.post('/payments/confirm', {'paymentKey': paymentKey, 'orderId': orderId, 'amount': amount});
  static Future<Json> payments({String? cursor}) => _c.get('/me/payments', query: {'cursor': cursor});

  // ── 선생님 모드
  static Future<Json> myExpertProfile() => _c.get('/experts/profile');
  static Future<Json> createExpertProfile(Json body) => _c.post('/experts/profile', body);
  static Future<Json> updateExpertProfile(Json body) => _c.patch('/experts/profile', body);

  /// v12 프로필 필드(커리큘럼 · 수업 나이 · 취미 카드 · 재신청 할인) — 서버가 아직 모르면 '준비 중'
  static Future<Json> updateExpertExtras(Json body, String what) => whenReady(_c.patch('/experts/profile', body), what);
  static Future<Json> submitExpertProfile() => _c.post('/experts/profile/submit');
  static Future<Json> myServices() => _c.get('/experts/profile/services');
  static Future<Json> createService(Json body) => _c.post('/expert-services', body);
  static Future<Json> updateService(String id, Json body) => _c.patch('/expert-services/$id', body);
  static Future<Json> expertDocuments() => _c.get('/experts/profile/credentials');
  static Future<Json> updateExpertDetails(Json body) => _c.patch('/experts/profile/details', body);
  static Future<Json> setExpertSchools(List<Json> schools) => _c.put('/experts/profile/schools', {'schools': schools});
  static Future<Json> addExpertDocument(Json body) => _c.post('/experts/profile/documents', body);
  static Future<Json> deleteExpertDocument(String id) => _c.delete('/experts/profile/documents/$id');
  static Future<Json> addExpertMedia(Json body) => _c.post('/experts/profile/media', body);
  static Future<Json> deleteExpertMedia(String id) => _c.delete('/experts/profile/media/$id');
  static Future<Json> intake() => _c.get('/experts/profile/intake');
  static Future<Json> setIntake(Json body) => _c.put('/experts/profile/intake', body);

  /// 레슨 가능 시간(v12): {availability:{slots:[{weekday, hour, cycle}], offDays, lessonFrom, lessonUntil, biweeklyAnchor}}
  static Future<Json> availability() => whenReady(_c.get('/experts/profile/availability'), '레슨 가능 시간 설정');
  static Future<Json> setAvailability(Json body) =>
      whenReady(_c.put('/experts/profile/availability', body), '레슨 가능 시간 설정');
  /// 같은 곡 다시 신청 할인 켬 · 끔(v12) — {repeatDiscount:{enabled, pct}}, 비율은 정책값
  static Future<Json> repeatDiscount() => whenReady(_c.get('/experts/profile/repeat-discount'), '같은 곡 할인 설정');
  static Future<Json> setRepeatDiscount(bool enabled) =>
      whenReady(_c.put('/experts/profile/repeat-discount', {'enabled': enabled}), '같은 곡 할인 설정');

  /// 대면 지역 목록(v12)
  static Future<Json> offlineRegions() => whenReady(_c.get('/experts/regions', auth: false), '지역 필터');
  static Future<Json> settlements() => _c.get('/settlements');
  static Future<Json> payoutAccount() => _c.get('/payout-account');
  static Future<Json> savePayoutAccount(Json body) => _c.put('/payout-account', body);

  // ── 코멘트 노트
  static Future<Json> notes(Map<String, Object?> query) => _c.get('/notes', query: query, auth: false);
  static Future<Json> note(String id) => _c.get('/notes/$id', auth: false);
  static Future<Json> notePages(String id) => _c.get('/notes/$id/pages');
  static Future<Json> myNotes() => _c.get('/notes/mine');
  static Future<Json> purchasedNotes() => _c.get('/notes/purchased');
  static Future<Json> purchaseNote(String id) => _c.post('/notes/$id/purchase');
  static Future<Json> createNote(Json body) => _c.post('/notes', body);
  static Future<Json> updateNote(String id, Json body) => _c.patch('/notes/$id', body);
  static Future<Json> setNotePage(String id, int pageNo, String fileId) => _c.put('/notes/$id/pages/$pageNo', {'fileId': fileId});
  static Future<Json> deleteNotePage(String id, int pageNo) => _c.delete('/notes/$id/pages/$pageNo');

  /// submit(검수 신청) · pause(판매 멈춤) · resume(다시 판매)
  static Future<Json> noteStep(String id, String step) => _c.post('/notes/$id/$step');

  // ── 앱 v14: 이용 안내 · 이름 가리기 · 채팅 · 악보마켓
  static Future<Json> markTutorial(String role) => _c.post('/me/tutorial', {'role': role});
  static Future<Json> anonymity() => _c.get('/experts/profile/anonymity');
  static Future<Json> requestAnonymity(Json body) => _c.post('/experts/profile/anonymity', body);
  static Future<Json> cancelAnonymity() => _c.delete('/experts/profile/anonymity');
  static Future<Json> chatThreads() => _c.get('/chat/threads');
  /// 결제한 주문이 있는 상대와의 대화방을 연다(없으면 만든다) — {thread}
  /// {threadId}
  static Future<Json> openChat(String withUserId) => _c.post('/chat/threads', {'userId': withUserId});
  static Future<Json> chatMessages(String threadId, {String? after}) => _c.get('/chat/threads/$threadId/messages', query: {'after': after});
  static Future<Json> sendChat(String threadId, String body) => _c.post('/chat/threads/$threadId/messages', {'body': body});
  static Future<Json> readChat(String threadId) => _c.post('/chat/threads/$threadId/read');
  static Future<Json> sendBill(String threadId, Json body) => _c.post('/chat/threads/$threadId/bills', body);
  static Future<Json> cancelBill(String billId) => _c.post('/chat/bills/$billId/cancel');
  /// 결제 요청 → 주문(결제 대기). 그 주문으로 결제창을 연다
  static Future<Json> orderFromBill(String billId) => _c.post('/chat/bills/$billId/order');
  static Future<Json> market(Map<String, Object?> query) => _c.get('/market/notes', query: query, auth: false);
  static Future<Json> marketNote(String id) => _c.get('/market/notes/$id', auth: false);

  // ── 알림 · 일정 · 고객센터
  static Future<Json> notifications({String? cursor}) => _c.get('/me/notifications', query: {'cursor': cursor});
  static Future<Json> readNotifications([List<String>? ids]) =>
      _c.post('/me/notifications/read', ids == null ? const {} : {'ids': ids});
  static Future<Json> schedules({String? categoryId}) =>
      _c.get('/schedules', query: {'categoryId': categoryId}, auth: false);
  static Future<Json> mySchedules() => _c.get('/me/schedules');
  static Future<Json> followSchedule(String id, bool on) => on ? _c.put('/me/schedules/$id') : _c.delete('/me/schedules/$id');
  static Future<Json> faqs() => _c.get('/faqs', auth: false);
  static Future<Json> inquiries() => _c.get('/me/inquiries');
  static Future<Json> createInquiry(Json body) => _c.post('/me/inquiries', body);
  static Future<Json> report(Json body) => _c.post('/reports', body);
}
