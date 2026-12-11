import 'package:material_ui/material_ui.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../my/my_sub_screens.dart';
import '../notes/note_screen.dart';
import '../teacher/teacher_screen.dart';
import 'credentials_editor.dart';

/// 선생님 '내 정보' — 프로필 · 상품 · 접수 설정 · 커리큘럼 · 수업 나이 · 취미 카드 · 같은 곡 할인 · 경력 · 노트.
class ProProfileScreen extends StatelessWidget {
  const ProProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('내 정보'), centerTitle: false),
      body: ListenableBuilder(
        listenable: auth,
        builder: (context, _) {
          final p = auth.expert ?? const <String, dynamic>{};
          final cats = [for (final c in (p['categories'] as List? ?? const [])) '${(c as Map)['name']}'];
          return RefreshIndicator(
            onRefresh: auth.refresh,
            child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              Row(children: [
                Avatar(name: '${p['displayName'] ?? ''}', url: p['photoUrl'] as String?, size: 54, radius: Radii.card),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${p['displayName'] ?? '선생님'}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                    if (p['headline'] != null) Text('${p['headline']}', style: const TextStyle(fontSize: 13, color: Palette.sub)),
                    if (cats.isNotEmpty) Text(cats.join(' · '), style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  ]),
                ),
              ]),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(child: OutlinedButton(onPressed: () => _editBasic(context, p), child: const Text('프로필 수정'))),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(
                    onPressed: p['id'] == null ? null : () => push(context, TeacherScreen(expertId: '${p['id']}')),
                    child: const Text('보이는 모습'),
                  ),
                ),
              ]),
              const SectionHeader('수업'),
              _item(context, Icons.sell_outlined, '상품 · 가격', const ProServicesScreen()),
              _item(context, Icons.inbox_outlined, '접수 설정 · 같은 곡 할인', const ProIntakeScreen()),
              _item(context, Icons.route_outlined, '커리큘럼', const CurriculumScreen()),
              _item(context, Icons.groups_outlined, '수업 목표 · 수업하는 나이', const TeachTargetScreen()),
              _item(context, Icons.style_outlined, '취미 카드', const HobbyCardScreen()),
              _item(context, Icons.menu_book_outlined, '코멘트 노트', const ProNotesScreen()),
              _item(
                  context,
                  Icons.workspace_premium_outlined,
                  '경력 · 인증 서류 · 소개 영상',
                  Scaffold(
                    appBar: AppBar(title: const Text('경력 · 서류')),
                    body: const SingleChildScrollView(padding: EdgeInsets.fromLTRB(22, 4, 22, 40), child: CredentialsEditor()),
                  )),
              const SectionHeader('계정'),
              _item(context, Icons.notifications_none, '알림', const NotificationsScreen()),
              _item(context, Icons.settings_outlined, '설정 · 알림 받기', const SettingsScreen()),
              _item(context, Icons.help_outline, '고객센터', const HelpScreen()),
              const SizedBox(height: 16),
              FilledButton(onPressed: () => auth.setTeacherMode(false), child: const Text('수강생으로 전환')),
            ]),
          );
        },
      ),
    );
  }

  Widget _item(BuildContext context, IconData icon, String label, Widget screen) => ListTile(
        contentPadding: EdgeInsets.zero,
        leading: Icon(icon, color: Palette.ink, size: 21),
        title: Text(label, style: const TextStyle(fontSize: 14.5)),
        trailing: const Icon(Icons.chevron_right, color: Palette.mute),
        onTap: () => push(context, screen),
      );

  Future<void> _editBasic(BuildContext context, Json p) async {
    final v = await showFormSheet(context,
        title: '프로필 수정',
        fields: [
          FieldSpec('displayName', '활동 이름', required: true, value: p['displayName'] as String?, maxLength: 30),
          FieldSpec('headline', '직함', value: p['headline'] as String?, maxLength: 100),
          FieldSpec('bio', '선생님 한마디', type: FieldType.textarea, value: p['bio'] as String?, maxLength: 2000),
        ],
        ok: '저장');
    if (v == null || !context.mounted) return;
    if (await runAction(context, () async {
      await Api.updateExpertProfile({'displayName': v['displayName'], 'headline': v['headline'], 'bio': v['bio']});
      await auth.refresh();
    })) {
      if (context.mounted) toast(context, '저장했어요');
    }
  }
}

