import 'package:material_ui/material_ui.dart';

import '../core/auth/auth_state.dart';
import '../core/i18n/i18n.dart';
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

  static List<NavigationDestination> get studentTabs => [
        NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: tr('nav.home')),
        NavigationDestination(icon: const Icon(Icons.library_music_outlined), selectedIcon: const Icon(Icons.library_music), label: tr('nav.my_lessons')),
        NavigationDestination(icon: const Icon(Icons.storefront_outlined), selectedIcon: const Icon(Icons.storefront), label: tr('nav.market')),
        NavigationDestination(icon: const Icon(Icons.chat_bubble_outline), selectedIcon: const Icon(Icons.chat_bubble), label: tr('nav.chat')),
        NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: tr('nav.my')),
      ];
  static List<NavigationDestination> get teacherTabs => [
        NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: tr('nav.home')),
        NavigationDestination(icon: const Icon(Icons.inbox_outlined), selectedIcon: const Icon(Icons.inbox), label: tr('nav.pro_requests')),
        NavigationDestination(icon: const Icon(Icons.event_outlined), selectedIcon: const Icon(Icons.event), label: tr('nav.pro_lesson_tab')),
        NavigationDestination(icon: const Icon(Icons.chat_bubble_outline), selectedIcon: const Icon(Icons.chat_bubble), label: tr('nav.chat')),
        NavigationDestination(icon: const Icon(Icons.badge_outlined), selectedIcon: const Icon(Icons.badge), label: tr('nav.pro_me')),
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
