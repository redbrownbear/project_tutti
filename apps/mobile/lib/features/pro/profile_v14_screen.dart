import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../onboarding/onboarding.dart' show lessonLevels, lessonTypes;

/// 앱 v14 선생님 정보 — 영문 이름 / 레슨 대상 · 레벨 · 나이 · 방식 / 학력 / 재직 · 출강 · 수상 · 심사 · 연주 · 매니지먼트 /
/// 대표 경력 한 줄 · 전문 분야 · 가르치는 방식. 웹 pages/profile-v14.js와 같은 서버 값(PATCH /experts/profile)을 쓴다.
const _modes = [('comment', '악보 코멘트'), ('online', '온라인 레슨'), ('offline', '대면 레슨')];
const _degrees = [('hs', '고등학교'), ('un', '학사'), ('ms', '석사'), ('dr', '박사 · 최고연주자')];
const _eduStatus = [('graduated', '졸업'), ('completed', '수료'), ('enrolled', '재학')];
const _roles = [('full', '정교수'), ('assoc', '부교수 · 조교수'), ('adjunct', '겸임교수'), ('lecturer', '시간강사'), ('arts_school', '예중 · 예고 출강')];
const _specialties = ['입시', '콩쿠르', '기초', '테크닉', '음악 해석', '초견', '이론 · 화성', '앙상블', '반주', '무대 · 오디션', '유학 준비', '취미 · 성인'];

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
    if (p == null || p['careerLine'] == null) return '운영팀이 서류로 확인한 뒤에 학생 화면에 보여요.';
    return switch (p['careerLineStatus']) {
      'verified' => '✓ 확인됨 · 학생 화면에 보여요',
      'fix_requested' => '수정 요청이 왔어요${p['careerLineNote'] != null ? ' · ${p['careerLineNote']}' : ''}',
      _ => '운영팀 확인 중 · 확인되면 학생 화면에 보여요',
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
    if (_ages.isEmpty) throw ApiException(400, 'validation', '가르치는 나이를 한 가지는 골라 주세요.');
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
      if (y.isNotEmpty && int.tryParse(y) == null) throw ApiException(400, 'validation', '수상 연도는 네 자리로 적어 주세요.');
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
      appBar: AppBar(title: const Text('선생님 정보')),
      body: _p == null
          ? (_error != null ? EmptyState(title: '불러오지 못했어요', body: errorText(_error!)) : const Center(child: CircularProgressIndicator(strokeWidth: 2)))
          : ListView(
              padding: const EdgeInsets.fromLTRB(22, 4, 22, 40),
              children: [
                const SectionHeader('기본 정보', top: 4),
                TextField(
                  controller: _en,
                  maxLength: 50,
                  decoration: const InputDecoration(labelText: '영문 이름 (선택)', hintText: '예) Seoyeon Yoon'),
                ),
                const SectionHeader('레슨 대상'),
                _chips([for (final (k, n, _) in lessonTypes) PickChip(n, selected: _goals.contains(k), onTap: () => _toggle(_goals, k))]),
                for (final (k, n, _) in lessonTypes)
                  if (_goals.contains(k)) ...[
                    Padding(
                      padding: const EdgeInsets.only(top: 12, bottom: 6),
                      child: Text('$n 레벨', style: const TextStyle(fontWeight: FontWeight.w700)),
                    ),
                    _chips([
                      for (final l in lessonLevels[k]!)
                        PickChip(l, selected: _levels[k]?.contains(l) ?? false, onTap: () => _toggle(_levels.putIfAbsent(k, () => {}), l)),
                    ]),
                  ],
                const Padding(
                  padding: EdgeInsets.only(top: 14, bottom: 6),
                  child: Text('가르치는 나이 (한 가지 이상)', style: TextStyle(fontWeight: FontWeight.w700)),
                ),
                _chips([for (final (k, n) in teachAges) PickChip(n, selected: _ages.contains(k), onTap: () => _toggle(_ages, k))]),
                const Padding(
                  padding: EdgeInsets.only(top: 14, bottom: 6),
                  child: Text('레슨 방식', style: TextStyle(fontWeight: FontWeight.w700)),
                ),
                _chips([for (final (k, n) in _modes) PickChip(n, selected: _modesSel.contains(k), onTap: () => _toggle(_modesSel, k))]),
                const SectionHeader('학력'),
                const Note('가장 높은 학위가 ‘최종 학위’로 보여요.', top: 0),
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
                            decoration: const InputDecoration(hintText: '학교'),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          flex: 2,
                          child: TextField(
                            controller: _edu[k]!.$2,
                            decoration: const InputDecoration(hintText: '전공'),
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
                const SectionHeader('재직 · 출강'),
                for (final t in _teach)
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: t.ctl,
                          decoration: const InputDecoration(hintText: '학교'),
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
                if (_teach.length < 8) TextButton(onPressed: () => setState(() => _teach.add(_Row('', 'full'))), child: const Text('+ 추가')),
                const SectionHeader('수상'),
                for (final a in _awards)
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: a.ctl,
                          decoration: const InputDecoration(hintText: '대회 · 순위'),
                        ),
                      ),
                      const SizedBox(width: 6),
                      SizedBox(
                        width: 64,
                        child: TextField(
                          controller: a.year,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(hintText: '연도'),
                        ),
                      ),
                      Checkbox(value: a.flag, onChanged: (v) => setState(() => a.flag = v ?? false)),
                      const Text('국제', style: TextStyle(fontSize: 12)),
                    ],
                  ),
                if (_awards.length < 20) TextButton(onPressed: () => setState(() => _awards.add(_Row())), child: const Text('+ 추가')),
                const SizedBox(height: 8),
                TextField(
                  controller: _judge,
                  minLines: 2,
                  maxLines: 5,
                  decoration: const InputDecoration(labelText: '심사 경력 (한 줄에 하나)', alignLabelWithHint: true),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _perf,
                  minLines: 2,
                  maxLines: 5,
                  decoration: const InputDecoration(labelText: '연주 활동 · 소속 (한 줄에 하나)', alignLabelWithHint: true),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _mgmt,
                  maxLength: 80,
                  decoration: const InputDecoration(labelText: '매니지먼트 (선택)'),
                ),
                const Note('수강생에게는 서류로 확인한 경력만 ‘확인됨’으로 보여요. 증빙은 ‘경력 · 인증 서류’에 올려 주세요.'),
                const SectionHeader('소개'),
                TextField(
                  controller: _line,
                  maxLength: 16,
                  decoration: const InputDecoration(labelText: '대표 경력 한 줄 (16자 · 카드에 보여요)', hintText: '예) 서울대 음대 교수'),
                ),
                Note(_lineStatus()),
                const Padding(
                  padding: EdgeInsets.only(top: 10, bottom: 6),
                  child: Text('전문 분야 (5개까지)', style: TextStyle(fontWeight: FontWeight.w700)),
                ),
                _chips([
                  for (final s in _specialties)
                    PickChip(
                      '#$s',
                      selected: _spec.contains(s),
                      onTap: () {
                        if (!_spec.contains(s) && _spec.length >= 5) return toast(context, '전문 분야는 5개까지 고를 수 있어요.');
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
                  decoration: const InputDecoration(labelText: '가르치는 방식 (400자)', alignLabelWithHint: true),
                ),
              ],
            ),
      bottomNavigationBar: _p == null
          ? null
          : BottomCta(
              child: BusyButton(
                '저장',
                onPressed: () async {
                  final ok = await runAction(context, () async {
                    await Api.updateExpertProfile(_body());
                    await auth.refresh();
                  });
                  if (ok && context.mounted) {
                    toast(context, '저장했어요');
                    Navigator.pop(context);
                  }
                },
              ),
            ),
    );
  }
}

