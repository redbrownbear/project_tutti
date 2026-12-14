import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api.dart';
import '../../core/config/app_config.dart';
import '../../core/ui/widgets.dart';
import '../../core/i18n/i18n.dart';

/// 친구 초대 · 추천 보상 — 내 초대 링크(복사) · 추천한 선생님 수 · 보상 합계. 웹 마이 홈과 같은 내용.
/// 보상 받는 방법(계좌 등록)은 아직 정하지 않았다.
class InviteScreen extends StatelessWidget {
  const InviteScreen({super.key});

  static String link(String code) => '${AppConfig.webOrigin}/?ref=${Uri.encodeComponent(code)}';

  static String eventText(Json ev) {
    if (ev['active'] == true) {
      return ev['endsAt'] == null
          ? tr('app.invite.001', {'ev': dateText(ev['startsAt'])})
          : tr('app.invite.002', {'ev': dateText(ev['startsAt']), 'ev2': dateText(ev['endsAt'])});
    }
    final end = DateTime.tryParse('${ev['endsAt'] ?? ''}');
    if (end != null && !end.isAfter(DateTime.now())) return tr('my.event_ended');
    if (ev['startsAt'] != null) return tr('app.invite.003', {'ev': dateText(ev['startsAt'])});
    return tr('my.event_soon');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('my.invite_title'))),
      body: AsyncView<Json>(
        load: () async => ((await Api.myReferral())['referral'] as Map).cast<String, dynamic>(),
        builder: (context, r, _) {
          final t = (r['totals'] as Map).cast<String, dynamic>();
          final ev = (r['event'] as Map).cast<String, dynamic>();
          final url = link('${r['code']}');
          final n = r['referredTeachers'] as num? ?? 0;
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
            Note(
              tr('my.ref_desc', {'pct': ev['rewardPct'] ?? '-'}),
              top: 0,
            ),
            Note(tr('app.invite.006', {'ev': eventText(ev)})),
            SectionHeader(tr('my.invite_link')),
            LineCard(child: SelectableText(url, style: const TextStyle(fontSize: 13.5))),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: url));
                if (context.mounted) toast(context, tr('my.copied'));
              },
              child: Text(tr('app.invite.007')),
            ),
            SectionHeader(tr('app.invite.008')),
            KeyValues([
              (tr('my.referred'), tr('app.invite.010', {'n': n, 'r': n > 0 ? tr('app.invite.009', {'r': r['approvedTeachers']}) : ''})),
              (tr('my.reward_pending'), won((t['pendingKrw'] as num? ?? 0) + (t['payableKrw'] as num? ?? 0))),
              (tr('my.reward_paid'), won(t['paidKrw'] as num? ?? 0)),
            ]),
            Note(tr('my.reward_cancel_note')),
          ]);
        },
      ),
    );
  }
}
