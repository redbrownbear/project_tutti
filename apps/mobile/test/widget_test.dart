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
      // 앱 v14 홈: 큐레이션 줄 없이 필터 · 정렬한 목록 하나
      'GET /experts': (Map<String, Object?>? q, Object? _) {
        return <String, dynamic>{
          'experts': [
            {'id': 'e1', 'displayName': '김하늘', 'headline': '피아노 전공', 'categories': [{'name': '피아노'}]},
          ],
        };
      },
      'GET /market/notes': {
        'notes': [
          {'id': 'n1', 'title': '발라드 1번', 'composer': '쇼팽', 'priceKrw': 15000, 'rank': 1, 'hot': true, 'rankChange': 2, 'isNew': false, 'expert': {'displayName': '김하늘', 'careerLine': '음대 출강'}},
        ],
      },
      'GET /chat/threads': {'threads': <Object>[]},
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

  testWidgets('홈: 분야 · 선생님을 서버에서 받아 "선생님 N명" 목록과 필터(무관 기본)를 보여 준다', (tester) async {
    await tester.pumpWidget(const LessonLinkApp());
    await tester.pumpAndSettle();
    expect(find.text('피아노'), findsWidgets);
    expect(find.text('김하늘'), findsWidgets);
    expect(find.text('선생님 1명'), findsOneWidget);
    await tester.tap(find.text('필터'));
    await tester.pumpAndSettle();
    expect(find.text('무관'), findsWidgets);
    expect(find.text('선생님 보기'), findsOneWidget);
  });

  testWidgets('수강생 탭 5개(홈 · 내 수업 · 악보마켓 · 채팅 · 마이)를 오가고, 로그인 전 내 수업은 로그인 안내', (tester) async {
    await tester.pumpWidget(const LessonLinkApp());
    await tester.pumpAndSettle();
    for (final tab in ['홈', '내 수업', '악보마켓', '채팅', '마이']) {
      expect(find.text(tab), findsWidgets);
    }
    await tester.tap(find.text('내 수업').last);
    await tester.pumpAndSettle();
    expect(find.text('로그인하면 신청한 코멘트와 레슨을 볼 수 있어요'), findsOneWidget);
    await tester.tap(find.text('악보마켓').last);
    await tester.pumpAndSettle();
    expect(find.text('쇼팽 · 발라드 1번'), findsOneWidget);
    expect(find.text('HOT'), findsOneWidget);
    await tester.tap(find.text('마이').last);
    await tester.pumpAndSettle();
    expect(find.text('로그인 · 가입'), findsOneWidget);
  });

  testWidgets('승인된 선생님은 선생님 하단 메뉴 5개(정산은 홈 카드), 수강생으로 전환하면 수강생 메뉴', (tester) async {
    await tester.pumpWidget(const LessonLinkApp());
    await tester.pumpAndSettle();
    auth.setSession(const AuthUser(id: 'u1', roles: ['user'], displayName: '김하늘'), {'id': 'e1', 'status': 'approved', 'displayName': '김하늘'});
    auth.landAfterLogin();
    await tester.pumpAndSettle();
    for (final tab in ['요청', '레슨', '채팅', '내 정보']) {
      expect(find.text(tab), findsWidgets);
    }
    expect(find.textContaining('김하늘 선생님'), findsOneWidget);
    // 정산은 하단 탭에서 빠지고 홈 카드에서 연다(앱 v14)
    // 하단 메뉴에 가려질 수 있어 버튼 동작을 바로 부른다
    tester.widget<TextButton>(find.ancestor(of: find.text('정산 내역 · 계좌'), matching: find.byType(TextButton))).onPressed!();
    await tester.pumpAndSettle();
    expect(find.text('계좌 등록'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    auth.setTeacherMode(false);
    await tester.pumpAndSettle();
    expect(find.text('내 수업'), findsWidgets);
    expect(find.text('요청'), findsNothing);
  });

  testWidgets('심사 중인 선생님은 선생님 모드로 들어가지 않는다', (tester) async {
    auth.setSession(const AuthUser(id: 'u2', roles: ['user']), {'status': 'pending'});
    auth.setTeacherMode(true);
    await tester.pumpWidget(const LessonLinkApp());
    await tester.pumpAndSettle();
    expect(find.text('요청'), findsNothing);
    expect(find.text('내 수업'), findsWidgets);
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

  testWidgets('자료 올리기: 얼굴 모자이크 버튼 · 유튜브 링크', (tester) async {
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
    expect(find.text('얼굴 모자이크'), findsOneWidget);
    expect(find.textContaining('캡컷'), findsNothing);
    expect(find.text('유튜브 링크'), findsOneWidget);
  });
}