/// 상품 관리 — 코멘트 · 1:1 레슨 상품 추가 · 수정 · 판매 멈춤
class ProServicesScreen extends StatefulWidget {
  const ProServicesScreen({super.key});

  @override
  State<ProServicesScreen> createState() => _ProServicesScreenState();
}

class _ProServicesScreenState extends State<ProServicesScreen> {
  Key _key = UniqueKey();
  void _reload() => setState(() => _key = UniqueKey());

  List<(String, String)> get _cats =>
      [for (final c in (auth.expert?['categories'] as List? ?? const [])) ('${(c as Map)['id']}', '${c['name']}')];

  static String lessonText(Map? o) {
    if (o == null) return '1:1 레슨';
    final m = [
      if (o['offline'] != null) '대면 ${won((o['offline'] as Map)['priceKrw'] as num?)}',
      if (o['online'] != null) '온라인 ${won((o['online'] as Map)['priceKrw'] as num?)}',
    ].join(' · ');
    return '레슨 ${o['durationMin']}분 · $m';
  }

  Future<void> _addCrit() async {
    if (_cats.isEmpty) return toast(context, '프로필에 가르치는 분야가 없어요. 먼저 분야를 정해 주세요.');
    final v = await showFormSheet(context,
        title: '코멘트 상품 추가',
        fields: [
          FieldSpec('categoryId', '분야', type: FieldType.select, options: _cats),
          const FieldSpec('title', '상품 이름', required: true, hint: '예: 연주 코멘트'),
          FieldSpec('mediaType', '받는 자료', type: FieldType.select, options: [for (final e in mediaType.entries) (e.key, e.value)], value: 'video'),
          const FieldSpec('priceKrw', '기본 가격(원)', type: FieldType.number, required: true),
          const FieldSpec('perMinuteKrw', '1분당 추가 금액(원, 영상 · 녹음만 · 선택)', type: FieldType.number, hint: '예: 10000'),
          const FieldSpec('description', '설명', type: FieldType.textarea),
        ],
        body: '영상 · 녹음 코멘트는 정해진 기본 길이를 넘으면 1분마다 더 받을 수 있어요. 비우면 길이와 상관없이 같은 가격이에요.',
        ok: '추가');
    if (v == null || !mounted) return;
    final perMin = ['video', 'audio'].contains(v['mediaType']) ? intOf(v['perMinuteKrw']) : null;
    if (await runAction(context, () => Api.createService({
          'categoryId': v['categoryId'],
          'title': v['title'],
          'mediaType': v['mediaType'],
          'priceKrw': intOf(v['priceKrw']),
          'perMinuteKrw': ?perMin,
          if (v['description']!.isNotEmpty) 'description': v['description'],
        }))) {
      if (mounted) toast(context, '상품을 추가했어요');
      _reload();
    }
  }

