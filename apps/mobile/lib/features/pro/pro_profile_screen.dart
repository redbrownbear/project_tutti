import 'package:material_ui/material_ui.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/i18n/language_tile.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../my/my_sub_screens.dart';
import '../notes/note_screen.dart';
import '../teacher/teacher_screen.dart';
import 'credentials_editor.dart';
import 'profile_v14_screen.dart';
import '../../core/i18n/i18n.dart';

/// 선생님 '내 정보' — 프로필 · 상품 · 접수 설정 · 커리큘럼 · 수업 나이 · 취미 카드 · 같은 곡 할인 · 경력 · 노트.
class ProProfileScreen extends StatelessWidget {
  const ProProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('nav.pro_me')), centerTitle: false),
      body: ListenableBuilder(
        listenable: auth,
        builder: (context, _) {
          final p = auth.expert ?? const <String, dynamic>{};
          final cats = [for (final c in (p['categories'] as List? ?? const [])) trData((c as Map)['name'])];
          return RefreshIndicator(
            onRefresh: auth.refresh,
            child: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              Row(children: [
                Avatar(name: '${p['displayName'] ?? ''}', url: p['photoUrl'] as String?, size: 54, radius: Radii.card),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${p['displayName'] ?? tr('common.teacher')}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                    if (p['headline'] != null) Text('${p['headline']}', style: const TextStyle(fontSize: 13, color: Palette.sub)),
                    if (cats.isNotEmpty) Text(cats.join(' · '), style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  ]),
                ),
              ]),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(child: OutlinedButton(onPressed: () => _editBasic(context, p), child: Text(tr('app.pro_profile.001')))),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(
                    onPressed: p['id'] == null ? null : () => push(context, TeacherScreen(expertId: '${p['id']}')),
                    child: Text(tr('app.pro_profile.002')),
                  ),
                ),
              ]),
              SectionHeader(tr('app.pro_profile.003')),
              _item(context, Icons.sell_outlined, tr('app.pro_profile.004'), const ProServicesScreen()),
              _item(context, Icons.inbox_outlined, tr('app.pro_profile.005'), const ProIntakeScreen()),
              _item(context, Icons.route_outlined, tr('app.pro_profile.006'), const CurriculumScreen()),
              _item(context, Icons.groups_outlined, tr('app.pro_profile.007'), const ProfileV14Screen()),
              _item(context, Icons.visibility_off_outlined, tr('pro.194'), const AnonymityScreen()),
              _item(context, Icons.style_outlined, tr('profile_fields.037'), const HobbyCardScreen()),
              _item(context, Icons.menu_book_outlined, tr('orders.046'), const ProNotesScreen()),
              _item(
                  context,
                  Icons.workspace_premium_outlined,
                  tr('pro.195'),
                  Scaffold(
                    appBar: AppBar(title: Text(tr('app.pro_profile.008'))),
                    body: const SingleChildScrollView(padding: EdgeInsets.fromLTRB(22, 4, 22, 40), child: CredentialsEditor()),
                  )),
              SectionHeader(tr('my.inq_cat.account')),
              _item(context, Icons.notifications_none, tr('app.pro_profile.009'), const NotificationsScreen()),
              _item(context, Icons.settings_outlined, tr('app.pro_profile.010'), const SettingsScreen()),
              const LanguageTile(),
              _item(context, Icons.help_outline, tr('footer.support'), const HelpScreen()),
              const SizedBox(height: 16),
              FilledButton(onPressed: () => auth.setTeacherMode(false), child: Text(tr('header.to_student'))),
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
        title: tr('app.pro_profile.001'),
        fields: [
          FieldSpec('displayName', tr('pro.185'), required: true, value: p['displayName'] as String?, maxLength: 30),
          FieldSpec('headline', tr('app.pro_profile.011'), value: p['headline'] as String?, maxLength: 100),
          FieldSpec('bio', tr('teacher.message'), type: FieldType.textarea, value: p['bio'] as String?, maxLength: 2000),
        ],
        ok: tr('common.save'));
    if (v == null || !context.mounted) return;
    if (await runAction(context, () async {
      await Api.updateExpertProfile({'displayName': v['displayName'], 'headline': v['headline'], 'bio': v['bio']});
      await auth.refresh();
    })) {
      if (context.mounted) toast(context, tr('notes.saved'));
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
      [for (final c in (auth.expert?['categories'] as List? ?? const [])) ('${(c as Map)['id']}', trData(c['name']))];

  static String lessonText(Map? o) {
    if (o == null) return tr('home.hero_title_em');
    final m = [
      if (o['offline'] != null) tr('app.pro_profile.012', {'num': won((o['offline'] as Map)['priceKrw'] as num?)}),
      if (o['online'] != null) tr('app.pro_profile.013', {'num': won((o['online'] as Map)['priceKrw'] as num?)}),
    ].join(' · ');
    return tr('app.pro_profile.014', {'o': o['durationMin'], 'm': m});
  }

  Future<void> _addCrit() async {
    if (_cats.isEmpty) return toast(context, tr('app.pro_profile.015'));
    final v = await showFormSheet(context,
        title: tr('app.pro_profile.016'),
        fields: [
          FieldSpec('categoryId', tr('home.field'), type: FieldType.select, options: _cats),
          FieldSpec('title', tr('pro.053'), required: true, hint: tr('pro.071')),
          FieldSpec('mediaType', tr('pro.072'), type: FieldType.select, options: [for (final e in mediaType.entries) (e.key, e.value)], value: 'video'),
          FieldSpec('priceKrw', tr('pro.073'), type: FieldType.number, required: true),
          FieldSpec('perMinuteKrw', tr('pro.074'), type: FieldType.number, hint: tr('pro.075')),
          FieldSpec('description', tr('pro.063'), type: FieldType.textarea),
        ],
        body: tr('app.pro_profile.017'),
        ok: tr('pro.064'));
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
      if (mounted) toast(context, tr('pro.077'));
      _reload();
    }
  }

  Future<void> _addLesson() async {
    if (_cats.isEmpty) return toast(context, tr('app.pro_profile.015'));
    final v = await showFormSheet(context,
        title: tr('pro.051'),
        body: tr('pro.052'),
        fields: [
          FieldSpec('categoryId', tr('home.field'), type: FieldType.select, options: _cats),
          FieldSpec('title', tr('pro.053'), required: true, hint: tr('pro.054')),
          FieldSpec('durationMin', tr('pro.055'), type: FieldType.number, required: true, value: '60'),
          FieldSpec('offline', tr('pro.083'), type: FieldType.number),
          FieldSpec('location', tr('pro.057'), hint: tr('pro.058')),
          FieldSpec('online', tr('pro.084'), type: FieldType.number),
          FieldSpec('timeNote', tr('pro.061'), hint: tr('pro.062')),
          FieldSpec('description', tr('pro.063'), type: FieldType.textarea),
        ],
        ok: tr('pro.064'));
    if (v == null || !mounted) return;
    final off = intOf(v['offline']);
    final on = intOf(v['online']);
    if (off == null && on == null) return toast(context, tr('pro.065'));
    if (off != null && v['location']!.isEmpty) return toast(context, tr('pro.067'));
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
      if (mounted) toast(context, tr('pro.069'));
      _reload();
    }
  }

  Future<void> _edit(Json s) async {
    final lesson = s['kind'] == 'lesson';
    final byLength = !lesson && ['video', 'audio'].contains(s['mediaType']);
    final v = await showFormSheet(context,
        title: tr('pro.081'),
        body: lesson ? tr('app.pro_profile.018') : null,
        fields: [
          FieldSpec('title', tr('pro.053'), required: true, value: '${s['title'] ?? ''}'),
          if (!lesson) FieldSpec('priceKrw', tr('pro.073'), type: FieldType.number, required: true, value: '${s['priceKrw'] ?? ''}'),
          if (byLength) FieldSpec('perMinuteKrw', tr('app.pro_profile.019'), type: FieldType.number, value: '${s['perMinuteKrw'] ?? ''}'),
          FieldSpec('description', tr('pro.063'), type: FieldType.textarea, value: s['description'] as String?),
        ],
        ok: tr('common.save'));
    if (v == null || !mounted) return;
    if (await runAction(context, () => Api.updateService('${s['id']}', {
          'title': v['title'],
          if (!lesson) 'priceKrw': intOf(v['priceKrw']),
          if (byLength) 'perMinuteKrw': intOf(v['perMinuteKrw']),
          'description': v['description'],
        }))) {
      if (mounted) toast(context, tr('notes.saved'));
      _reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('app.pro_profile.004'))),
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
              Expanded(child: OutlinedButton(onPressed: _addLesson, child: Text(tr('app.pro_profile.020')))),
              const SizedBox(width: 8),
              Expanded(child: FilledButton(onPressed: _addCrit, child: Text(tr('pro.035')))),
            ]),
            if (list.isEmpty) EmptyState(title: tr('pro.048'), body: tr('pro.049')),
            for (final s in list)
              LineCard(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Badge2(s['status'] == 'active' ? tr('note_status.on_sale') : tr('note_status.paused'), tone: s['status'] == 'active' ? Tone.green : Tone.mute),
                    const Spacer(),
                    Text(won(s['priceKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ]),
                  if (s['perMinuteKrw'] != null) Text(tr('app.pro_profile.021', {'num': won(s['perMinuteKrw'] as num?)}), style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  const SizedBox(height: 6),
                  Text('${s['title']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                  Text(
                      '${trData((s['category'] as Map?)?['name'])} · ${s['kind'] == 'lesson' ? lessonText(s['lessonOptions'] as Map?) : tr('app.pro_profile.022', {'s': mediaType[s['mediaType']] ?? s['mediaType']})}',
                      style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  const SizedBox(height: 8),
                  Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                    TextButton(onPressed: () => _edit(s), child: Text(tr('pro.045'))),
                    TextButton(
                      onPressed: () async {
                        if (await runAction(context, () => Api.updateService('${s['id']}', {'status': s['status'] == 'active' ? 'paused' : 'active'}))) _reload();
                      },
                      child: Text(s['status'] == 'active' ? tr('note_status.paused') : tr('pro.040')),
                    ),
                    TextButton(
                      style: TextButton.styleFrom(foregroundColor: Palette.danger),
                      onPressed: () async {
                        if (!await confirmDialog(context,
                            title: tr('pro.078'),
                            body: tr('app.pro_profile.023', {'s': s['title']}),
                            ok: tr('my.delete'),
                            danger: true)) {
                          return;
                        }
                        if (!context.mounted) return;
                        if (await runAction(context, () => Api.updateService('${s['id']}', {'status': 'deleted'}))) _reload();
                      },
                      child: Text(tr('my.delete')),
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
      appBar: AppBar(title: Text(tr('pro.196'))),
      body: AsyncView<(Json, Json?)>(
        key: _key,
        load: _load,
        builder: (context, data, reload) {
          final i = (data.$1['intake'] as Map?)?.cast<String, dynamic>() ?? const {};
          final rd = (data.$2?['repeatDiscount'] as Map?)?.cast<String, dynamic>();
          final paused = i['paused'] == true;
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
            Row(children: [
              Badge2(paused ? tr('pro.171') : i['accepting'] == true ? tr('pro.172') : tr('pro.173'),
                  tone: paused ? Tone.red : i['accepting'] == true ? Tone.green : Tone.orange),
              const SizedBox(width: 8),
              Text(tr('app.pro_profile.025', {'i': i['thisWeekCount'] ?? 0, 'i2': i['weeklyLimit'] != null ? tr('app.pro_profile.024', {'i': i['weeklyLimit']}) : ''}), style: const TextStyle(color: Palette.sub)),
            ]),
            SectionHeader(tr('app.pro_profile.026')),
            TextField(controller: _limit, keyboardType: TextInputType.number, decoration: InputDecoration(hintText: tr('app.pro_profile.027'))),
            Note(tr('pro.179')),
            const SizedBox(height: 10),
            BusyButton(tr('pro.180'), kind: BtnKind.secondary, onPressed: () async {
              final raw = _limit.text.trim();
              await Api.setIntake({'weeklyLimit': raw.isEmpty ? null : intOf(raw)});
              if (!context.mounted) return;
              toast(context, tr('notes.saved'));
              setState(() => _key = UniqueKey());
            }),
            const SizedBox(height: 8),
            BusyButton(paused ? tr('pro.175') : tr('pro.176'), kind: paused ? BtnKind.primary : BtnKind.secondary, onPressed: () async {
              await Api.setIntake({'paused': !paused});
              if (!context.mounted) return;
              toast(context, paused ? tr('pro.182') : tr('pro.181'));
              setState(() => _key = UniqueKey());
            }),
            SectionHeader(tr('app.pro_profile.028')),
            if (rd == null)
              Note(tr('app.pro_profile.029'), top: 0)
            else ...[
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: rd['enabled'] == true,
                title: Text(rd['pct'] == null ? tr('app.pro_profile.030') : tr('app.pro_profile.031', {'rd': rd['pct']})),
                subtitle: Text(tr('app.pro_profile.032')),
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
Future<bool> _saveExtras(BuildContext context, Json body) => runAction(context, () async {
      await Api.updateExpertProfile(body);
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
    if (!empty && _title.text.trim().isEmpty) return toast(context, tr('app.pro_profile.033'));
    final body = empty
        ? {'curriculum': null}
        : {
            'curriculum': {'title': _title.text.trim(), if (_desc.text.trim().isNotEmpty) 'description': _desc.text.trim(), 'steps': steps}
          };
    if (await _saveExtras(context, body) && mounted) {
      toast(context, tr('notes.saved'));
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('app.pro_profile.006'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
        Note(tr('app.pro_profile.034'), top: 0),
        const SizedBox(height: 12),
        TextField(controller: _title, maxLength: 100, decoration: InputDecoration(labelText: tr('my.inq_title'), hintText: tr('app.pro_profile.035'))),
        const SizedBox(height: 8),
        TextField(controller: _desc, maxLength: 1000, minLines: 2, maxLines: 5, decoration: InputDecoration(labelText: tr('app.pro_profile.036'))),
        SectionHeader(tr('app.pro_profile.037', {'_steps': _steps.length, 'maxSteps': maxSteps}),
            trailing: _steps.length >= maxSteps
                ? null
                : TextButton(onPressed: () => setState(() => _steps.add((TextEditingController(), TextEditingController()))), child: Text(tr('app.pro_profile.038')))),
        for (final (i, s) in _steps.indexed)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: 92, child: TextField(controller: s.$1, maxLength: 20, decoration: InputDecoration(hintText: tr('app.pro_profile.039'), counterText: ''))),
              const SizedBox(width: 8),
              Expanded(child: TextField(controller: s.$2, maxLength: 100, decoration: InputDecoration(hintText: tr('app.pro_profile.040'), counterText: ''))),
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
      bottomNavigationBar: BottomCta(child: BusyButton(tr('common.save'), onPressed: _save)),
    );
  }
}

/// 수업 목표(입시 · 취미) · 수업하는 나이
/// 취미 카드 — 한마디 · 보일 두 항목 · 경력 · 곡 · 시간, 취미 코멘트 가격(정책 선택지 중에서)
class HobbyCardScreen extends StatefulWidget {
  const HobbyCardScreen({super.key});

  @override
  State<HobbyCardScreen> createState() => _HobbyCardScreenState();
}

class _HobbyCardScreenState extends State<HobbyCardScreen> {
  static List<(String, String)> get items => [('years', tr('teacher.hobby_years')), ('songs', tr('teacher.hobby_songs')), ('time', tr('teacher.hobby_time')), ('reviewWords', tr('app.pro_profile.041'))];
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
    if (_show.isNotEmpty && _show.length != 2) return toast(context, tr('app.pro_profile.042'));
    String? t(TextEditingController c) => c.text.trim().isEmpty ? null : c.text.trim();
    final body = {
      'hobbyCard': _show.isEmpty
          ? null
          : {'message': ?t(_msg), 'show': _show, 'years': ?t(_years), 'songs': ?t(_songs), 'time': ?t(_time)},
      if (_options.isNotEmpty) 'hobbyPriceKrw': _price,
    };
    if (await _saveExtras(context, body) && mounted) {
      toast(context, tr('notes.saved'));
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('profile_fields.037'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
        Note(tr('app.pro_profile.043'), top: 0),
        const SizedBox(height: 12),
        TextField(controller: _msg, maxLength: 40, decoration: InputDecoration(labelText: tr('app.pro_profile.044'), hintText: tr('app.pro_profile.045'))),
        SectionHeader(tr('app.pro_profile.046'), top: 12),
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
        TextField(controller: _years, maxLength: 40, decoration: InputDecoration(labelText: tr('teacher.hobby_years'), hintText: tr('app.pro_profile.047'))),
        TextField(controller: _songs, maxLength: 100, decoration: InputDecoration(labelText: tr('teacher.hobby_songs'), hintText: tr('app.pro_profile.048'))),
        TextField(controller: _time, maxLength: 40, decoration: InputDecoration(labelText: tr('teacher.hobby_time'), hintText: tr('profile_fields.043'))),
        if (_options.isNotEmpty) ...[
          SectionHeader(tr('profile_fields.022')),
          Wrap(spacing: 8, runSpacing: 8, children: [
            PickChip(tr('app.pro_profile.049'), selected: _price == null, onTap: () => setState(() => _price = null)),
            for (final o in _options) PickChip(won(o), selected: _price == o, onTap: () => setState(() => _price = o)),
          ]),
          Note(tr('app.pro_profile.050')),
        ],
      ]),
      bottomNavigationBar: BottomCta(child: BusyButton(tr('common.save'), onPressed: _save)),
    );
  }
}
