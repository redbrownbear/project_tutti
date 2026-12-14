import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../../core/ui/youtube.dart';
import '../home/expert_widgets.dart';
import '../lesson/booking_screen.dart';
import '../login/login_screen.dart';
import '../notes/note_screen.dart';
import '../request/request_screen.dart';
import '../../core/i18n/i18n.dart';

/// 선생님 프로필 — 소개 · 수업 나이 · 커리큘럼 · 취미 카드 · 서비스 안내 탭 · 경력 · 영상 · 노트 · 리뷰.
class TeacherScreen extends StatelessWidget {
  const TeacherScreen({super.key, required this.expertId});
  final String expertId;

  Future<Json> _load() async {
    final r = await Future.wait([Api.expert(expertId), Api.expertServices(expertId)]);
    favorites.ensure();
    return {'expert': r[0]['expert'], 'services': r[1]['services'] ?? const []};
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(actions: [Padding(padding: const EdgeInsets.only(right: 12), child: FavHeart(expertId, size: 34, onPhoto: false))]),
      body: AsyncView<Json>(
        load: _load,
        builder: (context, d, _) => _Profile(expert: (d['expert'] as Map).cast<String, dynamic>(), services: [
          for (final s in d['services'] as List) (s as Map).cast<String, dynamic>(),
        ]),
      ),
    );
  }
}

class _Profile extends StatefulWidget {
  const _Profile({required this.expert, required this.services});
  final Json expert;
  final List<Json> services;

  @override
  State<_Profile> createState() => _ProfileState();
}

class _ProfileState extends State<_Profile> {
  int _tab = 0;
  Json? _intake;
  late final Future<Json> _reviews = Api.expertReviews(id);
  late final Future<Json> _creds = Api.expertCredentials(id);

  String get id => '${widget.expert['id']}';
  Json get t => widget.expert;

  @override
  void initState() {
    super.initState();
    Api.expertIntake(id).then((i) => mounted ? setState(() => _intake = i) : null).catchError((_) => null);
  }

  List<Json> get _crit => widget.services.where((s) => s['kind'] == 'crit').toList();
  List<Json> get _lessons => widget.services.where((s) => s['kind'] == 'lesson').toList();

  /// 서비스 탭: 연주 코멘트 · 온라인 레슨 · 대면 레슨(여는 것만)
  List<(String, String)> get _tabs => [
        if (_crit.isNotEmpty) ('crit', tr('teacher.crit_name')),
        if (_lessons.any((s) => (s['lessonOptions'] as Map?)?['online'] != null)) ('online', tr('teacher.online_name')),
        if (_lessons.any((s) => (s['lessonOptions'] as Map?)?['offline'] != null)) ('offline', tr('teacher.offline_name')),
      ];

