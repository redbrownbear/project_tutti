import 'package:material_ui/material_ui.dart';

import '../../app/routes.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/api/api_client.dart';
import '../../core/ui/widgets.dart';
import '../../core/ui/youtube.dart';
import '../home/home_screen.dart';

/// 선생님 프로필(시안 s-teacher) — 소개 · 경력 · 상품(연주 코멘트 / 레슨).
class TeacherScreen extends StatelessWidget {
  const TeacherScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final id = ModalRoute.of(context)!.settings.arguments as String;
    return Scaffold(
      appBar: AppBar(
        title: const Text('선생님'),
        actions: [IconButton(icon: const Icon(Icons.favorite_border), onPressed: () => toast(context, '찜하기는 준비 중이에요.'))],
      ),
      body: AsyncView<(Json, Json)>(
        load: () async => (await Api.expert(id), await Api.expertServices(id)),
        builder: (context, data, _) {
          final e = data.$1['expert'] as Json;
          final services = [for (final s in (data.$2['services'] as List? ?? const [])) s as Json];
          final name = '${e['displayName'] ?? '선생님'}';
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 28), children: [
            Center(child: Avatar(name: name, size: 120)),
            const SizedBox(height: 14),
            Text(name, style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w900)),
            if (e['headline'] != null) Text('${e['headline']}', style: const TextStyle(color: Palette.sub)),
            const SectionTitle('선생님 한마디'),
            SoftBox(child: Text('${e['bio'] ?? '아직 소개가 없어요.'}')),
            // 연주 · 수업 영상(유튜브, 관리자 승인된 것만 서버가 준다) — 앱 안에서 재생
            AsyncView<Json>(
              load: () => Api.expertCredentials(id).catchError((_) => <String, dynamic>{}),
              builder: (_, c, _) {
                final ids = [
                  for (final m in (c['media'] as List? ?? const []))
                    if (youtubeIdOf('${(m as Json)['url']}') case final v?) (v, m['title'] as String?),
                ];
                if (ids.isEmpty) return const SizedBox.shrink();
                return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const SectionTitle('연주 · 수업 영상'),
                  for (final (vid, title) in ids) ...[
                    YoutubeView(vid),
                    if (title != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(title, style: const TextStyle(fontSize: 13, color: Palette.sub))),
                    const SizedBox(height: 14),
                  ],
                ]);
              },
            ),
            const SectionTitle('만날 수 있는 방법'),
            if (services.isEmpty) const EmptyState(title: '아직 열어 둔 상품이 없어요'),
            for (final s in services)
              LineCard(
                highlight: true,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(child: Text('✍️ ${s['title']}', style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700))),
                    Text(won(s['priceKrw'] as num? ?? 0), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
                  ]),
                  if (s['description'] != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text('${s['description']}', style: const TextStyle(fontSize: 12.5, color: Palette.sub)),
                    ),
                  const SizedBox(height: 10),
                  FilledButton(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(42)),
                    onPressed: () => Navigator.pushNamed(context, Routes.request, arguments: {'expert': e, 'service': s}),
                    child: const Text('코멘트 받기'),
                  ),
                ]),
              ),
            LineCard(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('🎹 1:1 레슨', style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700)),
                const Text('대면 · 온라인 · 가격은 선생님이 정해요', style: TextStyle(fontSize: 12.5, color: Palette.sub)),
                const SizedBox(height: 10),
                OutlinedButton(
                  onPressed: () => Navigator.pushNamed(context, Routes.lesson, arguments: e),
                  child: const Text('레슨 예약'),
                ),
              ]),
            ),
            const SectionTitle('리뷰'),
            AsyncView<Json>(load: () => Api.expertReviews(id), builder: (_, _, _) => const SizedBox.shrink()),
          ]);
        },
      ),
    );
  }
}
