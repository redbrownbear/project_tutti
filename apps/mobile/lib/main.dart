import 'package:material_ui/material_ui.dart';

import 'app/nav.dart';
import 'app/shell.dart';
import 'app/theme.dart';
import 'core/auth/auth_state.dart';
import 'core/auth/firebase_boot.dart';
import 'core/i18n/i18n.dart';
import 'core/push/push.dart';
import 'core/state/prefs.dart';
import 'features/intro/intro_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // 화면 문구 언어(i18n/strings.csv) — 첫 화면을 그리기 전에 정한다
  await i18n.load();
  // Firebase 설정 파일이 없어도 앱은 켜진다(로그인 · 알림만 꺼짐)
  await FirebaseBoot.init();
  auth.beforeLogout = Push.disable;
  auth.start();
  Push.onOpen = (link) => openLink(link);
  Push.onForeground = (title, body, link) {
    messengerKey.currentState?.showSnackBar(SnackBar(
      content: Text(body == null ? title : '$title\n$body'),
      action: link == null ? null : SnackBarAction(label: tr('common.view'), onPressed: () => openLink(link)),
    ));
  };
  final introSeen = await LocalFlags.introSeen();
  runApp(LessonLinkApp(showIntro: !introSeen));
  // 알림을 눌러 앱을 연 경우 화면 이동이 되도록 첫 화면이 그려진 뒤에 듣는다
  WidgetsBinding.instance.addPostFrameCallback((_) => Push.listen());
  // 이미 로그인돼 있으면 기기 알림 토큰을 서버에 다시 알린다(권한을 이미 받은 경우만, 묻지 않음)
  auth.whenReady().then((_) {
    if (auth.loggedIn) Push.refreshSilently();
  });
}

class LessonLinkApp extends StatefulWidget {
  const LessonLinkApp({super.key, this.showIntro = false});
  final bool showIntro;

  @override
  State<LessonLinkApp> createState() => _LessonLinkAppState();
}

class _LessonLinkAppState extends State<LessonLinkApp> {
  late bool _intro = widget.showIntro;

  @override
  Widget build(BuildContext context) {
    // 언어를 바꾸면 앱 전체를 새 언어로 처음부터 다시 그린다(const 위젯까지 확실히 바뀌게)
    return ListenableBuilder(
      listenable: i18n,
      builder: (context, _) => MaterialApp(
        key: ValueKey('lang-${i18n.lang}'),
        title: tr('app.name'),
        debugShowCheckedModeBanner: false,
        theme: buildTheme(),
        navigatorKey: navKey,
        scaffoldMessengerKey: messengerKey,
        home: _intro ? IntroScreen(onDone: () => setState(() => _intro = false)) : const Shell(),
      ),
    );
  }
}