  Future<void> _addLesson() async {
    if (_cats.isEmpty) return toast(context, '프로필에 가르치는 분야가 없어요. 먼저 분야를 정해 주세요.');
    final v = await showFormSheet(context,
        title: '1:1 레슨 상품 추가',
        body: '대면 · 온라인 중 여는 방식의 가격을 넣어 주세요(안 여는 방식은 비워 두세요).',
        fields: [
          FieldSpec('categoryId', '분야', type: FieldType.select, options: _cats),
          const FieldSpec('title', '상품 이름', required: true, hint: '예: 1:1 레슨 60분'),
          const FieldSpec('durationMin', '레슨 길이(분)', type: FieldType.number, required: true, value: '60'),
          const FieldSpec('offline', '대면 가격(원)', type: FieldType.number),
          const FieldSpec('location', '대면 장소', hint: '예: 서초동 연습실'),
          const FieldSpec('online', '온라인 가격(원)', type: FieldType.number),
          const FieldSpec('timeNote', '가능 시간 안내', hint: '예: 평일 저녁 7시 이후'),
          const FieldSpec('description', '설명', type: FieldType.textarea),
        ],
        ok: '추가');
    if (v == null || !mounted) return;
    final off = intOf(v['offline']);
    final on = intOf(v['online']);
    if (off == null && on == null) return toast(context, '대면이나 온라인 중 하나는 가격을 넣어 주세요.');
    if (off != null && v['location']!.isEmpty) return toast(context, '대면 레슨은 장소가 필요해요.');
    final prices = [?off, ?on];
    if (await runAction(context, () => Api.createService({
          'kind': 'lesson',
          'categoryId': v['categoryId'],
          'title': v['title'],
          'mediaType': 'other',
          'priceKrw': prices.reduce((a, b) => a < b ? a : b),
          'lessonOptions': {
            'durationMin': intOf(v['durationMin']) ?? 60,
            'weekdays': <int>[],
            if (off != null) 'offline': {'priceKrw': off, 'location': v['location']},
            if (on != null) 'online': {'priceKrw': on},
            if (v['timeNote']!.isNotEmpty) 'timeNote': v['timeNote'],
          },
          if (v['description']!.isNotEmpty) 'description': v['description'],
        }))) {
      if (mounted) toast(context, '레슨 상품을 추가했어요');
      _reload();
    }
  }

  Future<void> _edit(Json s) async {
    final lesson = s['kind'] == 'lesson';
    final byLength = !lesson && ['video', 'audio'].contains(s['mediaType']);
    final v = await showFormSheet(context,
        title: '상품 수정',
        body: lesson ? '레슨 가격 · 방식을 바꾸려면 판매를 멈추고 새 레슨 상품을 만들어 주세요.' : null,
        fields: [
          FieldSpec('title', '상품 이름', required: true, value: '${s['title'] ?? ''}'),
          if (!lesson) FieldSpec('priceKrw', '기본 가격(원)', type: FieldType.number, required: true, value: '${s['priceKrw'] ?? ''}'),
          if (byLength) FieldSpec('perMinuteKrw', '1분당 추가 금액(원, 비우면 같은 가격)', type: FieldType.number, value: '${s['perMinuteKrw'] ?? ''}'),
          FieldSpec('description', '설명', type: FieldType.textarea, value: s['description'] as String?),
        ],
        ok: '저장');
    if (v == null || !mounted) return;
    if (await runAction(context, () => Api.updateService('${s['id']}', {
          'title': v['title'],
          if (!lesson) 'priceKrw': intOf(v['priceKrw']),
          if (byLength) 'perMinuteKrw': intOf(v['perMinuteKrw']),
          'description': v['description'],
        }))) {
      if (mounted) toast(context, '저장했어요');
      _reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('상품 · 가격')),
      body: AsyncView<Json>(
        key: _key,
        load: Api.myServices,
        builder: (context, d, reload) {
          final list = [
            for (final s in (d['services'] as List? ?? const []))
              if ((s as Map)['status'] != 'deleted') s.cast<String, dynamic>()
          ];
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
            Row(children: [
              Expanded(child: OutlinedButton(onPressed: _addLesson, child: const Text('+ 레슨 상품'))),
              const SizedBox(width: 8),
              Expanded(child: FilledButton(onPressed: _addCrit, child: const Text('+ 코멘트 상품'))),
            ]),
            if (list.isEmpty) const EmptyState(title: '아직 만든 상품이 없어요', body: '상품을 추가하면 프로필에 보여요.'),
            for (final s in list)
              LineCard(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Badge2(s['status'] == 'active' ? '판매 중' : '판매 멈춤', tone: s['status'] == 'active' ? Tone.green : Tone.mute),
                    const Spacer(),
                    Text(won(s['priceKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ]),
                  if (s['perMinuteKrw'] != null) Text('기본 길이를 넘으면 1분당 ${won(s['perMinuteKrw'] as num?)}', style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  const SizedBox(height: 6),
                  Text('${s['title']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                  Text(
                      '${(s['category'] as Map?)?['name'] ?? ''} · ${s['kind'] == 'lesson' ? lessonText(s['lessonOptions'] as Map?) : '코멘트 · ${mediaType[s['mediaType']] ?? s['mediaType']}'}',
                      style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  const SizedBox(height: 8),
                  Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                    TextButton(onPressed: () => _edit(s), child: const Text('수정')),
                    TextButton(
                      onPressed: () async {
                        if (await runAction(context, () => Api.updateService('${s['id']}', {'status': s['status'] == 'active' ? 'paused' : 'active'}))) _reload();
                      },
                      child: Text(s['status'] == 'active' ? '판매 멈춤' : '판매 시작'),
                    ),
                    TextButton(
                      style: TextButton.styleFrom(foregroundColor: Palette.danger),
                      onPressed: () async {
                        if (!await confirmDialog(context,
                            title: '상품 삭제',
                            body: '‘${s['title']}’ 상품을 지워요. 프로필에서 바로 사라지고 되살릴 수 없어요. 이미 받은 주문 · 예약은 그대로 진행돼요.',
                            ok: '삭제',
                            danger: true)) {
                          return;
                        }
                        if (!context.mounted) return;
                        if (await runAction(context, () => Api.updateService('${s['id']}', {'status': 'deleted'}))) _reload();
                      },
                      child: const Text('삭제'),
                    ),
                  ]),
                ]),
              ),
          ]);
        },
      ),
    );
  }
}

