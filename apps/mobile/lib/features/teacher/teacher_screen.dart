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
        if (_crit.isNotEmpty) ('crit', '연주 코멘트'),
        if (_lessons.any((s) => (s['lessonOptions'] as Map?)?['online'] != null)) ('online', '온라인 레슨'),
        if (_lessons.any((s) => (s['lessonOptions'] as Map?)?['offline'] != null)) ('offline', '대면 레슨'),
      ];

  @override
  Widget build(BuildContext context) {
    final name = (t['displayName'] as String?) ?? '이름 없음';
    final cats = [for (final c in (t['categories'] as List? ?? const [])) '${(c as Map)['name']}'];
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
            if (t['verified'] == true) ...[const SizedBox(height: 8), const Badge2('◆ 경력 확인됨', tone: Tone.green)],
          ]),
        ),
      ]),
      const SizedBox(height: 18),
      _kpi(),
      if ((t['bio'] as String?)?.isNotEmpty ?? false) ...[
        const SectionHeader('자기소개'),
        Text('${t['bio']}', style: const TextStyle(fontSize: 14, height: 1.7)),
      ],
      ..._career(),
      if ((t['teachingStyle'] as String?)?.isNotEmpty ?? false) ...[
        const SectionHeader('가르치는 방식'),
        Text('${t['teachingStyle']}', style: const TextStyle(fontSize: 14, height: 1.7)),
      ],
      ..._ages(),
      ..._curriculum(),
      ..._hobby(),
      const SectionHeader('서비스 안내'),
      if (tab == null)
        const EmptyState(title: '지금 여는 서비스가 없어요', compact: true)
      else ...[
        if (tabs.length > 1) Segmented(labels: [for (final x in tabs) x.$2], index: tabs.indexOf(tab), onChanged: (i) => setState(() => _tab = i)),
        const SizedBox(height: 12),
        tab.$1 == 'crit' ? _critPanel() : _lessonPanel(tab.$1),
      ],
      const SectionHeader('경력 · 학교'),
      AsyncView<Json>(load: () => _creds, compact: true, builder: (_, c, _) => _credentials(c)),
      const SectionHeader('연주 · 수업 영상'),
      AsyncView<Json>(load: () => _creds, compact: true, builder: (_, c, _) => _media(c['media'] as List? ?? const [])),
      const SectionHeader('코멘트 노트'),
      AsyncView<Json>(
        load: () => Api.notes({'expertId': id}),
        compact: true,
        builder: (context, r, _) {
          final notes = r['notes'] as List? ?? const [];
          if (notes.isEmpty) return const Note('판매 중인 코멘트 노트가 없어요.', top: 0);
          return Column(children: [
            for (final n in notes.cast<Map>())
              LineCard(
                onTap: () => push(context, NoteScreen(noteId: '${n['id']}')),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${n['title']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                      Text('${n['composer'] != null ? '${n['composer']} · ' : ''}${n['pageCount']}쪽',
                          style: const TextStyle(fontSize: 12, color: Palette.mute)),
                    ]),
                  ),
                  Text(won(n['priceKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                ]),
              ),
          ]);
        },
      ),
      const SectionHeader('리뷰'),
      AsyncView<Json>(load: () => _reviews, compact: true, builder: (_, r, _) => _reviewList(r)),
      const SizedBox(height: 20),
      Align(
        alignment: Alignment.centerRight,
        child: TextButton(onPressed: _report, style: TextButton.styleFrom(foregroundColor: Palette.mute), child: const Text('신고하기')),
      ),
    ]);
  }

  /// 앱 v14 머리 칩: 현직 교수 · 현역 연주자 · 심사위원 경력 · #전문 분야
  List<String> _headChips() {
    final t = this.t;
    final c = (t['career'] as Map?) ?? const {};
    final teaching = (c['teaching'] as List?) ?? const [];
    return [
      if (teaching.any((x) => ['full', 'assoc', 'adjunct'].contains((x as Map)['role']))) '현직 교수',
      if (((c['performing'] as List?) ?? const []).isNotEmpty) '현역 연주자',
      if (((c['judging'] as List?) ?? const []).isNotEmpty) '심사위원 경력',
      for (final s in ((t['specialties'] as List?) ?? const [])) '#$s',
    ];
  }

  /// 경력 패널(앱 v14): 학력 · 출강 · 수상 · 심사 · 연주 활동 · 매니지먼트
  List<Widget> _career() {
    final c = (t['career'] as Map?) ?? const {};
    const deg = {'hs': '고등학교', 'un': '학사', 'ms': '석사', 'dr': '박사'};
    const role = {'full': '정교수', 'assoc': '부교수 · 조교수', 'adjunct': '겸임교수', 'lecturer': '시간강사', 'arts_school': '예중 · 예고 출강'};
    final rows = <(String, String)>[
      for (final e in ((c['education'] as List?) ?? const [])) (deg[(e as Map)['level']] ?? '학력', [e['school'], e['major']].whereType<String>().join(' · ')),
      for (final e in ((c['teaching'] as List?) ?? const [])) ('출강', '${(e as Map)['school']} · ${role[e['role']] ?? ''}'),
      for (final e in ((c['awards'] as List?) ?? const [])) ('수상', '${(e as Map)['title']}${e['year'] != null ? ' (${e['year']})' : ''}${e['intl'] == true ? ' · 국제' : ''}'),
      for (final e in ((c['judging'] as List?) ?? const [])) ('심사', '$e'),
      for (final e in ((c['performing'] as List?) ?? const [])) ('연주 활동', '$e'),
      if (c['management'] != null) ('매니지먼트', '${c['management']}'),
    ];
    if (rows.isEmpty) return const [];
    return [const SectionHeader('경력'), KeyValues(rows), const Note('서류로 확인한 정보는 ‘경력 확인됨’으로 표시돼요.')];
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
              cell('누적 코멘트', '${s['completedCount'] ?? '-'}'),
              cell('평점', s['averageStars'] == null ? '-' : '★ ${s['averageStars']}'),
              reply != null ? cell('평균 회신', '$reply일') : cell('후기', '${s['reviewCount'] ?? '-'}'),
            ]),
          );
        },
      );

  List<Widget> _ages() {
    final ages = [for (final a in (t['teachAges'] as List? ?? const [])) '$a'];
    if (ages.isEmpty) return const [];
    return [
      const SectionHeader('수업하는 나이'),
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
      if (!ages.contains('kid')) const Note('유치원 · 미취학은 받지 않아요.'),
    ];
  }

  List<Widget> _curriculum() {
    final c = (t['curriculum'] as Map?)?.cast<String, dynamic>();
    if (c == null || (c['title'] == null && (c['steps'] as List?)?.isEmpty != false)) return const [];
    return [
      const SectionHeader('커리큘럼 · 진행 방식'),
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
    const labels = {'years': '취미 레슨 경력', 'songs': '다뤄 주는 곡', 'time': '수업 시간', 'reviewWords': '후기에서 많이 나온 말'};
    final show = [for (final k in (h['show'] as List? ?? const [])) '$k'];
    return [
      const SectionHeader('취미로 배우는 분께'),
      SoftBox(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('“${h['message']}”', style: const TextStyle(fontSize: 14.5, color: Palette.ink, fontWeight: FontWeight.w600)),
          const SizedBox(height: 8),
          KeyValues([for (final k in show) if (h[k] != null) (labels[k] ?? k, h[k] is List ? (h[k] as List).join(' · ') : '${h[k]}')]),
          if (h['priceKrw'] != null) Note('취미 코멘트 ${wonShort(h['priceKrw'] as num)}부터', color: Palette.ink),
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
        const Text('연주 영상과 악보를 보내면, 선생님이 내 악보 위에 직접 써서 돌려줘요.', style: TextStyle(fontSize: 13.5, height: 1.55)),
        const SizedBox(height: 12),
        const _Steps(['연주 영상(또는 녹음) · 악보 올리기', '선생님이 끝까지 보고 코멘트 작성', '도착 알림 → 확인하고 확정']),
        const SizedBox(height: 12),
        const _Gets(['시간과 연결된 코멘트', '선생님이 필기한 악보', '평점 · 한줄평', '도착 뒤 추가 질문 한 번']),
        if (policies.isNotEmpty) ...[
          const SizedBox(height: 10),
          KeyValues([
            if (policies['deliveryDays'] != null) ('도착', '${policies['deliveryDays']}일 안'),
            if (policies['baseMinutes'] != null) ('기준', '${policies['baseMinutes']}분까지'),
            if (policies['repeatDiscount'] != null) ('같은 곡 다시', '${policies['repeatDiscount']}'),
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
          Note('올리는 자료: ${mediaType[s['mediaType']] ?? s['mediaType']}'),
          const SizedBox(height: 10),
          _accepting
              ? FilledButton(onPressed: () => _request(s), child: const Text('코멘트 받기'))
              : FilledButton(
                  onPressed: null, child: Text(_intake?['paused'] == true ? '선생님이 접수를 잠시 멈췄어요' : '이번 주 접수 마감')),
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
        Text(mode == 'online' ? '앱 · 웹 안에서 화상으로 만나요. 링크나 다른 앱이 필요 없어요.' : '선생님이 정한 곳에서 직접 만나요. 확정하면 정확한 장소를 알려 드려요.',
            style: const TextStyle(fontSize: 13.5, height: 1.55)),
        const SizedBox(height: 12),
        const _Steps(['날짜 · 시간 고르고 예약 요청', '선생님이 확정하면 결제', '레슨 시간에 만나요']),
        const SizedBox(height: 6),
        const Note('모든 시간은 한국 시간(KST) 기준이에요. 취소 · 환불 기준은 결제 화면에서 안내해요.'),
        for (final s in list) ...[
          const Divider(height: 24),
          Builder(builder: (context) {
            final o = (s['lessonOptions'] as Map).cast<String, dynamic>();
            final m = (o[mode] as Map).cast<String, dynamic>();
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Expanded(child: Text('${s['title']}', style: const TextStyle(fontWeight: FontWeight.w600))),
                Text('${won(m['priceKrw'] as num?)} / ${o['durationMin'] ?? 60}분', style: const TextStyle(fontWeight: FontWeight.w700)),
              ]),
              if (mode == 'offline' && m['location'] != null) Note('장소: ${m['location']}'),
              if (o['timeNote'] != null) Note('${o['timeNote']}'),
              const SizedBox(height: 10),
              FilledButton(onPressed: () => _book(s, mode), child: const Text('레슨 예약하기')),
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
    if (schools.isEmpty && creds.isEmpty && facts.isEmpty) return const Note('아직 등록한 경력이 없어요.', top: 0);
    String by(String rel) => schools.where((s) => s['relation'] == rel).map((s) => '${s['name']}${s['detail'] != null ? '(${s['detail']})' : ''}').join(', ');
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (facts.isNotEmpty) Text(facts.join(' · '), style: const TextStyle(fontSize: 13, color: Palette.sub)),
      KeyValues([
        if (by('alumni').isNotEmpty) ('출신 학교', by('alumni')),
        if (by('teaching').isNotEmpty) ('출강 학교', by('teaching')),
      ]),
      for (final x in creds)
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text('· ${docKind[x['kind']] ?? ''} · ${x['title']}  ✓ 확인', style: const TextStyle(fontSize: 13.5)),
        ),
    ]);
  }

  Widget _media(List media) {
    if (media.isEmpty) return const Note('아직 올린 영상이 없어요.', top: 0);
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
                Text('${m['title'] ?? '소개 영상'}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)),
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
    if (list.isEmpty) return Note(s['completedCount'] != null && s['completedCount'] != 0 ? '아직 리뷰가 없어요 · 받은 코멘트 ${s['completedCount']}건' : '아직 리뷰가 없어요.', top: 0);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('★ ${s['averageStars'] ?? '-'} · 리뷰 ${s['reviewCount']}개', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
      for (final x in list.take(20))
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${'★' * (x['stars'] as num).toInt()}${'☆' * (5 - (x['stars'] as num).toInt())}  ${x['author'] ?? '탈퇴한 회원'} · ${dateText(x['createdAt'])}',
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
        title: '선생님 신고',
        body: '운영팀이 확인하고 처리해요. 신고한 사람은 선생님에게 알려지지 않아요.',
        fields: const [
          FieldSpec('reason', '이유', type: FieldType.select, options: [
            ('허위 경력', '허위 경력'), ('부적절한 소개 · 영상', '부적절한 소개 · 영상'), ('외부 거래 유도', '외부 거래 유도'), ('기타', '기타'),
          ]),
          FieldSpec('detail', '자세히(선택)', type: FieldType.textarea),
        ],
        ok: '신고하기',
        danger: true);
    if (v == null || !mounted) return;
    await runAction(context, () async {
      await Api.report({'targetType': 'expert', 'targetId': id, 'reason': v['reason'], if (v['detail']!.isNotEmpty) 'detail': v['detail']});
      if (mounted) toast(context, '신고를 접수했어요');
    });
  }
}

class _Steps extends StatelessWidget {
  const _Steps(this.items);
  final List<String> items;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('이렇게 진행돼요', style: TextStyle(fontSize: 12, color: Palette.mute)),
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
        const Text('받는 것', style: TextStyle(fontSize: 12, color: Palette.mute)),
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
