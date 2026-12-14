import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/auth/firebase_boot.dart';
import '../../core/auth/oauth.dart';
import '../../core/config/app_config.dart';
import '../../core/pay/toss_pay.dart' show openExternalScheme;
import '../../core/push/push.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/widgets.dart';
import '../../core/i18n/i18n.dart';

/// 로그인 — 카카오 · 네이버 간편로그인(웹과 같은 서버 코드 흐름). 처음이면 가입, 이미 회원이면 로그인.
/// 로그인에 성공하면 이 화면을 닫는다(true). 승인된 선생님은 선생님 화면부터.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  int _logoTaps = 0;

  Future<void> _social(String provider) async {
    if (!FirebaseBoot.ready) throw ApiException(0, 'no_firebase', FirebaseBoot.message);
    final providers = await Api.authProviders();
    final clientId = (providers[provider] as Map?)?['clientId'] as String?;
    if (clientId == null) throw ApiException(0, 'not_ready', tr('app.login.001', {'provider': OAuth.names[provider]}));
    final reprompt = await LocalFlags.reprompt();
    if (!mounted) return;
    final body = await Navigator.of(context).push<Map<String, String>>(MaterialPageRoute(
      fullscreenDialog: true,
      builder: (_) => OAuthWebViewScreen(provider: provider, clientId: clientId, reprompt: reprompt),
    ));
    if (body == null) return;
    final r = await Api.socialLogin(provider, body);
    await auth.signInWithCustomToken('${r['customToken']}', isNew: r['isNew'] == true);
    await LocalFlags.setReprompt(false);
    await _afterLogin(provider: provider, isNew: r['isNew'] == true, rejoin: reprompt);
  }

  Future<void> _afterLogin({String? provider, bool isNew = false, bool rejoin = false}) async {
    Push.refreshSilently();
    if (!mounted) return;
    if (isNew && provider != null) {
      final keep = await showJoinNotice(context, provider: provider, rejoin: rejoin);
      if (!keep) return;
    }
    auth.landAfterLogin();
    if (mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(26, 20, 26, 30), children: [
          GestureDetector(
            // 심사 · 테스트 계정 로그인은 숨겨 둔다(웹 /login/test와 같음): 로고를 7번 누르면 열린다
            onTap: () {
              if (++_logoTaps >= 7) {
                _logoTaps = 0;
                Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const TestLoginScreen())).then((ok) {
                  if (ok == true && context.mounted) Navigator.of(context).pop(true);
                });
              }
            },
            child: const Align(alignment: Alignment.centerLeft, child: LogoMark(height: 40)),
          ),
          const SizedBox(height: 22),
          const Text('Sign in', style: TextStyle(fontSize: 12, letterSpacing: 1.4, color: Palette.orangeDark, fontWeight: FontWeight.w600)),
          const SizedBox(height: 6),
          Text(tr('app.login.002'), style: TextStyle(fontSize: 26, fontWeight: FontWeight.w700, height: 1.35)),
          const SizedBox(height: 36),
          if (!FirebaseBoot.ready) SoftBox(margin: const EdgeInsets.only(bottom: 14), child: Text(FirebaseBoot.message)),
          _SocialButton(
            label: tr('app.login.003'),
            bg: Palette.kakao,
            fg: const Color(0xFF191919),
            asset: 'assets/login/kakao_login.png',
            onPressed: () => _social('kakao'),
          ),
          const SizedBox(height: 10),
          _SocialButton(
            label: tr('app.login.004'),
            bg: Palette.naver,
            fg: Colors.white,
            asset: 'assets/login/naver_login.png',
            onPressed: () => _social('naver'),
          ),
          const SizedBox(height: 18),
          Text(tr('app.login.005'),
              style: TextStyle(fontSize: 12.5, height: 1.6, color: Palette.mute)),
          const SizedBox(height: 10),
          Wrap(children: [
            Text(tr('app.login.006'), style: TextStyle(fontSize: 12, color: Palette.mute)),
            _link(tr('app.login.007'), '/terms'),
            const Text(' · ', style: TextStyle(fontSize: 12, color: Palette.mute)),
            _link(tr('footer.privacy'), '/privacy'),
            Text(tr('app.login.008'), style: TextStyle(fontSize: 12, color: Palette.mute)),
          ]),
          const SizedBox(height: 28),
          Center(child: TextButton(onPressed: () => Navigator.pop(context, false), style: TextButton.styleFrom(foregroundColor: Palette.sub), child: Text(tr('login.browse_first')))),
        ]),
      ),
    );
  }

  Widget _link(String text, String path) => GestureDetector(
        onTap: () => launchUrl(Uri.parse('${AppConfig.webOrigin}$path'), mode: LaunchMode.inAppBrowserView),
        child: Text(text, style: const TextStyle(fontSize: 12, color: Palette.sub, decoration: TextDecoration.underline)),
      );
}

