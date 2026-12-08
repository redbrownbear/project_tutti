import 'package:material_ui/material_ui.dart';

import '../../app/routes.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/api/api_client.dart';
import '../../core/ui/widgets.dart';

/// 홈 — 분야 칩 + 선생님 목록(시안 s-home). 분야는 GET /categories, 선생님은 GET /experts.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  String? _categoryId;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(22, 8, 22, 28),
      children: [
        Row(children: [
          const Text('Lesson Link', style: TextStyle(fontFamily: 'serif', fontSize: 21, fontWeight: FontWeight.w600)),
          const Spacer(),
          IconButton(
            icon: const Icon(Icons.notifications_none),
            onPressed: () => Navigator.pushNamed(context, Routes.notifications),
          ),
        ]),
        InkWell(
          onTap: () => toast(context, '찾기 기능은 준비 중이에요.'),
          child: Container(
            margin: const EdgeInsets.only(top: 10),
            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
            decoration: BoxDecoration(color: Palette.soft, borderRadius: BorderRadius.circular(14)),
            child: const Text('선생님 이름, 분야, 곡명으로 찾기', style: TextStyle(fontSize: 12.5, color: Palette.mute)),
          ),
        ),
        AsyncView<Json>(
          load: Api.categories,
          builder: (context, data, _) {
            final cats = [for (final c in (data['categories'] as List? ?? const [])) c as Json];
            // 시안: 지금은 음악만 열고 하위 분야를 칩으로 보여 준다.
            final roots = cats.where((c) => c['parentId'] == null).toList();
            final subs = cats.where((c) => c['parentId'] != null).toList();
            final shown = subs.isNotEmpty ? subs : roots;
            if (shown.isEmpty) return const SizedBox.shrink();
            return SizedBox(
              height: 44,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.only(top: 10),
                children: [
                  _chip('전체', _categoryId == null, () => setState(() => _categoryId = null)),
                  for (final c in shown)
                    _chip('${c['name']}', _categoryId == c['id'], () => setState(() => _categoryId = '${c['id']}')),
                ],
              ),
            );
          },
        ),
        const SoftBox(
          color: Palette.paper,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('시간 맞출 필요 없이 받는 코멘트 · 5일 안에',
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: Palette.ink)),
            SizedBox(height: 8),
            Row(children: [
              Expanded(child: _Step('🔎', '선생님 고르기')),
              Expanded(child: _Step('🎬', '연주와 악보 보내기')),
              Expanded(child: _Step('✍️', '악보 위 코멘트')),
            ]),
          ]),
        ),
        const SectionTitle('분야별 선생님'),
        AsyncView<Json>(
          key: ValueKey(_categoryId),
          load: () => Api.experts(categoryId: _categoryId),
          builder: (context, data, _) {
            final list = [for (final e in (data['experts'] as List? ?? const [])) e as Json];
            if (list.isEmpty) return const EmptyState(title: '이 분야 선생님은 곧 합류해요');
            return Column(children: [for (final e in list) ExpertCard(expert: e)]);
          },
        ),
      ],
    );
  }

  Widget _chip(String label, bool on, VoidCallback tap) => Padding(
        padding: const EdgeInsets.only(right: 5),
        child: ChoiceChip(label: Text(label), selected: on, onSelected: (_) => tap(), showCheckmark: false),
      );
}

class _Step extends StatelessWidget {
  const _Step(this.icon, this.label);

  final String icon;
  final String label;

  @override
  Widget build(BuildContext context) => Column(children: [
        Text(icon, style: const TextStyle(fontSize: 18)),
        Text(label, textAlign: TextAlign.center, style: const TextStyle(fontSize: 11.5)),
      ]);
}

class ExpertCard extends StatelessWidget {
  const ExpertCard({super.key, required this.expert});

  final Json expert;

  @override
  Widget build(BuildContext context) {
    final name = '${expert['displayName'] ?? '선생님'}';
    final cats = [for (final c in (expert['categories'] as List? ?? const [])) '${(c as Json)['name']}'];
    return LineCard(
      onTap: () => Navigator.pushNamed(context, Routes.teacher, arguments: expert['id']),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Avatar(name: name, size: 64),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text.rich(TextSpan(children: [
              TextSpan(text: name, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
              if (cats.isNotEmpty)
                TextSpan(text: '  ${cats.join(' · ')}', style: const TextStyle(fontSize: 12, color: Palette.mute)),
            ])),
            if (expert['headline'] != null)
              Padding(
                padding: const EdgeInsets.only(top: 3),
                child: Text('${expert['headline']}', style: const TextStyle(fontSize: 12, color: Palette.sub)),
              ),
          ]),
        ),
      ]),
    );
  }
}

/// 사진이 없을 때 이름 첫 글자.
class Avatar extends StatelessWidget {
  const Avatar({super.key, required this.name, this.size = 40});

  final String name;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size * 1.2,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: const Color(0xFFE3EADF), borderRadius: BorderRadius.circular(12)),
        child: Text(name.isEmpty ? '?' : name.characters.first,
            style: TextStyle(fontFamily: 'serif', fontSize: size * 0.4, color: const Color(0xFF506E59))),
      );
}
