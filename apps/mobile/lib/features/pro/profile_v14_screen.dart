import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../onboarding/onboarding.dart' show lessonLevels, lessonTypes, levelName;
import '../../core/i18n/i18n.dart';

/// 앱 v14 선생님 정보 — 영문 이름 / 레슨 대상 · 레벨 · 나이 · 방식 / 학력 / 재직 · 출강 · 수상 · 심사 · 연주 · 매니지먼트 /
/// 대표 경력 한 줄 · 전문 분야 · 가르치는 방식. 웹 pages/profile-v14.js와 같은 서버 값(PATCH /experts/profile)을 쓴다.
List<(String, String)> get _modes => [('comment', tr('onboard.tut_s1')), ('online', tr('teacher.online_name')), ('offline', tr('teacher.offline_name'))];
List<(String, String)> get _degrees => [('hs', tr('degree.hs')), ('un', tr('degree.un')), ('ms', tr('degree.ms')), ('dr', tr('profile_v14.016'))];
List<(String, String)> get _eduStatus => [('graduated', tr('profile_v14.017')), ('completed', tr('teacher.completed_course')), ('enrolled', tr('teacher.enrolled'))];
List<(String, String)> get _roles => [('full', tr('role.full')), ('assoc', tr('role.assoc')), ('adjunct', tr('role.adjunct')), ('lecturer', tr('role.lecturer')), ('arts_school', tr('role.arts_school'))];
// 전문 분야 값은 서버에 한국어 그대로 저장한다. 화면 글자만 문구 키 profile_v14.025~036으로 바꾼다
const _specialties = ['입시', '콩쿠르', '기초', '테크닉', '음악 해석', '초견', '이론 · 화성', '앙상블', '반주', '무대 · 오디션', '유학 준비', '취미 · 성인'];
String _specName(String s) => _specialties.contains(s) ? tr('profile_v14.${(_specialties.indexOf(s) + 25).toString().padLeft(3, '0')}') : s;

class ProfileV14Screen extends StatefulWidget {
  const ProfileV14Screen({super.key});

  @override
  State<ProfileV14Screen> createState() => _ProfileV14ScreenState();
}

class _Row {
  _Row([String a = '', this.b = '', this.flag = false]) : ctl = TextEditingController(text: a);
  final TextEditingController ctl;
  final TextEditingController year = TextEditingController();
  String b;
  bool flag;
}

class _ProfileV14ScreenState extends State<ProfileV14Screen> {
  Json? _p;
  Object? _error;
  final _en = TextEditingController();
  final _line = TextEditingController();
  final _style = TextEditingController();
  final _judge = TextEditingController();
  final _perf = TextEditingController();
  final _mgmt = TextEditingController();
  final Set<String> _goals = {}, _ages = {}, _modesSel = {}, _spec = {};
  final Map<String, Set<String>> _levels = {};
  final Map<String, (TextEditingController, TextEditingController, String)> _edu = {};
  final List<_Row> _teach = [], _awards = [];

  /// 대표 경력 한 줄 확인 상태(admin v7): 운영팀이 서류로 확인한 것만 학생 화면에 보인다
  String _lineStatus() {
    final p = _p;
    if (p == null || p['careerLine'] == null) return tr('profile_v14.069');
    return switch (p['careerLineStatus']) {
      'verified' => tr('profile_v14.002'),
      'fix_requested' => tr('app.profile_v14.001', {'careerLineNote': p['careerLineNote'] != null ? ' · ${p['careerLineNote']}' : ''}),
      _ => tr('profile_v14.001'),
    };
  }

