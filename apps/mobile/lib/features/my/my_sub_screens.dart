import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/config/app_config.dart';
import '../../core/push/push.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../home/expert_widgets.dart';
import '../orders/order_screen.dart';
import '../../core/i18n/i18n.dart';

// 화면에서 고르는 보기(서버는 글자로 저장한다) — 웹 my.js와 같은 목록
// 목표 · 수준 값은 서버에 한국어 그대로 저장한다. 화면 글자만 문구 키 my.goal_<순서> · my.level_<순서>로 바꾼다
const _goals = ['입시', '콩쿠르', '오디션', '전공 실기', '연주회 준비', '취미'];
const _levels = ['입문', '취미', '입시생', '전공생', '전문 연주자'];
String _optName(List<String> list, String prefix, String v) => list.contains(v) ? tr('my.${prefix}_${list.indexOf(v) + 1}') : v;

/// 내 정보 — 이름 · 이메일 · 악기 · 목표 · 수준(선생님이 코멘트할 때 참고)
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  Set<String> _cats = {};
  Set<String> _goalSet = {};
  String? _level;

  Future<(Json, List<Json>)> _load() async {
    final r = await Future.wait([Api.myProfile(), Api.categories()]);
    final p = (r[0]['profile'] as Map).cast<String, dynamic>();
    final st = (p['student'] as Map?)?.cast<String, dynamic>() ?? const {};
    _name.text = '${p['displayName'] ?? ''}';
    _email.text = '${p['email'] ?? ''}';
    _cats = {for (final c in (st['categoryIds'] as List? ?? const [])) '$c'};
    _goalSet = {for (final g in (st['goals'] as List? ?? const [])) '$g'};
    _level = st['level'] as String?;
    return (p, [for (final c in (r[1]['categories'] as List? ?? const [])) (c as Map).cast<String, dynamic>()]);
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('nav.pro_me'))),
      body: AsyncView<(Json, List<Json>)>(
        load: _load,
        builder: (context, d, _) {
          final cats = d.$2;
          final genres = cats.where((c) => c['parentId'] == null).toList();
          return StatefulBuilder(
            builder: (context, set) => ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              Note(tr('my.profile_note'), top: 0),
              const SizedBox(height: 14),
              TextField(controller: _name, maxLength: 50, decoration: InputDecoration(labelText: tr('join.name'))),
              const SizedBox(height: 6),
              TextField(controller: _email, keyboardType: TextInputType.emailAddress, decoration: InputDecoration(labelText: tr('footer.biz_email'), helperText: tr('app.my_sub.001'))),
              SectionHeader(tr('app.my_sub.002')),
              for (final g in genres) ...[
                Padding(padding: const EdgeInsets.only(top: 6, bottom: 6), child: Text(trData(g['name']), style: const TextStyle(fontSize: 12.5, color: Palette.mute))),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final c in cats.where((c) => c['parentId'] == g['id']).isEmpty ? [g] : cats.where((c) => c['parentId'] == g['id']))
                    PickChip(trData(c['name']), selected: _cats.contains(c['id']), onTap: () => set(() => _cats.contains(c['id']) ? _cats.remove(c['id']) : _cats.add('${c['id']}'))),
                ]),
              ],
              SectionHeader(tr('schedule.goal')),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final g in {..._goals, ..._goalSet})
                  PickChip(_optName(_goals, 'goal', g), selected: _goalSet.contains(g), onTap: () => set(() => _goalSet.contains(g) ? _goalSet.remove(g) : _goalSet.add(g))),
              ]),
              SectionHeader(tr('my.level')),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final l in {..._levels, ?_level}) PickChip(_optName(_levels, 'level', l), selected: _level == l, onTap: () => set(() => _level = _level == l ? null : l)),
              ]),
              const SizedBox(height: 24),
              BusyButton(tr('my.save'), onPressed: () async {
                if (_cats.length > 10) throw ApiException(0, 'v', tr('join.max_fields'));
                await Api.updateMe({
                  if (_name.text.trim().isNotEmpty) 'displayName': _name.text.trim(),
                  'email': _email.text.trim().isEmpty ? null : _email.text.trim(),
                  'categoryIds': _cats.toList(),
                  'goals': _goalSet.toList(),
                  'level': _level,
                });
                await auth.refresh();
                if (context.mounted) toast(context, tr('notes.saved'));
              }),
            ]),
          );
        },
      ),
    );
  }
}