/// 이름 가리기(앱 v14): 사유 · 설명(10~300자) · 증빙(선택) · 동의 → 운영팀 심사. 승인되면 "김OO"로 보이고 사진이 가려진다
const _anonReasons = [('dual_job', '겸직 규정'), ('org_rule', '소속 단체 규정'), ('safety', '신변 보호'), ('other', '기타')];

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
      appBar: AppBar(title: const Text('이름 가리기')),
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
                const Badge2('심사 중'),
                Note('${dateText(a['requestedAt'])} 신청했어요. 승인되면 수강생에게 ‘${a['maskedName'] ?? ''}’으로 보이고 사진이 가려져요.'),
                const SizedBox(height: 12),
                BusyButton(
                  '신청 취소',
                  kind: BtnKind.secondary,
                  onPressed: () async {
                    if (await runAction(context, () => Api.cancelAnonymity()) && context.mounted) _reload();
                  },
                ),
              ] else if (st == 'approved') ...[
                const Badge2('이름 가리기 사용 중', tone: Tone.green),
                Note('수강생에게 ‘${a['maskedName'] ?? ''}’으로 보이고 사진이 가려져요.'),
                const SizedBox(height: 12),
                BusyButton(
                  '이름 다시 보이기',
                  kind: BtnKind.secondary,
                  onPressed: () async {
                    if (await runAction(context, () => Api.cancelAnonymity()) && context.mounted) _reload();
                  },
                ),
              ] else ...[
                if (st == 'rejected' || st == 'revoked')
                  SoftBox(
                    color: Palette.orangeTint,
                    child: Text('${st == 'revoked' ? '운영팀이 실명으로 되돌렸어요' : '반려됐어요'}${a['reviewNote'] != null ? ': ${a['reviewNote']}' : ''}\n사정이 있으면 다시 신청할 수 있어요.'),
                  ),
                const Note('겸직 규정 등으로 실명을 밝히기 어려우면 신청해 주세요. 승인되면 이름이 ‘김OO’처럼 보이고 사진이 가려져요. 경력 · 학력은 그대로 보여요.'),
                const SectionHeader('사유'),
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
                  decoration: const InputDecoration(labelText: '자세한 설명 (10~300자)', alignLabelWithHint: true),
                ),
                OutlinedButton.icon(
                  onPressed: () => runAction(context, () async {
                    final f = await pickFromDevice(PickKind.score);
                    if (f != null) setState(() => _file = f);
                  }),
                  icon: const Icon(Icons.attach_file, size: 18),
                  label: Text(_file?.name ?? '증빙 파일 (선택 · 운영팀만 봐요)', overflow: TextOverflow.ellipsis),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _agree,
                  onChanged: (v) => setState(() => _agree = v ?? false),
                  title: const Text('사실과 다르면 승인이 취소될 수 있다는 것에 동의해요.', style: TextStyle(fontSize: 13.5)),
                ),
                BusyButton(
                  '이름 가리기 신청',
                  onPressed: () async {
                    if (_detail.text.trim().length < 10) return toast(context, '설명을 10자 이상 적어 주세요.');
                    if (!_agree) return toast(context, '동의에 체크해 주세요.');
                    final ok = await runAction(context, () async {
                      final fileId = _file == null ? null : await uploadOne(_file!, purpose: 'verification');
                      await Api.requestAnonymity({'reason': _reason, 'detail': _detail.text.trim(), 'agree': true, 'fileId': ?fileId});
                    });
                    if (ok && context.mounted) {
                      toast(context, '이름 가리기를 신청했어요');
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