/// 접수 설정(주간 한도 · 잠시 멈춤)과 같은 곡 다시 신청 할인(비율은 서버 정책값)
class ProIntakeScreen extends StatefulWidget {
  const ProIntakeScreen({super.key});

  @override
  State<ProIntakeScreen> createState() => _ProIntakeScreenState();
}

class _ProIntakeScreenState extends State<ProIntakeScreen> {
  Key _key = UniqueKey();
  final _limit = TextEditingController();

  @override
  void dispose() {
    _limit.dispose();
    super.dispose();
  }

  Future<(Json, Json?)> _load() async {
    final r = await Future.wait([Api.intake(), Api.repeatDiscount().then<Json?>((v) => v).catchError((_) => null)]);
    final i = (r[0]!['intake'] as Map?) ?? const {};
    _limit.text = i['weeklyLimit'] == null ? '' : '${i['weeklyLimit']}';
    return (r[0]!, r[1]);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('접수 설정')),
      body: AsyncView<(Json, Json?)>(
        key: _key,
        load: _load,
        builder: (context, data, reload) {
          final i = (data.$1['intake'] as Map?)?.cast<String, dynamic>() ?? const {};
          final rd = (data.$2?['repeatDiscount'] as Map?)?.cast<String, dynamic>();
          final paused = i['paused'] == true;
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
            Row(children: [
              Badge2(paused ? '잠시 멈춤' : i['accepting'] == true ? '받는 중' : '이번 주 마감',
                  tone: paused ? Tone.red : i['accepting'] == true ? Tone.green : Tone.orange),
              const SizedBox(width: 8),
              Text('이번 주 ${i['thisWeekCount'] ?? 0}건${i['weeklyLimit'] != null ? ' / ${i['weeklyLimit']}건' : ''}', style: const TextStyle(color: Palette.sub)),
            ]),
            const SectionHeader('주간 접수 한도'),
            TextField(controller: _limit, keyboardType: TextInputType.number, decoration: const InputDecoration(hintText: '비우면 한도 없음')),
            const Note('한도를 채우면 그 주(월요일 0시 기준)는 새 코멘트 신청을 자동으로 마감해요.'),
            const SizedBox(height: 10),
            BusyButton('한도 저장', kind: BtnKind.secondary, onPressed: () async {
              final raw = _limit.text.trim();
              await Api.setIntake({'weeklyLimit': raw.isEmpty ? null : intOf(raw)});
              if (!context.mounted) return;
              toast(context, '저장했어요');
              setState(() => _key = UniqueKey());
            }),
            const SizedBox(height: 8),
            BusyButton(paused ? '접수 다시 받기' : '접수 잠시 멈추기', kind: paused ? BtnKind.primary : BtnKind.secondary, onPressed: () async {
              await Api.setIntake({'paused': !paused});
              if (!context.mounted) return;
              toast(context, paused ? '다시 신청을 받아요' : '새 신청을 잠시 받지 않아요');
              setState(() => _key = UniqueKey());
            }),
            const SectionHeader('같은 곡 다시 신청 할인'),
            if (rd == null)
              const Note('준비 중이에요.', top: 0)
            else ...[
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: rd['enabled'] == true,
                title: Text(rd['pct'] == null ? '같은 곡 할인 받기' : '같은 곡 ${rd['pct']}% 할인 받기'),
                subtitle: const Text('코멘트를 받은 수강생이 같은 곡을 다시 신청하면 할인해요. 비율은 운영 정책을 따라요.'),
                onChanged: (on) async {
                  if (await runAction(context, () => Api.setRepeatDiscount(on))) setState(() => _key = UniqueKey());
                },
              ),
            ],
          ]);
        },
      ),
    );
  }
}

