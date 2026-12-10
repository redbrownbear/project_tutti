import 'package:material_ui/material_ui.dart';

import 'app/nav.dart';
import 'app/shell.dart';
import 'app/theme.dart';
import 'core/auth/auth_state.dart';
import 'core/auth/firebase_boot.dart';
import 'core/push/push.dart';
import 'core/state/prefs.dart';
import 'features/intro/intro_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Firebase 설정 파일이 없어도 앱은 켜진다(로그인 · 알림만 꺼짐)
  await FirebaseBoot.init();
  auth.beforeLogout = Push.disable;
  auth.start();
  Push.onOpen = (link) => openLink(link);
  Push.onForeground = (title, body, link) {
    messengerKey.currentState?.showSnackBar(SnackBar(
      content: Text(body == null ? title : '$title\n$body'),
      action: link == null ? null : SnackBarAction(label: '보기', onPressed: () => openLink(link)),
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
    return MaterialApp(
      title: '레슨링크',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      navigatorKey: navKey,
      scaffoldMessengerKey: messengerKey,
      home: _intro ? IntroScreen(onDone: () => setState(() => _intro = false)) : const Shell(),
    );
  }
}
