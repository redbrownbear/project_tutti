import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../notes/note_screen.dart';
import '../../core/i18n/i18n.dart';

/// 악보마켓(앱 v14 A안 목록 · B안 상세 탭) — 웹 pages/market.js와 같은 서버 값(/market/notes)을 쓴다.
List<(String, String)> get _sorts => [('popular', tr('app.market.001')), ('rating', tr('app.market.002')), ('reviews', tr('app.market.003')), ('recent', tr('app.market.004')), ('price', tr('sort.price')), ('price_desc', tr('sort.price_desc'))];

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
      appBar: AppBar(title: Text(tr('nav.market'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 30), children: [
        TextField(
          controller: _search,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(hintText: tr('app.market.005'), prefixIcon: Icon(Icons.search)),
          onSubmitted: (v) {
            _q = v.trim();
            _reload();
          },
        ),
        const SizedBox(height: 12),
        SegmentedButton<String>(
          segments: [ButtonSegment(value: 'annotated', label: Text(tr('market.annotated'))), ButtonSegment(value: 'arrangement', label: Text(tr('market.arrangement')))],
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
                Text(tr('app.market.006', {'notes': notes.length}), style: const TextStyle(fontWeight: FontWeight.w700)),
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
              if (notes.isEmpty) EmptyState(compact: true, title: tr('market.no_match')),
              for (final n in notes) MarketRow(note: n),
              const SizedBox(height: 16),
              Note(tr('app.market.007')),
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
            Text(tr('app.market.008', {'e': e['displayName'] ?? '', 'careerLine': e['careerLine'] != null ? ' (${e['careerLine']})' : ''}), style: const TextStyle(fontSize: 12.5, color: Palette.sub)),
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
          title: Text(tr('teacher.sheet')),
          bottom: TabBar(tabs: [Tab(text: tr('market.tab_info')), Tab(text: tr('common.teacher')), Tab(text: tr('teacher.reviews'))]),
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
                      (tr('notes.price'), won(n['priceKrw'] as num?)),
                      (tr('app.market.009'), tr('app.market.010', {'n': n['pageCount'], 'List': (n['previewPages'] as List?)?.length ?? 0})),
                      (tr('teacher.rating'), n['rating'] != null ? '★ ${n['rating']} (${n['reviewCount']})' : tr('app.market.011')),
                      (tr('app.market.012'), tr('my.n_people', {'n': n['purchaseCount']})),
                    ]),
                    if (includes.isNotEmpty) ...[SectionHeader(tr('market.includes')), for (final i in includes) Text('· $i')],
                    if (same.isNotEmpty) ...[SectionHeader(tr('market.same_piece')), for (final s in same) MarketRow(note: s)],
                  ]),
                  ListView(padding: const EdgeInsets.all(22), children: [
                    Text(tr('app.market.013', {'e': e['displayName'] ?? ''}), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    if (e['careerLine'] != null) Text('${e['careerLine']}', style: const TextStyle(color: Palette.sub)),
                    KeyValues([(tr('viewer.uploaded_score'), tr('app.market.014', {'t': t['noteCount'] ?? 0})), (tr('app.market.015'), tr('app.market.016', {'t': t['totalPurchases'] ?? 0}))]),
                    if (others.isNotEmpty) ...[SectionHeader(tr('market.other_scores')), for (final s in others) MarketRow(note: s)],
                  ]),
                  reviews.isEmpty
                      ? EmptyState(title: tr('teacher.no_reviews'))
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
                      child: Text(tr('app.market.017', {'num': won(n['priceKrw'] as num?)})),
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
