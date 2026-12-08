import 'package:flutter_test/flutter_test.dart';

import 'package:lessonnote/core/auth/auth_state.dart';
import 'package:lessonnote/main.dart';

void main() {
  // API_BASE_URL 없이 실행하므로 서버를 부르는 화면은 '준비 중'(서버 주소 없음)으로 그려진다.
  testWidgets('홈: 가짜 데이터 없이 빈 상태를 보여 준다', (tester) async {
    await tester.pumpWidget(const LessonNoteApp());
    await tester.pumpAndSettle();
    expect(find.text('Lesson Link'), findsOneWidget);
    expect(find.text('준비 중이에요'), findsWidgets);
    expect(find.text('서버 주소가 아직 설정되지 않았어요.'), findsWidgets);
  });

  testWidgets('수강생 탭 4개를 오간다', (tester) async {
    await tester.pumpWidget(const LessonNoteApp());
    await tester.pumpAndSettle();
    for (final tab in ['내 코멘트', '일정', '마이', '홈']) {
      await tester.tap(find.text(tab).last);
      await tester.pumpAndSettle();
    }
    await tester.tap(find.text('마이').last);
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('카카오 로그인'), findsOneWidget);
    expect(find.bySemanticsLabel('네이버 로그인'), findsOneWidget);
  });

  testWidgets('선생님 모드로 바꾸면 하단 메뉴가 5개로 바뀐다', (tester) async {
    await tester.pumpWidget(const LessonNoteApp());
    await tester.pumpAndSettle();
    auth.setUser(const AuthUser(id: 'u1', roles: ['expert']));
    auth.setTeacherMode(true);
    await tester.pumpAndSettle();
    expect(find.text('🎓 선생님 모드'), findsOneWidget);
    for (final tab in ['요청', '레슨', '정산', '내 정보']) {
      expect(find.text(tab), findsWidgets);
    }
    auth.setUser(null);
    await tester.pumpAndSettle();
    expect(find.text('🎓 선생님 모드'), findsNothing);
  });
}