/// 프로필 확장 항목 저장 후 내 정보 다시 읽기
Future<bool> _saveExtras(BuildContext context, Json body, String what) => runAction(context, () async {
      await Api.updateExpertExtras(body, what);
      await auth.refresh();
    });

/// 커리큘럼 — 제목 · 설명 · 단계(기간 + 내용, 최대 8개)
class CurriculumScreen extends StatefulWidget {
  const CurriculumScreen({super.key});

  @override
  State<CurriculumScreen> createState() => _CurriculumScreenState();
}

class _CurriculumScreenState extends State<CurriculumScreen> {
  static const maxSteps = 8;
  late final Json _c = (auth.expert?['curriculum'] as Map?)?.cast<String, dynamic>() ?? const {};
  late final _title = TextEditingController(text: '${_c['title'] ?? ''}');
  late final _desc = TextEditingController(text: '${_c['description'] ?? ''}');
  late final List<(TextEditingController, TextEditingController)> _steps = [
    for (final s in (_c['steps'] as List? ?? const []).cast<Map>())
      (TextEditingController(text: '${s['period'] ?? ''}'), TextEditingController(text: '${s['content'] ?? ''}')),
  ];

  @override
  void dispose() {
    _title.dispose();
    _desc.dispose();
    for (final s in _steps) {
      s.$1.dispose();
      s.$2.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final steps = [
      for (final s in _steps)
        if (s.$1.text.trim().isNotEmpty && s.$2.text.trim().isNotEmpty) {'period': s.$1.text.trim(), 'content': s.$2.text.trim()}
    ];
    final empty = _title.text.trim().isEmpty && steps.isEmpty;
    if (!empty && _title.text.trim().isEmpty) return toast(context, '커리큘럼 제목을 넣어 주세요.');
    final body = empty
        ? {'curriculum': null}
        : {
            'curriculum': {'title': _title.text.trim(), if (_desc.text.trim().isNotEmpty) 'description': _desc.text.trim(), 'steps': steps}
          };
    if (await _saveExtras(context, body, '커리큘럼') && mounted) {
      toast(context, '저장했어요');
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('커리큘럼')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
        const Note('수강생 프로필에 보이는 수업 흐름이에요. 모두 비우고 저장하면 커리큘럼을 숨겨요.', top: 0),
        const SizedBox(height: 12),
        TextField(controller: _title, maxLength: 100, decoration: const InputDecoration(labelText: '제목', hintText: '예: 입시 6개월 완성')),
        const SizedBox(height: 8),
        TextField(controller: _desc, maxLength: 1000, minLines: 2, maxLines: 5, decoration: const InputDecoration(labelText: '어떻게 가르치나요 (선택)')),
        SectionHeader('단계 ${_steps.length}/$maxSteps',
            trailing: _steps.length >= maxSteps
                ? null
                : TextButton(onPressed: () => setState(() => _steps.add((TextEditingController(), TextEditingController()))), child: const Text('+ 단계'))),
        for (final (i, s) in _steps.indexed)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: 92, child: TextField(controller: s.$1, maxLength: 20, decoration: const InputDecoration(hintText: '1~2주', counterText: ''))),
              const SizedBox(width: 8),
              Expanded(child: TextField(controller: s.$2, maxLength: 100, decoration: const InputDecoration(hintText: '무엇을 하나요', counterText: ''))),
              IconButton(
                onPressed: () => setState(() {
                  final r = _steps.removeAt(i);
                  r.$1.dispose();
                  r.$2.dispose();
                }),
                icon: const Icon(Icons.close, size: 18, color: Palette.mute),
              ),
            ]),
          ),
      ]),
      bottomNavigationBar: BottomCta(child: BusyButton('저장', onPressed: _save)),
    );
  }
}

