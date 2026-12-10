import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/widgets.dart';
import 'expert_widgets.dart';

/// 서버 정렬 값(backend EXPERT_SORTS)
const _sorts = [('recent', '최근 합류'), ('rating', '평점 높은 순'), ('reviews', '후기 많은 순'), ('comments', '코멘트 많은 순'), ('price', '가격 낮은 순')];

/// 빠른 칩: 서버에 이미 있는 조건(professor · verified)과 v12 줄 조건(segment)
const _quick = [('offline', '대면 레슨', true), ('professor', '교수', false), ('beginner', '초보 환영', true), ('new', '신규', true), ('verified', '경력 확인됨', false)];

/// 탐색 결과 — 줄 이름 · 검색어 · 분야로 들어와 칩 · 상세 필터 · 정렬 · 찜만 보기로 좁힌다.
class ExploreScreen extends StatefulWidget {
  const ExploreScreen({super.key, required this.categoryId, required this.title, this.segment, this.q, this.fit});

  final String categoryId;
  final String title;
  final String? segment;
  final String? q;
  final FitPrefs? fit;

  @override
  State<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends State<ExploreScreen> {
  late String? _segment = widget.segment;
  late String? _q = widget.q;
  bool _professor = false;
  bool _verified = false;
  bool _favOnly = false;
  String _sort = 'recent';
  final Map<String, String> _detail = {};

  final List<ExpertCard> _items = [];
  String? _cursor;
  bool _loading = true;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  Map<String, Object?> get _query => {
        'categoryId': widget.categoryId,
        'q': _q,
        'professor': _professor ? '1' : null,
        'verified': _verified ? '1' : null,
        'sort': _sort == 'recent' ? null : _sort,
        'limit': 20,
        'cursor': _cursor,
        ..._detail,
      };

  Future<void> _load({bool reset = false}) async {
    if (reset) {
      _items.clear();
      _cursor = null;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final q = _query;
      final r = widget.fit != null
          ? await Api.expertsFit(q, widget.fit!.toQuery())
          : _segment != null
              ? await Api.expertSegment(_segment!, q)
              : await Api.experts(q);
      _items.addAll([for (final e in (r['experts'] as List? ?? const [])) ExpertCard((e as Map).cast<String, dynamic>())]);
      _cursor = r['nextCursor'] as String?;
    } catch (e) {
      _error = e;
    }
    if (mounted) setState(() => _loading = false);
  }

  int get _filterCount => _detail.length + (_professor ? 1 : 0) + (_verified ? 1 : 0) + (_segment != null ? 1 : 0) + (_q != null ? 1 : 0);

  void _clear() {
    setState(() {
      _segment = null;
      _q = null;
      _professor = false;
      _verified = false;
      _favOnly = false;
      _detail.clear();
      _sort = 'recent';
    });
    _load(reset: true);
  }

  Future<void> _openDetail() async {
    final schools = await Api.schools().then((r) => r['schools'] as List? ?? const []).catchError((_) => const <dynamic>[]);
    if (!mounted) return;
    final r = await showModalBottomSheet<Map<String, String>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _DetailFilterSheet(init: _detail, schools: [for (final s in schools) ('${(s as Map)['id']}', '${s['name']}')]),
    );
    if (r == null) return;
    setState(() => _detail
      ..clear()
      ..addAll(r));
    _load(reset: true);
  }

