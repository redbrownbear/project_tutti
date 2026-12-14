import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/pay/toss_pay.dart';
import '../../core/ui/widgets.dart';
import '../orders/order_screen.dart';
import '../request/submit_screen.dart';
import '../../core/i18n/i18n.dart';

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
      appBar: AppBar(title: Text(tr('step.paid'))),
      body: AsyncView<Json>(
        load: () async => (await Api.order(widget.orderId))['order'] as Json,
        builder: (context, o, _) {
          final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
          final kind = s['kind'];
          final lesson = (o['lesson'] as Map?)?.cast<String, dynamic>();
          if (o['status'] != 'pending_payment') {
            return EmptyState(
              title: tr('app.pay.001'),
              body: tr('app.pay.002'),
              action: OutlinedButton(
                onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => OrderScreen(orderId: widget.orderId))),
                child: Text(tr('chat.view_order2')),
              ),
            );
          }
          return Column(children: [
            Expanded(
              child: ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 24), children: [
                Headline('${s['title'] ?? tr('pro.095')}', lead: tr('app.pay.003', {'s': s['expertDisplayName'] ?? ''})),
                SectionHeader(tr('app.pay.004')),
                KeyValues([
                  (tr('notes.kind'), kind == 'lesson' ? tr('home.hero_title_em') : kind == 'note' ? tr('orders.046') : tr('teacher.crit_name')),
                  if (lesson != null) (tr('schedule.title'), tr('app.pay.005', {'withTime': dateText(lesson['startsAt'], withTime: true), 'lesson': lesson['durationMin'] ?? ''})),
                  if (lesson != null) (tr('chat.mode'), lesson['mode'] == 'offline' ? tr('app.pay.006', {'location': lesson['location'] != null ? ' · ${lesson['location']}' : ''}) : tr('app.pay.007')),
                  if (o['dueAt'] != null) (tr('app.pay.008'), dateText(o['dueAt'])),
                  (tr('orders.071'), '${o['id']}'.substring(0, 8)),
                  ...lengthRows(o),
                ]),
                const Divider(height: 28),
                Row(children: [
                  Text(tr('request.pay_amount'), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                  const Spacer(),
                  Text(won(o['amountKrw'] as num?), style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700)),
                ]),
                SectionHeader(tr('app.pay.009')),
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(border: Border.all(color: Palette.ink), borderRadius: BorderRadius.circular(Radii.control)),
                  child: Row(children: [Icon(Icons.credit_card, size: 20), SizedBox(width: 10), Text(tr('app.pay.010'))]),
                ),
                SectionHeader(tr('app.pay.011')),
                Note(
                  kind == 'lesson'
                      ? tr('app.pay.012')
                      : kind == 'note'
                          ? tr('app.pay.013')
                          : tr('app.pay.014'),
                  top: 0,
                ),
                const SizedBox(height: 12),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _agreeTerms,
                  onChanged: (v) => setState(() => _agreeTerms = v ?? false),
                  title: Text(tr('app.pay.015'), style: TextStyle(fontSize: 13.5)),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _agreeRefund,
                  onChanged: (v) => setState(() => _agreeRefund = v ?? false),
                  title: Text(tr('app.pay.016'), style: TextStyle(fontSize: 13.5)),
                ),
              ]),
            ),
            BottomCta(
              child: BusyButton(tr('app.pay.017', {'num': won(o['amountKrw'] as num?)}), onPressed: !(_agreeTerms && _agreeRefund) ? null : () => _pay(o)),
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
            Center(child: Text(crit ? tr('app.pay.018') : s['kind'] == 'lesson' ? tr('app.pay.019') : tr('app.pay.020'),
                style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700))),
            if (crit) Center(child: Note(o['status'] == 'waiting_submission' ? tr('app.pay.021') : tr('app.pay.022'))),
            const SizedBox(height: 22),
            KeyValues([
              (tr('orders.071'), '${o['id']}'.substring(0, 8)),
              (tr('request.product'), '${s['title'] ?? ''}'),
              (tr('request.pay_amount'), won(o['amountKrw'] as num?)),
              (tr('step.paid'), dateText(o['paidAt'], withTime: true)),
              if (o['dueAt'] != null) (tr('app.pay.008'), dateText(o['dueAt'])),
            ]),
            const SizedBox(height: 26),
            if (crit && o['status'] == 'waiting_submission')
              FilledButton(
                onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => SubmitScreen(orderId: orderId))),
                child: Text(tr('orders.211')),
              ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => OrderScreen(orderId: orderId))),
              child: Text(tr('my.view_apply')),
            ),
          ]);
        },
      ),
    );
  }
}
