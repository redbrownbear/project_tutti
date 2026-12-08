import 'package:material_ui/material_ui.dart';

import '../../app/routes.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/api/api_client.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/widgets.dart';

/// 마이(시안 s-my) — 로그인 · 선생님 가입/모드 전환 · 설정.
class MyScreen extends StatelessWidget {
  const MyScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: auth,
      builder: (context, _) {
        final u = auth.user;
        return ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 28), children: [
          const Headline('마이'),
          if (u == null) ...[
            const SoftBox(child: Text('로그인하면 신청 내역과 코멘트를 볼 수 있어요.')),
            const SizedBox(height: 12),
            _LoginImageButton(
              asset: 'assets/login/kakao_login.png',
              color: const Color(0xFFFEE500),
              label: '카카오 로그인',
              onTap: () => _login(context, Api.loginKakao),
            ),
            const SizedBox(height: 8),
            _LoginImageButton(
              asset: 'assets/login/naver_login.png',
              color: const Color(0xFF03A94D),
              label: '네이버 로그인',
              onTap: () => _login(context, Api.loginNaver),
            ),
          ] else ...[
            SoftBox(child: Text('${u.displayName ?? u.email ?? '회원'}님')),
            const SectionTitle('선생님'),
            if (u.isExpert)
              FilledButton(onPressed: () => auth.setTeacherMode(true), child: const Text('선생님 모드로 전환'))
            else
              OutlinedButton(onPressed: () => Navigator.pushNamed(context, Routes.join), child: const Text('선생님으로 가입하기')),
          ],
          const SectionTitle('도움'),
          _item(context, '찜한 선생님', () => runAction(context, () async => Api.favorites())),
          _item(context, '고객센터', () => toast(context, '고객센터는 준비 중이에요.')),
          if (u != null) _item(context, '로그아웃', () => auth.setUser(null)),
        ]);
      },
    );
  }

  Widget _item(BuildContext context, String label, VoidCallback tap) =>
      ListTile(contentPadding: EdgeInsets.zero, title: Text(label), trailing: const Icon(Icons.chevron_right), onTap: tap);

  Future<void> _login(BuildContext context, Future<Json> Function() provider) => runAction(context, () async {
        await provider(); // 카카오/네이버 → 서버가 Firebase 커스텀 토큰 발급 → Firebase 로그인
        final me = await Api.me();
        auth.setUser(AuthUser.fromJson(me));
      });
}

/// 카카오 · 네이버 공식 로그인 버튼 이미지. 가로가 넓으면 같은 바탕색으로 채우고, 좁으면 가운데(로고 · 글자)를 남기고 양끝을 자른다.
class _LoginImageButton extends StatelessWidget {
  const _LoginImageButton({required this.asset, required this.color, required this.label, required this.onTap});

  final String asset;
  final Color color;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      child: Material(
        color: color,
        borderRadius: BorderRadius.circular(8),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            height: 48,
            width: double.infinity,
            child: Image.asset(asset, height: 48, fit: BoxFit.fitHeight, alignment: Alignment.center),
          ),
        ),
      ),
    );
  }
}

/// 선생님 가입(시안 s-join) — 프로필 작성 → 심사 신청. POST /experts/profile → /submit.
class JoinScreen extends StatefulWidget {
  const JoinScreen({super.key});

  @override
  State<JoinScreen> createState() => _JoinScreenState();
}

class _JoinScreenState extends State<JoinScreen> {
  final _name = TextEditingController();
  final _headline = TextEditingController();
  final _bio = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _headline.dispose();
    _bio.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('선생님 가입')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
        const Headline('선생님으로 함께해요', lead: '프로필을 쓰고 심사를 신청하면, 승인 뒤 코멘트 요청을 받을 수 있어요.'),
        const SectionTitle('프로필'),
        TextField(controller: _name, maxLength: 30, decoration: const InputDecoration(labelText: '활동 이름')),
        const SizedBox(height: 8),
        TextField(controller: _headline, maxLength: 100, decoration: const InputDecoration(labelText: '한 줄 소개 (예: 피아니스트 · 음대 출강)')),
        const SizedBox(height: 8),
        TextField(controller: _bio, maxLines: 5, maxLength: 2000, decoration: const InputDecoration(labelText: '선생님 한마디')),
        const SectionTitle('인증 서류', trailing: '학력 · 재직 · 입상'),
        LineCard(
          onTap: () => toast(context, '서류 올리기는 준비 중이에요.'),
          child: const Center(child: Text('📎  ＋ 서류 올리기', style: TextStyle(color: Palette.mute))),
        ),
        const SizedBox(height: 18),
        FilledButton(onPressed: _busy ? null : _submit, child: const Text('심사 신청하기')),
      ]),
    );
  }

  Future<void> _submit() async {
    if (_name.text.trim().isEmpty) {
      toast(context, '활동 이름을 적어 주세요.');
      return;
    }
    setState(() => _busy = true);
    await runAction(context, () async {
      final body = <String, dynamic>{
        'displayName': _name.text.trim(),
        if (_headline.text.trim().isNotEmpty) 'headline': _headline.text.trim(),
        if (_bio.text.trim().isNotEmpty) 'bio': _bio.text.trim(),
      };
      try {
        await Api.createExpertProfile(body);
      } on ApiException catch (e) {
        if (e.status != 409) rethrow;
        await Api.updateExpertProfile(body); // 이미 만든 프로필이면 고쳐서 다시 낸다
      }
      await Api.submitExpertProfile();
      if (!mounted) return;
      toast(context, '심사를 신청했어요. 결과는 알림으로 알려 드려요.');
      Navigator.pop(context);
    });
    if (mounted) setState(() => _busy = false);
  }
}
