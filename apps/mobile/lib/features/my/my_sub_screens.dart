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

// 화면에서 고르는 보기(서버는 글자로 저장한다) — 웹 my.js와 같은 목록
const _goals = ['입시', '콩쿠르', '오디션', '전공 실기', '연주회 준비', '취미'];
const _levels = ['입문', '취미', '입시생', '전공생', '전문 연주자'];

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
      appBar: AppBar(title: const Text('내 정보')),
      body: AsyncView<(Json, List<Json>)>(
        load: _load,
        builder: (context, d, _) {
          final cats = d.$2;
          final genres = cats.where((c) => c['parentId'] == null).toList();
          return StatefulBuilder(
            builder: (context, set) => ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              const Note('선생님이 코멘트할 때 참고해요. 이름은 선생님에게만 보여요.', top: 0),
              const SizedBox(height: 14),
              TextField(controller: _name, maxLength: 50, decoration: const InputDecoration(labelText: '이름')),
              const SizedBox(height: 6),
              TextField(controller: _email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: '이메일', helperText: '문의 답변 등을 받을 주소예요')),
              const SectionHeader('악기 · 분야 (10개까지)'),
              for (final g in genres) ...[
                Padding(padding: const EdgeInsets.only(top: 6, bottom: 6), child: Text('${g['name']}', style: const TextStyle(fontSize: 12.5, color: Palette.mute))),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final c in cats.where((c) => c['parentId'] == g['id']).isEmpty ? [g] : cats.where((c) => c['parentId'] == g['id']))
                    PickChip('${c['name']}', selected: _cats.contains(c['id']), onTap: () => set(() => _cats.contains(c['id']) ? _cats.remove(c['id']) : _cats.add('${c['id']}'))),
                ]),
              ],
              const SectionHeader('목표'),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final g in {..._goals, ..._goalSet})
                  PickChip(g, selected: _goalSet.contains(g), onTap: () => set(() => _goalSet.contains(g) ? _goalSet.remove(g) : _goalSet.add(g))),
              ]),
              const SectionHeader('수준'),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final l in {..._levels, ?_level}) PickChip(l, selected: _level == l, onTap: () => set(() => _level = _level == l ? null : l)),
              ]),
              const SizedBox(height: 24),
              BusyButton('저장하기', onPressed: () async {
                if (_cats.length > 10) throw ApiException(0, 'v', '분야는 10개까지 고를 수 있어요.');
                await Api.updateMe({
                  if (_name.text.trim().isNotEmpty) 'displayName': _name.text.trim(),
                  'email': _email.text.trim().isEmpty ? null : _email.text.trim(),
                  'categoryIds': _cats.toList(),
                  'goals': _goalSet.toList(),
                  'level': _level,
                });
                await auth.refresh();
                if (context.mounted) toast(context, '저장했어요');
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
    if (_error != null && _items.isEmpty) return EmptyState(title: isNotReady(_error) ? '준비 중이에요' : '불러오지 못했어요', body: errorText(_error!));
    return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
      if (!_loading && _items.isEmpty) widget.empty,
      for (final x in _items) widget.item(context, x),
      if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator(strokeWidth: 2))),
      if (!_loading && _cursor != null) Padding(padding: const EdgeInsets.only(top: 12), child: OutlinedButton(onPressed: _more, child: const Text('더 보기'))),
    ]);
  }
}