/// 수업 목표(입시 · 취미) · 수업하는 나이
class TeachTargetScreen extends StatefulWidget {
  const TeachTargetScreen({super.key});

  @override
  State<TeachTargetScreen> createState() => _TeachTargetScreenState();
}

class _TeachTargetScreenState extends State<TeachTargetScreen> {
  late final Set<String> _ages = {for (final a in (auth.expert?['teachAges'] as List? ?? const [])) '$a'};
  late final Set<String> _goals = {for (final a in (auth.expert?['lessonGoals'] as List? ?? const [])) '$a'};

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('수업 목표 · 나이')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
        const SectionHeader('수업 목표', top: 4),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final g in const [('major', '입시 · 전공'), ('hobby', '취미')])
            PickChip(g.$2, selected: _goals.contains(g.$1), onTap: () => setState(() => _goals.contains(g.$1) ? _goals.remove(g.$1) : _goals.add(g.$1))),
        ]),
        const SectionHeader('수업하는 나이'),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final a in teachAges)
            PickChip(a.$2, selected: _ages.contains(a.$1), onTap: () => setState(() => _ages.contains(a.$1) ? _ages.remove(a.$1) : _ages.add(a.$1))),
        ]),
        const Note('한 가지 이상 골라 주세요.'),
      ]),
      bottomNavigationBar: BottomCta(
        child: BusyButton('저장', onPressed: () async {
          if (_ages.isEmpty) return toast(context, '수업하는 나이를 한 가지는 골라 주세요.');
          if (await _saveExtras(context, {'teachAges': _ages.toList(), 'lessonGoals': _goals.toList()}, '수업 목표 · 나이') && context.mounted) {
            toast(context, '저장했어요');
            Navigator.pop(context);
          }
        }),
      ),
    );
  }
}

/// 취미 카드 — 한마디 · 보일 두 항목 · 경력 · 곡 · 시간, 취미 코멘트 가격(정책 선택지 중에서)
class HobbyCardScreen extends StatefulWidget {
  const HobbyCardScreen({super.key});

  @override
  State<HobbyCardScreen> createState() => _HobbyCardScreenState();
}

