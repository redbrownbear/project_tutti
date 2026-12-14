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
import '../../core/i18n/i18n.dart';

/// 마이 — 내 미니 프로필 · 선생님 배너(가입 / 심사 중 / 선생님 모드) · 내 활동 · 설정.
class MyScreen extends StatelessWidget {
  const MyScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('nav.my')), centerTitle: false),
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
                    Text(tr('app.my.001'), style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                    Note(tr('app.my.002')),
                    const SizedBox(height: 14),
                    FilledButton(onPressed: () => push(context, const LoginScreen()), child: Text(tr('app.my.003'))),
                  ]),
                )
              else ...[
                Row(children: [
                  Avatar(name: u.name, size: 54),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(u.name.isEmpty ? tr('my.my_account') : tr('header.user_name', {'name': u.name}), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                      if (u.email != null) Text(u.email!, style: const TextStyle(fontSize: 12.5, color: Palette.mute)),
                    ]),
                  ),
                  TextButton(onPressed: () => push(context, const ProfileScreen()), child: Text(tr('nav.pro_me'))),
                ]),
                const SizedBox(height: 16),
                _teacherBanner(context),
              ],
              SectionHeader(tr('app.my.004')),
              _item(context, Icons.receipt_long_outlined, tr('my.menu.payments'), const PaymentsScreen(), login: true),
              _item(context, Icons.favorite_border, tr('teacher.faved'), const FavoritesScreen(), login: true),
              _item(context, Icons.menu_book_outlined, tr('app.my.005'), const PurchasedNotesScreen(), login: true),
              _item(context, Icons.folder_open_outlined, tr('my.menu.files'), const FilesScreen(), login: true),
              _item(context, Icons.notifications_none, tr('app.my.006'), const NotificationsScreen(), login: true),
              _item(context, Icons.card_giftcard_outlined, tr('my.invite_title'), const InviteScreen(), login: true),
              SectionHeader(tr('my.menu.settings')),
              _item(context, Icons.settings_outlined, tr('app.my.007'), const SettingsScreen()),
              const LanguageTile(),
              _item(context, Icons.help_outline, tr('footer.support'), const HelpScreen()),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.lightbulb_outline),
                title: Text(tr('my.tour')),
                onTap: () => showTutorial(context, 'student'),
              ),
              if (auth.loggedIn)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.tune),
                  title: Text(tr('my.reonb')),
                  onTap: () async {
                    final me = ((await Api.myProfile().catchError((_) => <String, dynamic>{}))['profile'] as Map?)?.cast<String, dynamic>();
                    if (!context.mounted) return;
                    if (await showOnboarding(context, me) != null && context.mounted) toast(context, tr('my.reonb_saved'));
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
        ? (tr('header.teacher_mode'), tr('app.my.008'), tr('join.to_teacher_mode'))
        : st != null
            ? (tr('app.my.009', {'st': expertStatus[st]?.$1 ?? st}), '${auth.expert?['reviewNote'] ?? tr('my.reviewing')}', tr('my.view_apply'))
            : (tr('my.teach_q'), tr('my.teach_sub'), tr('my.join_teacher'));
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