class PaymentsScreen extends StatelessWidget {
  const PaymentsScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('결제 내역')),
        body: PagedList(
          load: (c) => Api.payments(cursor: c),
          listKey: 'payments',
          empty: const EmptyState(title: '결제 내역이 없어요'),
          item: (context, p) {
            final st = payStatus[p['status']] ?? ('${p['status']}', Tone.mute);
            return LineCard(
              onTap: () => push(context, OrderScreen(orderId: '${p['orderId']}')),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Badge2(st.$1, tone: st.$2),
                    const SizedBox(height: 6),
                    Text('${p['orderTitle'] ?? '코멘트'}', style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text('${p['expertDisplayName'] ?? ''} 선생님 · ${dateText(p['approvedAt'] ?? p['createdAt'], withTime: true)}',
                        style: const TextStyle(fontSize: 12, color: Palette.mute)),
                  ]),
                ),
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text(won(p['amountKrw'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                  if ((p['canceledKrw'] as num? ?? 0) > 0) Text('환불 ${won(p['canceledKrw'] as num)}', style: const TextStyle(fontSize: 12, color: Palette.mute)),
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
        appBar: AppBar(title: const Text('찜한 선생님')),
        body: AsyncView<Json>(
          load: Api.favorites,
          builder: (context, r, _) {
            favorites.ensure();
            final list = (r['experts'] as List? ?? const []).cast<Map>();
            if (list.isEmpty) return const EmptyState(title: '찜한 선생님이 없어요', body: '선생님 프로필에서 찜하면 여기에 모여요.');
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
        appBar: AppBar(title: const Text('내 파일 관리')),
        body: AsyncView<Json>(
          load: Api.myFiles,
          builder: (context, r, reload) {
            final files = (r['files'] as List? ?? const []).cast<Map>();
            return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              const Note('연주 · 악보 파일이에요. 진행 중인 주문에 낸 파일은 주문이 끝난 뒤에 지울 수 있어요.', top: 0),
              if (files.isEmpty) const EmptyState(title: '올린 파일이 없어요'),
              for (final f in files)
                LineCard(
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${mediaType[f['fileType']] ?? f['fileType']} · ${(f['order'] as Map?)?['title'] ?? '주문에 내지 않은 파일'}',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        Text('${bytesText(f['fileSize'] as num?)} · ${dateText(f['uploadedAt'])} 올림${f['expiresAt'] != null ? ' · ${dateText(f['expiresAt'])} 만료' : ''}',
                            style: const TextStyle(fontSize: 12, color: Palette.mute)),
                      ]),
                    ),
                    f['deletable'] == true
                        ? BusyButton('삭제', kind: BtnKind.small, onPressed: () async {
                            if (!await confirmDialog(context, title: '파일 삭제', body: '지운 파일은 되살릴 수 없어요.', ok: '삭제', danger: true)) return;
                            final res = await Api.deleteMyFile('${f['id']}');
                            if (context.mounted) toast(context, res['status'] == 'deleted' ? '삭제했어요' : '삭제를 접수했어요. 곧 지워져요');
                            reload();
                          })
                        : const Text('진행 중', style: TextStyle(fontSize: 12, color: Palette.mute)),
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
        appBar: AppBar(title: const Text('알림')),
        body: PagedList(
          load: (c) => Api.notifications(cursor: c),
          listKey: 'notifications',
          empty: const EmptyState(title: '새 알림이 없어요'),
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
        title: '회원 탈퇴',
        body: '탈퇴하면 되돌릴 수 없어요. 진행 중인 주문이 있으면 끝나거나 취소한 뒤에 탈퇴할 수 있어요.\n\n'
            '바로 지워지는 것: 이름 · 이메일 · 찜한 선생님 · 알림 받을 기기. 선생님으로 활동 중이었다면 프로필과 상품도 더 이상 보이지 않아요.\n\n'
            '법에 따라 보관되는 것: 주문 · 결제 · 환불 기록(전자상거래법). 남기신 리뷰 · 질문은 ‘탈퇴한 회원’으로 남아요.\n\n'
            '같은 카카오 · 네이버로 다시 로그인하면 새 회원으로 시작해요.',
        fields: const [FieldSpec('reason', '떠나시는 이유(선택)', type: FieldType.textarea, maxLength: 500)],
        ok: '탈퇴',
        danger: true);
    if (v == null || !mounted) return;
    await runAction(context, () async {
      await Api.withdraw(v['reason']);
      await LocalFlags.setReprompt(true);
      await auth.logout();
      if (!mounted) return;
      toast(context, '탈퇴했어요. 그동안 이용해 주셔서 고마워요');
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
      appBar: AppBar(title: const Text('설정')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 0, 22, 40), children: [
        const SectionHeader('알림', top: 8),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('푸시 알림 받기', style: TextStyle(fontSize: 14.5)),
          subtitle: Text(
            switch (_push) {
              'unsupported' => '이 기기에서는 아직 쓸 수 없어요(알림 설정 준비 중).',
              'denied' => '휴대폰 설정에서 레슨링크 알림을 허용해 주세요.',
              _ => '코멘트 도착 · 예약 확정 같은 소식을 알려 드려요.',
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
                      if (context.mounted) toast(context, '이 기기 알림을 껐어요');
                      setState(() => _push = 'default');
                    }
                  }),
        ),
        const SectionHeader('약관 · 정보'),
        link('서비스 이용약관', '/terms'),
        link('개인정보 처리방침', '/privacy'),
        link('환불 정책', '/refund'),
        if (auth.loggedIn) ...[
          const SectionHeader('계정'),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('로그아웃', style: TextStyle(fontSize: 14.5)),
            onTap: () async {
              if (!await confirmDialog(context, title: '로그아웃할까요?', body: '다시 들어올 때는 카카오 · 네이버로 로그인해요.', ok: '로그아웃')) return;
              await auth.logout();
              if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst);
            },
          ),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('회원 탈퇴', style: TextStyle(fontSize: 14.5, color: Palette.danger)),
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
      title: '1:1 문의',
      body: '운영팀이 확인하고 답변하면 고객센터의 1:1 문의에서 볼 수 있어요.',
      fields: [
        FieldSpec('category', '종류', type: FieldType.select, options: inquiryCategories, value: orderId != null ? 'order' : category),
        FieldSpec('title', '제목', required: true, value: title, maxLength: 100),
        const FieldSpec('body', '내용', type: FieldType.textarea, required: true, maxLength: 3000),
      ],
      ok: '보내기');
  if (v == null || !context.mounted) return;
  await runAction(context, () async {
    await Api.createInquiry({'category': v['category'], 'title': v['title'], 'body': v['body'], 'orderId': ?orderId});
    if (context.mounted) toast(context, '문의를 남겼어요');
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
      appBar: AppBar(title: const Text('고객센터')),
      body: ListView(padding: const EdgeInsets.fromLTRB(22, 0, 22, 40), children: [
        const SectionHeader('자주 묻는 질문', top: 8),
        AsyncView<Json>(
          load: Api.faqs,
          compact: true,
          builder: (context, r, _) {
            final faqs = (r['faqs'] as List? ?? const []).cast<Map>();
            if (faqs.isEmpty) return const EmptyState(compact: true, title: '등록된 질문이 아직 없어요', body: '궁금한 점은 1:1 문의로 남겨 주세요.');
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
        SectionHeader('1:1 문의',
            trailing: auth.loggedIn
                ? TextButton(onPressed: () => askInquiry(context, after: () => setState(() => _inqKey++)), child: const Text('문의하기'))
                : null),
        if (!auth.loggedIn)
          const Note('로그인하면 1:1 문의를 남길 수 있어요.', top: 0)
        else
          AsyncView<Json>(
            key: ValueKey(_inqKey),
            load: Api.inquiries,
            compact: true,
            builder: (context, r, _) {
              final list = (r['inquiries'] as List? ?? const []).cast<Map>();
              if (list.isEmpty) return const EmptyState(compact: true, title: '남긴 문의가 없어요');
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
                      if (q['answer'] != null) SoftBox(child: Text('답변 · ${dateText(q['answeredAt'], withTime: true)}\n${q['answer']}')),
                    ],
                  ),
              ]);
            },
          ),
        const SectionHeader('신고'),
        const Note('선생님 · 리뷰 · 소개 영상에 문제가 있으면 그 선생님 프로필의 ‘신고하기’를 눌러 주세요. 운영팀이 확인하고 처리해요.', top: 0),
      ]),
    );
  }
}
