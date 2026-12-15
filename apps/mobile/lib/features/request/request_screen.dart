import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../pay/pay_screens.dart';
import 'submit_screen.dart';
import '../../core/i18n/i18n.dart';

/// 연주 코멘트 신청 — 상품 확인 → 주문 만들기(결제 대기) → 자료 올리기(길이로 금액) → 결제.
/// 서버 흐름: 주문(pending_payment) → 결제 전 제출(금액 다시 계산) → 결제 확인(바로 submitted).
/// 2026-12-10 회의: 영상 길이로 금액을 정하고, 선생님에게는 결제 뒤에 넘어간다.
class RequestScreen extends StatelessWidget {
  const RequestScreen({super.key, required this.expert, required this.service, this.repeatOfOrderId, this.pieceTitle});

  final Json expert;
  final Json service;

  /// 같은 곡 다시 신청(v12) — 할인 여부와 금액은 서버가 정한다
  final String? repeatOfOrderId;
  final String? pieceTitle;

  @override
  Widget build(BuildContext context) {
    final name = (expert['displayName'] as String?) ?? tr('common.teacher');
    final s = service;
    return Scaffold(
      appBar: AppBar(title: Text(repeatOfOrderId == null ? tr('app.request.001') : tr('request.repeat'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 40), children: [
        Row(children: [
          Avatar(name: name, url: expert['photoUrl'] as String?, size: 48, radius: Radii.card),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('common.teacher_name', {'name': name}), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
              Text('${s['title']} · ${trData((s['category'] as Map?)?['name'])}', style: const TextStyle(fontSize: 12.5, color: Palette.mute)),
            ]),
          ),
        ]),
        SectionHeader(tr('app.request.002')),
        _Guide([tr('app.request.003'), tr('app.request.004'), tr('app.request.005')]),
        SectionHeader(tr('request.order')),
        _Guide([tr('app.request.006'), tr('request.step_pay'), tr('request.step_accept'), tr('app.request.007')]),
        if (pieceTitle != null) SoftBox(color: Palette.orangeTint, child: Text(tr('app.request.008', {'pieceTitle': pieceTitle}))),
        SectionHeader(tr('request.pay_amount')),
        KeyValues([
          (tr('request.product'), '${s['title']}'),
          (tr('request.upload_kind'), mediaType[s['mediaType']] ?? '${s['mediaType']}'),
          (tr('request.base_amount'), won(s['priceKrw'] as num?)),
        ]),
        if (_lengthNote(expert, s) case final n?) Note(n),
        if ((s['description'] as String?)?.isNotEmpty ?? false) Note('${s['description']}'),
        Note(tr('app.request.009')),
      ]),
      bottomNavigationBar: BottomCta(
        child: BusyButton(tr('app.request.010'), onPressed: () async {
          final r = await Api.createOrder('${s['id']}', repeatOfOrderId: repeatOfOrderId);
          final order = (r['order'] as Map).cast<String, dynamic>();
          // 영상 없이 먼저 결제하는 주문이면 바로 결제(올리기는 결제 뒤 주문 화면에서)
          final payFirst = (order['service'] as Map?)?['payBeforeUpload'] == true;
          if (context.mounted) {
            Navigator.of(context).pushReplacement(MaterialPageRoute(
                builder: (_) => payFirst ? PayScreen(orderId: '${order['id']}') : SubmitScreen(orderId: '${order['id']}')));
          }
        }),
      ),
    );
  }
}

/// 영상 길이 가격 안내(정책값이 있을 때만)
String? _lengthNote(Json expert, Json service) {
  final p = (expert['policies'] as Map?) ?? const {};
  final inc = p['crit_included_minutes'];
  final per = service['perMinuteKrw'];
  if (inc is! num || per is! num) return null;
  return tr('app.request.011', {'inc': inc, 'per': won(per)});
}

class _Guide extends StatelessWidget {
  const _Guide(this.items);
  final List<String> items;

  @override
  Widget build(BuildContext context) => Column(children: [
        for (var i = 0; i < items.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${i + 1}', style: const TextStyle(fontSize: 13, color: Palette.orangeDark, fontWeight: FontWeight.w700)),
              const SizedBox(width: 10),
              Expanded(child: Text(items[i], style: const TextStyle(fontSize: 13.5, height: 1.5))),
            ]),
          ),
      ]);
}
