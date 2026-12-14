import 'package:material_ui/material_ui.dart';

import '../../core/api/api.dart';
import '../onboarding/onboarding.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/auth/auth_state.dart';
import '../../core/i18n/language_tile.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../login/login_screen.dart';
import '../notes/note_screen.dart';
import 'invite_screen.dart';
import 'join_screen.dart';
import 'my_sub_screens.dart';

/// 마이 — 내 미니 프로필 · 선생님 배너(가입 / 심사 중 / 선생님 모드) · 내 활동 · 설정.
class MyScreen extends StatelessWidget {
  const MyScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('마이'), centerTitle: false),
      body: ListenableBuilder(
        listenable: auth,
        builder: (context, _) {
          final u = auth.user;
          return RefreshIndicator(
            onRefresh: auth.refresh,
            child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              if (u == null)
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(color: Palette.soft, borderRadius: BorderRadius.circular(Radii.card)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    const Text('로그인하고 코멘트를 받아 보세요', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                    const Note('카카오 · 네이버로 바로 시작해요.'),
                    const SizedBox(height: 14),
                    FilledButton(onPressed: () => push(context, const LoginScreen()), child: const Text('로그인 · 가입')),
                  ]),
                )
              else ...[
                Row(children: [
                  Avatar(name: u.name, size: 54),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(u.name.isEmpty ? '내 계정' : '${u.name} 님', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                      if (u.email != null) Text(u.email!, style: const TextStyle(fontSize: 12.5, color: Palette.mute)),
                    ]),
                  ),
                  TextButton(onPressed: () => push(context, const ProfileScreen()), child: const Text('내 정보')),
                ]),
                const SizedBox(height: 16),
                _teacherBanner(context),
              ],
              const SectionHeader('내 활동'),
              _item(context, Icons.receipt_long_outlined, '결제 내역', const PaymentsScreen(), login: true),
              _item(context, Icons.favorite_border, '찜한 선생님', const FavoritesScreen(), login: true),
              _item(context, Icons.menu_book_outlined, '구매한 코멘트 노트', const PurchasedNotesScreen(), login: true),
              _item(context, Icons.folder_open_outlined, '내 파일 관리', const FilesScreen(), login: true),
              _item(context, Icons.notifications_none, '알림', const NotificationsScreen(), login: true),
              _item(context, Icons.card_giftcard_outlined, '친구 초대 · 추천 보상', const InviteScreen(), login: true),
              const SectionHeader('설정'),
              _item(context, Icons.settings_outlined, '설정 · 알림 받기', const SettingsScreen()),
              const LanguageTile(),
              _item(context, Icons.help_outline, '고객센터', const HelpScreen()),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.lightbulb_outline),
                title: const Text('이용 안내 다시 보기'),
                onTap: () => showTutorial(context, 'student'),
              ),
              if (auth.loggedIn)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.tune),
                  title: const Text('관심 조건 다시 고르기'),
                  onTap: () async {
                    final me = ((await Api.myProfile().catchError((_) => <String, dynamic>{}))['profile'] as Map?)?.cast<String, dynamic>();
                    if (!context.mounted) return;
                    if (await showOnboarding(context, me) != null && context.mounted) toast(context, '관심 조건을 저장했어요');
                  },
                ),
            ]),
          );
        },
      ),
    );
  }

  Widget _teacherBanner(BuildContext context) {
    final st = auth.expertStatus;
    final (title, body, action) = auth.isTeacher
        ? ('선생님 모드', '받은 요청 · 레슨 · 정산을 관리해요.', '선생님 모드로')
        : st != null
            ? ('선생님 신청: ${expertStatus[st]?.$1 ?? st}', '${auth.expert?['reviewNote'] ?? '운영팀이 확인하고 있어요.'}', '신청 내용 보기')
            : ('가르치는 분이신가요?', '선생님으로 가입하고 코멘트로 수익을 만들 수 있어요.', '선생님 가입하기');
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(border: Border.all(color: Palette.line), borderRadius: BorderRadius.circular(Radii.card)),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700)),
            Note(body, top: 3),
          ]),
        ),
        const SizedBox(width: 8),
        OutlinedButton(
          style: OutlinedButton.styleFrom(minimumSize: const Size(0, 38), padding: const EdgeInsets.symmetric(horizontal: 12)),
          onPressed: () => auth.isTeacher ? auth.setTeacherMode(true) : push(context, const JoinScreen()),
          child: Text(action, style: const TextStyle(fontSize: 12.5)),
        ),
      ]),
    );
  }

  Widget _item(BuildContext context, IconData icon, String label, Widget screen, {bool login = false}) => ListTile(
        contentPadding: EdgeInsets.zero,
        leading: Icon(icon, color: Palette.ink, size: 21),
        title: Text(label, style: const TextStyle(fontSize: 14.5)),
        trailing: const Icon(Icons.chevron_right, color: Palette.mute),
        onTap: () => push(context, login && !auth.loggedIn ? const LoginScreen() : screen),
      );
}
