import 'package:material_ui/material_ui.dart';

import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import 'expert_widgets.dart';

/// 앱 v14 홈 목록: "선생님 N명" · 필터(모든 항목 기본 '무관') · 정렬 · 고른 조건 칩. 웹 pages/home.js와 같은 서버 조건을 보낸다.
/// 큐레이션 줄 · 학교/교수/경력 확인 빠른 칩은 2026-12-12 회의로 뺐다(엘리트/일반 구분 없음).
const sidos = ['서울', '경기', '인천', '부산', '대구', '광주', '대전', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
const _goals = [('major', '전공'), ('hobby', '취미 초보'), ('hadv', '취미 심화')];
const _methods = [('comment', '코멘트'), ('online', '온라인'), ('offline', '대면')];
const _degrees = [('un', '학사 이상'), ('ms', '석사 이상'), ('dr', '박사')];
const _careers = [('professor', '교수'), ('teaching', '음대 · 예고 출강'), ('judge', '입시 · 콩쿠르 심사'), ('performer', '현역 연주자')];
const _ages = [('30', '30대'), ('40', '40대'), ('50', '50대'), ('60', '60대 이상')];
const _genders = [('female', '여성'), ('male', '남성')];
const _prices = [('-50000', '5만 원 이하'), ('50000-100000', '5~10만 원'), ('100000-', '10만 원 이상')];
const _sorts = [('', '추천순'), ('rating', '평점 높은 순'), ('reviews', '후기 많은 순'), ('price', '가격 낮은 순'), ('price_desc', '가격 높은 순')];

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
      if (sido.isNotEmpty) (sido, () => sido = ''),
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
              Text('선생님 ${experts.length}${d['nextCursor'] != null ? '+' : ''}명', style: const TextStyle(fontWeight: FontWeight.w700)),
              const Spacer(),
              OutlinedButton(
                onPressed: _openFilter,
                style: OutlinedButton.styleFrom(minimumSize: const Size(0, 34), padding: const EdgeInsets.symmetric(horizontal: 12)),
                child: Text(f.count > 0 ? '필터 ${f.count}' : '필터'),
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
            if (experts.isEmpty) const EmptyState(compact: true, title: '조건에 맞는 선생님이 아직 없어요', body: '필터를 줄이거나 다른 분야를 골라 보세요.'),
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
          PickChip('무관', selected: v.isEmpty, onTap: () => setState(() => set(''))),
          for (final (k, n) in opts) PickChip(n, selected: v == k, onTap: () => setState(() => set(k))),
        ]),
      ]);

  Widget _multi(String title, List<(String, String)> opts, Set<String> v) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _title(title),
        Wrap(spacing: 6, runSpacing: 6, children: [
          PickChip('무관', selected: v.isEmpty, onTap: () => setState(v.clear)),
          for (final (k, n) in opts) PickChip(n, selected: v.contains(k), onTap: () => setState(() => v.contains(k) ? v.remove(k) : v.add(k))),
        ]),
      ]);

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Expanded(
        child: ListView(padding: const EdgeInsets.fromLTRB(22, 18, 22, 20), children: [
          const Text('필터', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SectionHeader('가입할 때 고른 조건', top: 12),
          _single('배우는 목적 · 단계', _goals, _f.goal, (v) => _f.goal = v),
          _single('대면 레슨 지역', [for (final s in sidos) (s, s)], _f.sido, (v) => _f.sido = v),
          const SectionHeader('선생님 조건', top: 20),
          _multi('레슨 방식', _methods, _f.methods),
          _single('최종 학위', _degrees, _f.degree, (v) => _f.degree = v),
          _multi('경력', _careers, _f.careers),
          _single('선생님 나이대', _ages, _f.ageBand, (v) => _f.ageBand = v),
          _single('성별', _genders, _f.gender, (v) => _f.gender = v),
          _single('코멘트 가격', _prices, _f.price, (v) => _f.price = v),
        ]),
      ),
      SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 8, 22, 12),
          child: Row(children: [
            TextButton(onPressed: () => Navigator.pop(context, TeacherFilter()..sort = _f.sort), child: const Text('초기화')),
            const SizedBox(width: 8),
            Expanded(child: FilledButton(onPressed: () => Navigator.pop(context, _f), child: const Text('선생님 보기'))),
          ]),
        ),
      ),
    ]);
  }
}
