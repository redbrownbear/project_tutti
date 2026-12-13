import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../notes/note_screen.dart';

/// 악보마켓(앱 v14 A안 목록 · B안 상세 탭) — 웹 pages/market.js와 같은 서버 값(/market/notes)을 쓴다.
const _sorts = [('popular', '인기순'), ('rating', '평점순'), ('reviews', '리뷰 많은 순'), ('recent', '최신순'), ('price', '가격 낮은 순'), ('price_desc', '가격 높은 순')];

class MarketScreen extends StatefulWidget {
  const MarketScreen({super.key});

  @override
  State<MarketScreen> createState() => _MarketScreenState();
}

class _MarketScreenState extends State<MarketScreen> {
  String _kind = 'annotated';
  String _sort = 'popular';
  String _q = '';
  final _search = TextEditingController();
  final _view = GlobalKey<AsyncViewState<Json>>();

  void _reload() => _view.currentState?.reload();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('악보마켓')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 30), children: [
        TextField(
          controller: _search,
          textInputAction: TextInputAction.search,
          decoration: const InputDecoration(hintText: '곡명 · 작곡가 · 선생님', prefixIcon: Icon(Icons.search)),
          onSubmitted: (v) {
            _q = v.trim();
            _reload();
          },
        ),
        const SizedBox(height: 12),
        SegmentedButton<String>(
          segments: const [ButtonSegment(value: 'annotated', label: Text('클래식 해석')), ButtonSegment(value: 'arrangement', label: Text('편곡 악보'))],
          selected: {_kind},
          onSelectionChanged: (s) {
            setState(() => _kind = s.first);
            _reload();
          },
        ),
        AsyncView<Json>(
          key: _view,
          load: () => Api.market({'kind': _kind, 'sort': _sort, if (_q.isNotEmpty) 'q': _q}),
          builder: (context, d, _) {
            final notes = ((d['notes'] as List?) ?? const []).map((n) => (n as Map).cast<String, dynamic>()).toList();
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Text('악보 ${notes.length}개', style: const TextStyle(fontWeight: FontWeight.w700)),
                const Spacer(),
                DropdownButton<String>(
                  value: _sort,
                  underline: const SizedBox.shrink(),
                  items: [for (final (k, n) in _sorts) DropdownMenuItem(value: k, child: Text(n, style: const TextStyle(fontSize: 13)))],
                  onChanged: (v) {
                    setState(() => _sort = v ?? 'popular');
                    _reload();
                  },
                ),
              ]),
              if (notes.isEmpty) const EmptyState(compact: true, title: '조건에 맞는 악보가 없어요'),
              for (final n in notes) MarketRow(note: n),
              const SizedBox(height: 16),
              const Note('악보는 개인 연습용이에요. 복제 · 배포할 수 없어요.'),
            ]);
          },
        ),
      ]),
    );
  }
}

/// 목록 한 줄: 순위 · HOT/NEW · 변동, 제목, 선생님(대표 경력 한 줄), 가격, 평점
class MarketRow extends StatelessWidget {
  const MarketRow({super.key, required this.note});
  final Json note;

  @override
  Widget build(BuildContext context) {
    final n = note;
    final e = (n['expert'] as Map?) ?? const {};
    final change = n['rankChange'] as num?;
    final badge = n['isNew'] == true
        ? 'NEW'
        : change == null || change == 0
            ? null
            : change > 0
                ? '▲${change.toInt()}'
                : '▼${(-change).toInt()}';
    return LineCard(
      onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MarketDetailScreen(noteId: '${n['id']}'))),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(
          width: 34,
          child: Column(children: [
            if (n['rank'] != null) Text('${n['rank']}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
            if (badge != null) Text(badge, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: badge.startsWith('▼') ? Palette.mute : Palette.orange)),
          ]),
        ),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              if (n['hot'] == true) ...[
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                  color: Palette.orange,
                  child: const Text('HOT', style: TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800)),
                ),
                const SizedBox(width: 6),
              ],
              Expanded(child: Text([n['composer'], n['title']].whereType<String>().join(' · '), style: const TextStyle(fontWeight: FontWeight.w700))),
            ]),
            const SizedBox(height: 3),
            Text('${e['displayName'] ?? ''} 선생님${e['careerLine'] != null ? ' (${e['careerLine']})' : ''}', style: const TextStyle(fontSize: 12.5, color: Palette.sub)),
            const SizedBox(height: 3),
            Text('${won(n['priceKrw'] as num?)}${n['rating'] != null ? ' · ★ ${n['rating']} (${n['reviewCount']})' : ''}', style: const TextStyle(fontSize: 12.5)),
          ]),
        ),
      ]),
    );
  }
}

