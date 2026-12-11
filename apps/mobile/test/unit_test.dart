import 'package:flutter_test/flutter_test.dart';

import 'package:lessonnote/core/api/api.dart';
import 'package:lessonnote/core/api/api_client.dart';
import 'package:lessonnote/core/auth/auth_state.dart';
import 'package:lessonnote/core/auth/oauth.dart';
import 'package:lessonnote/core/config/app_config.dart';
import 'package:lessonnote/core/pay/toss_pay.dart';
import 'package:lessonnote/core/state/prefs.dart';
import 'package:lessonnote/core/util/format.dart';
import 'package:lessonnote/core/util/labels.dart';
import 'package:lessonnote/core/util/youtube.dart';
import 'package:lessonnote/features/lesson/booking_screen.dart';
import 'package:lessonnote/features/orders/result_screen.dart';
import 'package:lessonnote/features/my/invite_screen.dart';
import 'package:lessonnote/features/orders/order_screen.dart';
import 'package:lessonnote/features/request/submit_screen.dart';

import 'support/fake_api.dart';

void main() {
  group('API', () {
    final c = ApiClient(baseUrl: 'https://api.example.com/', idToken: ({bool forceRefresh = false}) async => null);

    test('쿼리: null · 빈 값은 빼고 목록은 쉼표로 잇는다', () {
      final u = c.uri('/experts', {'categoryId': 'a', 'q': null, 'piece': '', 'modes': ['online', 'offline'], 'limit': 12});
      expect(u.toString(), 'https://api.example.com/experts?categoryId=a&modes=online%2Coffline&limit=12');
    });

    test('서버 주소 기본값은 설정 파일 한 곳(운영 API)', () {
      expect(AppConfig.apiBaseUrl, AppConfig.defaultApiBaseUrl);
      expect(AppConfig.defaultApiBaseUrl, startsWith('https://'));
    });

    test('새 기능 API가 서버에 없으면(404 · 검색 조건 400) 준비 중으로 바뀐다', () async {
      Future<Json> fail(int s, String code) => Future.error(ApiException(s, code, 'x'));
      await expectLater(whenReady(fail(404, 'not_found'), '추천 줄'),
          throwsA(isA<ApiException>().having((e) => e.notReady, 'notReady', true).having((e) => e.message, 'message', '추천 줄 기능은 준비 중이에요.')));
      await expectLater(whenReady(fail(400, 'validation'), 'x'), throwsA(isA<ApiException>().having((e) => e.notReady, 'notReady', true)));
      // 진짜 업무 오류(409 등)는 그대로
      await expectLater(whenReady(fail(409, 'order.invalid_transition'), 'x'),
          throwsA(isA<ApiException>().having((e) => e.code, 'code', 'order.invalid_transition')));
      expect(await whenReady(Future.value({'ok': true}), 'x'), {'ok': true});
    });

    test('맞춤 추천은 level · piece · modes 쿼리로, 레슨 빈 시간은 serviceId와 함께 보낸다', () async {
      final fake = FakeApiClient({
        'GET /experts': {'experts': []},
        'GET /experts/e1/lesson-slots': {'days': []},
      });
      Api.client = fake;
      await Api.expertsFit({'categoryId': 'c1'}, const FitPrefs(level: 'hobby', modes: {'online', 'comment'}).toQuery());
      await Api.lessonSlots('e1', from: '2026-12-10', to: '2027-02-09', mode: 'online', serviceId: 's1');
      expect(fake.calls[0], 'GET /experts categoryId=c1&level=hobby&modes=comment%2Conline');
      expect(fake.calls[1], 'GET /experts/e1/lesson-slots from=2026-12-10&to=2027-02-09&mode=online&serviceId=s1');
    });

    test('푸시 토큰은 웹과 같은 엔드포인트 · 모양으로 등록한다', () async {
      Object? sent;
      Api.client = FakeApiClient({
        'POST /me/push-tokens': (Map<String, Object?>? q, Object? body) {
          sent = body;
          return <String, dynamic>{'ok': true};
        },
      });
      await Api.registerPushToken('tok', 'android');
      expect(sent, {'token': 'tok', 'platform': 'android'});
    });
  });

  group('로그인', () {
    const web = 'https://project-masters-dev.web.app';
    test('카카오 · 네이버 authorize 주소와 돌아올 주소는 웹과 같다', () {
      final k = OAuth.authorizeUrl('kakao', clientId: 'kid', webOrigin: web, state: 's1', reprompt: true);
      expect(k.host, 'kauth.kakao.com');
      expect(k.queryParameters['redirect_uri'], '$web/oauth/kakao');
      expect(k.queryParameters['prompt'], 'select_account');
      final n = OAuth.authorizeUrl('naver', clientId: 'nid', webOrigin: web, state: 's2');
      expect(n.queryParameters['auth_type'], isNull);
      expect(OAuth.isCallback(Uri.parse('$web/oauth/naver?code=c&state=s2'), 'naver', web), isTrue);
    });

    test('돌아온 주소: state가 맞아야 서버에 보낼 값을 만든다', () {
      final ok = OAuth.readCallback(Uri.parse('$web/oauth/kakao?code=abc&state=s1'), provider: 'kakao', state: 's1', webOrigin: web);
      expect(ok.body, {'code': 'abc', 'redirectUri': '$web/oauth/kakao'});
      final nv = OAuth.readCallback(Uri.parse('$web/oauth/naver?code=abc&state=s1'), provider: 'naver', state: 's1', webOrigin: web);
      expect(nv.body, {'code': 'abc', 'state': 's1'});
      expect(OAuth.readCallback(Uri.parse('$web/oauth/kakao?code=abc&state=zz'), provider: 'kakao', state: 's1', webOrigin: web).error, isNotNull);
      expect(OAuth.readCallback(Uri.parse('$web/oauth/kakao?error=access_denied'), provider: 'kakao', state: 's1', webOrigin: web).error, '로그인을 취소했어요.');
    });

    test('선생님 모드는 승인된 선생님만, 로그아웃하면 꺼진다', () {
      final a = AuthState();
      a.setSession(const AuthUser(id: 'u1', roles: ['user']), {'status': 'pending'});
      a.setTeacherMode(true);
      expect(a.teacherMode, isFalse);
      a.setSession(const AuthUser(id: 'u1', roles: ['user']), {'status': 'approved'});
      a.landAfterLogin();
      expect(a.teacherMode, isTrue);
      a.setSession(null, null);
      expect(a.teacherMode, isFalse);
      expect(a.loggedIn, isFalse);
    });
  });

  group('레슨 · 결제 · 기타', () {
    test('빈 시간: 서버 모양(days · startsAt · time)을 한국 날짜별로 묶는다', () {
      final m = parseSlots({
        'configured': true,
        'days': [
          {'date': '2026-12-11', 'slots': [{'startsAt': '2026-12-11T10:00:00.000Z', 'time': '19:00'}, {'startsAt': '2026-12-11T01:00:00.000Z', 'time': '10:00'}]},
          {'date': '2026-12-12', 'slots': []},
        ],
      });
      expect(m['2026-12-11']!.length, 2);
      expect(kstHm(m['2026-12-11']!.first.$1), '10:00');
      expect(m['2026-12-11']!.every((s) => s.$2), isTrue);
      expect(m.containsKey('2026-12-12'), isFalse);
    });

    test('토스 결제 돌아온 주소 읽기', () {
      final r = readPayReturn(Uri.parse('${AppConfig.webOrigin}/?paid=o1&paymentKey=pk&orderId=po1&amount=30000'), 'o1');
      expect(r, isNotNull);
      expect(r!.ok, isTrue);
      expect(r.amount, 30000);
      expect(r.paymentKey, 'pk');
      final f = readPayReturn(Uri.parse('${AppConfig.webOrigin}/?payfail=o1&code=PAY_PROCESS_CANCELED&message=x'), 'o1');
      expect(f!.ok, isFalse);
      expect(readPayReturn(Uri.parse('https://example.com/other'), 'o1'), isNull);
    });

    test('유튜브 링크는 서버와 같은 규칙', () {
      expect(youtubeIdOf('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
      expect(youtubeIdOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3'), 'dQw4w9WgXcQ');
      expect(youtubeIdOf('https://m.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
      expect(youtubeIdOf('https://www.youtube.com/playlist?list=PL1'), isNull);
      expect(youtubeIdOf('ftp://youtu.be/dQw4w9WgXcQ'), isNull);
    });

    test('표시 형식 · 상태 문구', () {
      expect(won(1234567), '1,234,567원');
      expect(won(null), '-');
      expect(ymd(DateTime(2026, 3, 4)), '2026-03-04');
      expect(statusOf('feedback_completed').of('buyer'), isNotEmpty);
      // 다른 주문의 결과 주소는 무시
      expect(readPayReturn(Uri.parse('${AppConfig.webOrigin}/?paid=o2'), 'o1'), isNull);
      expect(stepIndex(critSteps, 'submitted'), greaterThanOrEqualTo(0));
      expect(fixReasons.map((r) => r.$1), ['position', 'answer', 'marking', 'other']);
    });

    test('맞춤 추천 설정: 저장 모양 그대로 되읽기', () {
      const f = FitPrefs(level: 'prep', piece: '쇼팽 발라드', modes: {'offline'});
      final back = FitPrefs.fromJson(f.toJson());
      expect(back.level, 'prep');
      expect(back.piece, '쇼팽 발라드');
      expect(back.toQuery(), {'level': 'prep', 'piece': '쇼팽 발라드', 'modes': ['offline']});
      expect(const FitPrefs().isEmpty, isTrue);
    });
  });

  test('원본 내려받기 버튼: 남은 횟수를 보여 주고, 제한이 없으면 숫자 없이', () {
    expect(downloadsLeft({'downloads': {'limit': 5, 'remaining': 4}}), 4);
    expect(downloadsLeft({'downloads': {'limit': null, 'remaining': null}}), isNull);
    expect(downloadsLeft({'url': 'x'}), isNull);
    expect(downloadLabel(4), '원본 내려받기 · 4번 남음');
    expect(downloadLabel(0), '원본 내려받기 · 다 썼어요');
    expect(downloadLabel(null), '원본 내려받기');
  });

  group('친구 초대', () {
    test('초대 링크는 웹 주소 + ?ref=코드', () {
      expect(InviteScreen.link('AB23CD45'), '${AppConfig.webOrigin}/?ref=AB23CD45');
    });

    test('이벤트 안내: 진행 중 · 시작 전 · 끝남 · 기간 미정', () {
      expect(InviteScreen.eventText({'active': true, 'startsAt': '2027-01-01T00:00:00Z', 'endsAt': '2028-01-01T00:00:00Z'}), contains('이벤트 중'));
      expect(InviteScreen.eventText({'active': false, 'startsAt': '2999-01-01T00:00:00Z', 'endsAt': null}), contains('에 시작해요'));
      expect(InviteScreen.eventText({'active': false, 'startsAt': '2020-01-01T00:00:00Z', 'endsAt': '2021-01-01T00:00:00Z'}), '추천 보상 이벤트가 끝났어요.');
      expect(InviteScreen.eventText({'active': false, 'startsAt': null, 'endsAt': null}), contains('곧 시작해요'));
    });
  });

  group('영상 길이 가격', () {
    test('유튜브 길이 입력: 분:초 · 분 초', () {
      expect(parseLength('4:30'), 270);
      expect(parseLength('4분 30초'), 270);
      expect(parseLength('3분'), 180);
      expect(parseLength('abc'), isNull);
      expect(parseLength(''), isNull);
    });

    test('결제 정보 줄: 추가가 있으면 기본 · 추가 · 길이, 없으면 길이만', () {
      final o = {
        'service': {'priceKrw': 30000, 'length': {'includedMin': 4, 'perMinKrw': 10000, 'durationSec': 361, 'extraMin': 3, 'extraKrw': 30000}},
      };
      expect(lengthRows(o).map((r) => r.$1), ['기본 (4분까지)', '길이 추가 3분', '올린 길이']);
      expect(lengthRows(o).last.$2, '6분 1초');
      expect(lengthRows({'service': {'priceKrw': 30000}}), isEmpty);
      expect(canUpload({'status': 'pending_payment', 'service': {'kind': 'crit'}}), isTrue);
      expect(canUpload({'status': 'pending_payment', 'service': {'kind': 'lesson'}}), isFalse);
    });
  });
}
