import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/api/api_client.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/widgets.dart';
import '../orders/order_screens.dart';

/// 선생님 모드 홈(시안 s-pro) — 새 요청 · 작성 중 개수와 할 일.
class ProHomeScreen extends StatelessWidget {
  const ProHomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AsyncView<Json>(
      load: () => Api.orders(role: 'expert'),
      builder: (context, data, _) {
        final orders = [for (final o in (data['orders'] as List? ?? const [])) o as Json];
        final fresh = orders.where((o) => o['status'] == 'submitted').toList();
        final writing = orders.where((o) => o['status'] == 'in_review').toList();
        return ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 28), children: [
          const Headline('오늘 할 일'),
          Row(children: [
            Expanded(child: _stat('새 요청', '${fresh.length}건')),
            const SizedBox(width: 8),
            Expanded(child: _stat('작성 중', '${writing.length}건')),
          ]),
          const SectionTitle('바로 볼 요청'),
          if (fresh.isEmpty && writing.isEmpty) const EmptyState(title: '지금 처리할 요청이 없어요'),
          for (final o in [...writing, ...fresh]) OrderTile(order: o),
        ]);
      },
    );
  }

  Widget _stat(String k, String v) => SoftBox(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(k, style: const TextStyle(fontSize: 12, color: Palette.mute)),
          Text(v, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: Palette.ink)),
        ]),
      );
}

class ProLessonsScreen extends StatelessWidget {
  const ProLessonsScreen({super.key});

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 28), children: [
        const Headline('레슨'),
        AsyncView<Json>(load: Api.expertLessons, builder: (_, _, _) => const SizedBox.shrink()),
      ]);
}

class ProSettlementScreen extends StatelessWidget {
  const ProSettlementScreen({super.key});

  @override
  Widget build(BuildContext context) => ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 28), children: [
        const Headline('정산', lead: '확정된 코멘트 · 레슨은 다음 달 10일에 정산돼요.'),
        AsyncView<Json>(load: Api.settlements, builder: (_, _, _) => const SizedBox.shrink()),
      ]);
}

/// 내 정보(선생님) — 프로필 상태 · 상품.
class ProProfileScreen extends StatelessWidget {
  const ProProfileScreen({super.key});

  static const _status = {'draft': '작성 중', 'pending': '심사 중', 'approved': '승인', 'rejected': '반려', 'suspended': '정지'};

  @override
  Widget build(BuildContext context) {
    return AsyncView<(Json, Json)>(
      load: () async => (await Api.myExpertProfile(), await Api.myServices()),
      builder: (context, data, _) {
        final p = data.$1['profile'] as Json;
        final services = [for (final s in (data.$2['services'] as List? ?? const [])) s as Json];
        return ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 28), children: [
          Headline('${p['displayName'] ?? '내 정보'}', lead: '${p['headline'] ?? ''}'),
          SoftBox(child: Text('심사 상태: ${_status[p['status']] ?? p['status']}${p['reviewNote'] != null ? '\n${p['reviewNote']}' : ''}')),
          const SectionTitle('내 상품'),
          if (services.isEmpty) const EmptyState(title: '아직 등록한 상품이 없어요'),
          for (final s in services)
            LineCard(child: Row(children: [
              Expanded(child: Text('${s['title']}')),
              Text(won(s['priceKrw'] as num? ?? 0), style: const TextStyle(fontWeight: FontWeight.w800)),
            ])),
          const SizedBox(height: 18),
          OutlinedButton(onPressed: () => auth.setTeacherMode(false), child: const Text('수강생으로 전환')),
        ]);
      },
    );
  }
}
