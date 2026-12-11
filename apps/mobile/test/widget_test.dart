import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:lessonnote/core/api/api.dart';
import 'package:lessonnote/core/auth/auth_state.dart';
import 'package:lessonnote/features/login/login_screen.dart';
import 'package:lessonnote/features/request/submit_screen.dart';
import 'package:lessonnote/main.dart';

import 'support/fake_api.dart';

Map<String, Object> _server() => {
      'GET /categories': {
        'categories': [
          {'id': 'g1', 'name': '클래식', 'parentId': null},
          {'id': 'c1', 'name': '피아노', 'parentId': 'g1'},
        ],
      },
      // 큐레이션 줄(segment)은 서버에 아직 없다고 치고(400 validation → 준비 중) 전체 목록 한 줄로 대신한다
      'GET /experts': (Map<String, Object?>? q, Object? _) {
        if (q?['segment'] != null) throw ApiException(400, 'validation', '검색 조건이 올바르지 않아요.');
        return <String, dynamic>{
          'experts': [
            {'id': 'e1', 'displayName': '김하늘', 'headline': '피아노 전공', 'categories': [{'name': '피아노'}]},
          ],
        };
      },
      'GET /schedules': {
        'schedules': [
          {'id': 's1', 'kind': 'competition', 'title': '겨울 콩쿠르', 'startsOn': '2027-01-20'},
        ],
      },
      'GET /orders': {'orders': <Object>[]},
      'GET /settlements': {'settlements': <Object>[], 'totals': {'pendingKrw': 0, 'payableKrw': 0, 'paidKrw': 0}},
      'GET /experts/profile/intake': {'intake': {'paused': false, 'accepting': true, 'thisWeekCount': 2, 'weeklyLimit': null}},
      'GET /payout-account': {'account': null, 'available': true},
    };

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({'intro.seen': true});
    Api.client = FakeApiClient(_server());
    auth.setSession(null, null);
  });

  testWidgets('홈: 분야 · 선생님을 서버에서 받아 그리고, 추천 줄이 준비 전이면 전체 목록으로 보여 준다', (tester) async {
    await tester.pumpWidget(const LessonLinkApp());
    await tester.pumpAndSettle();
    expect(find.text('피아노'), findsWidgets);
    expect(find.text('김하늘'), findsWidgets);
    expect(find.text('클래식 선생님'), findsOneWidget);
  });

  testWidgets('수강생 탭 4개를 오가고, 로그인 전 내 코멘트는 로그인 안내', (tester) async {
    await tester.pumpWidget(const LessonLinkApp());
    await tester.pumpAndSettle();
    for (final tab in ['홈', '내 코멘트', '일정', '마이']) {
      expect(find.text(tab), findsWidgets);
    }
    await tester.tap(find.text('내 코멘트').last);
    await tester.pumpAndSettle();
    expect(find.text('로그인하면 신청한 코멘트와 레슨을 볼 수 있어요'), findsOneWidget);
    await tester.tap(find.text('일정').last);
    await tester.pumpAndSettle();
    expect(find.text('겨울 콩쿠르'), findsOneWidget);
    await tester.tap(find.text('마이').last);
    await tester.pumpAndSettle();
    expect(find.text('로그인 · 가입'), findsOneWidget);
  });

  testWidgets('승인된 선생님은 선생님 하단 메뉴 5개, 수강생으로 전환하면 4개', (tester) async {
    await tester.pumpWidget(const LessonLinkApp());
    await tester.pumpAndSettle();
    auth.setSession(const AuthUser(id: 'u1', roles: ['user'], displayName: '김하늘'), {'id': 'e1', 'status': 'approved', 'displayName': '김하늘'});
    auth.landAfterLogin();
    await tester.pumpAndSettle();
    for (final tab in ['요청', '레슨', '정산', '내 정보']) {
      expect(find.text(tab), findsWidgets);
    }
    expect(find.textContaining('김하늘 선생님'), findsOneWidget);
    await tester.tap(find.text('정산').last);
    await tester.pumpAndSettle();
    expect(find.text('계좌 등록'), findsOneWidget);
    auth.setTeacherMode(false);
    await tester.pumpAndSettle();
    expect(find.text('내 코멘트'), findsWidgets);
    expect(find.text('정산'), findsNothing);
  });

  testWidgets('심사 중인 선생님은 선생님 모드로 들어가지 않는다', (tester) async {
    auth.setSession(const AuthUser(id: 'u2', roles: ['user']), {'status': 'pending'});
    auth.setTeacherMode(true);
    await tester.pumpWidget(const LessonLinkApp());
    await tester.pumpAndSettle();
    expect(find.text('요청'), findsNothing);
    expect(find.text('내 코멘트'), findsWidgets);
  });

  testWidgets('로그인 화면: 카카오 · 네이버 버튼과 둘러보기', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('카카오로 시작하기'), findsOneWidget);
    expect(find.bySemanticsLabel('네이버로 시작하기'), findsOneWidget);
    expect(find.text('먼저 둘러볼게요'), findsOneWidget);
  });

  testWidgets('처음 켜면 소개 3장 뒤 홈', (tester) async {
    await tester.pumpWidget(const LessonLinkApp(showIntro: true));
    await tester.pumpAndSettle();
    expect(find.text('다음'), findsOneWidget);
    await tester.tap(find.text('다음'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('다음'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('시작하기'));
    await tester.pumpAndSettle();
    expect(find.text('김하늘'), findsWidgets);
  });

  testWidgets('자료 올리기: 얼굴 자동 모자이크 칸은 없고, 편집 앱으로 가리는 안내 · 유튜브 링크는 그대로', (tester) async {
    Api.client = FakeApiClient({
      ..._server(),
      'GET /orders/o1': {
        'order': {
          'id': 'o1',
          'myRole': 'buyer',
          'status': 'waiting_submission',
          'service': {'title': '피아노 코멘트', 'expertDisplayName': '김하늘', 'mediaType': 'video'},
          'history': <Object>[],
        },
      },
      'GET /uploads/pending': {'items': <Object>[]},
    });
    await tester.pumpWidget(const MaterialApp(home: SubmitScreen(orderId: 'o1')));
    await tester.pumpAndSettle();
    expect(find.text('얼굴 모자이크'), findsNothing);
    expect(find.textContaining('편집 앱(예: 캡컷)에서 모자이크해 주세요'), findsOneWidget);
    expect(find.text('유튜브 링크'), findsOneWidget);
  });
}