/// 커서로 이어 받는 목록 화면
class PagedList extends StatefulWidget {
  const PagedList({super.key, required this.load, required this.listKey, required this.item, required this.empty});
  final Future<Json> Function(String? cursor) load;
  final String listKey;
  final Widget Function(BuildContext, Json) item;
  final Widget empty;

  @override
  State<PagedList> createState() => _PagedListState();
}

class _PagedListState extends State<PagedList> {
  final List<Json> _items = [];
  String? _cursor;
  bool _loading = true;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _more();
  }

  Future<void> _more() async {
    setState(() => _loading = true);
    try {
      final r = await widget.load(_cursor);
      _items.addAll([for (final x in (r[widget.listKey] as List? ?? const [])) (x as Map).cast<String, dynamic>()]);
      _cursor = r['nextCursor'] as String?;
    } catch (e) {
      _error = e;
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null && _items.isEmpty) return EmptyState(title: isNotReady(_error) ? tr('app.my_sub.003') : tr('common.load_failed'), body: errorText(_error!));
    return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
      if (!_loading && _items.isEmpty) widget.empty,
      for (final x in _items) widget.item(context, x),
      if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator(strokeWidth: 2))),
      if (!_loading && _cursor != null) Padding(padding: const EdgeInsets.only(top: 12), child: OutlinedButton(onPressed: _more, child: Text(tr('common.more')))),
    ]);
  }
}

class PaymentsScreen extends StatelessWidget {
  const PaymentsScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('my.menu.payments'))),
        body: PagedList(
          load: (c) => Api.payments(cursor: c),
          listKey: 'payments',
          empty: EmptyState(title: tr('my.no_payments')),
          item: (context, p) {
            final st = payStatus[p['status']] ?? ('${p['status']}', Tone.mute);
            return LineCard(
              onTap: () => push(context, OrderScreen(orderId: '${p['orderId']}')),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Badge2(st.$1, tone: st.$2),
                    const SizedBox(height: 6),
                    Text('${p['orderTitle'] ?? tr('method.comment')}', style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text(tr('app.my_sub.004', {'p': p['expertDisplayName'] ?? '', 'withTime': dateText(p['approvedAt'] ?? p['createdAt'], withTime: true)}),
                        style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  ]),
                ),
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text(won(p['amountKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                  if ((p['canceledKrw'] as num? ?? 0) > 0) Text(tr('app.my_sub.005', {'num': won(p['canceledKrw'] as num)}), style: const TextStyle(fontSize: 12, color: Palette.mute)),
                ]),
              ]),
            );
          },
        ),
      );
}

class FavoritesScreen extends StatelessWidget {
  const FavoritesScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('teacher.faved'))),
        body: AsyncView<Json>(
          load: Api.favorites,
          builder: (context, r, _) {
            favorites.ensure();
            final list = (r['experts'] as List? ?? const []).cast<Map>();
            if (list.isEmpty) return EmptyState(title: tr('my.no_favs'), body: tr('my.no_favs_sub'));
            return ListView(padding: const EdgeInsets.symmetric(horizontal: 22), children: [
              for (final e in list) ExpertRow(ExpertCard(e.cast<String, dynamic>())),
            ]);
          },
        ),
      );
}

class FilesScreen extends StatelessWidget {
  const FilesScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('my.menu.files'))),
        body: AsyncView<Json>(
          load: Api.myFiles,
          builder: (context, r, reload) {
            final files = (r['files'] as List? ?? const []).cast<Map>();
            return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              Note(tr('my.files_note'), top: 0),
              if (files.isEmpty) EmptyState(title: tr('my.no_files')),
              for (final f in files)
                LineCard(
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${mediaType[f['fileType']] ?? f['fileType']} · ${(f['order'] as Map?)?['title'] ?? tr('my.file_no_order')}',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        Text(tr('app.my_sub.007', {'num': bytesText(f['fileSize'] as num?), 'f': dateText(f['uploadedAt']), 'f2': f['expiresAt'] != null ? tr('app.my_sub.006', {'f': dateText(f['expiresAt'])}) : ''}),
                            style: const TextStyle(fontSize: 12, color: Palette.mute)),
                      ]),
                    ),
                    f['deletable'] == true
                        ? BusyButton(tr('my.delete'), kind: BtnKind.small, onPressed: () async {
                            if (!await confirmDialog(context, title: tr('my.delete_file'), body: tr('my.delete_file_body'), ok: tr('my.delete'), danger: true)) return;
                            final res = await Api.deleteMyFile('${f['id']}');
                            if (context.mounted) toast(context, res['status'] == 'deleted' ? tr('my.deleted') : tr('my.delete_queued'));
                            reload();
                          })
                        : Text(tr('my.in_progress'), style: TextStyle(fontSize: 12, color: Palette.mute)),
                  ]),
                ),
            ]);
          },
        ),
      );
}

