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
              return ListView(children: [_top(), const EmptyState(title: '아직 열린 분야가 없어요', body: '운영팀이 분야를 열면 여기에 보여요.')]);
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
                      labels: [for (final g in genres) '${g['name']}'],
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
                      labels: ['전체', for (final k in kids) '${k['name']}'],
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
          IconButton(tooltip: '알림', onPressed: _openBell, icon: const Icon(Icons.notifications_none, color: Palette.ink)),
        ]),
      );

  Widget _searchBar() => Padding(
        padding: const EdgeInsets.fromLTRB(22, 14, 22, 0),
        child: TextField(
          controller: _search,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            hintText: '이름 · 학교 · 수상 · 경력으로 찾기',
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
        title: '곧 열리는 분야예요',
        body: '오픈하면 문자로 한 번 알려 드릴게요.',
        action: BusyButton('${g['name']} 오픈 알림 받기', onPressed: () async {
          if (!auth.loggedIn) {
            await push(context, const LoginScreen());
            return;
          }
          final v = await showFormSheet(context,
              title: '${g['name']} 오픈 알림',
              body: '분야가 열리면 이 번호로 한 번 알려 드려요.',
              fields: const [FieldSpec('phone', '휴대폰 번호', type: FieldType.phone, required: true, hint: '010-0000-0000')],
              ok: '신청하기');
          if (v == null) return;
          await Api.notifyOpen('${g['id']}', v['phone']!);
          if (mounted) toast(context, '오픈 알림을 신청했어요');
        }),
      );
}