class MarketDetailScreen extends StatelessWidget {
  const MarketDetailScreen({super.key, required this.noteId});
  final String noteId;

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('악보'),
          bottom: const TabBar(tabs: [Tab(text: '악보 정보'), Tab(text: '선생님'), Tab(text: '리뷰')]),
        ),
        body: AsyncView<Json>(
          load: () => Api.marketNote(noteId),
          builder: (context, d, _) {
            final n = (d['note'] as Map).cast<String, dynamic>();
            final t = ((d['teacher'] as Map?) ?? const {}).cast<String, dynamic>();
            final e = ((n['expert'] as Map?) ?? const {}).cast<String, dynamic>();
            final same = ((d['samePiece'] as List?) ?? const []).map((x) => (x as Map).cast<String, dynamic>()).toList();
            final others = ((t['otherNotes'] as List?) ?? const []).map((x) => (x as Map).cast<String, dynamic>()).toList();
            final reviews = ((d['reviews'] as List?) ?? const []).cast<Map>();
            final includes = ((n['includes'] as List?) ?? const []).cast<String>();
            return Column(children: [
              Expanded(
                child: TabBarView(children: [
                  ListView(padding: const EdgeInsets.all(22), children: [
                    Text([n['composer'], n['title']].whereType<String>().join(' · '), style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
                    if (n['tagline'] != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text('${n['tagline']}', style: const TextStyle(color: Palette.sub))),
                    KeyValues([
                      ('가격', won(n['priceKrw'] as num?)),
                      ('쪽수', '${n['pageCount']}쪽 (맛보기 ${(n['previewPages'] as List?)?.length ?? 0}쪽)'),
                      ('평점', n['rating'] != null ? '★ ${n['rating']} (${n['reviewCount']})' : '아직 없음'),
                      ('구매', '${n['purchaseCount']}명'),
                    ]),
                    if (includes.isNotEmpty) ...[const SectionHeader('담긴 것'), for (final i in includes) Text('· $i')],
                    if (same.isNotEmpty) ...[const SectionHeader('같은 곡 다른 해석'), for (final s in same) MarketRow(note: s)],
                  ]),
                  ListView(padding: const EdgeInsets.all(22), children: [
                    Text('${e['displayName'] ?? ''} 선생님', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    if (e['careerLine'] != null) Text('${e['careerLine']}', style: const TextStyle(color: Palette.sub)),
                    KeyValues([('올린 악보', '${t['noteCount'] ?? 0}개'), ('누적 구매', '${t['totalPurchases'] ?? 0}건')]),
                    if (others.isNotEmpty) ...[const SectionHeader('이 선생님의 다른 악보'), for (final s in others) MarketRow(note: s)],
                  ]),
                  reviews.isEmpty
                      ? const EmptyState(title: '아직 리뷰가 없어요')
                      : ListView(padding: const EdgeInsets.all(22), children: [
                          for (final r in reviews)
                            LineCard(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text('★' * ((r['stars'] as num?)?.toInt() ?? 0), style: const TextStyle(color: Palette.orange)),
                                if (r['body'] != null) Text('${r['body']}'),
                                Text(dateText(r['createdAt']), style: const TextStyle(fontSize: 11.5, color: Palette.mute)),
                              ]),
                            ),
                        ]),
                ]),
              ),
              SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(22, 8, 22, 12),
                  child: SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => NoteScreen(noteId: noteId))),
                      child: Text('맛보기 · ${won(n['priceKrw'] as num?)} 구매'),
                    ),
                  ),
                ),
              ),
            ]);
          },
        ),
      ),
    );
  }
}
