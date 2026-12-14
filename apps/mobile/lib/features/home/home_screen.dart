import 'package:material_ui/material_ui.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../login/login_screen.dart';
import '../my/my_sub_screens.dart';
import '../onboarding/onboarding.dart';
import 'teacher_list.dart';
import '../../core/i18n/i18n.dart';

/// 홈(앱 v14) — 장르(상위 분야) → 악기(하위 분야) → 검색(이름 · 학교 · 수상 · 경력) · 필터 · 정렬 · 선생님 목록.
/// 처음 온 학생에게는 가입 질문 4단계 · 이용 안내를 띄우고, 고른 목적 · 지역이 필터 기본값이 된다.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  String? _gen;
  String _inst = '';
  final _filter = TeacherFilter();
  final _search = TextEditingController();
  String _q = '';
  int _rowsKey = 0;

  @override
  void initState() {
    super.initState();
    favorites.ensure();
    _prefill();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  /// 가입 질문 답(목적 · 대면 지역)을 필터 기본값으로. 아직 답하지 않은 학생이면 가입 질문을 띄운다
  Future<void> _prefill() async {
    if (!auth.loggedIn || auth.isTeacher) return;
    final me = ((await Api.myProfile().catchError((_) => <String, dynamic>{}))['profile'] as Map?)?.cast<String, dynamic>();
    if (me == null || !mounted) return;
    var st = (me['student'] as Map?)?.cast<String, dynamic>() ?? const {};
    if (st['onboardedAt'] == null) {
      final saved = await maybeOnboard(context, me);
      if (saved == null || !mounted) return;
      st = saved;
    }
    final goals = ((st['goals'] as List?) ?? const []).cast<String>();
    final methods = ((st['methods'] as List?) ?? const []).cast<String>();
    setState(() {
      if (goals.length == 1) _filter.goal = goals.first;
      if (methods.contains('offline') && sidos.contains(st['region'])) _filter.sido = '${st['region']}';
      _rowsKey++;
    });
  }

  void _openBell() {
    if (!auth.loggedIn) {
      push(context, const LoginScreen());
      return;
    }
    push(context, const NotificationsScreen());
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: AsyncView<Json>(
          load: Api.categories,
          builder: (context, data, reload) {
            final all = [for (final c in (data['categories'] as List? ?? const [])) (c as Map).cast<String, dynamic>()];
            final genres = all.where((c) => c['parentId'] == null).toList();
            if (genres.isEmpty) {
              return ListView(children: [_top(), EmptyState(title: tr('home.no_fields'), body: tr('home.no_fields_sub'))]);
            }
            final gen = genres.firstWhere((g) => g['id'] == _gen, orElse: () => genres.first);
            final kids = all.where((c) => c['parentId'] == gen['id']).toList();
            final inst = kids.firstWhere((k) => k['id'] == _inst, orElse: () => const {});
            final categoryId = '${inst['id'] ?? gen['id']}';
            return RefreshIndicator(
              onRefresh: () async {
                reload();
                setState(() => _rowsKey++);
              },
              child: ListView(padding: const EdgeInsets.only(bottom: 40), children: [
                _top(),
                if (genres.length > 1)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(22, 4, 22, 0),
                    child: Segmented(
                      labels: [for (final g in genres) trData(g['name'])],
                      index: genres.indexOf(gen),
                      onChanged: (i) => setState(() {
                        _gen = '${genres[i]['id']}';
                        _inst = '';
                      }),
                    ),
                  ),
                if (kids.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(22, 6, 0, 0),
                    child: UnderlineTabs(
                      scroll: true,
                      labels: [tr('home.all'), for (final k in kids) trData(k['name'])],
                      index: _inst.isEmpty ? 0 : kids.indexWhere((k) => k['id'] == _inst) + 1,
                      onChanged: (i) => setState(() => _inst = i == 0 ? '' : '${kids[i - 1]['id']}'),
                    ),
                  ),
                _searchBar(),
                if (gen['isOpen'] == false)
                  _closedGenre(gen)
                else ...[
                  TeacherList(
                    key: ValueKey('$categoryId/$_rowsKey/$_q/${_filter.query()}'),
                    categoryId: categoryId,
                    filter: _filter,
                    q: _q,
                    onChanged: () => setState(() => _rowsKey++),
                  ),
                ],
              ]),
            );
          },
        ),
      ),
    );
  }

  Widget _top() => Padding(
        padding: const EdgeInsets.fromLTRB(22, 10, 10, 6),
        child: Row(children: [
          const LogoMark(height: 22),
          const SizedBox(width: 8),
          const Wordmark(size: 18),
          const Spacer(),
          IconButton(tooltip: tr('app.home.001'), onPressed: _openBell, icon: const Icon(Icons.notifications_none, color: Palette.ink)),
        ]),
      );

  Widget _searchBar() => Padding(
        padding: const EdgeInsets.fromLTRB(22, 14, 22, 0),
        child: TextField(
          controller: _search,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            hintText: tr('app.home.002'),
            prefixIcon: const Icon(Icons.search, size: 19),
            suffixIcon: _q.isEmpty
                ? null
                : IconButton(
                    icon: const Icon(Icons.close, size: 18),
                    onPressed: () => setState(() {
                      _search.clear();
                      _q = '';
                    }),
                  ),
          ),
          onSubmitted: (v) => setState(() => _q = v.trim()),
        ),
      );

  Widget _closedGenre(Json g) => EmptyState(
        title: tr('home.field_soon'),
        body: tr('app.home.003'),
        action: BusyButton(tr('app.home.004', {'g': trData(g['name'])}), onPressed: () async {
          if (!auth.loggedIn) {
            await push(context, const LoginScreen());
            return;
          }
          final v = await showFormSheet(context,
              title: tr('app.home.005', {'g': trData(g['name'])}),
              body: tr('home.notify_body'),
              fields: [FieldSpec('phone', tr('home.phone'), type: FieldType.phone, required: true, hint: '010-0000-0000')],
              ok: tr('home.notify_submit'));
          if (v == null) return;
          await Api.notifyOpen('${g['id']}', v['phone']!);
          if (mounted) toast(context, tr('home.notify_done'));
        }),
      );
}
