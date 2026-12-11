import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/pay/toss_pay.dart';
import '../../core/ui/widgets.dart';
import '../orders/order_screen.dart';
import '../request/submit_screen.dart';

/// 결제 확인 — 서버가 정한 금액만 보여 주고, 결제창(토스페이먼츠)을 연다.
class PayScreen extends StatefulWidget {
  const PayScreen({super.key, required this.orderId});
  final String orderId;

  @override
  State<PayScreen> createState() => _PayScreenState();
}

class _PayScreenState extends State<PayScreen> {
  bool _agreeTerms = false;
  bool _agreeRefund = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('결제')),
      body: AsyncView<Json>(
        load: () async => (await Api.order(widget.orderId))['order'] as Json,
        builder: (context, o, _) {
          final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
          final kind = s['kind'];
          final lesson = (o['lesson'] as Map?)?.cast<String, dynamic>();
          if (o['status'] != 'pending_payment') {
            return EmptyState(
              title: '지금은 결제할 수 없는 주문이에요',
              body: '이미 결제했거나 취소된 주문이에요.',
              action: OutlinedButton(
                onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => OrderScreen(orderId: widget.orderId))),
                child: const Text('주문 보기'),
              ),
            );
          }
          return Column(children: [
            Expanded(
              child: ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 24), children: [
                Headline('${s['title'] ?? '주문'}', lead: '${s['expertDisplayName'] ?? ''} 선생님'),
                const SectionHeader('주문 내용'),
                KeyValues([
                  ('종류', kind == 'lesson' ? '1:1 레슨' : kind == 'note' ? '코멘트 노트' : '연주 코멘트'),
                  if (lesson != null) ('일정', '${dateText(lesson['startsAt'], withTime: true)} · ${lesson['durationMin'] ?? ''}분'),
                  if (lesson != null) ('방식', lesson['mode'] == 'offline' ? '대면${lesson['location'] != null ? ' · ${lesson['location']}' : ''}' : '온라인(앱 안 화상)'),
                  if (o['dueAt'] != null) ('도착 예정', dateText(o['dueAt'])),
                  ('주문번호', '${o['id']}'.substring(0, 8)),
                  ...lengthRows(o),
                ]),
                const Divider(height: 28),
                Row(children: [
                  const Text('결제 금액', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                  const Spacer(),
                  Text(won(o['amountKrw'] as num?), style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700)),
                ]),
                const SectionHeader('결제 수단'),
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(border: Border.all(color: Palette.ink), borderRadius: BorderRadius.circular(Radii.control)),
                  child: const Row(children: [Icon(Icons.credit_card, size: 20), SizedBox(width: 10), Text('신용 · 체크카드')]),
                ),
                const SectionHeader('환불 안내'),
                Note(
                  kind == 'lesson'
                      ? '선생님이 확정하기 전에는 언제든 취소할 수 있어요. 확정 뒤 취소 · 환불은 무료 취소 기한(서버 정책)에 따라 달라요.'
                      : kind == 'note'
                          ? '디지털 노트라 결제하면 바로 볼 수 있어서 구매 뒤 환불이 어려워요.'
                          : '자료를 올리기 전이나 선생님이 수락하기 전에는 전액 환불로 취소할 수 있어요. 선생님이 기한 안에 수락하지 않거나 마감까지 코멘트가 오지 않으면 자동으로 전액 환불돼요.',
                  top: 0,
                ),
                const SizedBox(height: 12),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _agreeTerms,
                  onChanged: (v) => setState(() => _agreeTerms = v ?? false),
                  title: const Text('(필수) 주문 내용을 확인했고 결제에 동의해요', style: TextStyle(fontSize: 13.5)),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _agreeRefund,
                  onChanged: (v) => setState(() => _agreeRefund = v ?? false),
                  title: const Text('(필수) 환불 규정을 확인했어요', style: TextStyle(fontSize: 13.5)),
                ),
              ]),
            ),
            BottomCta(
              child: BusyButton('${won(o['amountKrw'] as num?)} 결제하기', onPressed: !(_agreeTerms && _agreeRefund) ? null : () => _pay(o)),
            ),
          ]);
        },
      ),
    );
  }

  Future<void> _pay(Json o) async {
    final r = await startPayment(context, widget.orderId);
    if (!mounted || r == null) return;
    if (!r.ok) {
      toast(context, r.message);
      return;
    }
    Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => PayDoneScreen(orderId: widget.orderId)));
  }
}

/// 결제 완료
class PayDoneScreen extends StatelessWidget {
  const PayDoneScreen({super.key, required this.orderId});
  final String orderId;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(automaticallyImplyLeading: false, actions: [IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close))]),
      body: AsyncView<Json>(
        load: () async => (await Api.order(orderId))['order'] as Json,
        builder: (context, o, _) {
          final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
          final crit = s['kind'] != 'lesson' && s['kind'] != 'note';
          return ListView(padding: const EdgeInsets.fromLTRB(22, 20, 22, 30), children: [
            const Center(child: CircleAvatar(radius: 28, backgroundColor: Palette.orange, child: Icon(Icons.check, color: Colors.white, size: 30))),
            const SizedBox(height: 18),
            Center(child: Text(crit ? '결제가 끝났어요' : s['kind'] == 'lesson' ? '레슨 결제가 끝났어요' : '노트를 구매했어요',
                style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700))),
            if (crit) Center(child: Note(o['status'] == 'waiting_submission' ? '이제 연주 영상과 악보를 올려 주세요.' : '선생님에게 전달했어요. 수락하면 알림이 가요.')),
            const SizedBox(height: 22),
            KeyValues([
              ('주문번호', '${o['id']}'.substring(0, 8)),
              ('상품', '${s['title'] ?? ''}'),
              ('결제 금액', won(o['amountKrw'] as num?)),
              ('결제', dateText(o['paidAt'], withTime: true)),
              if (o['dueAt'] != null) ('도착 예정', dateText(o['dueAt'])),
            ]),
            const SizedBox(height: 26),
            if (crit && o['status'] == 'waiting_submission')
              FilledButton(
                onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => SubmitScreen(orderId: orderId))),
                child: const Text('자료 올리기'),
              ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => OrderScreen(orderId: orderId))),
              child: const Text('신청 내용 보기'),
            ),
          ]);
        },
      ),
    );
  }
}
