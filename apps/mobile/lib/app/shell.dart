import 'package:material_ui/material_ui.dart';

import '../core/auth/auth_state.dart';
import '../features/chat/chat_screen.dart';
import '../features/home/home_screen.dart';
import '../features/market/market_screen.dart';
import '../features/my/my_screen.dart';
import '../features/orders/orders_screen.dart';
import '../features/pro/pro_profile_screen.dart';
import '../features/pro/pro_screens.dart';

/// 하단 메뉴(앱 v14). 수강생: 홈 · 내 수업 · 악보마켓 · 채팅 · 마이 / 선생님 모드: 홈 · 요청 · 레슨 · 채팅 · 내 정보(정산은 홈 카드).
/// 대회 일정 탭은 크롤링을 멈춰서(2026-12-12 회의) 뺐다.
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
    NavigationDestination(icon: Icon(Icons.library_music_outlined), selectedIcon: Icon(Icons.library_music), label: '내 수업'),
    NavigationDestination(icon: Icon(Icons.storefront_outlined), selectedIcon: Icon(Icons.storefront), label: '악보마켓'),
    NavigationDestination(icon: Icon(Icons.chat_bubble_outline), selectedIcon: Icon(Icons.chat_bubble), label: '채팅'),
    NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: '마이'),
  ];
  static const teacherTabs = [
    NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: '홈'),
    NavigationDestination(icon: Icon(Icons.inbox_outlined), selectedIcon: Icon(Icons.inbox), label: '요청'),
    NavigationDestination(icon: Icon(Icons.event_outlined), selectedIcon: Icon(Icons.event), label: '레슨'),
    NavigationDestination(icon: Icon(Icons.chat_bubble_outline), selectedIcon: Icon(Icons.chat_bubble), label: '채팅'),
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
                  children: const [ProHomeScreen(), ProRequestsScreen(), ProLessonsScreen(), ChatListScreen(), ProProfileScreen()],
                )
              : IndexedStack(
                  key: ValueKey('s-${auth.user?.id}'),
                  index: i,
                  children: const [HomeScreen(), MyOrdersScreen(), MarketScreen(), ChatListScreen(), MyScreen()],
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
