import 'package:material_ui/material_ui.dart';

import '../app/theme.dart';
import '../core/auth/auth_state.dart';
import '../features/home/home_screen.dart';
import '../features/lesson/lesson_screens.dart';
import '../features/my/my_screens.dart';
import '../features/orders/order_screens.dart';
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

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: auth,
      builder: (context, _) {
        final t = auth.teacherMode;
        final pages = t
            ? const [ProHomeScreen(), OrdersScreen(role: 'expert'), ProLessonsScreen(), ProSettlementScreen(), ProProfileScreen()]
            : const [HomeScreen(), OrdersScreen(), ScheduleScreen(), MyScreen()];
        final dests = t
            ? const [
                NavigationDestination(icon: Icon(Icons.home_outlined), label: '홈'),
                NavigationDestination(icon: Icon(Icons.edit_note), label: '요청'),
                NavigationDestination(icon: Icon(Icons.event_outlined), label: '레슨'),
                NavigationDestination(icon: Icon(Icons.payments_outlined), label: '정산'),
                NavigationDestination(icon: Icon(Icons.school_outlined), label: '내 정보'),
              ]
            : const [
                NavigationDestination(icon: Icon(Icons.home_outlined), label: '홈'),
                NavigationDestination(icon: Icon(Icons.edit_note), label: '내 코멘트'),
                NavigationDestination(icon: Icon(Icons.event_outlined), label: '일정'),
                NavigationDestination(icon: Icon(Icons.person_outline), label: '마이'),
              ];
        final i = t ? _teacher : _student;
        return Scaffold(
          body: SafeArea(
            child: Column(children: [
              if (t)
                Container(
                  color: Palette.green,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 5),
                  child: Row(children: [
                    const Text('🎓 선생님 모드', style: TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w700)),
                    const Spacer(),
                    TextButton(
                      onPressed: () => auth.setTeacherMode(false),
                      child: const Text('수강생으로 전환', style: TextStyle(color: Colors.white, fontSize: 11)),
                    ),
                  ]),
                ),
              Expanded(child: IndexedStack(index: i, children: pages)),
            ]),
          ),
          bottomNavigationBar: NavigationBar(
            selectedIndex: i,
            destinations: dests,
            onDestinationSelected: (v) => setState(() => t ? _teacher = v : _student = v),
          ),
        );
      },
    );
  }
}