/// 알림함 — 열면 모두 읽음으로. 누르면 링크한 화면으로.
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  @override
  void initState() {
    super.initState();
    Api.readNotifications().catchError((_) => <String, dynamic>{});
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('app.my_sub.008'))),
        body: PagedList(
          load: (c) => Api.notifications(cursor: c),
          listKey: 'notifications',
          empty: EmptyState(title: tr('app.my_sub.009')),
          item: (context, n) => InkWell(
            onTap: () => openLink(n['link'] as String?, nav: Navigator.of(context)),
            child: Container(
              padding: const EdgeInsets.symmetric(vertical: 14),
              decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Padding(
                  padding: const EdgeInsets.only(top: 6, right: 10),
                  child: CircleAvatar(radius: 3.5, backgroundColor: n['readAt'] == null ? Palette.orange : Colors.transparent),
                ),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${n['title']}', style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600)),
                    if (n['body'] != null) Note('${n['body']}', color: Palette.sub, top: 3),
                    Note(dateText(n['createdAt'], withTime: true), top: 4),
                  ]),
                ),
              ]),
            ),
          ),
        ),
      );
}

/// 설정 — 푸시 알림 받기 · 약관 · 로그아웃 · 탈퇴
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  String _push = 'default';

  @override
  void initState() {
    super.initState();
    Push.permission().then((p) => mounted ? setState(() => _push = p) : null);
  }

  Future<void> _withdraw() async {
    final v = await showFormSheet(context,
        title: tr('my.leave'),
        body: tr('app.my_sub.010') +
            tr('app.my_sub.011') +
            tr('app.my_sub.012') +
            tr('app.my_sub.013'),
        fields: [FieldSpec('reason', tr('my.leave_reason'), type: FieldType.textarea, maxLength: 500)],
        ok: tr('my.leave_ok'),
        danger: true);
    if (v == null || !mounted) return;
    await runAction(context, () async {
      await Api.withdraw(v['reason']);
      await LocalFlags.setReprompt(true);
      await auth.logout();
      if (!mounted) return;
      toast(context, tr('my.left'));
      Navigator.of(context).popUntil((r) => r.isFirst);
    });
  }

  @override
  Widget build(BuildContext context) {
    Widget link(String label, String path) => ListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(label, style: const TextStyle(fontSize: 14.5)),
          trailing: const Icon(Icons.chevron_right, color: Palette.mute),
          onTap: () => launchUrl(Uri.parse('${AppConfig.webOrigin}$path'), mode: LaunchMode.inAppBrowserView),
        );
    return Scaffold(
      appBar: AppBar(title: Text(tr('my.menu.settings'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 0, 22, 40), children: [
        SectionHeader(tr('app.my_sub.008'), top: 8),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(tr('app.my_sub.014'), style: TextStyle(fontSize: 14.5)),
          subtitle: Text(
            switch (_push) {
              'unsupported' => tr('app.my_sub.015'),
              'denied' => tr('app.my_sub.016'),
              _ => tr('app.my_sub.017'),
            },
            style: const TextStyle(fontSize: 12),
          ),
          value: _push == 'granted',
          onChanged: _push == 'unsupported' || !auth.loggedIn
              ? null
              : (on) => runAction(context, () async {
                    if (on) {
                      final p = await Push.enable(ask: true);
                      setState(() => _push = p);
                    } else {
                      await Push.disable();
                      if (context.mounted) toast(context, tr('app.my_sub.018'));
                      setState(() => _push = 'default');
                    }
                  }),
        ),
        SectionHeader(tr('my.terms_info')),
        link(tr('footer.terms'), '/terms'),
        link(tr('footer.privacy'), '/privacy'),
        link(tr('footer.refund'), '/refund'),
        if (auth.loggedIn) ...[
          SectionHeader(tr('my.inq_cat.account')),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(tr('my.logout'), style: TextStyle(fontSize: 14.5)),
            onTap: () async {
              if (!await confirmDialog(context, title: tr('app.my_sub.019'), body: tr('app.my_sub.020'), ok: tr('my.logout'))) return;
              await auth.logout();
              if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst);
            },
          ),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(tr('my.leave'), style: TextStyle(fontSize: 14.5, color: Palette.danger)),
            onTap: _withdraw,
          ),
        ],
      ]),
    );
  }
}

