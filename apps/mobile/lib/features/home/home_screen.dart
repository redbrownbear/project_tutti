import 'package:material_ui/material_ui.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../login/login_screen.dart';
import '../my/my_sub_screens.dart';
import 'expert_widgets.dart';
import 'explore_screen.dart';
import 'fit_sheet.dart';

/// 홈 큐레이션 줄(v12). 줄 기준(후기 몇 개 이상 · 신규 기준 등)은 서버 설정값이라 앱은 segment 이름만 보낸다.
const homeSegments = <(String, String, String)>[
  ('major', '입시 · 콩쿠르 · 유학 준비', '전공 레슨 경험이 많은 선생님'),
  ('new', '새로 합류한 선생님', '첫 코멘트를 기다려요'),
  ('offline', '대면 레슨도 가능해요', '직접 만나서 배울 수 있어요'),
  ('loved', '후기가 많은 선생님', '수강생 후기가 많이 쌓였어요'),
  ('beginner', '초보자에게 잘 맞는 선생님', '취미로 배우는 분께'),
];

/// 홈 — 장르(상위 분야) → 악기(하위 분야) → 맞춤 추천 · 큐레이션 줄. 분야 · 목록은 모두 서버 값.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  String? _gen;
  String _inst = '';
  FitPrefs? _fit;
  Set<String> _hidden = {};
  int _rowsKey = 0;

  @override
  void initState() {
    super.initState();
    FitPrefs.load().then((f) => mounted ? setState(() => _fit = f) : null);
    LocalFlags.hiddenRows().then((h) => mounted ? setState(() => _hidden = h) : null);
    favorites.ensure();
  }

  Future<void> _editFit() async {
    final f = await showFitSheet(context, _fit);
    if (f == null) return;
    await FitPrefs.save(f);
    setState(() {
      _fit = f.isEmpty ? null : f;
      _rowsKey++;
    });
  }

  Future<void> _clearFit() async {
    await FitPrefs.save(null);
    setState(() {
      _fit = null;
      _rowsKey++;
    });
  }

  Future<void> _hide(String key, bool hide) async {
    final next = {..._hidden};
    hide ? next.add(key) : next.remove(key);
    await LocalFlags.setHiddenRows(next);
    setState(() => _hidden = next);
  }

  void _openBell() {
    if (!auth.loggedIn) {
      push(context, const LoginScreen());
      return;
    }
    push(context, const NotificationsScreen());
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: AsyncView<Json>(
          load: Api.categories,
          builder: (context, data, reload) {
            final all = [for (final c in (data['categories'] as List? ?? const [])) (c as Map).cast<String, dynamic>()];
            final genres = all.where((c) => c['parentId'] == null).toList();
            if (genres.isEmpty) {
              return ListView(children: [_top(), const EmptyState(title: '아직 열린 분야가 없어요', body: '운영팀이 분야를 열면 여기에 보여요.')]);
            }
            final gen = genres.firstWhere((g) => g['id'] == _gen, orElse: () => genres.first);
            final kids = all.where((c) => c['parentId'] == gen['id']).toList();
            final inst = kids.firstWhere((k) => k['id'] == _inst, orElse: () => const {});
            final categoryId = '${inst['id'] ?? gen['id']}';
            final catName = '${inst['name'] ?? gen['name']}';
            return RefreshIndicator(
              onRefresh: () async {
                reload();
                setState(() => _rowsKey++);
              },
              child: ListView(padding: const EdgeInsets.only(bottom: 40), children: [
                _top(),
                if (genres.length > 1)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(22, 4, 22, 0),
                    child: Segmented(
                      labels: [for (final g in genres) '${g['name']}'],
                      index: genres.indexOf(gen),
                      onChanged: (i) => setState(() {
                        _gen = '${genres[i]['id']}';
                        _inst = '';
                      }),
                    ),
                  ),
                if (kids.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(22, 6, 0, 0),
                    child: UnderlineTabs(
                      scroll: true,
                      labels: ['전체', for (final k in kids) '${k['name']}'],
                      index: _inst.isEmpty ? 0 : kids.indexWhere((k) => k['id'] == _inst) + 1,
                      onChanged: (i) => setState(() => _inst = i == 0 ? '' : '${kids[i - 1]['id']}'),
                    ),
                  ),
                _searchBar(categoryId),
                if (gen['isOpen'] == false)
                  _closedGenre(gen)
                else ...[
                  _howCard(),
                  _fitCard(),
                  _HomeRows(
                    key: ValueKey('$categoryId/$_rowsKey/${_fit?.summary()}/${_hidden.length}'),
                    categoryId: categoryId,
                    catName: catName,
                    fit: _fit,
                    hidden: _hidden,
                    onHide: _hide,
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(22, 24, 22, 0),
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(side: const BorderSide(color: Palette.ink)),
                      onPressed: () => push(context, ExploreScreen(categoryId: categoryId, title: '$catName 선생님')),
                      child: Text('$catName 선생님 모두 보기'),
                    ),
                  ),
                ],
              ]),
            );
          },
        ),
      ),
    );
  }

  Widget _top() => Padding(
        padding: const EdgeInsets.fromLTRB(22, 10, 10, 6),
        child: Row(children: [
          const LogoMark(height: 22),
          const SizedBox(width: 8),
          const Wordmark(size: 18),
          const Spacer(),
          IconButton(tooltip: '알림', onPressed: _openBell, icon: const Icon(Icons.notifications_none, color: Palette.ink)),
        ]),
      );

  Widget _searchBar(String categoryId) => Padding(
        padding: const EdgeInsets.fromLTRB(22, 14, 22, 0),
        child: InkWell(
          borderRadius: BorderRadius.circular(Radii.control),
          onTap: () async {
            final q = await showFormSheet(context,
                title: '선생님 찾기', fields: const [FieldSpec('q', '선생님 이름', required: true, maxLength: 30, hint: '이름으로 찾아요')], ok: '찾기');
            if (q == null || !mounted) return;
            push(context, ExploreScreen(categoryId: categoryId, title: '“${q['q']}” 찾기', q: q['q']));
          },
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(color: Palette.soft, borderRadius: BorderRadius.circular(Radii.control)),
            child: const Row(children: [
              Icon(Icons.search, size: 19, color: Palette.mute),
              SizedBox(width: 8),
              Text('선생님 이름으로 찾기', style: TextStyle(fontSize: 14, color: Palette.mute)),
            ]),
          ),
        ),
      );

  Widget _howCard() => Padding(
        padding: const EdgeInsets.fromLTRB(22, 16, 22, 0),
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(border: Border.all(color: Palette.line2), borderRadius: BorderRadius.circular(Radii.card)),
          child: const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('선생님이 내 악보 위에 직접 써서 돌려줘요', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
            SizedBox(height: 6),
            Text('연주 영상(또는 녹음)과 악보를 보내 두면 시간을 맞출 필요 없이 코멘트가 도착해요.',
                style: TextStyle(fontSize: 13, height: 1.55, color: Palette.sub)),
          ]),
        ),
      );

  Widget _fitCard() {
    final f = _fit;
    return Padding(
      padding: const EdgeInsets.fromLTRB(22, 12, 22, 0),
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 14, 12, 14),
        decoration: BoxDecoration(color: f == null ? Palette.soft : Palette.orangeTint, borderRadius: BorderRadius.circular(Radii.card)),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(f == null ? '맞춤 추천 받기' : '맞춤 추천 중', style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700)),
              const SizedBox(height: 3),
              Text(f == null ? '단계 · 곡 · 방식 · 모두 선택 · 1분이면 돼요' : f.summary(),
                  style: const TextStyle(fontSize: 12.5, color: Palette.sub), maxLines: 2, overflow: TextOverflow.ellipsis),
            ]),
          ),
          if (f != null) TextButton(onPressed: _clearFit, child: const Text('해제')),
          FilledButton(
            onPressed: _editFit,
            style: FilledButton.styleFrom(minimumSize: const Size(0, 36), padding: const EdgeInsets.symmetric(horizontal: 14)),
            child: Text(f == null ? '시작' : '다시 고르기', style: const TextStyle(fontSize: 12.5)),
          ),
        ]),
      ),
    );
  }

  Widget _closedGenre(Json g) => EmptyState(
        title: '곧 열리는 분야예요',
        body: '오픈하면 문자로 한 번 알려 드릴게요.',
        action: BusyButton('${g['name']} 오픈 알림 받기', onPressed: () async {
          if (!auth.loggedIn) {
            await push(context, const LoginScreen());
            return;
          }
          final v = await showFormSheet(context,
              title: '${g['name']} 오픈 알림',
              body: '분야가 열리면 이 번호로 한 번 알려 드려요.',
              fields: const [FieldSpec('phone', '휴대폰 번호', type: FieldType.phone, required: true, hint: '010-0000-0000')],
              ok: '신청하기');
          if (v == null) return;
          await Api.notifyOpen('${g['id']}', v['phone']!);
          if (mounted) toast(context, '오픈 알림을 신청했어요');
        }),
      );
}

