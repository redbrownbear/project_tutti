import 'package:material_ui/material_ui.dart';

import '../../core/api/api.dart';
import '../../core/api/api_client.dart';
import '../../core/ui/widgets.dart';

/// 레슨 예약(시안 s-lesson) — 방식 · 날짜 · 시간. 서버 레슨 API 준비 전.
class LessonScreen extends StatelessWidget {
  const LessonScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final e = ModalRoute.of(context)!.settings.arguments as Json?;
    return Scaffold(
      appBar: AppBar(title: const Text('레슨 예약')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
        Headline('1:1 레슨 예약', lead: e == null ? null : '${e['displayName'] ?? ''} 선생님'),
        const SectionTitle('날짜 · 시간'),
        AsyncView<Json>(load: Api.lessons, builder: (_, _, _) => const SizedBox.shrink()),
        const Text('레슨 가격은 선생님이 직접 정한 금액이에요 · 24시간 전까지 무료 취소', style: TextStyle(fontSize: 12)),
      ]),
    );
  }
}

/// 일정 탭 — 예약한 레슨 · 코멘트 도착 예정.
class ScheduleScreen extends StatelessWidget {
  const ScheduleScreen({super.key});

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 28), children: [
        const Headline('일정'),
        AsyncView<Json>(load: Api.schedule, builder: (_, _, _) => const SizedBox.shrink()),
      ]);
}

/// 알림함.
class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('알림')),
        body: AsyncView<Json>(load: Api.notifications, builder: (_, _, _) => const SizedBox.shrink()),
      );
}
