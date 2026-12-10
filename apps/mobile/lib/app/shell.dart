import 'package:material_ui/material_ui.dart';

import '../core/auth/auth_state.dart';
import '../features/board/schedules_screen.dart';
import '../features/home/home_screen.dart';
import '../features/my/my_screen.dart';
import '../features/orders/orders_screen.dart';
import '../features/pro/pro_profile_screen.dart';
import '../features/pro/pro_screens.dart';

/// 하단 메뉴. 수강생: 홈 · 내 코멘트 · 일정 · 마이 / 선생님 모드: 홈 · 요청 · 레슨 · 정산 · 내 정보.
class Shell extends StatefulWidget {
  const Shell({super.key});

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _student = 0;
  int _teacher = 0;

  static const studentTabs = [
    NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: '홈'),
    NavigationDestination(icon: Icon(Icons.chat_bubble_outline), selectedIcon: Icon(Icons.chat_bubble), label: '내 코멘트'),
    NavigationDestination(icon: Icon(Icons.event_outlined), selectedIcon: Icon(Icons.event), label: '일정'),
    NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: '마이'),
  ];
  static const teacherTabs = [
    NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: '홈'),
    NavigationDestination(icon: Icon(Icons.inbox_outlined), selectedIcon: Icon(Icons.inbox), label: '요청'),
    NavigationDestination(icon: Icon(Icons.event_outlined), selectedIcon: Icon(Icons.event), label: '레슨'),
    NavigationDestination(icon: Icon(Icons.payments_outlined), selectedIcon: Icon(Icons.payments), label: '정산'),
    NavigationDestination(icon: Icon(Icons.badge_outlined), selectedIcon: Icon(Icons.badge), label: '내 정보'),
  ];

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: auth,
      builder: (context, _) {
        // 선생님 모드는 승인된 선생님만
        final t = auth.teacherMode && auth.isTeacher;
        final i = t ? _teacher : _student;
        return Scaffold(
          body: t
              ? IndexedStack(
                  key: ValueKey('t-${auth.user?.id}'),
                  index: i,
                  children: const [ProHomeScreen(), ProRequestsScreen(), ProLessonsScreen(), ProSettleScreen(), ProProfileScreen()],
                )
              : IndexedStack(
                  key: ValueKey('s-${auth.user?.id}'),
                  index: i,
                  children: const [HomeScreen(), MyOrdersScreen(), SchedulesScreen(), MyScreen()],
                ),
          bottomNavigationBar: NavigationBar(
            selectedIndex: i,
            destinations: t ? teacherTabs : studentTabs,
            onDestinationSelected: (v) => setState(() => t ? _teacher = v : _student = v),
          ),
        );
      },
    );
  }
}