/// 큐레이션 줄 묶음. 서버에 줄 API가 아직 없으면 분야 전체 목록을 한 줄로 보여 준다.
class _HomeRows extends StatefulWidget {
  const _HomeRows({super.key, required this.categoryId, required this.catName, this.fit, required this.hidden, required this.onHide});

  final String categoryId;
  final String catName;
  final FitPrefs? fit;
  final Set<String> hidden;
  final Future<void> Function(String key, bool hide) onHide;

  @override
  State<_HomeRows> createState() => _HomeRowsState();
}

class _HomeRowsState extends State<_HomeRows> {
  late final Future<List<(String, String, String, Json?)>> _rows = _load();

  Future<List<(String, String, String, Json?)>> _load() async {
    final base = {'categoryId': widget.categoryId, 'limit': 12};
    final fit = widget.fit;
    final segs = homeSegments.where((s) => !(s.$1 == 'beginner' && (fit?.level == 'major' || fit?.level == 'prep'))).toList();
    final calls = <Future<Json?>>[
      if (fit != null) Api.expertsFit(base, fit.toQuery()).then<Json?>((v) => v).catchError((_) => null),
      for (final s in segs) Api.expertSegment(s.$1, base).then<Json?>((v) => v).catchError((_) => null),
    ];
    final res = await Future.wait(calls);
    final out = <(String, String, String, Json?)>[
      if (fit != null) ('fit', '나에게 맞는 선생님', fit.summary(), res.first),
      for (var i = 0; i < segs.length; i++) (segs[i].$1, segs[i].$2, segs[i].$3, res[i + (fit == null ? 0 : 1)]),
    ];
    if (out.every((r) => r.$4 == null)) {
      // 줄 API가 아직 없음: 분야 전체 목록 한 줄
      final all = await Api.experts(base);
      return [('all', '${widget.catName} 선생님', '최근 합류한 순서예요', all)];
    }
    return out;
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder(
      future: _rows,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator(strokeWidth: 2)));
        }
        if (snap.hasError) return EmptyState(title: '불러오지 못했어요', body: errorText(snap.error!));
        final rows = snap.data!;
        final visible = rows.where((r) => r.$4 != null && !widget.hidden.contains(r.$1)).toList();
        final hiddenCount = rows.where((r) => widget.hidden.contains(r.$1)).length;
        if (visible.every((r) => ((r.$4!['experts'] as List?) ?? const []).isEmpty) && hiddenCount == 0) {
          return const EmptyState(title: '조건에 맞는 선생님이 아직 없어요', body: '다른 분야를 골라 보세요.');
        }
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final r in visible) _row(context, r),
          if (hiddenCount > 0)
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 18, 22, 0),
              child: TextButton(
                onPressed: () async {
                  for (final k in [...widget.hidden]) {
                    await widget.onHide(k, false);
                  }
                },
                child: Text('숨긴 줄 $hiddenCount개 · 다시 보기'),
              ),
            ),
        ]);
      },
    );
  }

  Widget _row(BuildContext context, (String, String, String, Json?) r) {
    final list = [for (final e in (r.$4!['experts'] as List? ?? const [])) ExpertCard((e as Map).cast<String, dynamic>())];
    if (list.isEmpty) return const SizedBox.shrink();
    final total = (r.$4!['total'] as num?)?.toInt() ?? list.length;
    final segment = homeSegments.any((s) => s.$1 == r.$1) ? r.$1 : null;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(22, 26, 8, 10),
        child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(r.$2, style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w700)),
              const SizedBox(height: 2),
              Text(r.$3, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: Palette.mute)),
            ]),
          ),
          TextButton(
            onPressed: () => push(context,
                ExploreScreen(categoryId: widget.categoryId, title: r.$2, segment: segment, fit: r.$1 == 'fit' ? widget.fit : null)),
            child: Text('$total명 모두'),
          ),
          if (r.$1 != 'all')
            PopupMenuButton<String>(
              icon: const Icon(Icons.more_horiz, color: Palette.mute, size: 20),
              onSelected: (_) => widget.onHide(r.$1, true),
              itemBuilder: (_) => const [PopupMenuItem(value: 'hide', child: Text('이 줄 숨기기'))],
            ),
        ]),
      ),
      SizedBox(
        height: 172,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 22),
          itemCount: list.length,
          separatorBuilder: (_, _) => const SizedBox(width: 10),
          itemBuilder: (_, i) => ExpertMiniCard(list[i]),
        ),
      ),
    ]);
  }
}
