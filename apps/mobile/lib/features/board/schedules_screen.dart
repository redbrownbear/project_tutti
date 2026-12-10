import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../login/login_screen.dart';

/// 일정 — 분야별 콩쿠르 · 입시 · 오디션(운영팀 등록)과 내 목표 일정(웹 schedules.js와 같은 흐름).
class SchedulesScreen extends StatefulWidget {
  const SchedulesScreen({super.key});

  @override
  State<SchedulesScreen> createState() => _SchedulesScreenState();
}

class _SchedulesScreenState extends State<SchedulesScreen> {
  int _tab = 0;
  Key _key = UniqueKey();

  Future<(List<Json>, Set<String>)> _load() async {
    final mine = _tab == 1;
    final results = await Future.wait([
      mine ? Api.mySchedules() : Api.schedules(),
      auth.loggedIn ? Api.mySchedules().catchError((_) => <String, dynamic>{'schedules': []}) : Future.value(<String, dynamic>{'schedules': []}),
    ]);
    final list = [for (final s in (results[0]['schedules'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
    final followed = {for (final s in (results[1]['schedules'] as List? ?? const [])) '${(s as Map)['id']}'};
    return (list, followed);
  }

  Future<void> _follow(String id, bool on) async {
    if (!auth.loggedIn) {
      await push(context, const LoginScreen());
      return;
    }
    await Api.followSchedule(id, on);
    if (!mounted) return;
    toast(context, on ? '목표 일정에 담았어요' : '목표에서 뺐어요');
    setState(() => _key = UniqueKey());
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('일정'), centerTitle: false),
      body: ListenableBuilder(
        listenable: auth,
        builder: (context, _) => Column(children: [
          Padding(
            padding: pagePad,
            child: UnderlineTabs(
              labels: ['전체 일정', if (auth.loggedIn) '내 목표 일정'],
              index: auth.loggedIn ? _tab : 0,
              onChanged: (i) => setState(() {
                _tab = i;
                _key = UniqueKey();
              }),
            ),
          ),
          Expanded(
            child: AsyncView<(List<Json>, Set<String>)>(
              key: _key,
              load: _load,
              builder: (context, data, reload) {
                final (list, followed) = data;
                if (list.isEmpty) {
                  return EmptyState(
                    title: _tab == 1 ? '담아 둔 목표 일정이 없어요' : '다가오는 일정이 아직 없어요',
                    body: _tab == 1 ? "전체 일정에서 '목표로 담기'를 눌러 보세요." : '운영팀이 일정을 올리면 여기에 보여요.',
                  );
                }
                return RefreshIndicator(
                  onRefresh: () async => reload(),
                  child: ListView(padding: const EdgeInsets.fromLTRB(22, 0, 22, 40), children: [
                    for (final s in list) _row(s, followed.contains('${s['id']}')),
                  ]),
                );
              },
            ),
          ),
        ]),
      ),
    );
  }

  Widget _row(Json s, bool on) {
    final k = scheduleKind[s['kind']] ?? scheduleKind['other']!;
    final range = '${dateText(s['startsOn'])}${s['endsOn'] != null && s['endsOn'] != s['startsOn'] ? ' ~ ${dateText(s['endsOn'])}' : ''}';
    return LineCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Badge2(k.$1, tone: k.$2),
          const Spacer(),
          if (s['url'] != null)
            TextButton(
              onPressed: () => launchUrl(Uri.parse('${s['url']}'), mode: LaunchMode.externalApplication),
              child: const Text('안내 보기'),
            ),
        ]),
        const SizedBox(height: 6),
        Text('${s['title']}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
        const SizedBox(height: 3),
        Text([range, ?s['categoryName'], ?s['place']].join(' · '), style: const TextStyle(fontSize: 12, color: Palette.mute)),
        if (s['note'] != null) Note('${s['note']}', top: 4),
        const SizedBox(height: 10),
        Align(
          alignment: Alignment.centerRight,
          child: BusyButton(on ? '목표에 담김' : '목표로 담기', kind: on ? BtnKind.small : BtnKind.secondary, icon: on ? Icons.check : null, onPressed: () => _follow('${s['id']}', !on)),
        ),
      ]),
    );
  }
}