  @override
  void initState() {
    super.initState();
    Api.myExpertProfile()
        .then((r) {
          if (!mounted) return;
          final p = (r['profile'] as Map).cast<String, dynamic>();
          final c = ((p['career'] as Map?) ?? const {}).cast<String, dynamic>();
          List<String> list(Object? x) => ((x as List?) ?? const []).map((e) => '$e').toList();
          setState(() {
            _p = p;
            _en.text = '${p['englishName'] ?? ''}';
            _line.text = '${p['careerLine'] ?? ''}';
            _style.text = '${p['teachingStyle'] ?? ''}';
            _goals.addAll(list(p['lessonGoals']));
            _ages.addAll(list(p['teachAges']));
            _modesSel.addAll(list(p['lessonModes']));
            _spec.addAll(list(p['specialties']));
            ((p['lessonLevels'] as Map?) ?? const {}).forEach((k, v) => _levels['$k'] = {...list(v)});
            final edu = {for (final e in ((c['education'] as List?) ?? const [])) '${(e as Map)['level']}': e};
            for (final (k, _) in _degrees) {
              final e = edu[k];
              _edu[k] = (
                TextEditingController(text: '${e?['school'] ?? ''}'),
                TextEditingController(text: '${e?['major'] ?? ''}'),
                '${e?['status'] ?? 'graduated'}',
              );
            }
            for (final t in ((c['teaching'] as List?) ?? const [])) {
              _teach.add(_Row('${(t as Map)['school']}', '${t['role']}'));
            }
            for (final a in ((c['awards'] as List?) ?? const [])) {
              final r = _Row('${(a as Map)['title']}', '', a['intl'] == true);
              if (a['year'] != null) r.year.text = '${a['year']}';
              _awards.add(r);
            }
            if (_teach.isEmpty) _teach.add(_Row('', 'full'));
            if (_awards.isEmpty) _awards.add(_Row());
            _judge.text = list(c['judging']).join('\n');
            _perf.text = list(c['performing']).join('\n');
            _mgmt.text = '${c['management'] ?? ''}';
          });
        })
        .catchError((e) {
          if (mounted) setState(() => _error = e);
        });
  }

