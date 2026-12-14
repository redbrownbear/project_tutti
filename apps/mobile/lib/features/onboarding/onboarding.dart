import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/api/api.dart';
import '../../core/ui/widgets.dart';
import '../home/teacher_list.dart' show sidos, sidoName;
import '../../core/i18n/i18n.dart';

/// 앱 v14 가입 질문(학생 4단계)과 이용 안내(5장) — 웹 js/onboarding.js와 같은 보기 · 같은 서버 값(PATCH /me, POST /me/tutorial).
///  1) 장르 · 악기  2) 레슨 유형(전공 · 취미 초보 · 취미 심화)  3) 유형별 레벨  4) 방식(코멘트 · 온라인 · 대면) + 대면 지역
List<(String, String)> get _genres => [('classical', tr('genre.classical')), ('popular', tr('genre.popular')), ('gugak', tr('genre.gugak'))];
List<(String, String, String)> get lessonTypes => [('major', tr('goal.major'), tr('onboard.major_sub')), ('hobby', tr('goal.hobby'), tr('onboard.hobby_sub')), ('hadv', tr('goal.hadv'), tr('onboard.hadv_sub'))];
// 레벨 값은 서버에 한국어 그대로 저장한다. 화면 글자만 levelName()으로 바꾼다(문구 키 level.<유형>_<순서>)
const lessonLevels = {
  'major': ['예중 입시', '예고 입시', '음대 입시', '음대 재학', '대학원 · 유학 준비', '현역'],
  'hobby': ['처음이에요', '1년 미만', '1~3년'],
  'hadv': ['3~5년', '5년 이상', '연주회 · 대회 준비'],
};
String levelName(String type, String value) {
  final i = lessonLevels[type]?.indexOf(value) ?? -1;
  return i < 0 ? value : tr('level.${type}_${i + 1}');
}
List<(String, String, String)> get _methods => [('comment', tr('method.comment'), tr('onboard.comment_sub')), ('online', tr('teacher.online_name'), tr('onboard.online_sub')), ('offline', tr('teacher.offline_name'), tr('onboard.offline_sub'))];
const _laterKey = 'onboard.later';

Map<String, List<(String, String)>> get _tutorial => {
  'student': [
    (tr('onboard.tut_s1'), tr('onboard.tut_s1_d')),
    (tr('onboard.tut_s2'), tr('onboard.tut_s2_d')),
    (tr('teacher.online_name'), tr('onboard.tut_s3_d')),
    (tr('teacher.offline_name'), tr('onboard.tut_s4_d')),
  ],
  'teacher': [
    (tr('onboard.tut_t1'), tr('onboard.tut_t1_d')),
    (tr('teacher.sheet_sales'), tr('onboard.tut_t2_d')),
    (tr('teacher.online_name'), tr('onboard.tut_t3_d')),
    (tr('teacher.offline_name'), tr('onboard.tut_t4_d')),
  ],
};

/// 아직 답하지 않은 학생이면 가입 질문 → 이용 안내. 저장하면 저장된 student 값을, 아니면 null
Future<Json?> maybeOnboard(BuildContext context, Json me) async {
  final prefs = await SharedPreferences.getInstance();
  if (prefs.getBool(_laterKey) == true || !context.mounted) return null;
  final saved = await showOnboarding(context, me);
  if (saved == null) return null;
  if (context.mounted && (me['tutorial'] as Map?)?['student'] == null) await showTutorial(context, 'student');
  return saved;
}

/// 가입 질문 시트. 마이에서 '관심 조건 다시 고르기'로도 연다
Future<Json?> showOnboarding(BuildContext context, Json? me) async {
  final cats = ((await Api.categories().catchError((_) => <String, dynamic>{}))['categories'] as List? ?? const []).map((c) => (c as Map).cast<String, dynamic>()).toList();
  final music = cats.where((c) => c['parentId'] == null && c['slug'] == 'music').firstOrNull;
  final inst = cats.where((c) => c['parentId'] != null && (music == null || c['parentId'] == music['id'])).toList();
  if (!context.mounted) return null;
  return showModalBottomSheet<Json>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    isDismissible: false,
    builder: (_) => _OnboardSheet(me: me, instruments: inst),
  );
}

class _OnboardSheet extends StatefulWidget {
  const _OnboardSheet({required this.me, required this.instruments});
  final Json? me;
  final List<Json> instruments;

  @override
  State<_OnboardSheet> createState() => _OnboardSheetState();
}

class _OnboardSheetState extends State<_OnboardSheet> {
  late final Json _st = ((widget.me?['student'] as Map?) ?? const {}).cast<String, dynamic>();
  late String _genre = '${_st['genre'] ?? 'classical'}';
  late final Set<String> _inst = {...((_st['categoryIds'] as List?) ?? const []).cast<String>()};
  late final Set<String> _types = {...((_st['goals'] as List?) ?? const []).cast<String>().where((g) => lessonLevels.containsKey(g))};
  late final Map<String, String> _levels = {...((_st['levels'] as Map?) ?? const {}).map((k, v) => MapEntry('$k', '$v'))};
  late final Set<String> _methodsSel = {...((_st['methods'] as List?) ?? const []).cast<String>()};
  late String _region = '${_st['region'] ?? ''}';
  int _step = 0;
  bool _busy = false;

