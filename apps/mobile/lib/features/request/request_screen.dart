import 'package:material_ui/material_ui.dart';

import '../../app/routes.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/api/api_client.dart';
import '../../core/ui/widgets.dart';

/// 연주 코멘트 신청(시안 s-request) — 연주 영상/녹음 + 악보 + 질문 → 주문 만들기 → 결제.
/// 파일은 결제 후 주문에 제출한다(서버 순서: 주문 → 결제 → 자료 대기 → 제출).
class RequestScreen extends StatefulWidget {
  const RequestScreen({super.key});

  @override
  State<RequestScreen> createState() => _RequestScreenState();
}

class _RequestScreenState extends State<RequestScreen> {
  final _question = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _question.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final args = ModalRoute.of(context)!.settings.arguments as Map;
    final expert = args['expert'] as Json;
    final service = args['service'] as Json;
    final price = service['priceKrw'] as num? ?? 0;
    return Scaffold(
      appBar: AppBar(title: const Text('연주 코멘트 신청')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
        const Headline('연주 영상과 악보를\n올려 주세요',
            lead: '실시간 수업이 아니에요. 선생님이 연주를 끝까지 보고 악보에 직접 써 드려요. 영상이 없으면 녹음만 올려도 돼요.'),
        SoftBox(child: Text('${expert['displayName'] ?? ''} 선생님 · ${service['title']}')),
        const SectionTitle('1. 연주 영상 또는 녹음'),
        const SoftBox(
          color: Palette.paper,
          child: Text('· 소리가 깨끗하게 (전문 마이크 녹음 추천)\n· 팔 · 어깨 · 다리까지 다 보이게\n· 녹음만 올리면 소리 위주로만 볼 수 있어요'),
        ),
        _slot('🎬', '영상 · 녹음 고르기'),
        const SectionTitle('2. 악보'),
        _slot('📄', 'PDF나 사진 고르기'),
        const SectionTitle('3. 선생님께 질문', trailing: '선택'),
        TextField(
          controller: _question,
          maxLines: 3,
          maxLength: 1000,
          decoration: const InputDecoration(hintText: '어느 마디 · 어떤 부분이 궁금한지 구체적으로 적어 주세요'),
        ),
        SoftBox(
          child: Column(children: [
            _row('연주 코멘트 · 곡당', won(price)),
            _row('도착', '5일 안에 · 늦으면 전액 환불'),
          ]),
        ),
        const SizedBox(height: 18),
        FilledButton(
          onPressed: _busy ? null : () => _order(service),
          child: Text('${won(price)} 결제하고 신청하기'),
        ),
        const Padding(
          padding: EdgeInsets.only(top: 10),
          child: Text('결제가 끝나면 주문 화면에서 영상과 악보를 올려요.', style: TextStyle(fontSize: 12, color: Palette.mute)),
        ),
      ]),
    );
  }

  Widget _slot(String icon, String label) => LineCard(
        onTap: () => runAction(context, () async => Api.pickAndUpload()),
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          Text('$icon  ＋ $label', style: const TextStyle(color: Palette.mute)),
        ]),
      );

  Widget _row(String k, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(children: [Text(k), const Spacer(), Text(v, style: const TextStyle(color: Palette.ink, fontWeight: FontWeight.w700))]),
      );

  Future<void> _order(Json service) async {
    setState(() => _busy = true);
    await runAction(context, () async {
      final res = await Api.createOrder('${service['id']}');
      final orderId = '${(res['order'] as Json)['id']}';
      if (!mounted) return;
      Navigator.pushReplacementNamed(context, Routes.order, arguments: orderId);
    });
    if (mounted) setState(() => _busy = false);
  }
}