  Json _body() {
    if (_ages.isEmpty) throw ApiException(400, 'validation', tr('join.need_age'));
    List<String> lines(TextEditingController c) => c.text.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty).toList();
    final education = [
      for (final (k, _) in _degrees)
        if (_edu[k]!.$1.text.trim().isNotEmpty)
          {'level': k, 'school': _edu[k]!.$1.text.trim(), if (_edu[k]!.$2.text.trim().isNotEmpty) 'major': _edu[k]!.$2.text.trim(), 'status': _edu[k]!.$3},
    ];
    final order = [for (final (k, _) in _degrees) k];
    String? degree;
    for (final e in education) {
      if (degree == null || order.indexOf('${e['level']}') > order.indexOf(degree)) degree = '${e['level']}';
    }
    final awards = <Json>[];
    for (final a in _awards) {
      if (a.ctl.text.trim().isEmpty) continue;
      final y = a.year.text.trim();
      if (y.isNotEmpty && int.tryParse(y) == null) throw ApiException(400, 'validation', tr('profile_v14.080'));
      awards.add({'title': a.ctl.text.trim(), if (y.isNotEmpty) 'year': int.parse(y), if (a.flag) 'intl': true});
    }
    return {
      'englishName': _en.text.trim().isEmpty ? null : _en.text.trim(),
      'lessonGoals': [..._goals],
      'lessonLevels': {
        for (final g in _goals)
          if ((_levels[g] ?? const {}).isNotEmpty) g: [..._levels[g]!],
      },
      'teachAges': [..._ages],
      'lessonModes': [..._modesSel],
      'career': {
        'degree': degree,
        'education': education,
        'teaching': [
          for (final t in _teach)
            if (t.ctl.text.trim().isNotEmpty) {'school': t.ctl.text.trim(), 'role': t.b},
        ],
        'awards': awards,
        'judging': lines(_judge),
        'performing': lines(_perf),
        'management': _mgmt.text.trim().isEmpty ? null : _mgmt.text.trim(),
      },
      'careerLine': _line.text.trim().isEmpty ? null : _line.text.trim(),
      'specialties': [..._spec],
      'teachingStyle': _style.text.trim().isEmpty ? null : _style.text.trim(),
    };
  }

  Widget _chips(List<Widget> xs) => Wrap(spacing: 6, runSpacing: 6, children: xs);
  void _toggle(Set<String> s, String k) => setState(() => s.contains(k) ? s.remove(k) : s.add(k));

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('pro.191'))),
      body: _p == null
          ? (_error != null ? EmptyState(title: tr('common.load_failed'), body: errorText(_error!)) : const Center(child: CircularProgressIndicator(strokeWidth: 2)))
          : ListView(
              padding: const EdgeInsets.fromLTRB(22, 4, 22, 40),
              children: [
                SectionHeader(tr('join.s_basic'), top: 4),
                TextField(
                  controller: _en,
                  maxLength: 50,
                  decoration: InputDecoration(labelText: tr('app.profile_v14.002'), hintText: tr('app.profile_v14.003')),
                ),
                SectionHeader(tr('filter.goal')),
                _chips([for (final (k, n, _) in lessonTypes) PickChip(n, selected: _goals.contains(k), onTap: () => _toggle(_goals, k))]),
                for (final (k, n, _) in lessonTypes)
                  if (_goals.contains(k)) ...[
                    Padding(
                      padding: const EdgeInsets.only(top: 12, bottom: 6),
                      child: Text(tr('profile_v14.049', {'n': n}), style: const TextStyle(fontWeight: FontWeight.w700)),
                    ),
                    _chips([
                      for (final l in lessonLevels[k]!)
                        PickChip(levelName(k, l), selected: _levels[k]?.contains(l) ?? false, onTap: () => _toggle(_levels.putIfAbsent(k, () => {}), l)),
                    ]),
                  ],
                Padding(
                  padding: EdgeInsets.only(top: 14, bottom: 6),
                  child: Text(tr('app.profile_v14.004'), style: TextStyle(fontWeight: FontWeight.w700)),
                ),
                _chips([for (final (k, n) in teachAges) PickChip(n, selected: _ages.contains(k), onTap: () => _toggle(_ages, k))]),
                Padding(
                  padding: EdgeInsets.only(top: 14, bottom: 6),
                  child: Text(tr('filter.method'), style: TextStyle(fontWeight: FontWeight.w700)),
                ),
                _chips([for (final (k, n) in _modes) PickChip(n, selected: _modesSel.contains(k), onTap: () => _toggle(_modesSel, k))]),
                SectionHeader(tr('teacher.education')),
                Note(tr('app.profile_v14.005'), top: 0),
                for (final (k, n) in _degrees)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Row(
                      children: [
                        SizedBox(width: 74, child: Text(n, style: const TextStyle(fontSize: 12.5))),
                        Expanded(
                          flex: 3,
                          child: TextField(
                            controller: _edu[k]!.$1,
                            decoration: InputDecoration(hintText: tr('home.row_school')),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          flex: 2,
                          child: TextField(
                            controller: _edu[k]!.$2,
                            decoration: InputDecoration(hintText: tr('goal.major')),
                          ),
                        ),
                        DropdownButton<String>(
                          value: _edu[k]!.$3,
                          underline: const SizedBox.shrink(),
                          items: [
                            for (final (s, sn) in _eduStatus)
                              DropdownMenuItem(
                                value: s,
                                child: Text(sn, style: const TextStyle(fontSize: 12.5)),
                              ),
                          ],
                          onChanged: (v) => setState(() => _edu[k] = (_edu[k]!.$1, _edu[k]!.$2, v ?? 'graduated')),
                        ),
                      ],
                    ),
                  ),
                SectionHeader(tr('profile_v14.060')),
                for (final t in _teach)
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: t.ctl,
                          decoration: InputDecoration(hintText: tr('home.row_school')),
                        ),
                      ),
                      DropdownButton<String>(
                        value: _roles.any((r) => r.$1 == t.b) ? t.b : 'full',
                        underline: const SizedBox.shrink(),
                        items: [
                          for (final (k, n) in _roles)
                            DropdownMenuItem(
                              value: k,
                              child: Text(n, style: const TextStyle(fontSize: 12.5)),
                            ),
                        ],
                        onChanged: (v) => setState(() => t.b = v ?? 'full'),
                      ),
                    ],
                  ),
                if (_teach.length < 8) TextButton(onPressed: () => setState(() => _teach.add(_Row('', 'full'))), child: Text(tr('profile_v14.059'))),
                SectionHeader(tr('home.row_awards')),
                for (final a in _awards)
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: a.ctl,
                          decoration: InputDecoration(hintText: tr('app.profile_v14.006')),
                        ),
                      ),
                      const SizedBox(width: 6),
                      SizedBox(
                        width: 64,
                        child: TextField(
                          controller: a.year,
                          keyboardType: TextInputType.number,
                          decoration: InputDecoration(hintText: tr('profile_v14.043')),
                        ),
                      ),
                      Checkbox(value: a.flag, onChanged: (v) => setState(() => a.flag = v ?? false)),
                      Text(tr('teacher.intl'), style: TextStyle(fontSize: 12)),
                    ],
                  ),
                if (_awards.length < 20) TextButton(onPressed: () => setState(() => _awards.add(_Row())), child: Text(tr('profile_v14.059'))),
                const SizedBox(height: 8),
                TextField(
                  controller: _judge,
                  minLines: 2,
                  maxLines: 5,
                  decoration: InputDecoration(labelText: tr('app.profile_v14.007'), alignLabelWithHint: true),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _perf,
                  minLines: 2,
                  maxLines: 5,
                  decoration: InputDecoration(labelText: tr('app.profile_v14.008'), alignLabelWithHint: true),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _mgmt,
                  maxLength: 80,
                  decoration: InputDecoration(labelText: tr('app.profile_v14.009')),
                ),
                Note(tr('app.profile_v14.010')),
                SectionHeader(tr('notes.about')),
                TextField(
                  controller: _line,
                  maxLength: 16,
                  decoration: InputDecoration(labelText: tr('app.profile_v14.011'), hintText: tr('app.profile_v14.012')),
                ),
                Note(_lineStatus()),
                Padding(
                  padding: EdgeInsets.only(top: 10, bottom: 6),
                  child: Text(tr('app.profile_v14.013'), style: TextStyle(fontWeight: FontWeight.w700)),
                ),
                _chips([
                  for (final s in _specialties)
                    PickChip(
                      '#${_specName(s)}',
                      selected: _spec.contains(s),
                      onTap: () {
                        if (!_spec.contains(s) && _spec.length >= 5) return toast(context, tr('profile_v14.078'));
                        _toggle(_spec, s);
                      },
                    ),
                ]),
                const SizedBox(height: 10),
                TextField(
                  controller: _style,
                  maxLength: 400,
                  minLines: 3,
                  maxLines: 6,
                  decoration: InputDecoration(labelText: tr('app.profile_v14.014'), alignLabelWithHint: true),
                ),
              ],
            ),
      bottomNavigationBar: _p == null
          ? null
          : BottomCta(
              child: BusyButton(
                tr('common.save'),
                onPressed: () async {
                  final ok = await runAction(context, () async {
                    await Api.updateExpertProfile(_body());
                    await auth.refresh();
                  });
                  if (ok && context.mounted) {
                    toast(context, tr('notes.saved'));
                    Navigator.pop(context);
                  }
                },
              ),
            ),
    );
  }
}