  bool get _can => switch (_step) {
        0 => _inst.isNotEmpty,
        1 => _types.isNotEmpty,
        2 => _types.every(_levels.containsKey),
        _ => _methodsSel.isNotEmpty,
      };

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      final r = await Api.updateMe({
        'genre': _genre,
        'categoryIds': [..._inst],
        'goals': [..._types],
        'levels': {for (final t in _types) t: _levels[t]},
        'methods': [..._methodsSel],
        'region': _methodsSel.contains('offline') && _region.isNotEmpty ? _region : null,
        'onboarded': true,
      });
      if (!mounted) return;
      Navigator.pop(context, ((r['profile'] as Map?)?['student'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{'goals': [..._types], 'methods': [..._methodsSel], 'region': _region});
    } catch (e) {
      if (mounted) {
        toast(context, errorText(e));
        setState(() => _busy = false);
      }
    }
  }

  Widget _chips(List<Widget> xs) => Wrap(spacing: 6, runSpacing: 6, children: xs);

  @override
  Widget build(BuildContext context) {
    final body = switch (_step) {
      0 => [
          Text(tr('onboard.q_genre'), style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          _chips([for (final (k, n) in _genres) PickChip(n, selected: _genre == k, onTap: () => setState(() => _genre = k))]),
          const SizedBox(height: 16),
          Text(tr('app.onboarding.001'), style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          _chips([
            for (final c in widget.instruments.where((c) => c['genre'] == null || c['genre'] == _genre))
              PickChip(trData(c['name']), selected: _inst.contains(c['id']), onTap: () => setState(() => _inst.contains(c['id']) ? _inst.remove(c['id']) : _inst.add('${c['id']}'))),
          ]),
        ],
      1 => [
          Text(tr('app.onboarding.002'), style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          for (final (k, n, sub) in lessonTypes)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _types.contains(k),
              onChanged: (v) => setState(() => v == true ? _types.add(k) : _types.remove(k)),
              title: Text(n),
              subtitle: Text(sub, style: const TextStyle(fontSize: 12)),
            ),
        ],
      2 => [
          for (final t in _types) ...[
            Text(tr('app.onboarding.003', {'t': lessonTypes.firstWhere((x) => x.$1 == t).$2}), style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            _chips([for (final l in lessonLevels[t]!) PickChip(levelName(t, l), selected: _levels[t] == l, onTap: () => setState(() => _levels[t] = l))]),
            const SizedBox(height: 14),
          ],
        ],
      _ => [
          Text(tr('app.onboarding.004'), style: TextStyle(fontWeight: FontWeight.w700)),
          for (final (k, n, sub) in _methods)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _methodsSel.contains(k),
              onChanged: (v) => setState(() => v == true ? _methodsSel.add(k) : _methodsSel.remove(k)),
              title: Text(n),
              subtitle: Text(sub, style: const TextStyle(fontSize: 12)),
            ),
          if (_methodsSel.contains('offline')) ...[
            const SizedBox(height: 8),
            Text(tr('onboard.region_title'), style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            _chips([
              PickChip(tr('onboard.anywhere'), selected: _region.isEmpty, onTap: () => setState(() => _region = '')),
              for (final s in sidos) PickChip(sidoName(s), selected: _region == s, onTap: () => setState(() => _region = s)),
            ]),
          ],
        ],
    };
    return Column(children: [
      Expanded(
        child: ListView(padding: const EdgeInsets.fromLTRB(22, 18, 22, 12), children: [
          Text(tr('app.onboarding.005', {'_step': _step + 1}), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          LinearProgressIndicator(value: (_step + 1) / 4),
          const SizedBox(height: 16),
          ...body,
          Note(tr('onboard.defaults_note')),
        ]),
      ),
      SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 8, 22, 12),
          child: Row(children: [
            TextButton(
              onPressed: _busy
                  ? null
                  : () async {
                      if (_step > 0) return setState(() => _step--);
                      (await SharedPreferences.getInstance()).setBool(_laterKey, true);
                      if (context.mounted) Navigator.pop(context);
                    },
              child: Text(_step > 0 ? tr('common.prev') : tr('onboard.later')),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton(
                onPressed: !_can || _busy ? null : () => _step < 3 ? setState(() => _step++) : _save(),
                child: Text(_step < 3 ? tr('common.next') : tr('login.start')),
              ),
            ),
          ]),
        ),
      ),
    ]);
  }
}

/// 이용 안내 5장(첫 장은 네 가지를 한눈에). 끝까지 보거나 닫으면 본 것으로 남긴다
Future<void> showTutorial(BuildContext context, String role) async {
  final items = _tutorial[role] ?? _tutorial['student']!;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (c) {
      var i = 0;
      return StatefulBuilder(
        builder: (c, set) => Padding(
          padding: const EdgeInsets.fromLTRB(22, 18, 22, 22),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(i == 0 ? tr('onboard.can_do') : items[i - 1].$1, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            LinearProgressIndicator(value: (i + 1) / 5),
            const SizedBox(height: 14),
            if (i == 0)
              for (final (t, d) in items) LineCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(t, style: const TextStyle(fontWeight: FontWeight.w700)), Text(d, style: const TextStyle(fontSize: 13))]))
            else
              Text(items[i - 1].$2, style: const TextStyle(fontSize: 15, height: 1.6)),
            const SizedBox(height: 18),
            Row(children: [
              TextButton(onPressed: () => i == 0 ? Navigator.pop(c) : set(() => i--), child: Text(i == 0 ? tr('onboard.skip') : tr('common.prev'))),
              const Spacer(),
              FilledButton(onPressed: () => i == 4 ? Navigator.pop(c) : set(() => i++), child: Text(i == 4 ? tr('login.start') : tr('common.next'))),
            ]),
          ]),
        ),
      );
    },
  );
  await Api.markTutorial(role).catchError((_) => <String, dynamic>{});
}