  @override
  Widget build(BuildContext context) {
    final name = (t['displayName'] as String?) ?? tr('home.no_name');
    final cats = [for (final c in (t['categories'] as List? ?? const [])) trData((c as Map)['name'])];
    final tabs = _tabs;
    final tab = tabs.isEmpty ? null : tabs[_tab.clamp(0, tabs.length - 1)];
    return ListView(padding: const EdgeInsets.fromLTRB(22, 0, 22, 48), children: [
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Avatar(name: name, url: (t['photoUrl'] ?? t['avatarUrl']) as String?, size: 84, radius: 20),
        const SizedBox(width: 16),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(cats.join(' · '), style: const TextStyle(fontSize: 12, color: Palette.orangeDark, fontWeight: FontWeight.w600)),
            const SizedBox(height: 4),
            Text(name, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700, height: 1.2)),
            if ([t['careerLine'], t['headline']].any((x) => x is String && x.isNotEmpty)) ...[
              const SizedBox(height: 4),
              Text([t['careerLine'], t['headline']].whereType<String>().where((x) => x.isNotEmpty).join(' · '), style: const TextStyle(fontSize: 13.5, color: Palette.sub)),
            ],
            if (_headChips().isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(spacing: 6, runSpacing: 6, children: [for (final c in _headChips()) Badge2(c)]),
            ],
            if (t['verified'] == true) ...[const SizedBox(height: 8), Badge2(tr('app.teacher.001'), tone: Tone.green)],
          ]),
        ),
      ]),
      const SizedBox(height: 18),
      _kpi(),
      if ((t['bio'] as String?)?.isNotEmpty ?? false) ...[
        SectionHeader(tr('join.bio')),
        Text('${t['bio']}', style: const TextStyle(fontSize: 14, height: 1.7)),
      ],
      ..._career(),
      if ((t['teachingStyle'] as String?)?.isNotEmpty ?? false) ...[
        SectionHeader(tr('teacher.teaching_style')),
        Text('${t['teachingStyle']}', style: const TextStyle(fontSize: 14, height: 1.7)),
      ],
      ..._ages(),
      ..._curriculum(),
      ..._hobby(),
      SectionHeader(tr('teacher.service_guide')),
      if (tab == null)
        EmptyState(title: tr('app.teacher.002'), compact: true)
      else ...[
        if (tabs.length > 1) Segmented(labels: [for (final x in tabs) x.$2], index: tabs.indexOf(tab), onChanged: (i) => setState(() => _tab = i)),
        const SizedBox(height: 12),
        tab.$1 == 'crit' ? _critPanel() : _lessonPanel(tab.$1),
      ],
      SectionHeader(tr('app.teacher.003')),
      AsyncView<Json>(load: () => _creds, compact: true, builder: (_, c, _) => _credentials(c)),
      SectionHeader(tr('teacher.media')),
      AsyncView<Json>(load: () => _creds, compact: true, builder: (_, c, _) => _media(c['media'] as List? ?? const [])),
      SectionHeader(tr('orders.046')),
      AsyncView<Json>(
        load: () => Api.notes({'expertId': id}),
        compact: true,
        builder: (context, r, _) {
          final notes = r['notes'] as List? ?? const [];
          if (notes.isEmpty) return Note(tr('app.teacher.004'), top: 0);
          return Column(children: [
            for (final n in notes.cast<Map>())
              LineCard(
                onTap: () => push(context, NoteScreen(noteId: '${n['id']}')),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${n['title']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                      Text(tr('app.teacher.005', {'composer': n['composer'] != null ? '${n['composer']} · ' : '', 'n': n['pageCount']}),
                          style: const TextStyle(fontSize: 12, color: Palette.mute)),
                    ]),
                  ),
                  Text(won(n['priceKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                ]),
              ),
          ]);
        },
      ),
      SectionHeader(tr('teacher.reviews')),
      AsyncView<Json>(load: () => _reviews, compact: true, builder: (_, r, _) => _reviewList(r)),
      const SizedBox(height: 20),
      Align(
        alignment: Alignment.centerRight,
        child: TextButton(onPressed: _report, style: TextButton.styleFrom(foregroundColor: Palette.mute), child: Text(tr('teacher.report'))),
      ),
    ]);
  }

  /// 앱 v14 머리 칩: 현직 교수 · 현역 연주자 · 심사위원 경력 · #전문 분야
  List<String> _headChips() {
    final t = this.t;
    final c = (t['career'] as Map?) ?? const {};
    final teaching = (c['teaching'] as List?) ?? const [];
    return [
      if (teaching.any((x) => ['full', 'assoc', 'adjunct'].contains((x as Map)['role']))) tr('teacher.chip_professor'),
      if (((c['performing'] as List?) ?? const []).isNotEmpty) tr('filter.career_performer'),
      if (((c['judging'] as List?) ?? const []).isNotEmpty) tr('teacher.chip_judge'),
      for (final s in ((t['specialties'] as List?) ?? const [])) '#${trData(s)}',
    ];
  }

  /// 경력 패널(앱 v14): 학력 · 출강 · 수상 · 심사 · 연주 활동 · 매니지먼트
  List<Widget> _career() {
    final c = (t['career'] as Map?) ?? const {};
    final deg = {'hs': tr('degree.hs'), 'un': tr('degree.un'), 'ms': tr('degree.ms'), 'dr': tr('filter.degree_dr')};
    final role = {'full': tr('role.full'), 'assoc': tr('role.assoc'), 'adjunct': tr('role.adjunct'), 'lecturer': tr('role.lecturer'), 'arts_school': tr('role.arts_school')};
    final rows = <(String, String)>[
      for (final e in ((c['education'] as List?) ?? const [])) (deg[(e as Map)['level']] ?? tr('teacher.education'), [e['school'], e['major']].whereType<String>().join(' · ')),
      for (final e in ((c['teaching'] as List?) ?? const [])) (tr('home.row_teaching'), '${(e as Map)['school']} · ${role[e['role']] ?? ''}'),
      for (final e in ((c['awards'] as List?) ?? const [])) (tr('home.row_awards'), '${(e as Map)['title']}${e['year'] != null ? ' (${e['year']})' : ''}${e['intl'] == true ? tr('app.teacher.006') : ''}'),
      for (final e in ((c['judging'] as List?) ?? const [])) (tr('teacher.judging'), '$e'),
      for (final e in ((c['performing'] as List?) ?? const [])) (tr('teacher.performing'), '$e'),
      if (c['management'] != null) (tr('teacher.management'), '${c['management']}'),
    ];
    if (rows.isEmpty) return const [];
    return [SectionHeader(tr('filter.career')), KeyValues(rows), Note(tr('app.teacher.007'))];
  }

  Widget _kpi() => FutureBuilder<Json>(
        future: _reviews,
        builder: (context, snap) {
          final s = (snap.data?['summary'] as Map?) ?? const {};
          Widget cell(String label, String v) => Expanded(
                child: Column(children: [
                  Text(v, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 2),
                  Text(label, style: const TextStyle(fontSize: 11.5, color: Palette.mute)),
                ]),
              );
          final reply = t['avgReplyDays'] as num?;
          return Container(
            padding: const EdgeInsets.symmetric(vertical: 14),
            decoration: BoxDecoration(color: Palette.soft, borderRadius: BorderRadius.circular(Radii.card)),
            child: Row(children: [
              cell(tr('teacher.total_comments'), '${s['completedCount'] ?? '-'}'),
              cell(tr('teacher.rating'), s['averageStars'] == null ? '-' : '★ ${s['averageStars']}'),
              reply != null ? cell(tr('teacher.avg_reply'), tr('app.teacher.008', {'reply': reply})) : cell(tr('app.teacher.009'), '${s['reviewCount'] ?? '-'}'),
            ]),
          );
        },
      );

  List<Widget> _ages() {
    final ages = [for (final a in (t['teachAges'] as List? ?? const [])) '$a'];
    if (ages.isEmpty) return const [];
    return [
      SectionHeader(tr('teacher.teach_ages')),
      Row(children: [
        for (final a in teachAges)
          Expanded(
            child: Container(
              margin: const EdgeInsets.only(right: 6),
              padding: const EdgeInsets.symmetric(vertical: 10),
              decoration: BoxDecoration(
                color: ages.contains(a.$1) ? Palette.paper : Palette.soft,
                border: Border.all(color: ages.contains(a.$1) ? Palette.ink : Palette.line2),
                borderRadius: BorderRadius.circular(Radii.control),
              ),
              child: Column(children: [
                Icon(ages.contains(a.$1) ? Icons.check : Icons.remove, size: 16, color: ages.contains(a.$1) ? Palette.orange : Palette.faint),
                Text(a.$2, textAlign: TextAlign.center, style: TextStyle(fontSize: 11, color: ages.contains(a.$1) ? Palette.ink : Palette.mute)),
              ]),
            ),
          ),
      ]),
      if (!ages.contains('kid')) Note(tr('teacher.no_kids')),
    ];
  }

  List<Widget> _curriculum() {
    final c = (t['curriculum'] as Map?)?.cast<String, dynamic>();
    if (c == null || (c['title'] == null && (c['steps'] as List?)?.isEmpty != false)) return const [];
    return [
      SectionHeader(tr('teacher.curriculum')),
      if (c['title'] != null) Text('${c['title']}', style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700)),
      if (c['description'] != null) Note('${c['description']}', color: Palette.sub, top: 6),
      const SizedBox(height: 8),
      for (final s in (c['steps'] as List? ?? const []).cast<Map>())
        Container(
          padding: const EdgeInsets.symmetric(vertical: 9),
          decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 72, child: Text('${s['period'] ?? ''}', style: const TextStyle(fontSize: 13, color: Palette.orangeDark, fontWeight: FontWeight.w600))),
            Expanded(child: Text('${s['content'] ?? ''}', style: const TextStyle(fontSize: 13.5))),
          ]),
        ),
    ];
  }

  List<Widget> _hobby() {
    final h = (t['hobbyCard'] as Map?)?.cast<String, dynamic>();
    if (h == null || h['message'] == null) return const [];
    final labels = {'years': tr('teacher.hobby_years'), 'songs': tr('teacher.hobby_songs'), 'time': tr('teacher.hobby_time'), 'reviewWords': tr('teacher.hobby_words')};
    final show = [for (final k in (h['show'] as List? ?? const [])) '$k'];
    return [
      SectionHeader(tr('teacher.for_hobby')),
      SoftBox(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('“${h['message']}”', style: const TextStyle(fontSize: 14.5, color: Palette.ink, fontWeight: FontWeight.w600)),
          const SizedBox(height: 8),
          KeyValues([for (final k in show) if (h[k] != null) (labels[k] ?? k, h[k] is List ? (h[k] as List).join(' · ') : '${h[k]}')]),
          if (h['priceKrw'] != null) Note(tr('app.teacher.010', {'num': wonShort(h['priceKrw'] as num)}), color: Palette.ink),
        ]),
      ),
    ];
  }

  bool get _accepting => _intake == null || _intake!['accepting'] != false;

  Widget _critPanel() {
    final policies = (t['policies'] as Map?)?.cast<String, dynamic>() ?? const {};
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(border: Border.all(color: Palette.line), borderRadius: BorderRadius.circular(Radii.card)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(tr('app.teacher.011'), style: TextStyle(fontSize: 13.5, height: 1.55)),
        const SizedBox(height: 12),
        _Steps([tr('app.teacher.012'), tr('app.teacher.013'), tr('app.teacher.014')]),
        const SizedBox(height: 12),
        _Gets([tr('app.teacher.015'), tr('teacher.crit_get2'), tr('app.teacher.016'), tr('app.teacher.017')]),
        if (policies.isNotEmpty) ...[
          const SizedBox(height: 10),
          KeyValues([
            if (policies['deliveryDays'] != null) (tr('step.arrived'), tr('app.teacher.018', {'policies': policies['deliveryDays']})),
            if (policies['baseMinutes'] != null) (tr('app.teacher.019'), tr('app.teacher.020', {'policies': policies['baseMinutes']})),
            if (policies['repeatDiscount'] != null) (tr('app.teacher.021'), '${policies['repeatDiscount']}'),
          ]),
        ],
        const SizedBox(height: 6),
        for (final s in _crit) ...[
          const Divider(height: 24),
          Row(children: [
            Expanded(child: Text('${s['title']}', style: const TextStyle(fontWeight: FontWeight.w600))),
            Text(won(s['priceKrw'] as num?), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          ]),
          if ((s['description'] as String?)?.isNotEmpty ?? false) Note('${s['description']}'),
          Note(tr('app.teacher.022', {'s': mediaType[s['mediaType']] ?? s['mediaType']})),
          const SizedBox(height: 10),
          _accepting
              ? FilledButton(onPressed: () => _request(s), child: Text(tr('home.how3')))
              : FilledButton(
                  onPressed: null, child: Text(_intake?['paused'] == true ? tr('teacher.paused') : tr('teacher.week_full'))),
        ],
      ]),
    );
  }

  Widget _lessonPanel(String mode) {
    final list = _lessons.where((s) => (s['lessonOptions'] as Map?)?[mode] != null).toList();
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(border: Border.all(color: Palette.line), borderRadius: BorderRadius.circular(Radii.card)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(mode == 'online' ? tr('app.teacher.023') : tr('app.teacher.024'),
            style: const TextStyle(fontSize: 13.5, height: 1.55)),
        const SizedBox(height: 12),
        _Steps([tr('app.teacher.025'), tr('app.teacher.026'), tr('app.teacher.027')]),
        const SizedBox(height: 6),
        Note(tr('app.teacher.028')),
        for (final s in list) ...[
          const Divider(height: 24),
          Builder(builder: (context) {
            final o = (s['lessonOptions'] as Map).cast<String, dynamic>();
            final m = (o[mode] as Map).cast<String, dynamic>();
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Expanded(child: Text('${s['title']}', style: const TextStyle(fontWeight: FontWeight.w600))),
                Text(tr('app.teacher.029', {'num': won(m['priceKrw'] as num?), 'o': o['durationMin'] ?? 60}), style: const TextStyle(fontWeight: FontWeight.w700)),
              ]),
              if (mode == 'offline' && m['location'] != null) Note(tr('app.teacher.030', {'m': m['location']})),
              if (o['timeNote'] != null) Note('${o['timeNote']}'),
              const SizedBox(height: 10),
              FilledButton(onPressed: () => _book(s, mode), child: Text(tr('app.teacher.031'))),
            ]);
          }),
        ],
      ]),
    );
  }

  Future<void> _request(Json s) async {
    if (!auth.loggedIn) {
      await push(context, const LoginScreen());
      if (!auth.loggedIn || !mounted) return;
    }
    if (mounted) push(context, RequestScreen(expert: t, service: s));
  }

  Future<void> _book(Json s, String mode) async {
    if (!auth.loggedIn) {
      await push(context, const LoginScreen());
      if (!auth.loggedIn || !mounted) return;
    }
    if (mounted) push(context, BookingScreen(expert: t, service: s, mode: mode));
  }

  Widget _credentials(Json c) {
    final schools = (c['schools'] as List? ?? const []).cast<Map>();
    final creds = (c['credentials'] as List? ?? const []).cast<Map>();
    final facts = [c['ageBand'], professorType[c['professorType']]].whereType<String>().toList();
    if (schools.isEmpty && creds.isEmpty && facts.isEmpty) return Note(tr('credentials.080'), top: 0);
    String by(String rel) => schools.where((s) => s['relation'] == rel).map((s) => '${s['name']}${s['detail'] != null ? '(${s['detail']})' : ''}').join(', ');
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (facts.isNotEmpty) Text(facts.join(' · '), style: const TextStyle(fontSize: 13, color: Palette.sub)),
      KeyValues([
        if (by('alumni').isNotEmpty) (tr('credentials.077'), by('alumni')),
        if (by('teaching').isNotEmpty) (tr('credentials.078'), by('teaching')),
      ]),
      for (final x in creds)
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(tr('app.teacher.032', {'x': docKind[x['kind']] ?? '', 'x2': x['title']}), style: const TextStyle(fontSize: 13.5)),
        ),
    ]);
  }

  Widget _media(List media) {
    if (media.isEmpty) return Note(tr('credentials.075'), top: 0);
    return SizedBox(
      height: 130,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: media.length,
        separatorBuilder: (_, _) => const SizedBox(width: 10),
        itemBuilder: (context, i) {
          final m = (media[i] as Map).cast<String, dynamic>();
          final yid = youtubeIdOf('${m['url']}');
          return GestureDetector(
            // 유튜브는 앱 안에서 재생(바깥 앱으로 넘어가지 않음), 그 밖의 주소만 바깥으로
            onTap: () => yid == null
                ? launchUrl(Uri.parse('${m['url']}'), mode: LaunchMode.externalApplication)
                : showModalBottomSheet<void>(
                    context: context,
                    isScrollControlled: true,
                    builder: (_) => SafeArea(
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 20),
                        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                          YoutubeView(yid),
                          if (m['title'] != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text('${m['title']}')),
                        ]),
                      ),
                    ),
                  ),
            child: SizedBox(
              width: 176,
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(Radii.control),
                  child: Stack(alignment: Alignment.center, children: [
                    Container(width: 176, height: 99, color: Palette.ink),
                    if (yid != null)
                      Image.network('https://i.ytimg.com/vi/$yid/mqdefault.jpg',
                          width: 176, height: 99, fit: BoxFit.cover, errorBuilder: (_, _, _) => const SizedBox.shrink()),
                    const Icon(Icons.play_circle_fill, color: Colors.white, size: 34),
                  ]),
                ),
                const SizedBox(height: 4),
                Text('${m['title'] ?? tr('credentials.043')}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)),
              ]),
            ),
          );
        },
      ),
    );
  }

  Widget _reviewList(Json r) {
    final list = (r['reviews'] as List? ?? const []).cast<Map>();
    final s = (r['summary'] as Map?) ?? const {};
    if (list.isEmpty) return Note(s['completedCount'] != null && s['completedCount'] != 0 ? tr('app.teacher.033', {'s': s['completedCount']}) : tr('app.teacher.034'), top: 0);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(tr('app.teacher.035', {'s': s['averageStars'] ?? '-', 's2': s['reviewCount']}), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
      for (final x in list.take(20))
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${'★' * (x['stars'] as num).toInt()}${'☆' * (5 - (x['stars'] as num).toInt())}  ${x['author'] ?? tr('teacher.deleted_member')} · ${dateText(x['createdAt'])}',
                style: const TextStyle(fontSize: 12, color: Palette.mute)),
            if ((x['tags'] as List?)?.isNotEmpty ?? false)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Wrap(spacing: 6, runSpacing: 6, children: [for (final tag in x['tags'] as List) Badge2('$tag')]),
              ),
            if (x['body'] != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text('${x['body']}', style: const TextStyle(fontSize: 13.5, height: 1.6))),
          ]),
        ),
    ]);
  }

  Future<void> _report() async {
    if (!auth.loggedIn) {
      await push(context, const LoginScreen());
      return;
    }
    if (!mounted) return;
    final v = await showFormSheet(context,
        title: tr('teacher.report_title'),
        body: tr('teacher.report_body'),
        fields: [
          FieldSpec('reason', tr('teacher.reason'), type: FieldType.select, options: [
            (tr('teacher.report_fake'), tr('teacher.report_fake')), (tr('teacher.report_inappropriate'), tr('teacher.report_inappropriate')), (tr('teacher.report_offsite'), tr('teacher.report_offsite')), (tr('media.other'), tr('media.other')),
          ]),
          FieldSpec('detail', tr('teacher.detail_optional'), type: FieldType.textarea),
        ],
        ok: tr('teacher.report'),
        danger: true);
    if (v == null || !mounted) return;
    await runAction(context, () async {
      await Api.report({'targetType': 'expert', 'targetId': id, 'reason': v['reason'], if (v['detail']!.isNotEmpty) 'detail': v['detail']});
      if (mounted) toast(context, tr('teacher.report_done'));
    });
  }
}

class _Steps extends StatelessWidget {
  const _Steps(this.items);
  final List<String> items;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(tr('teacher.how_it_goes'), style: TextStyle(fontSize: 12, color: Palette.mute)),
        for (var i = 0; i < items.length; i++)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(children: [
              Container(
                width: 20,
                height: 20,
                alignment: Alignment.center,
                decoration: const BoxDecoration(color: Palette.soft, shape: BoxShape.circle),
                child: Text('${i + 1}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
              ),
              const SizedBox(width: 8),
              Expanded(child: Text(items[i], style: const TextStyle(fontSize: 13.5))),
            ]),
          ),
      ]);
}

class _Gets extends StatelessWidget {
  const _Gets(this.items);
  final List<String> items;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(tr('teacher.what_you_get'), style: TextStyle(fontSize: 12, color: Palette.mute)),
        for (final s in items)
          Padding(
            padding: const EdgeInsets.only(top: 5),
            child: Row(children: [
              const Icon(Icons.check, size: 16, color: Palette.orange),
              const SizedBox(width: 6),
              Expanded(child: Text(s, style: const TextStyle(fontSize: 13.5))),
            ]),
          ),
      ]);
}
