import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'package:lessonnote/app/routes.dart';
import 'package:lessonnote/main.dart';

void main() {
  testWidgets('홈에서 전문가 찾기 화면으로 간다', (tester) async {
    await tester.pumpWidget(const LessonNoteApp());
    expect(find.text('레슨노트'), findsOneWidget);

    await tester.tap(find.text('전문가 찾기'));
    await tester.pumpAndSettle();
    expect(find.text('준비 중인 화면이에요.'), findsOneWidget);
    expect(find.textContaining('GET /experts'), findsOneWidget);
  });

  testWidgets('모든 경로가 화면을 그린다', (tester) async {
    for (final entry in Routes.table.entries) {
      await tester.pumpWidget(MaterialApp(home: Builder(builder: entry.value)));
      expect(find.byType(Scaffold), findsOneWidget, reason: entry.key);
    }
  });
}