class _HobbyCardScreenState extends State<HobbyCardScreen> {
  static const items = [('years', '취미 레슨 경력'), ('songs', '다뤄 주는 곡'), ('time', '수업 시간'), ('reviewWords', '후기에서 많이 나온 말(자동)')];
  late final Json _h = (auth.expert?['hobbyCard'] as Map?)?.cast<String, dynamic>() ?? const {};
  late final _msg = TextEditingController(text: '${_h['message'] ?? ''}');
  late final _years = TextEditingController(text: '${_h['years'] ?? ''}');
  late final _songs = TextEditingController(text: '${_h['songs'] ?? ''}');
  late final _time = TextEditingController(text: '${_h['time'] ?? ''}');
  late final List<String> _show = [for (final s in (_h['show'] as List? ?? const [])) '$s'];
  int? _price = (auth.expert?['hobbyPriceKrw'] as num?)?.toInt();
  List<int> _options = const [];

  @override
  void initState() {
    super.initState();
    // 취미 코멘트 가격 선택지는 서버 정책값(GET /experts/profile의 hobbyPricePolicy)
    Api.myExpertProfile().then((r) {
      final opts = ((r['hobbyPricePolicy'] as Map?)?['optionsKrw'] as List?)?.map((e) => (e as num).toInt()).toList();
      if (mounted && opts != null) setState(() => _options = opts);
    }).catchError((_) {});
  }

  @override
  void dispose() {
    for (final c in [_msg, _years, _songs, _time]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (_show.isNotEmpty && _show.length != 2) return toast(context, '카드에 보일 항목을 두 가지 골라 주세요.');
    String? t(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    final body = {
      'hobbyCard': _show.isEmpty
          ? null
          : {'message': ?t(_msg), 'show': _show, 'years': ?t(_years), 'songs': ?t(_songs), 'time': ?t(_time)},
      if (_options.isNotEmpty) 'hobbyPriceKrw': _price,
    };
    if (await _saveExtras(context, body, '취미 카드') && mounted) {
      toast(context, '저장했어요');
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('취미 카드')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
        const Note('취미로 배우는 수강생에게 보이는 카드예요. 보일 항목을 두 가지 골라 주세요(모두 끄면 카드를 숨겨요).', top: 0),
        const SizedBox(height: 12),
        TextField(controller: _msg, maxLength: 40, decoration: const InputDecoration(labelText: '한마디', hintText: '예: 처음이어도 괜찮아요')),
        const SectionHeader('카드에 보일 두 항목', top: 12),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final it in items)
            PickChip(it.$2, selected: _show.contains(it.$1), onTap: () => setState(() {
                  if (_show.contains(it.$1)) {
                    _show.remove(it.$1);
                  } else {
                    if (_show.length >= 2) _show.removeAt(0);
                    _show.add(it.$1);
                  }
                })),
        ]),
        const SizedBox(height: 14),
        TextField(controller: _years, maxLength: 40, decoration: const InputDecoration(labelText: '취미 레슨 경력', hintText: '예: 취미 레슨 8년')),
        TextField(controller: _songs, maxLength: 100, decoration: const InputDecoration(labelText: '다뤄 주는 곡', hintText: '예: 드라마 OST, 쇼팽 녹턴')),
        TextField(controller: _time, maxLength: 40, decoration: const InputDecoration(labelText: '수업 시간', hintText: '예: 평일 저녁 · 주말')),
        if (_options.isNotEmpty) ...[
          const SectionHeader('취미 코멘트 가격'),
          Wrap(spacing: 8, runSpacing: 8, children: [
            PickChip('기본값', selected: _price == null, onTap: () => setState(() => _price = null)),
            for (final o in _options) PickChip(won(o), selected: _price == o, onTap: () => setState(() => _price = o)),
          ]),
          const Note('기본값은 운영 정책에 따라 코멘트 가격에서 정해져요.'),
        ],
      ]),
      bottomNavigationBar: BottomCta(child: BusyButton('저장', onPressed: _save)),
    );
  }
}
