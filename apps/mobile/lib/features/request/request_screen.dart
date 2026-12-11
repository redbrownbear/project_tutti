import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import 'submit_screen.dart';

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
    final name = (expert['displayName'] as String?) ?? '선생님';
    final s = service;
    return Scaffold(
      appBar: AppBar(title: Text(repeatOfOrderId == null ? '연주 코멘트 신청' : '같은 곡 다시 신청')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 40), children: [
        Row(children: [
          Avatar(name: name, url: expert['photoUrl'] as String?, size: 48, radius: Radii.card),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('$name 선생님', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
              Text('${s['title']} · ${(s['category'] as Map?)?['name'] ?? ''}', style: const TextStyle(fontSize: 12.5, color: Palette.mute)),
            ]),
          ),
        ]),
        const SectionHeader('이렇게 찍어 주세요'),
        const _Guide(['악기와 손, 얼굴이 함께 보이게 가로로 찍어요', '한 영상에는 한 곡만 담아 주세요. 다른 곡이 섞이면 선생님이 다시 올려 달라고 할 수 있어요.', '소리가 잘 들리게 조용한 곳에서 찍어요']),
        const SectionHeader('진행 순서'),
        const _Guide(['연주 영상(또는 녹음, 유튜브 링크) · 악보를 올려요', '금액을 확인하고 결제해요. 선생님에게는 결제한 뒤에 전달돼요', '선생님이 수락하고 코멘트를 써요. 기한 안에 수락하지 않으면 자동으로 전액 환불돼요', '받은 코멘트를 보고 확정해요']),
        if (pieceTitle != null) SoftBox(color: Palette.orangeTint, child: Text('같은 곡 다시 신청 · $pieceTitle\n할인이 있으면 결제 금액에 반영돼요.')),
        const SectionHeader('결제 금액'),
        KeyValues([
          ('상품', '${s['title']}'),
          ('올리는 자료', mediaType[s['mediaType']] ?? '${s['mediaType']}'),
          ('기본 금액', won(s['priceKrw'] as num?)),
        ]),
        if (_lengthNote(expert, s) case final n?) Note(n),
        if ((s['description'] as String?)?.isNotEmpty ?? false) Note('${s['description']}'),
        const Note('실시간 수업이 아니에요. 결제 전에는 언제든 취소할 수 있어요.'),
      ]),
      bottomNavigationBar: BottomCta(
        child: BusyButton('다음: 자료 올리기', onPressed: () async {
          final r = await Api.createOrder('${s['id']}', repeatOfOrderId: repeatOfOrderId);
          final order = (r['order'] as Map).cast<String, dynamic>();
          if (context.mounted) {
            Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => SubmitScreen(orderId: '${order['id']}')));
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
  return '$inc분까지 기본 금액이고, 넘으면 1분마다 ${won(per)}이 더해져요(시작한 분은 1분으로 세요). 올린 길이로 금액이 정해져요.';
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