/// 이름 가리기(앱 v14): 사유 · 설명(10~300자) · 증빙(선택) · 동의 → 운영팀 심사. 승인되면 "김OO"로 보이고 사진이 가려진다
List<(String, String)> get _anonReasons => [('dual_job', tr('profile_v14.037')), ('org_rule', tr('profile_v14.038')), ('safety', tr('profile_v14.039')), ('other', tr('media.other'))];

class AnonymityScreen extends StatefulWidget {
  const AnonymityScreen({super.key});

  @override
  State<AnonymityScreen> createState() => _AnonymityScreenState();
}

class _AnonymityScreenState extends State<AnonymityScreen> {
  Key _key = UniqueKey();
  String _reason = 'dual_job';
  bool _agree = false;
  PickedFile? _file;
  final _detail = TextEditingController();

  void _reload() => setState(() => _key = UniqueKey());

  @override
  void dispose() {
    _detail.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('pro.194'))),
      body: AsyncView<Json>(
        key: _key,
        load: Api.anonymity,
        builder: (context, d, _) {
          final a = ((d['anonymity'] as Map?) ?? const {}).cast<String, dynamic>();
          final st = a['status'];
          return ListView(
            padding: const EdgeInsets.fromLTRB(22, 8, 22, 40),
            children: [
              if (st == 'pending') ...[
                Badge2(tr('expert_status.pending')),
                Note(tr('app.profile_v14.015', {'a': dateText(a['requestedAt']), 'a2': a['maskedName'] ?? ''})),
                const SizedBox(height: 12),
                BusyButton(
                  tr('orders.073'),
                  kind: BtnKind.secondary,
                  onPressed: () async {
                    if (await runAction(context, () => Api.cancelAnonymity()) && context.mounted) _reload();
                  },
                ),
              ] else if (st == 'approved') ...[
                Badge2(tr('profile_v14.092'), tone: Tone.green),
                Note(tr('app.profile_v14.016', {'a': a['maskedName'] ?? ''})),
                const SizedBox(height: 12),
                BusyButton(
                  tr('profile_v14.094'),
                  kind: BtnKind.secondary,
                  onPressed: () async {
                    if (await runAction(context, () => Api.cancelAnonymity()) && context.mounted) _reload();
                  },
                ),
              ] else ...[
                if (st == 'rejected' || st == 'revoked')
                  SoftBox(
                    color: Palette.orangeTint,
                    child: Text(tr('app.profile_v14.017', {'st': st == 'revoked' ? tr('profile_v14.095') : tr('profile_v14.096'), 'reviewNote': a['reviewNote'] != null ? ': ${a['reviewNote']}' : ''})),
                  ),
                Note(tr('profile_v14.098')),
                SectionHeader(tr('orders.126')),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [for (final (k, n) in _anonReasons) PickChip(n, selected: _reason == k, onTap: () => setState(() => _reason = k))],
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _detail,
                  maxLength: 300,
                  minLines: 3,
                  maxLines: 6,
                  decoration: InputDecoration(labelText: tr('app.profile_v14.018'), alignLabelWithHint: true),
                ),
                OutlinedButton.icon(
                  onPressed: () => runAction(context, () async {
                    final f = await pickFromDevice(PickKind.score);
                    if (f != null) setState(() => _file = f);
                  }),
                  icon: const Icon(Icons.attach_file, size: 18),
                  label: Text(_file?.name ?? tr('app.profile_v14.019'), overflow: TextOverflow.ellipsis),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _agree,
                  onChanged: (v) => setState(() => _agree = v ?? false),
                  title: Text(tr('profile_v14.104'), style: TextStyle(fontSize: 13.5)),
                ),
                BusyButton(
                  tr('profile_v14.105'),
                  onPressed: () async {
                    if (_detail.text.trim().length < 10) return toast(context, tr('profile_v14.107'));
                    if (!_agree) return toast(context, tr('profile_v14.108'));
                    final ok = await runAction(context, () async {
                      final fileId = _file == null ? null : await uploadOne(_file!, purpose: 'verification');
                      await Api.requestAnonymity({'reason': _reason, 'detail': _detail.text.trim(), 'agree': true, 'fileId': ?fileId});
                    });
                    if (ok && context.mounted) {
                      toast(context, tr('profile_v14.109'));
                      _reload();
                    }
                  },
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}