  @override
  Widget build(BuildContext context) {
    final shown = _favOnly ? _items.where((e) => favorites.has(e.id)).toList() : _items;
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: RefreshIndicator(
        onRefresh: () => _load(reset: true),
        child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
          if (widget.fit != null) SoftBox(color: Palette.orangeTint, child: Text('맞춤 추천 · ${widget.fit!.summary()}')),
          const SizedBox(height: 8),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [
              for (final c in _quick) ...[
                PickChip(
                  c.$2,
                  selected: c.$3 ? _segment == c.$1 : (c.$1 == 'professor' ? _professor : _verified),
                  onTap: () {
                    setState(() {
                      if (c.$3) {
                        _segment = _segment == c.$1 ? null : c.$1;
                      } else if (c.$1 == 'professor') {
                        _professor = !_professor;
                      } else {
                        _verified = !_verified;
                      }
                    });
                    _load(reset: true);
                  },
                ),
                const SizedBox(width: 6),
              ],
            ]),
          ),
          const SizedBox(height: 10),
          Row(children: [
            OutlinedButton.icon(
              onPressed: _openDetail,
              style: OutlinedButton.styleFrom(minimumSize: const Size(0, 36), padding: const EdgeInsets.symmetric(horizontal: 12)),
              icon: const Icon(Icons.tune, size: 16),
              label: Text(_detail.isEmpty ? '상세 필터' : '상세 필터 ${_detail.length}', style: const TextStyle(fontSize: 12.5)),
            ),
            const SizedBox(width: 8),
            ListenableBuilder(
              listenable: favorites,
              builder: (_, _) => PickChip('♡ 찜 ${favorites.ids.length}', selected: _favOnly, onTap: () => setState(() => _favOnly = !_favOnly)),
            ),
            const Spacer(),
            DropdownButton<String>(
              value: _sort,
              underline: const SizedBox.shrink(),
              style: const TextStyle(fontFamily: fontFamily, fontSize: 12.5, color: Palette.ink),
              items: [for (final s in _sorts) DropdownMenuItem(value: s.$1, child: Text(s.$2))],
              onChanged: (v) {
                setState(() => _sort = v ?? 'recent');
                _load(reset: true);
              },
            ),
          ]),
          Padding(
            padding: const EdgeInsets.only(top: 6, bottom: 4),
            child: Row(children: [
              Text('${shown.length}명${_cursor != null ? '+' : ''}', style: const TextStyle(fontSize: 12.5, color: Palette.mute)),
              const Spacer(),
              if (_filterCount > 0 || _favOnly) TextButton(onPressed: _clear, child: const Text('조건 지우기')),
            ]),
          ),
          if (_error != null && _items.isEmpty)
            EmptyState(
              title: isNotReady(_error) ? '준비 중이에요' : '불러오지 못했어요',
              body: errorText(_error!),
              action: isNotReady(_error) ? OutlinedButton(onPressed: _clear, child: const Text('조건 없이 보기')) : null,
            )
          else if (!_loading && shown.isEmpty)
            const EmptyState(title: '조건에 맞는 선생님이 아직 없어요', body: '다른 조건을 골라 보세요.')
          else
            for (final e in shown) ExpertRow(e, hobby: _segment == 'beginner' || widget.fit?.level == 'hobby'),
          if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator(strokeWidth: 2))),
          if (!_loading && _cursor != null)
            Padding(padding: const EdgeInsets.only(top: 16), child: OutlinedButton(onPressed: _load, child: const Text('더 보기'))),
        ]),
      ),
    );
  }
}

class _DetailFilterSheet extends StatefulWidget {
  const _DetailFilterSheet({required this.init, required this.schools});
  final Map<String, String> init;
  final List<(String, String)> schools;

  @override
  State<_DetailFilterSheet> createState() => _DetailFilterSheetState();
}

class _DetailFilterSheetState extends State<_DetailFilterSheet> {
  late final Map<String, String> _v = {...widget.init};

  Widget _group(String title, String key, List<(String, String)> options) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SectionHeader(title, top: 18),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final o in options)
            PickChip(o.$2, selected: _v[key] == o.$1, onTap: () => setState(() => _v[key] == o.$1 ? _v.remove(key) : _v[key] = o.$1)),
        ]),
      ]);

  @override
  Widget build(BuildContext context) {
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Flexible(
        child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(22, 0, 22, 12), children: [
          const Text('상세 필터', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          _group('성별', 'gender', const [('female', '여성'), ('male', '남성')]),
          _group('나이대', 'ageBand', const [('20', '20대'), ('30', '30대'), ('40', '40대'), ('50', '50대'), ('60', '60대')]),
          if (widget.schools.isNotEmpty) ...[
            _group('학교', 'schoolId', widget.schools),
            if (_v['schoolId'] != null) _group('학교와의 관계', 'relation', const [('alumni', '출신'), ('teaching', '출강')]),
          ],
        ]),
      ),
      SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 4, 22, 12),
          child: Row(children: [
            Expanded(child: OutlinedButton(onPressed: () => setState(_v.clear), child: const Text('초기화'))),
            const SizedBox(width: 10),
            Expanded(flex: 2, child: FilledButton(onPressed: () => Navigator.pop(context, _v), child: const Text('적용하기'))),
          ]),
        ),
      ),
    ]);
  }
}