/// 1:1 문의 쓰기. orderId를 주면 그 주문에 대한 문의
Future<void> askInquiry(BuildContext context, {String? orderId, String category = 'etc', String title = '', VoidCallback? after}) async {
  final v = await showFormSheet(context,
      title: tr('my.inquiry'),
      body: tr('my.inq_body'),
      fields: [
        FieldSpec('category', tr('notes.kind'), type: FieldType.select, options: inquiryCategories, value: orderId != null ? 'order' : category),
        FieldSpec('title', tr('my.inq_title'), required: true, value: title, maxLength: 100),
        FieldSpec('body', tr('my.inq_content'), type: FieldType.textarea, required: true, maxLength: 3000),
      ],
      ok: tr('lesson.send'));
  if (v == null || !context.mounted) return;
  await runAction(context, () async {
    await Api.createInquiry({'category': v['category'], 'title': v['title'], 'body': v['body'], 'orderId': ?orderId});
    if (context.mounted) toast(context, tr('my.inq_sent'));
    after?.call();
  });
}

/// 고객센터 — 자주 묻는 질문 · 1:1 문의 · 신고 안내
class HelpScreen extends StatefulWidget {
  const HelpScreen({super.key});

  @override
  State<HelpScreen> createState() => _HelpScreenState();
}

class _HelpScreenState extends State<HelpScreen> {
  int _inqKey = 0;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('footer.support'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 0, 22, 40), children: [
        SectionHeader(tr('my.faq'), top: 8),
        AsyncView<Json>(
          load: Api.faqs,
          compact: true,
          builder: (context, r, _) {
            final faqs = (r['faqs'] as List? ?? const []).cast<Map>();
            if (faqs.isEmpty) return EmptyState(compact: true, title: tr('my.no_faq'), body: tr('my.no_faq_sub'));
            return Column(children: [
              for (final f in faqs)
                ExpansionTile(
                  tilePadding: EdgeInsets.zero,
                  shape: const Border(),
                  title: Text('${f['question']}', style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600)),
                  expandedCrossAxisAlignment: CrossAxisAlignment.start,
                  childrenPadding: const EdgeInsets.only(bottom: 12),
                  children: [Text('${f['answer']}', style: const TextStyle(fontSize: 13.5, height: 1.6, color: Palette.sub))],
                ),
            ]);
          },
        ),
        SectionHeader(tr('my.inquiry'),
            trailing: auth.loggedIn
                ? TextButton(onPressed: () => askInquiry(context, after: () => setState(() => _inqKey++)), child: Text(tr('my.ask')))
                : null),
        if (!auth.loggedIn)
          Note(tr('app.my_sub.021'), top: 0)
        else
          AsyncView<Json>(
            key: ValueKey(_inqKey),
            load: Api.inquiries,
            compact: true,
            builder: (context, r, _) {
              final list = (r['inquiries'] as List? ?? const []).cast<Map>();
              if (list.isEmpty) return EmptyState(compact: true, title: tr('my.no_inq'));
              return Column(children: [
                for (final q in list)
                  ExpansionTile(
                    tilePadding: EdgeInsets.zero,
                    shape: const Border(),
                    title: Row(children: [
                      Badge2(inquiryStatus[q['status']]?.$1 ?? '${q['status']}', tone: inquiryStatus[q['status']]?.$2 ?? Tone.mute),
                      const SizedBox(width: 8),
                      Expanded(child: Text('${q['title']}', style: const TextStyle(fontSize: 14))),
                    ]),
                    expandedCrossAxisAlignment: CrossAxisAlignment.start,
                    childrenPadding: const EdgeInsets.only(bottom: 12),
                    children: [
                      Text('${q['body']}', style: const TextStyle(fontSize: 13.5, height: 1.6)),
                      if (q['answer'] != null) SoftBox(child: Text(tr('app.my_sub.022', {'withTime': dateText(q['answeredAt'], withTime: true), 'q': q['answer']}))),
                    ],
                  ),
              ]);
            },
          ),
        SectionHeader(tr('my.report')),
        Note(tr('my.report_note'), top: 0),
      ]),
    );
  }
}
