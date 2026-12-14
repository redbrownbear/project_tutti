import 'package:material_ui/material_ui.dart';

import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import 'expert_widgets.dart';
import '../../core/i18n/i18n.dart';

/// 앱 v14 홈 목록: "선생님 N명" · 필터(모든 항목 기본 '무관') · 정렬 · 고른 조건 칩. 웹 pages/home.js와 같은 서버 조건을 보낸다.
/// 큐레이션 줄 · 학교/교수/경력 확인 빠른 칩은 2026-12-12 회의로 뺐다(엘리트/일반 구분 없음).
// 시 · 도 값은 서버에 한국어 그대로 저장 · 검색한다. 화면 글자만 sidoName()으로 바꾼다(문구 키 region.<지역>)
const sidos = ['서울', '경기', '인천', '부산', '대구', '광주', '대전', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
const _sidoKeys = ['seoul', 'gyeonggi', 'incheon', 'busan', 'daegu', 'gwangju', 'daejeon', 'ulsan', 'sejong', 'gangwon', 'chungbuk', 'chungnam', 'jeonbuk', 'jeonnam', 'gyeongbuk', 'gyeongnam', 'jeju'];
String sidoName(String s) => sidos.contains(s) ? tr('region.${_sidoKeys[sidos.indexOf(s)]}') : s;
List<(String, String)> get _goals => [('major', tr('goal.major')), ('hobby', tr('goal.hobby')), ('hadv', tr('goal.hadv'))];
List<(String, String)> get _methods => [('comment', tr('method.comment')), ('online', tr('method.online')), ('offline', tr('method.offline'))];
List<(String, String)> get _degrees => [('un', tr('filter.degree_un')), ('ms', tr('filter.degree_ms')), ('dr', tr('filter.degree_dr'))];
List<(String, String)> get _careers => [('professor', tr('filter.career_professor')), ('teaching', tr('filter.career_teaching')), ('judge', tr('filter.career_judge')), ('performer', tr('filter.career_performer'))];
List<(String, String)> get _ages => [('30', tr('app.teacher_list.001')), ('40', tr('app.teacher_list.002')), ('50', tr('app.teacher_list.003')), ('60', tr('filter.age_60_plus'))];
List<(String, String)> get _genders => [('female', tr('filter.female')), ('male', tr('filter.male'))];
List<(String, String)> get _prices => [('-50000', tr('filter.price_low')), ('50000-100000', tr('filter.price_mid')), ('100000-', tr('filter.price_high'))];
List<(String, String)> get _sorts => [('', tr('sort.recommended')), ('rating', tr('sort.rating')), ('reviews', tr('sort.reviews')), ('price', tr('sort.price')), ('price_desc', tr('sort.price_desc'))];

/// 고른 조건. 단일 값은 '' = 무관, 여러 개는 빈 집합 = 무관
class TeacherFilter {
  String goal = '', sido = '', degree = '', ageBand = '', gender = '', price = '', sort = '';
  Set<String> methods = {}, careers = {};

  TeacherFilter copy() => TeacherFilter()
    ..goal = goal
    ..sido = sido
    ..degree = degree
    ..ageBand = ageBand
    ..gender = gender
    ..price = price
    ..sort = sort
    ..methods = {...methods}
    ..careers = {...careers};

  int get count => [goal, sido, degree, ageBand, gender, price].where((x) => x.isNotEmpty).length + methods.length + careers.length;

  Map<String, Object?> query() {
    final (lo, hi) = price.isEmpty ? ('', '') : (price.split('-')[0], price.split('-')[1]);
    return {
      if (goal.isNotEmpty) 'goal': goal,
      if (sido.isNotEmpty) 'sido': sido,
      if (degree.isNotEmpty) 'degree': degree,
      if (ageBand.isNotEmpty) 'ageBand': ageBand,
      if (gender.isNotEmpty) 'gender': gender,
      if (methods.isNotEmpty) 'method': methods.join(','),
      if (careers.isNotEmpty) 'career': careers.join(','),
      if (lo.isNotEmpty) 'priceMin': lo,
      if (hi.isNotEmpty) 'priceMax': hi,
      if (sort.isNotEmpty) 'sort': sort,
    };
  }

  /// 고른 조건 칩: (이름, 지우기)
  List<(String, void Function())> chips() {
    String name(List<(String, String)> xs, String k) => xs.firstWhere((x) => x.$1 == k, orElse: () => (k, k)).$2;
    return [
      if (goal.isNotEmpty) (name(_goals, goal), () => goal = ''),
      if (sido.isNotEmpty) (sidoName(sido), () => sido = ''),
      for (final m in methods) (name(_methods, m), () => methods.remove(m)),
      if (degree.isNotEmpty) (name(_degrees, degree), () => degree = ''),
      for (final c in careers) (name(_careers, c), () => careers.remove(c)),
      if (ageBand.isNotEmpty) (name(_ages, ageBand), () => ageBand = ''),
      if (gender.isNotEmpty) (name(_genders, gender), () => gender = ''),
      if (price.isNotEmpty) (name(_prices, price), () => price = ''),
    ];
  }
}

class TeacherList extends StatefulWidget {
  const TeacherList({super.key, required this.categoryId, required this.filter, required this.q, required this.onChanged});
  final String categoryId;
  final TeacherFilter filter;
  final String q;
  final VoidCallback onChanged;

  @override
  State<TeacherList> createState() => _TeacherListState();
}

class _TeacherListState extends State<TeacherList> {
  final _view = GlobalKey<AsyncViewState<Json>>();

  Future<void> _openFilter() async {
    final next = await showModalBottomSheet<TeacherFilter>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _FilterSheet(init: widget.filter),
    );
    if (next == null) return;
    final f = widget.filter;
    f
      ..goal = next.goal
      ..sido = next.sido
      ..degree = next.degree
      ..ageBand = next.ageBand
      ..gender = next.gender
      ..price = next.price
      ..methods = next.methods
      ..careers = next.careers;
    widget.onChanged();
  }

  @override
  Widget build(BuildContext context) {
    final f = widget.filter;
    return AsyncView<Json>(
      key: _view,
      load: () => Api.experts({'categoryId': widget.categoryId, if (widget.q.isNotEmpty) 'q': widget.q, ...f.query(), 'limit': 50}),
      builder: (context, d, _) {
        final experts = [for (final e in (d['experts'] as List? ?? const [])) ExpertCard((e as Map).cast<String, dynamic>())];
        final chips = f.chips();
        return Padding(
          padding: const EdgeInsets.fromLTRB(22, 14, 22, 0),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Text(tr('app.teacher_list.004', {'experts': experts.length, 'd': d['nextCursor'] != null ? '+' : ''}), style: const TextStyle(fontWeight: FontWeight.w700)),
              const Spacer(),
              OutlinedButton(
                onPressed: _openFilter,
                style: OutlinedButton.styleFrom(minimumSize: const Size(0, 34), padding: const EdgeInsets.symmetric(horizontal: 12)),
                child: Text(f.count > 0 ? tr('app.teacher_list.005', {'count': f.count}) : tr('filter.title')),
              ),
              const SizedBox(width: 6),
              DropdownButton<String>(
                value: f.sort,
                underline: const SizedBox.shrink(),
                items: [for (final (k, n) in _sorts) DropdownMenuItem(value: k, child: Text(n, style: const TextStyle(fontSize: 13)))],
                onChanged: (v) {
                  f.sort = v ?? '';
                  widget.onChanged();
                },
              ),
            ]),
            if (chips.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Wrap(spacing: 6, runSpacing: 6, children: [
                  for (final (n, clear) in chips)
                    InputChip(
                      label: Text(n, style: const TextStyle(fontSize: 12.5)),
                      onDeleted: () {
                        clear();
                        widget.onChanged();
                      },
                    ),
                ]),
              ),
            if (experts.isEmpty) EmptyState(compact: true, title: tr('home.no_match'), body: tr('app.teacher_list.006')),
            for (final e in experts) ExpertRow(e, hobby: f.goal == 'hobby'),
          ]),
        );
      },
    );
  }
}