class _SocialButton extends StatelessWidget {
  const _SocialButton({required this.label, required this.bg, required this.fg, required this.asset, required this.onPressed});
  final String label;
  final Color bg;
  final Color fg;
  final String asset;
  final Future<void> Function() onPressed;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      child: _Busy(
        onPressed: onPressed,
        builder: (busy, tap) => Material(
          color: bg,
          borderRadius: BorderRadius.circular(Radii.control),
          child: InkWell(
            borderRadius: BorderRadius.circular(Radii.control),
            onTap: tap,
            child: SizedBox(
              height: 52,
              child: busy
                  ? Center(child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: fg)))
                  : Center(
                      // 공식 로그인 버튼 이미지(design/login-buttons). 못 읽으면 글자로
                      child: Image.asset(asset,
                          height: 46,
                          fit: BoxFit.contain,
                          errorBuilder: (_, _, _) => Text(label, style: TextStyle(color: fg, fontSize: 15, fontWeight: FontWeight.w600))),
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Busy extends StatefulWidget {
  const _Busy({required this.onPressed, required this.builder});
  final Future<void> Function() onPressed;
  final Widget Function(bool busy, VoidCallback? tap) builder;

  @override
  State<_Busy> createState() => _BusyState();
}

class _BusyState extends State<_Busy> {
  bool _busy = false;

  @override
  Widget build(BuildContext context) => widget.builder(_busy, _busy
      ? null
      : () async {
          setState(() => _busy = true);
          await runAction(context, widget.onPressed);
          if (mounted) setState(() => _busy = false);
        });
}

/// 회사 로그인 화면을 웹뷰로 열고, 웹 주소(`/oauth/<회사>`)로 돌아오는 순간 가로채 서버에 보낼 값을 돌려준다.
class OAuthWebViewScreen extends StatefulWidget {
  const OAuthWebViewScreen({super.key, required this.provider, required this.clientId, this.reprompt = false});
  final String provider;
  final String clientId;
  final bool reprompt;

  @override
  State<OAuthWebViewScreen> createState() => _OAuthWebViewScreenState();
}

class _OAuthWebViewScreenState extends State<OAuthWebViewScreen> {
  final _state = OAuth.newState();
  late final WebViewController _web;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    final origin = AppConfig.webOrigin;
    _web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(NavigationDelegate(
        onPageFinished: (_) => mounted ? setState(() => _loading = false) : null,
        onNavigationRequest: (req) async {
          final uri = Uri.tryParse(req.url);
          if (uri == null) return NavigationDecision.prevent;
          if (OAuth.isCallback(uri, widget.provider, origin)) {
            final r = OAuth.readCallback(uri, provider: widget.provider, state: _state, webOrigin: origin);
            if (mounted) {
              if (r.error != null) toast(context, r.error!);
              Navigator.pop(context, r.body);
            }
            return NavigationDecision.prevent;
          }
          if (uri.scheme != 'http' && uri.scheme != 'https') {
            // 카카오톡 · 네이버 앱으로 로그인하는 링크
            await openExternalScheme(uri);
            return NavigationDecision.prevent;
          }
          return NavigationDecision.navigate;
        },
      ))
      ..loadRequest(OAuth.authorizeUrl(widget.provider, clientId: widget.clientId, webOrigin: origin, state: _state, reprompt: widget.reprompt));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('app.login.009', {'provider': OAuth.names[widget.provider]}))),
      body: Stack(children: [
        WebViewWidget(controller: _web),
        if (_loading) const LinearProgressIndicator(),
      ]),
    );
  }
}

/// 새로 가입했으면 알려 주고 고르게 한다 — 시작하기 / 가입 취소(웹 showJoinNotice와 같음). 계속 쓰면 true.
Future<bool> showJoinNotice(BuildContext context, {required String provider, required bool rejoin}) async {
  final name = OAuth.names[provider] ?? provider;
  final go = await confirmDialog(
    context,
    title: rejoin ? tr('login.rejoined_title') : tr('login.joined_title'),
    body: rejoin
        ? tr('app.login.010', {'name': name})
        : tr('app.login.011', {'name': name}),
    ok: tr('login.start'),
    cancel: tr('login.cancel_join'),
  );
  if (go || !context.mounted) return true;
  final sure = await confirmDialog(context, title: tr('login.cancel_join_q'), body: tr('login.cancel_join_body'), ok: tr('login.cancel_join'), cancel: tr('login.keep_using'), danger: true);
  if (!sure) return true;
  await Api.withdraw(null).catchError((_) => <String, dynamic>{});
  await LocalFlags.setReprompt(true);
  await auth.logout();
  if (context.mounted) toast(context, tr('login.join_cancelled'));
  return false;
}

/// 숨은 테스트 로그인 — PG 심사 등에 줄 이메일 · 비밀번호 계정용. 서버 허용 목록에 있는 이메일만 들어간다.
class TestLoginScreen extends StatefulWidget {
  const TestLoginScreen({super.key});

  @override
  State<TestLoginScreen> createState() => _TestLoginScreenState();
}

class _TestLoginScreenState extends State<TestLoginScreen> {
  final _email = TextEditingController();
  final _pw = TextEditingController();

  @override
  void dispose() {
    _email.dispose();
    _pw.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('login.test_title'))),
      body: ListView(padding: const EdgeInsets.all(24), children: [
        if (auth.loggedIn) ...[
          Text(tr('app.login.012', {'name': auth.user!.name})),
          const SizedBox(height: 12),
          BusyButton(tr('login.logout_test'), kind: BtnKind.secondary, onPressed: () async {
            await auth.logout();
            if (mounted) setState(() {});
          }),
        ] else ...[
          TextField(controller: _email, keyboardType: TextInputType.emailAddress, autofillHints: const [AutofillHints.username], decoration: InputDecoration(labelText: tr('login.test_id'))),
          const SizedBox(height: 12),
          TextField(controller: _pw, obscureText: true, autofillHints: const [AutofillHints.password], decoration: InputDecoration(labelText: tr('login.test_pw'))),
          const SizedBox(height: 18),
          BusyButton(tr('header.login'), onPressed: () async {
            await auth.signInWithEmail(_email.text.trim(), _pw.text);
            Push.refreshSilently();
            auth.landAfterLogin();
            if (context.mounted) Navigator.pop(context, true);
          }),
          Note(tr('login.test_only')),
        ],
      ]),
    );
  }
}
