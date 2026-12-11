import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api/api.dart';
import '../../core/config/app_config.dart';
import '../../core/ui/widgets.dart';

/// 친구 초대 · 추천 보상 — 내 초대 링크(복사) · 추천한 선생님 수 · 보상 합계. 웹 마이 홈과 같은 내용.
/// 보상 받는 방법(계좌 등록)은 아직 정하지 않았다.
class InviteScreen extends StatelessWidget {
  const InviteScreen({super.key});

  static String link(String code) => '${AppConfig.webOrigin}/?ref=${Uri.encodeComponent(code)}';

  static String eventText(Json ev) {
    if (ev['active'] == true) {
      return ev['endsAt'] == null
          ? '지금 추천 보상 이벤트 중이에요(${dateText(ev['startsAt'])}부터, 끝나는 날은 미리 알려 드려요).'
          : '지금 추천 보상 이벤트 중이에요(${dateText(ev['startsAt'])} ~ ${dateText(ev['endsAt'])}).';
    }
    final end = DateTime.tryParse('${ev['endsAt'] ?? ''}');
    if (end != null && !end.isAfter(DateTime.now())) return '추천 보상 이벤트가 끝났어요.';
    if (ev['startsAt'] != null) return '추천 보상 이벤트는 ${dateText(ev['startsAt'])}에 시작해요.';
    return '추천 보상 이벤트는 곧 시작해요. 링크로 가입한 선생님은 지금도 기록돼요.';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('친구 초대 · 추천 보상')),
      body: AsyncView<Json>(
        load: () async => ((await Api.myReferral())['referral'] as Map).cast<String, dynamic>(),
        builder: (context, r, _) {
          final t = (r['totals'] as Map).cast<String, dynamic>();
          final ev = (r['event'] as Map).cast<String, dynamic>();
          final url = link('${r['code']}');
          final n = r['referredTeachers'] as num? ?? 0;
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
            Note(
              '내 링크로 가입한 선생님이 레슨 · 코멘트를 팔면, 결제 금액의 ${ev['rewardPct'] ?? '-'}%를 보상으로 드려요. '
              '보상은 플랫폼 수수료에서 드려서 선생님이 받는 돈은 줄지 않아요. 내가 직접 추천한 선생님만 해당돼요.',
              top: 0,
            ),
            Note('${eventText(ev)} 이벤트는 모두에게 같은 기간에 진행하고, 사정에 따라 일찍 끝날 수 있어요.'),
            const SectionHeader('내 초대 링크'),
            LineCard(child: SelectableText(url, style: const TextStyle(fontSize: 13.5))),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: url));
                if (context.mounted) toast(context, '링크를 복사했어요');
              },
              child: const Text('링크 복사'),
            ),
            const SectionHeader('추천 현황'),
            KeyValues([
              ('추천한 선생님', '$n명${n > 0 ? ' (심사 승인 ${r['approvedTeachers']}명)' : ''}'),
              ('지급 예정 보상', won((t['pendingKrw'] as num? ?? 0) + (t['payableKrw'] as num? ?? 0))),
              ('지급 완료', won(t['paidKrw'] as num? ?? 0)),
            ]),
            const Note('결제가 환불되면 그 주문의 보상은 취소돼요. 보상 받는 방법은 곧 알려 드려요.'),
          ]);
        },
      ),
    );
  }
}