class _FilterSheet extends StatefulWidget {
  const _FilterSheet({required this.init});
  final TeacherFilter init;

  @override
  State<_FilterSheet> createState() => _FilterSheetState();
}

class _FilterSheetState extends State<_FilterSheet> {
  late final TeacherFilter _f = widget.init.copy();

  Widget _title(String t) => Padding(padding: const EdgeInsets.only(top: 16, bottom: 6), child: Text(t, style: const TextStyle(fontWeight: FontWeight.w700)));

  Widget _single(String title, List<(String, String)> opts, String v, void Function(String) set) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _title(title),
        Wrap(spacing: 6, runSpacing: 6, children: [
          PickChip(tr('filter.any'), selected: v.isEmpty, onTap: () => setState(() => set(''))),
          for (final (k, n) in opts) PickChip(n, selected: v == k, onTap: () => setState(() => set(k))),
        ]),
      ]);

  Widget _multi(String title, List<(String, String)> opts, Set<String> v) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _title(title),
        Wrap(spacing: 6, runSpacing: 6, children: [
          PickChip(tr('filter.any'), selected: v.isEmpty, onTap: () => setState(v.clear)),
          for (final (k, n) in opts) PickChip(n, selected: v.contains(k), onTap: () => setState(() => v.contains(k) ? v.remove(k) : v.add(k))),
        ]),
      ]);

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Expanded(
        child: ListView(padding: const EdgeInsets.fromLTRB(22, 18, 22, 20), children: [
          Text(tr('filter.title'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          SectionHeader(tr('filter.my_conditions'), top: 12),
          _single(tr('app.teacher_list.007'), _goals, _f.goal, (v) => _f.goal = v),
          _single(tr('onboard.region_title'), [for (final s in sidos) (s, sidoName(s))], _f.sido, (v) => _f.sido = v),
          SectionHeader(tr('filter.teacher_conditions'), top: 20),
          _multi(tr('filter.method'), _methods, _f.methods),
          _single(tr('filter.degree'), _degrees, _f.degree, (v) => _f.degree = v),
          _multi(tr('filter.career'), _careers, _f.careers),
          _single(tr('app.teacher_list.008'), _ages, _f.ageBand, (v) => _f.ageBand = v),
          _single(tr('filter.gender'), _genders, _f.gender, (v) => _f.gender = v),
          _single(tr('filter.price'), _prices, _f.price, (v) => _f.price = v),
        ]),
      ),
      SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 8, 22, 12),
          child: Row(children: [
            TextButton(onPressed: () => Navigator.pop(context, TeacherFilter()..sort = _f.sort), child: Text(tr('filter.reset'))),
            const SizedBox(width: 8),
            Expanded(child: FilledButton(onPressed: () => Navigator.pop(context, _f), child: Text(tr('filter.show_teachers')))),
          ]),
        ),
      ),
    ]);
  }
}
